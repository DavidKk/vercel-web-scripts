import { stringifySetCookie } from 'cookie'
import { randomBytes } from 'crypto'
import { NextResponse } from 'next/server'

import { getCurrentSessionUser } from '@/services/auth/session'

export const dynamic = 'force-dynamic'

export const GITHUB_OAUTH_STATE_COOKIE = 'mm_gh_oauth_state'

/**
 * GET /api/auth/github/connect — start GitHub OAuth Web Flow for the logged-in user.
 * Uses server-level `GITHUB_CLIENT_ID` so individual users never paste PAT tokens manually.
 */
export async function GET(request: Request) {
  const session = await getCurrentSessionUser()
  const url = new URL(request.url)

  if (!session) {
    return NextResponse.redirect(new URL('/login?redirectUrl=%2Fadmin%2Fgit', url.origin))
  }

  const clientId = process.env.GITHUB_CLIENT_ID?.trim()
  if (!clientId) {
    return NextResponse.redirect(new URL('/admin/git?github_error=oauth_not_configured', url.origin))
  }

  const state = randomBytes(24).toString('base64url')
  const redirectUri = `${url.origin}/api/auth/github/callback`

  const authorizeUrl = new URL('https://github.com/login/oauth/authorize')
  authorizeUrl.searchParams.set('client_id', clientId)
  authorizeUrl.searchParams.set('redirect_uri', redirectUri)
  authorizeUrl.searchParams.set('scope', 'repo read:user read:org')
  authorizeUrl.searchParams.set('state', state)

  const stateCookie = stringifySetCookie({
    name: GITHUB_OAUTH_STATE_COOKIE,
    value: state,
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 600,
    path: '/',
  })

  const headers = new Headers()
  headers.append('Set-Cookie', stateCookie)
  return NextResponse.redirect(authorizeUrl, { headers })
}
