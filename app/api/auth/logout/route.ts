import { stringifySetCookie } from 'cookie'

import { api } from '@/initializer/controller'
import { jsonSuccess } from '@/initializer/response'
import { AUTH_TOKEN_NAME } from '@/services/auth/constants'
import { shouldUseSecureCookie } from '@/services/auth/requestOrigin'

/**
 * Logout API endpoint
 * Clears the authentication cookie
 */
export const POST = api(async (req) => {
  const cookie = stringifySetCookie({ name: AUTH_TOKEN_NAME, value: '', httpOnly: true, secure: shouldUseSecureCookie(req), maxAge: 0, path: '/' })

  const headers = new Headers()
  headers.append('Set-Cookie', cookie)

  return jsonSuccess(null, { headers })
})
