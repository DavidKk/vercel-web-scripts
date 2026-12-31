'use server'

import { randomInt } from 'node:crypto'

import { stringifySetCookie } from 'cookie'

import { verify2fa } from '@/services/2fa'
import { AUTH_TOKEN_NAME } from '@/services/auth/constants'
import { createSessionCookieForUser, touchUserLastLogin } from '@/services/auth/session'
import { getSessionMaxAge } from '@/services/auth/sessionDuration'
import { getTursoClient } from '@/services/turso/client'
import { isAdminBootstrapped, verifyUserPassword } from '@/services/turso/users'
import { generateToken } from '@/utils/jwt'

const LOGIN_DELAY_MIN_MS = 1500
const LOGIN_DELAY_MAX_MS = 3500

async function waitRemainingLoginDelay(startedAt: number, targetDelayMs: number): Promise<void> {
  const remaining = targetDelayMs - (Date.now() - startedAt)
  if (remaining > 0) {
    await new Promise<void>((resolve) => {
      setTimeout(resolve, remaining)
    })
  }
}

export async function login(username: string, password: string, token: string, rememberMe = false, secure: boolean = process.env.NODE_ENV === 'production') {
  if (!username) {
    throw new Error('Username is required')
  }

  if (!password) {
    throw new Error('Password is required')
  }

  // Enforce a uniform random server-side delay (1.5s–3.5s) on both success and failure
  // to slow brute-force / credential-stuffing attacks and prevent timing side-channels.
  const startedAt = Date.now()
  const targetDelayMs = randomInt(LOGIN_DELAY_MIN_MS, LOGIN_DELAY_MAX_MS + 1)

  const db = getTursoClient()
  if (db) {
    const dbUser = await verifyUserPassword(username, password, db)
    if (dbUser) {
      await touchUserLastLogin(dbUser.id)
      const cookie = await createSessionCookieForUser(dbUser, rememberMe, secure)
      await waitRemainingLoginDelay(startedAt, targetDelayMs)
      return { cookie }
    }

    // Once admin bootstrap is completed, reject legacy env-password fallback for security.
    if (await isAdminBootstrapped(db)) {
      await waitRemainingLoginDelay(startedAt, targetDelayMs)
      throw new Error('Invalid username or password')
    }
  }

  if (process.env.ACCESS_USERNAME !== username || process.env.ACCESS_PASSWORD !== password) {
    await waitRemainingLoginDelay(startedAt, targetDelayMs)
    throw new Error('Invalid username or password')
  }

  const secret = process.env.ACCESS_2FA_SECRET
  if (secret && !(token && (await verify2fa({ token, secret })))) {
    // eslint-disable-next-line no-console
    console.warn('Invalid 2FA token')
    await waitRemainingLoginDelay(startedAt, targetDelayMs)
    throw new Error('Invalid username or password')
  }

  const maxAge = getSessionMaxAge(rememberMe)
  const authToken = await generateToken({ authenticated: true, sub: username }, { expiresIn: maxAge })
  const cookie = stringifySetCookie({ name: AUTH_TOKEN_NAME, value: authToken, httpOnly: true, secure, maxAge, path: '/' })

  await waitRemainingLoginDelay(startedAt, targetDelayMs)
  return { cookie }
}
