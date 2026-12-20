import { NextResponse } from 'next/server'

import { exchangeExtensionAuthCode, refreshExtensionSession } from '@/services/turso/extensionSessions'

export const dynamic = 'force-dynamic'

/**
 * POST /api/auth/extension/token — exchange a single-use PKCE authorization code
 * or rotate a refresh token for a short-lived `ext_access` JWT + new refresh token.
 */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as {
    grantType?: unknown
    grant_type?: unknown
    code?: unknown
    codeVerifier?: unknown
    code_verifier?: unknown
    redirectUri?: unknown
    redirect_uri?: unknown
    refreshToken?: unknown
    refresh_token?: unknown
  } | null

  const grantType = String(body?.grantType ?? body?.grant_type ?? '').trim()

  if (grantType === 'authorization_code') {
    const code = String(body?.code ?? '').trim()
    const codeVerifier = String(body?.codeVerifier ?? body?.code_verifier ?? '').trim()
    const redirectUri = String(body?.redirectUri ?? body?.redirect_uri ?? '').trim()
    if (!code || !codeVerifier || !redirectUri) {
      return NextResponse.json({ code: 400, message: 'code, code_verifier, and redirect_uri are required.', data: null }, { status: 400 })
    }

    const issued = await exchangeExtensionAuthCode({ code, codeVerifier, redirectUri })
    if (!issued) {
      return NextResponse.json({ code: 401, message: 'Invalid, expired, or replayed authorization code.', data: null }, { status: 401 })
    }

    return NextResponse.json({ code: 0, message: 'ok', data: issued })
  }

  if (grantType === 'refresh_token') {
    const refreshToken = String(body?.refreshToken ?? body?.refresh_token ?? '').trim()
    if (!refreshToken) {
      return NextResponse.json({ code: 400, message: 'refresh_token is required.', data: null }, { status: 400 })
    }

    const issued = await refreshExtensionSession(refreshToken)
    if (!issued) {
      return NextResponse.json({ code: 401, message: 'Session expired or revoked. Please sign in again.', data: null }, { status: 401 })
    }

    return NextResponse.json({ code: 0, message: 'ok', data: issued })
  }

  return NextResponse.json({ code: 400, message: 'Unsupported grant_type.', data: null }, { status: 400 })
}
