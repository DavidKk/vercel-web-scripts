import { api } from '@/initializer/controller'
import { jsonSuccess } from '@/initializer/response'
import { shouldUseSecureCookie } from '@/services/auth/requestOrigin'

import { login } from './login'

export const POST = api(async (req) => {
  const { username, password, token, rememberMe } = await req.json()
  const { cookie } = await login(username, password, token, rememberMe === true, shouldUseSecureCookie(req))

  const headers = new Headers()
  headers.append('Set-Cookie', cookie)

  return jsonSuccess(null, { headers })
})
