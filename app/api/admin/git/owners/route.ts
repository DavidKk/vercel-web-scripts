import { NextResponse } from 'next/server'

import { getCurrentSessionUser } from '@/services/auth/session'
import { listGitHubRepoOwners } from '@/services/git/githubRepo'
import { getTursoClient } from '@/services/turso/client'
import { getResolvedGitConnection } from '@/services/turso/gitConnections'
import { getWorkspaceType } from '@/services/turso/workspace'
import { sortByWorkspaceType } from '@/shared/sync/extension-settings'

export const dynamic = 'force-dynamic'

/**
 * GET /api/admin/git/owners — list the signed-in GitHub user and accessible organizations
 * sorted so owners matching the active workspace type (`personal` vs `team`) appear first.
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
    const [owners, workspaceType] = await Promise.all([listGitHubRepoOwners(conn.accessToken), db ? getWorkspaceType(db) : Promise.resolve('personal' as const)])
    const sorted = sortByWorkspaceType(owners, workspaceType)
    return NextResponse.json({ code: 0, message: 'ok', data: { owners: sorted, workspaceType } })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to load GitHub accounts.'
    return NextResponse.json({ code: 502, message, data: null }, { status: 502 })
  }
}
