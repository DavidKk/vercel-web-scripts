import { NextResponse } from 'next/server'

import { syncWorkspaceArtifactsFromGit } from '@/services/artifacts/gitTursoStore'
import { getCurrentSessionUser } from '@/services/auth/session'

export const dynamic = 'force-dynamic'

/**
 * POST /api/admin/git/sync — pull and index existing scripts & skills from the bound
 * GitHub repository into Turso / local SQLite without modifying any remote files.
 * @returns JSON sync summary with script/skill/skipped/error counts
 */
export async function POST() {
  const session = await getCurrentSessionUser()
  if (!session) {
    return NextResponse.json({ code: 401, message: 'Unauthorized', data: null }, { status: 401 })
  }

  try {
    const synced = await syncWorkspaceArtifactsFromGit(session.user.id, { actorKind: 'user' })
    const summary = `Synced ${synced.scripts} script(s), ${synced.skills} skill(s)${synced.skipped ? ` (${synced.skipped} unchanged)` : ''}${synced.errors.length ? `, ${synced.errors.length} failed` : ''}.`
    return NextResponse.json({ code: 0, message: summary, data: synced })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to sync workspace from GitHub.'
    return NextResponse.json({ code: 400, message, data: null }, { status: 400 })
  }
}
