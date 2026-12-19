import { NextResponse } from 'next/server'

import { getCurrentSessionUser } from '@/services/auth/session'
import { DEFAULT_WORKSPACE_REPO_NAME, listUserGitHubRepos } from '@/services/git/githubRepo'
import { getTursoClient } from '@/services/turso/client'
import { getResolvedGitConnection } from '@/services/turso/gitConnections'
import { getWorkspaceType } from '@/services/turso/workspace'
import { sortByWorkspaceType } from '@/shared/sync/extension-settings'

export const dynamic = 'force-dynamic'

/**
 * GET /api/admin/git/repos — list GitHub repositories accessible via the current user's OAuth connection,
 * sorted so repositories matching the active workspace type (`personal` vs `team`) appear first.
 */
export async function GET() {
  const session = await getCurrentSessionUser()
  if (!session) {
    return NextResponse.json({ code: 401, message: 'Authentication required.', data: null }, { status: 401 })
  }

  const conn = await getResolvedGitConnection(session.user.id)
  if (!conn?.accessToken) {
    return NextResponse.json({ code: 400, message: 'Connect GitHub via OAuth first.', data: null }, { status: 400 })
  }

  try {
    const db = getTursoClient()
    const [repos, workspaceType] = await Promise.all([listUserGitHubRepos(conn.accessToken), db ? getWorkspaceType(db) : Promise.resolve('personal' as const)])
    const sorted = sortByWorkspaceType(repos, workspaceType, DEFAULT_WORKSPACE_REPO_NAME)
    return NextResponse.json({ code: 0, message: 'ok', data: { repos: sorted, workspaceType } })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to load repositories.'
    return NextResponse.json({ code: 502, message, data: null }, { status: 502 })
  }
}
