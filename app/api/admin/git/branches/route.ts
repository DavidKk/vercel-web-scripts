import { NextResponse } from 'next/server'

import { getCurrentSessionUser } from '@/services/auth/session'
import { listGitHubBranches } from '@/services/git/githubRepo'
import { getResolvedGitConnection } from '@/services/turso/gitConnections'

export const dynamic = 'force-dynamic'

/**
 * GET /api/admin/git/branches?owner=...&repo=... — list existing branches for the selected repository.
 */
export async function GET(request: Request) {
  const session = await getCurrentSessionUser()
  if (!session) {
    return NextResponse.json({ code: 401, message: 'Authentication required.', data: null }, { status: 401 })
  }

  const url = new URL(request.url)
  const owner = url.searchParams.get('owner')?.trim() || ''
  const repo = url.searchParams.get('repo')?.trim() || ''
  if (!owner || !repo) {
    return NextResponse.json({ code: 400, message: 'Repository owner and name are required.', data: null }, { status: 400 })
  }

  const conn = await getResolvedGitConnection(session.user.id)
  if (!conn?.accessToken) {
    return NextResponse.json({ code: 400, message: 'Connect GitHub via OAuth first.', data: null }, { status: 400 })
  }

  try {
    const branches = await listGitHubBranches({ owner, repo, token: conn.accessToken })
    return NextResponse.json({ code: 0, message: 'ok', data: { branches } })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to load branches.'
    return NextResponse.json({ code: 502, message, data: null }, { status: 502 })
  }
}
