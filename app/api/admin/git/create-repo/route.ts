import { NextResponse } from 'next/server'

import { getCurrentSessionUser } from '@/services/auth/session'
import { createGitHubWorkspaceRepo, DEFAULT_WORKSPACE_REPO_NAME, ensureGitHubBranch, getDefaultWorkspaceBranch } from '@/services/git/githubRepo'
import { getTursoClient } from '@/services/turso/client'
import { getResolvedGitConnection, saveGitConnection } from '@/services/turso/gitConnections'
import { getWorkspaceType } from '@/services/turso/workspace'

export const dynamic = 'force-dynamic'

/**
 * POST /api/admin/git/create-repo — create a MagickMonkey workspace repository
 * (`{ org?: string, repoName?: string, isPrivate?: boolean }`),
 * initialized with `.magickmonkey.json`, and immediately bind it to the current user.
 * @param request Incoming JSON POST request
 * @returns JSON response with created repository metadata and saved git connection
 */
export async function POST(request: Request) {
  const session = await getCurrentSessionUser()
  if (!session) {
    return NextResponse.json({ code: 401, message: 'Authentication required.', data: null }, { status: 401 })
  }

  const db = getTursoClient()
  if (db && (await getWorkspaceType(db)) === 'team' && session.user.role !== 'admin') {
    return NextResponse.json({ code: 403, message: 'Only team administrators can create or rebind workspace repositories.', data: null }, { status: 403 })
  }

  const existing = await getResolvedGitConnection(session.user.id)
  if (!existing?.accessToken) {
    return NextResponse.json({ code: 400, message: 'Connect GitHub via OAuth first.', data: null }, { status: 400 })
  }

  const body = (await request.json().catch(() => null)) as { org?: unknown; repoName?: unknown; isPrivate?: unknown } | null
  const org = typeof body?.org === 'string' && body.org.trim() ? body.org.trim() : undefined
  const repoName = typeof body?.repoName === 'string' && body.repoName.trim() ? body.repoName.trim() : DEFAULT_WORKSPACE_REPO_NAME
  const isPrivate = body?.isPrivate !== false

  try {
    const created = await createGitHubWorkspaceRepo(existing.accessToken, repoName, {
      ...(org ? { org } : {}),
      isPrivate,
    })
    const desiredBranch = getDefaultWorkspaceBranch()
    await ensureGitHubBranch({ owner: created.owner, repo: created.repo, branch: created.defaultBranch, token: existing.accessToken }, desiredBranch, created.defaultBranch)
    const saved = await saveGitConnection({
      userId: session.user.id,
      authMode: existing.authMode === 'app' ? 'app' : 'oauth',
      repoOwner: created.owner,
      repoName: created.repo,
      defaultBranch: desiredBranch,
    })
    const visLabel = created.isPrivate ? 'private' : 'public'
    return NextResponse.json(
      {
        code: 0,
        message: `Created and bound ${visLabel} workspace ${created.fullName} (${desiredBranch}).`,
        data: { connection: saved, repo: { ...created, defaultBranch: desiredBranch } },
      },
      { status: 201 }
    )
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to create workspace repository.'
    const status = /already exists/i.test(message) ? 409 : 400
    return NextResponse.json({ code: status, message, data: null }, { status })
  }
}
