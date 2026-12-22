import { NextResponse } from 'next/server'

import { getCurrentSessionUser } from '@/services/auth/session'
import { listExtensionSessionsForUser, revokeExtensionSessionById } from '@/services/turso/extensionSessions'

export const dynamic = 'force-dynamic'

/**
 * GET /api/auth/extension/sessions — list connected Chrome extension device sessions for the current user.
 */
export async function GET() {
  const session = await getCurrentSessionUser()
  if (!session) {
    return NextResponse.json({ code: 401, message: 'Authentication required.', data: null }, { status: 401 })
  }

  const sessions = await listExtensionSessionsForUser(session.user.id)
  return NextResponse.json({ code: 0, message: 'ok', data: { sessions } })
}

/**
 * DELETE /api/auth/extension/sessions?id=... — revoke a specific connected device session immediately.
 */
export async function DELETE(req: Request) {
  const session = await getCurrentSessionUser()
  if (!session) {
    return NextResponse.json({ code: 401, message: 'Authentication required.', data: null }, { status: 401 })
  }

  const url = new URL(req.url)
  const id = url.searchParams.get('id')?.trim() || ''
  if (!id) {
    return NextResponse.json({ code: 400, message: 'Session id is required.', data: null }, { status: 400 })
  }

  const revoked = await revokeExtensionSessionById(id, session.user.id)
  return NextResponse.json({ code: 0, message: revoked ? 'Session revoked.' : 'Session not found.', data: { revoked } })
}
