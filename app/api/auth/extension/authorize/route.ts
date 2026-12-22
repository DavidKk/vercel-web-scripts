import { NextResponse } from 'next/server'

import { getCurrentSessionUser } from '@/services/auth/session'
import { createExtensionAuthCode, isValidExtensionRedirectUri, sanitizeExtensionScopes } from '@/services/turso/extensionSessions'

export const dynamic = 'force-dynamic'

/**
 * POST /api/auth/extension/authorize — mint a single-use PKCE authorization code
 * for the currently signed-in web user and return the extension callback URL.
 */
export async function POST(req: Request) {
  const session = await getCurrentSessionUser()
  if (!session) {
    return NextResponse.json({ code: 401, message: 'Authentication required.', data: null }, { status: 401 })
  }

  const body = (await req.json().catch(() => null)) as {
    redirectUri?: unknown
    state?: unknown
    codeChallenge?: unknown
    codeChallengeMethod?: unknown
    deviceName?: unknown
    deviceId?: unknown
    scopes?: unknown
  } | null

  const redirectUri = typeof body?.redirectUri === 'string' ? body.redirectUri.trim() : ''
  const state = typeof body?.state === 'string' ? body.state.trim() : ''
  const codeChallenge = typeof body?.codeChallenge === 'string' ? body.codeChallenge.trim() : ''
  const method = typeof body?.codeChallengeMethod === 'string' ? body.codeChallengeMethod.trim() : 'S256'

  if (!isValidExtensionRedirectUri(redirectUri)) {
    return NextResponse.json({ code: 400, message: 'Only chrome-extension:// redirect URIs are allowed.', data: null }, { status: 400 })
  }
  if (!state || state.length > 128) {
    return NextResponse.json({ code: 400, message: 'Valid state parameter is required.', data: null }, { status: 400 })
  }
  if (method !== 'S256' || codeChallenge.length < 43 || codeChallenge.length > 128) {
    return NextResponse.json({ code: 400, message: 'PKCE S256 code_challenge is required.', data: null }, { status: 400 })
  }

  try {
    const scopes = sanitizeExtensionScopes(body?.scopes)
    const { code, expiresAt } = await createExtensionAuthCode({
      userId: session.user.id,
      redirectUri,
      codeChallenge,
      deviceName: typeof body?.deviceName === 'string' ? body.deviceName : undefined,
      deviceId: typeof body?.deviceId === 'string' ? body.deviceId : null,
      scopes,
    })

    const callbackUrl = new URL(redirectUri)
    callbackUrl.searchParams.set('code', code)
    callbackUrl.searchParams.set('state', state)

    return NextResponse.json({
      code: 0,
      message: 'Authorized.',
      data: {
        redirectUrl: callbackUrl.toString(),
        expiresAt,
      },
    })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to create authorization code.'
    return NextResponse.json({ code: 400, message, data: null }, { status: 400 })
  }
}
