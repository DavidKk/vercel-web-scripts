import { NextResponse } from 'next/server'

import { getCurrentSessionUser } from '@/services/auth/session'
import { createGitHubWorkspaceRepo, DEFAULT_WORKSPACE_REPO_NAME, ensureGitHubBranch, getDefaultWorkspaceBranch } from '@/services/git/githubRepo'
import { getResolvedGitConnection, saveGitConnection } from '@/services/turso/gitConnections'

export const dynamic = 'force-dynamic'

/**
 * POST /api/admin/git/create-repo — create the fixed private `magickmonkey-workspace` repo
 * under the user's personal account or a specified organization (`{ org?: string }`),
 * initialized with `.magickmonkey.json`, and immediately bind it to the current user.
 */
export async function POST(request: Request) {
  const session = await getCurrentSessionUser()
  if (!session) {
    return NextResponse.json({ code: 401, message: 'Authentication required.', data: null }, { status: 401 })
  }

  const existing = await getResolvedGitConnection(session.user.id)
  if (!existing?.accessToken) {
    return NextResponse.json({ code: 400, message: 'Connect GitHub via OAuth first.', data: null }, { status: 400 })
  }

  const body = (await request.json().catch(() => null)) as { org?: unknown } | null
  const org = typeof body?.org === 'string' && body.org.trim() ? body.org.trim() : undefined

  try {
    const created = await createGitHubWorkspaceRepo(existing.accessToken, DEFAULT_WORKSPACE_REPO_NAME, org ? { org } : undefined)
    const desiredBranch = getDefaultWorkspaceBranch()
    await ensureGitHubBranch({ owner: created.owner, repo: created.repo, branch: created.defaultBranch, token: existing.accessToken }, desiredBranch, created.defaultBranch)
    const saved = await saveGitConnection({
      userId: session.user.id,
      authMode: existing.authMode === 'app' ? 'app' : 'oauth',
      repoOwner: created.owner,
      repoName: created.repo,
      defaultBranch: desiredBranch,
    })
    return NextResponse.json(
      {
        code: 0,
        message: `Created and bound private workspace ${created.fullName} (${desiredBranch}).`,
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
