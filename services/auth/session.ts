/**
 * Server-side session helpers bridging JWT cookies and the Turso `users` table.
 */

import { stringifySetCookie } from 'cookie'
import { cookies } from 'next/headers'

import { getTursoClient } from '@/services/turso/client'
import { type DbUser, getUserById, getUserBySignetSub, getUserByUsername } from '@/services/turso/users'
import { generateToken, verifyToken } from '@/utils/jwt'

import { AUTH_TOKEN_NAME } from './constants'
import { getSessionMaxAge } from './sessionDuration'

export interface SessionInfo {
  user: DbUser
  payload: Record<string, unknown>
}

/**
 * Mint an HttpOnly session JWT cookie bound to a Turso `users` record.
 */
export async function createSessionCookieForUser(user: DbUser, rememberMe = false, secure: boolean = process.env.NODE_ENV === 'production'): Promise<string> {
  const maxAge = getSessionMaxAge(rememberMe)
  const payload: Record<string, unknown> = {
    authenticated: true,
    uid: user.id,
    sub: user.signetSub || user.username,
    username: user.username,
    preferred_username: user.username,
    role: user.role,
  }
  if (user.email) {
    payload.email = user.email
  }
  const authToken = await generateToken(payload, { expiresIn: maxAge })
  return stringifySetCookie({
    name: AUTH_TOKEN_NAME,
    value: authToken,
    httpOnly: true,
    secure,
    maxAge,
    path: '/',
  })
}

/**
 * Resolve the current authenticated user from the session cookie against Turso.
 * Returns null if unauthenticated, Turso is unconfigured, user does not exist, or user is disabled.
 */
export async function getCurrentSessionUser(): Promise<SessionInfo | null> {
  const cookieStore = await cookies()
  const token = cookieStore.get(AUTH_TOKEN_NAME)?.value
  if (!token) {
    return null
  }

  const verified = await verifyToken(token)
  if (!verified || typeof verified !== 'object') {
    return null
  }

  const payload = verified as Record<string, unknown>
  const db = getTursoClient()
  if (!db) {
    return null
  }

  let user: DbUser | null = null
  if (typeof payload.uid === 'string' && payload.uid.trim()) {
    user = await getUserById(payload.uid.trim(), db)
  }
  if (!user && typeof payload.sub === 'string' && payload.sub.trim()) {
    user = await getUserBySignetSub(payload.sub.trim(), db)
  }
  if (!user && typeof payload.username === 'string' && payload.username.trim()) {
    user = await getUserByUsername(payload.username.trim(), db)
  }

  if (!user || user.status !== 'active') {
    return null
  }

  return { user, payload }
}

/**
 * Require an active `admin` user session backed by Turso.
 */
export async function requireAdminUser(): Promise<DbUser | null> {
  const session = await getCurrentSessionUser()
  if (!session || session.user.role !== 'admin') {
    return null
  }
  return session.user
}

/**
 * Update a user's `last_login_at` timestamp (best-effort, non-blocking).
 */
export async function touchUserLastLogin(userId: string): Promise<void> {
  const db = getTursoClient()
  if (!db) {
    return
  }
  try {
    await db.execute({
      sql: 'UPDATE users SET last_login_at = ?, updated_at = ? WHERE id = ?',
      args: [Date.now(), Date.now(), userId],
    })
  } catch {
    // Non-fatal
  }
}
