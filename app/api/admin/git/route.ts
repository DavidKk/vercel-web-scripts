import { randomUUID } from 'crypto'
import { NextResponse } from 'next/server'

import { syncWorkspaceArtifactsFromGit } from '@/services/artifacts/gitTursoStore'
import { getCurrentSessionUser } from '@/services/auth/session'
import {
  buildWorkspaceAgentsContent,
  buildWorkspaceMarkerContent,
  buildWorkspaceReadmeContent,
  ensureGitHubBranch,
  getDefaultWorkspaceBranch,
  testGitHubRepoAccess,
  upsertGitHubFile,
  validateWorkspaceRepoSafety,
  WORKSPACE_AGENTS_FILENAME,
  WORKSPACE_MARKER_FILENAME,
} from '@/services/git/githubRepo'
import { getTursoClient } from '@/services/turso/client'
import { deleteGitConnection, getPublicGitConnection, getResolvedGitConnection, saveGitConnection } from '@/services/turso/gitConnections'
import { getWorkspaceType } from '@/services/turso/workspace'

export const dynamic = 'force-dynamic'

/**
 * GET /api/admin/git — return current user's public GitHub OAuth connection metadata (no tokens).
 */
export async function GET() {
  const session = await getCurrentSessionUser()
  if (!session) {
    return NextResponse.json({ code: 401, message: 'Authentication required.', data: null }, { status: 401 })
  }

  const connection = await getPublicGitConnection(session.user.id)
  return NextResponse.json({ code: 0, message: 'ok', data: { connection } })
}

/**
 * PUT /api/admin/git — bind an existing GitHub repository ONLY if it is completely empty
 * OR already initialized with `.magickmonkey.json` (prevents overwriting unrelated projects).
 */
export async function PUT(request: Request) {
  const session = await getCurrentSessionUser()
  if (!session) {
    return NextResponse.json({ code: 401, message: 'Authentication required.', data: null }, { status: 401 })
  }

  const body = (await request.json().catch(() => null)) as {
    repoOwner?: unknown
    repoName?: unknown
    defaultBranch?: unknown
    confirmPublic?: unknown
    confirmOrg?: unknown
    confirmPersonal?: unknown
  } | null

  const repoOwner = typeof body?.repoOwner === 'string' ? body.repoOwner.trim() : ''
  const repoName = typeof body?.repoName === 'string' ? body.repoName.trim() : ''
  const requestedBranch = typeof body?.defaultBranch === 'string' && body.defaultBranch.trim() ? body.defaultBranch.trim() : ''
  const confirmPublic = body?.confirmPublic === true
  const confirmOrg = body?.confirmOrg === true
  const confirmPersonal = body?.confirmPersonal === true

  if (!repoOwner || !repoName) {
    return NextResponse.json({ code: 400, message: 'Select a repository first.', data: null }, { status: 400 })
  }

  const existing = await getResolvedGitConnection(session.user.id)
  if (!existing?.accessToken) {
    return NextResponse.json({ code: 400, message: 'Connect GitHub via OAuth first.', data: null }, { status: 400 })
  }

  const check = await testGitHubRepoAccess({ owner: repoOwner, repo: repoName, token: existing.accessToken })
  if (!check.ok) {
    return NextResponse.json({ code: 400, message: `GitHub verification failed: ${check.error}`, data: null }, { status: 400 })
  }

  const db = getTursoClient()
  const workspaceType = db ? await getWorkspaceType(db) : 'personal'
  const requiresConfirmPublic = check.isPrivate === false && !confirmPublic
  const requiresConfirmOrg = workspaceType === 'personal' && check.ownerType === 'Organization' && !confirmOrg
  const requiresConfirmPersonal = workspaceType === 'team' && check.ownerType === 'User' && !confirmPersonal

  if (requiresConfirmPublic || requiresConfirmOrg || requiresConfirmPersonal) {
    const reason = requiresConfirmOrg ? 'ORG_REPO_CONFIRM_REQUIRED' : requiresConfirmPersonal ? 'PERSONAL_REPO_CONFIRM_REQUIRED' : 'PUBLIC_REPO_CONFIRM_REQUIRED'
    const reasons: string[] = []
    if (requiresConfirmPublic) reasons.push(`Repository ${check.fullName} is public.`)
    if (requiresConfirmOrg) reasons.push(`This is a personal instance, but ${check.fullName} belongs to an organization.`)
    if (requiresConfirmPersonal) reasons.push(`This is a team instance, but ${check.fullName} belongs to a personal account.`)

    return NextResponse.json(
      {
        code: 409,
        message: `${reasons.join(' ')} Confirm explicitly before binding.`,
        data: {
          reason,
          requiresPublicConfirm: requiresConfirmPublic,
          requiresConfirmPublic,
          requiresConfirmOrg,
          requiresConfirmPersonal,
          fullName: check.fullName,
          ownerType: check.ownerType,
          isPrivate: check.isPrivate,
          workspaceType,
        },
      },
      { status: 409 }
    )
  }

  const baseBranch = check.defaultBranch || 'main'
  const targetBranch = requestedBranch || getDefaultWorkspaceBranch()
  const baseTarget = { owner: repoOwner, repo: repoName, branch: baseBranch, token: existing.accessToken }

  let safety
  try {
    safety = await validateWorkspaceRepoSafety(baseTarget)
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to inspect repository contents.'
    return NextResponse.json({ code: 400, message, data: null }, { status: 400 })
  }

  if (!safety.safe) {
    return NextResponse.json({ code: 400, message: safety.reason || 'Repository is not safe to bind.', data: null }, { status: 400 })
  }

  // Initialize empty repository with workspace marker on default branch, then ensure target branch exists.
  if (safety.isEmpty) {
    await upsertGitHubFile(baseTarget, WORKSPACE_MARKER_FILENAME, buildWorkspaceMarkerContent(), 'chore: initialize MagickMonkey workspace marker')
    await upsertGitHubFile(baseTarget, 'README.md', buildWorkspaceReadmeContent(), 'docs: add workspace README')
    await upsertGitHubFile(baseTarget, WORKSPACE_AGENTS_FILENAME, buildWorkspaceAgentsContent(), 'docs: add workspace AGENTS.md')
  }
  await ensureGitHubBranch(baseTarget, targetBranch, baseBranch)

  const saved = await saveGitConnection({
    userId: session.user.id,
    authMode: existing.authMode === 'app' ? 'app' : 'oauth',
    repoOwner,
    repoName,
    defaultBranch: targetBranch,
  })

  if (db) {
    await db
      .execute({
        sql: `INSERT INTO audit_logs (id, user_id, actor_kind, action, target_type, target_id, meta_json, created_at)
              VALUES (?, ?, 'user', 'git.repo_bound', 'git_connection', ?, ?, ?)`,
        args: [
          randomUUID(),
          session.user.id,
          `${repoOwner}/${repoName}`,
          JSON.stringify({ workspaceType, ownerType: check.ownerType, isPrivate: check.isPrivate, confirmPublic, confirmOrg, confirmPersonal }),
          Date.now(),
        ],
      })
      .catch(() => undefined)
  }

  let synced: { scripts: number; skills: number; skipped: number; errors: Array<{ file: string; error: string }> } | null = null
  if (!safety.isEmpty) {
    try {
      synced = await syncWorkspaceArtifactsFromGit(session.user.id, {
        db: db ?? undefined,
        target: { owner: repoOwner, repo: repoName, branch: targetBranch, token: existing.accessToken },
        actorKind: 'user',
      })
    } catch {
      synced = null
    }
  }

  const syncSummary = synced
    ? ` Synced ${synced.scripts} script(s), ${synced.skills} skill(s)${synced.skipped ? ` (${synced.skipped} unchanged)` : ''}${synced.errors.length ? `, ${synced.errors.length} failed` : ''}.`
    : ''

  return NextResponse.json({
    code: 0,
    message: safety.isEmpty ? `Initialized and bound ${check.fullName}.` : `Bound workspace ${check.fullName}.${syncSummary}`,
    data: { connection: saved, synced },
  })
}

/**
 * DELETE /api/admin/git — disconnect the current user's GitHub OAuth connection.
 */
export async function DELETE() {
  const session = await getCurrentSessionUser()
  if (!session) {
    return NextResponse.json({ code: 401, message: 'Authentication required.', data: null }, { status: 401 })
  }

  await deleteGitConnection(session.user.id)
  return NextResponse.json({ code: 0, message: 'GitHub disconnected.', data: null })
}
