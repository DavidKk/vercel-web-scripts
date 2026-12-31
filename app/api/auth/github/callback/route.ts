import { stringifySetCookie } from 'cookie'
import { timingSafeEqual } from 'crypto'
import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'

import { resolveRequestOrigin, shouldUseSecureCookie } from '@/services/auth/requestOrigin'
import { getCurrentSessionUser } from '@/services/auth/session'
import { getTursoClient } from '@/services/turso/client'
import { saveGitConnection } from '@/services/turso/gitConnections'
import { getWorkspaceType } from '@/services/turso/workspace'

import { GITHUB_OAUTH_STATE_COOKIE } from '../connect/route'

export const dynamic = 'force-dynamic'

function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a, 'utf8')
  const bb = Buffer.from(b, 'utf8')
  if (ba.length !== bb.length) return false
  return timingSafeEqual(ba, bb)
}

function clearStateCookie(headers: Headers, secure: boolean): void {
  headers.append(
    'Set-Cookie',
    stringifySetCookie({
      name: GITHUB_OAUTH_STATE_COOKIE,
      value: '',
      httpOnly: true,
      sameSite: 'lax',
      secure,
      maxAge: 0,
      path: '/',
    })
  )
}

/**
 * GET /api/auth/github/callback — exchange GitHub OAuth code for an access token and store it encrypted in Turso.
 */
export async function GET(request: Request) {
  const url = new URL(request.url)
  const origin = resolveRequestOrigin(request)
  const headers = new Headers()
  clearStateCookie(headers, shouldUseSecureCookie(request))

  const db = getTursoClient()
  const workspaceType = db ? await getWorkspaceType(db).catch(() => 'personal' as const) : 'personal'
  const gitPagePath = workspaceType === 'team' ? '/admin/git' : '/settings/git'

  const session = await getCurrentSessionUser()
  if (!session) {
    return NextResponse.redirect(new URL(`/login?redirectUrl=${encodeURIComponent(gitPagePath)}`, origin), { headers })
  }

  const code = url.searchParams.get('code')?.trim() || ''
  const state = url.searchParams.get('state')?.trim() || ''
  const oauthError = url.searchParams.get('error')?.trim()

  if (oauthError) {
    return NextResponse.redirect(new URL(`${gitPagePath}?github_error=${encodeURIComponent(oauthError)}`, origin), { headers })
  }

  const cookieStore = await cookies()
  const expectedState = cookieStore.get(GITHUB_OAUTH_STATE_COOKIE)?.value || ''
  if (!code || !state || !expectedState || !safeEqual(state, expectedState)) {
    return NextResponse.redirect(new URL(`${gitPagePath}?github_error=invalid_state`, origin), { headers })
  }

  const clientId = process.env.GITHUB_CLIENT_ID?.trim()
  const clientSecret = process.env.GITHUB_CLIENT_SECRET?.trim()
  if (!clientId || !clientSecret) {
    return NextResponse.redirect(new URL(`${gitPagePath}?github_error=oauth_not_configured`, origin), { headers })
  }

  const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      client_id: clientId,
      client_secret: clientSecret,
      code,
      redirect_uri: `${origin}/api/auth/github/callback`,
    }),
  })

  if (!tokenRes.ok) {
    return NextResponse.redirect(new URL(`${gitPagePath}?github_error=token_exchange_failed`, origin), { headers })
  }

  const tokenData = (await tokenRes.json().catch(() => null)) as {
    access_token?: string
    refresh_token?: string
    expires_in?: number
    error?: string
  } | null

  if (!tokenData?.access_token) {
    const errCode = tokenData?.error || 'missing_access_token'
    return NextResponse.redirect(new URL(`${gitPagePath}?github_error=${encodeURIComponent(errCode)}`, origin), { headers })
  }

  await saveGitConnection({
    userId: session.user.id,
    authMode: 'oauth',
    accessToken: tokenData.access_token,
    refreshToken: tokenData.refresh_token ?? null,
    tokenExpiresAt: typeof tokenData.expires_in === 'number' ? Date.now() + tokenData.expires_in * 1000 : null,
  })

  return NextResponse.redirect(new URL(`${gitPagePath}?github=connected`, origin), { headers })
}
