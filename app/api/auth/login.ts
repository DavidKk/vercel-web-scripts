'use server'

import { stringifySetCookie } from 'cookie'

import { verify2fa } from '@/services/2fa'
import { AUTH_TOKEN_NAME } from '@/services/auth/constants'
import { createSessionCookieForUser, touchUserLastLogin } from '@/services/auth/session'
import { getSessionMaxAge } from '@/services/auth/sessionDuration'
import { getTursoClient } from '@/services/turso/client'
import { isAdminBootstrapped, verifyUserPassword } from '@/services/turso/users'
import { generateToken } from '@/utils/jwt'

export async function login(username: string, password: string, token: string, rememberMe = false) {
  if (!username) {
    throw new Error('Username is required')
  }

  if (!password) {
    throw new Error('Password is required')
  }

  const db = getTursoClient()
  if (db) {
    const dbUser = await verifyUserPassword(username, password, db)
    if (dbUser) {
      await touchUserLastLogin(dbUser.id)
      const cookie = await createSessionCookieForUser(dbUser, rememberMe)
      return { cookie }
    }

    // Once admin bootstrap is completed, reject legacy env-password fallback for security.
    if (await isAdminBootstrapped(db)) {
      throw new Error('Invalid username or password')
    }
  }

  if (process.env.ACCESS_USERNAME !== username || process.env.ACCESS_PASSWORD !== password) {
    throw new Error('Invalid username or password')
  }

  const secret = process.env.ACCESS_2FA_SECRET
  if (secret && !(token && (await verify2fa({ token, secret })))) {
    // eslint-disable-next-line no-console
    console.warn('Invalid 2FA token')
    throw new Error('Invalid username or password')
  }

  const maxAge = getSessionMaxAge(rememberMe)
  const authToken = await generateToken({ authenticated: true, sub: username }, { expiresIn: maxAge })
  const cookie = stringifySetCookie({ name: AUTH_TOKEN_NAME, value: authToken, httpOnly: true, secure: process.env.NODE_ENV === 'production', maxAge, path: '/' })

  return { cookie }
}
