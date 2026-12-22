import type { NextRequest } from 'next/server'
import { NextResponse } from 'next/server'

import { revokeExtensionSessionById, revokeExtensionSessionByRefreshToken, verifyExtensionAccessToken } from '@/services/turso/extensionSessions'

export const dynamic = 'force-dynamic'

/**
 * POST /api/auth/extension/revoke — revoke the calling extension device session.
 */
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as { refreshToken?: unknown; refresh_token?: unknown } | null
  const refreshToken = String(body?.refreshToken ?? body?.refresh_token ?? '').trim()

  if (refreshToken) {
    const revoked = await revokeExtensionSessionByRefreshToken(refreshToken)
    return NextResponse.json({ code: 0, message: 'ok', data: { revoked } })
  }

  const authHeader = req.headers.get('authorization')?.trim() ?? ''
  if (authHeader.toLowerCase().startsWith('bearer ')) {
    const raw = authHeader.slice(7).trim()
    const verified = await verifyExtensionAccessToken(raw)
    if (verified) {
      const revoked = await revokeExtensionSessionById(verified.sessionId, verified.userId)
      return NextResponse.json({ code: 0, message: 'ok', data: { revoked } })
    }
  }

  return NextResponse.json({ code: 0, message: 'ok', data: { revoked: false } })
}
