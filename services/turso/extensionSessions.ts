/**
 * Per-device OAuth PKCE auth codes and revocable extension sessions backed by Turso.
 *
 * - Authorization codes are single-use, SHA-256 hashed, and expire in 120 seconds.
 * - Refresh tokens (`mmr_*`) are SHA-256 hashed and rotated on every refresh.
 * - Access tokens are short-lived HS256 JWTs (`typ: 'ext_access'`, 15 min TTL) verified against
 *   `extension_sessions.revoked_at IS NULL` so revocation takes effect immediately.
 */

import type { Client } from '@libsql/client'
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'crypto'

import { generateToken, verifyToken } from '@/utils/jwt'

import { ALL_API_TOKEN_SCOPES, type ApiTokenScope } from './apiTokens'
import { requireTursoClient } from './client'
import { hashApiToken } from './crypto'
import { type DbUser, getUserById } from './users'

export const EXTENSION_AUTH_CODE_TTL_MS = 120_000
export const EXTENSION_ACCESS_TOKEN_TTL_SECONDS = 15 * 60
export const EXTENSION_REFRESH_TOKEN_TTL_MS = 30 * 86_400_000

export const DEFAULT_EXTENSION_SESSION_SCOPES: ApiTokenScope[] = ['settings:read', 'settings:write', 'scripts:read', 'skills:read']

export interface PublicExtensionSession {
  id: string
  userId: string
  deviceName: string
  deviceId: string | null
  scopes: ApiTokenScope[]
  refreshExpiresAt: number
  lastUsedAt: number | null
  revokedAt: number | null
  createdAt: number
}

export interface IssuedExtensionTokenPair {
  sessionId: string
  accessToken: string
  refreshToken: string
  expiresAt: number
  scopes: ApiTokenScope[]
  user: {
    id: string
    username: string
    role: DbUser['role']
  }
}

export interface VerifiedExtensionAccessToken {
  sessionId: string
  userId: string
  role: DbUser['role']
  scopes: ApiTokenScope[]
}

let tablesEnsuredFor: Client | null = null

function getDb(db?: Client): Client {
  return db ?? requireTursoClient()
}

export async function ensureExtensionAuthTables(db?: Client): Promise<void> {
  const client = getDb(db)
  if (tablesEnsuredFor === client) return
  await client.batch(
    [
      {
        sql: `CREATE TABLE IF NOT EXISTS extension_auth_codes (
          code_hash TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          redirect_uri TEXT NOT NULL,
          code_challenge TEXT NOT NULL,
          code_challenge_method TEXT NOT NULL DEFAULT 'S256' CHECK (code_challenge_method = 'S256'),
          device_name TEXT NOT NULL DEFAULT 'Chrome Extension',
          device_id TEXT,
          scopes_json TEXT NOT NULL DEFAULT '["settings:read","settings:write","scripts:read","skills:read"]',
          expires_at INTEGER NOT NULL,
          consumed_at INTEGER,
          created_at INTEGER NOT NULL,
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        )`,
        args: [],
      },
      {
        sql: `CREATE TABLE IF NOT EXISTS extension_sessions (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          device_name TEXT NOT NULL DEFAULT 'Chrome Extension',
          device_id TEXT,
          refresh_token_hash TEXT NOT NULL UNIQUE,
          scopes_json TEXT NOT NULL DEFAULT '["settings:read","settings:write","scripts:read","skills:read"]',
          refresh_expires_at INTEGER NOT NULL,
          last_used_at INTEGER,
          revoked_at INTEGER,
          created_at INTEGER NOT NULL,
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        )`,
        args: [],
      },
      {
        sql: 'CREATE INDEX IF NOT EXISTS idx_extension_sessions_user ON extension_sessions(user_id, revoked_at)',
        args: [],
      },
    ],
    'write'
  )
  tablesEnsuredFor = client
}

export function resetExtensionAuthTablesCacheForTests(): void {
  tablesEnsuredFor = null
}

/**
 * Only allow `chrome-extension://<id>/...` redirect URIs to prevent open redirects.
 */
export function isValidExtensionRedirectUri(raw: string): boolean {
  const trimmed = raw.trim()
  if (!trimmed || trimmed.length > 512) return false
  try {
    const parsed = new URL(trimmed)
    return parsed.protocol === 'chrome-extension:' && /^[a-p]{32}$/.test(parsed.hostname)
  } catch {
    return false
  }
}

export function computePkceS256Challenge(codeVerifier: string): string {
  return createHash('sha256').update(codeVerifier, 'ascii').digest('base64url')
}

function timingSafeEqualStr(a: string, b: string): boolean {
  const ba = Buffer.from(a, 'utf8')
  const bb = Buffer.from(b, 'utf8')
  if (ba.length !== bb.length) return false
  return timingSafeEqual(ba, bb)
}

function parseScopes(raw: unknown): ApiTokenScope[] {
  if (typeof raw !== 'string') return []
  try {
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter((s): s is ApiTokenScope => ALL_API_TOKEN_SCOPES.includes(s as ApiTokenScope))
  } catch {
    return []
  }
}

function mapSessionRow(row: Record<string, unknown>): PublicExtensionSession {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    deviceName: String(row.device_name || 'Chrome Extension'),
    deviceId: row.device_id == null ? null : String(row.device_id),
    scopes: parseScopes(row.scopes_json),
    refreshExpiresAt: Number(row.refresh_expires_at),
    lastUsedAt: row.last_used_at == null ? null : Number(row.last_used_at),
    revokedAt: row.revoked_at == null ? null : Number(row.revoked_at),
    createdAt: Number(row.created_at),
  }
}

async function mintAccessJwt(sessionId: string, user: DbUser, scopes: ApiTokenScope[]): Promise<{ accessToken: string; expiresAt: number }> {
  const nowSec = Math.floor(Date.now() / 1000)
  const accessToken = await generateToken(
    {
      typ: 'ext_access',
      sid: sessionId,
      uid: user.id,
      sub: user.id,
      username: user.username,
      role: user.role,
      scopes,
    },
    { expiresIn: EXTENSION_ACCESS_TOKEN_TTL_SECONDS }
  )
  return {
    accessToken,
    expiresAt: (nowSec + EXTENSION_ACCESS_TOKEN_TTL_SECONDS) * 1000,
  }
}

export function sanitizeExtensionScopes(input: unknown): ApiTokenScope[] {
  if (!Array.isArray(input) || input.length === 0) {
    return [...DEFAULT_EXTENSION_SESSION_SCOPES]
  }
  const filtered = input.filter((s): s is ApiTokenScope => typeof s === 'string' && ALL_API_TOKEN_SCOPES.includes(s as ApiTokenScope))
  return filtered.length > 0 ? [...new Set(filtered)] : [...DEFAULT_EXTENSION_SESSION_SCOPES]
}

export async function createExtensionAuthCode(
  input: {
    userId: string
    redirectUri: string
    codeChallenge: string
    deviceName?: string
    deviceId?: string | null
    scopes?: ApiTokenScope[]
  },
  db?: Client
): Promise<{ code: string; expiresAt: number }> {
  if (!isValidExtensionRedirectUri(input.redirectUri)) {
    throw new Error('Invalid extension redirect_uri.')
  }
  const challenge = input.codeChallenge.trim()
  if (challenge.length < 43 || challenge.length > 128) {
    throw new Error('Invalid PKCE code_challenge.')
  }

  const client = getDb(db)
  await ensureExtensionAuthTables(client)

  const code = `mmc_${randomBytes(32).toString('base64url')}`
  const codeHash = hashApiToken(code)
  const now = Date.now()
  const expiresAt = now + EXTENSION_AUTH_CODE_TTL_MS
  const scopes = sanitizeExtensionScopes(input.scopes)
  const deviceName = (input.deviceName || 'Chrome Extension').trim().slice(0, 80) || 'Chrome Extension'
  const deviceId = input.deviceId ? input.deviceId.trim().slice(0, 80) : null

  await client.execute({
    sql: `INSERT INTO extension_auth_codes (code_hash, user_id, redirect_uri, code_challenge, code_challenge_method, device_name, device_id, scopes_json, expires_at, created_at)
          VALUES (?, ?, ?, ?, 'S256', ?, ?, ?, ?, ?)`,
    args: [codeHash, input.userId, input.redirectUri.trim(), challenge, deviceName, deviceId, JSON.stringify(scopes), expiresAt, now],
  })

  // Best-effort cleanup of stale codes.
  void client.execute({ sql: 'DELETE FROM extension_auth_codes WHERE expires_at < ?', args: [now - 60_000] }).catch(() => undefined)

  return { code, expiresAt }
}

export async function exchangeExtensionAuthCode(
  input: {
    code: string
    codeVerifier: string
    redirectUri: string
  },
  db?: Client
): Promise<IssuedExtensionTokenPair | null> {
  const client = getDb(db)
  await ensureExtensionAuthTables(client)

  const rawCode = input.code.trim()
  const verifier = input.codeVerifier.trim()
  if (!rawCode.startsWith('mmc_') || verifier.length < 43 || verifier.length > 128) {
    return null
  }

  const codeHash = hashApiToken(rawCode)
  const now = Date.now()
  const res = await client.execute({
    sql: `SELECT code_hash, user_id, redirect_uri, code_challenge, device_name, device_id, scopes_json, expires_at, consumed_at
          FROM extension_auth_codes WHERE code_hash = ? LIMIT 1`,
    args: [codeHash],
  })
  const row = res.rows[0] as Record<string, unknown> | undefined
  if (!row) return null
  if (row.consumed_at != null) return null
  if (Number(row.expires_at) < now) return null
  if (String(row.redirect_uri) !== input.redirectUri.trim()) return null

  const expectedChallenge = String(row.code_challenge)
  const actualChallenge = computePkceS256Challenge(verifier)
  if (!timingSafeEqualStr(expectedChallenge, actualChallenge)) return null

  // Atomically consume the code so parallel replay cannot succeed.
  const consume = await client.execute({
    sql: 'UPDATE extension_auth_codes SET consumed_at = ? WHERE code_hash = ? AND consumed_at IS NULL',
    args: [now, codeHash],
  })
  if (consume.rowsAffected !== 1) return null

  const userId = String(row.user_id)
  const user = await getUserById(userId, client)
  if (!user || user.status !== 'active') return null

  const scopes = parseScopes(row.scopes_json)
  const sessionId = randomUUID()
  const refreshToken = `mmr_${randomBytes(32).toString('base64url')}`
  const refreshTokenHash = hashApiToken(refreshToken)
  const refreshExpiresAt = now + EXTENSION_REFRESH_TOKEN_TTL_MS

  await client.batch(
    [
      {
        sql: `INSERT INTO extension_sessions (id, user_id, device_name, device_id, refresh_token_hash, scopes_json, refresh_expires_at, last_used_at, created_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        args: [
          sessionId,
          user.id,
          String(row.device_name || 'Chrome Extension'),
          row.device_id == null ? null : String(row.device_id),
          refreshTokenHash,
          JSON.stringify(scopes),
          refreshExpiresAt,
          now,
          now,
        ],
      },
      {
        sql: `INSERT INTO audit_logs (id, user_id, actor_kind, action, target_type, target_id, meta_json, created_at)
              VALUES (?, ?, 'user', 'extension.login', 'extension_session', ?, ?, ?)`,
        args: [randomUUID(), user.id, sessionId, JSON.stringify({ deviceName: row.device_name, scopes }), now],
      },
    ],
    'write'
  )

  const { accessToken, expiresAt } = await mintAccessJwt(sessionId, user, scopes)
  return {
    sessionId,
    accessToken,
    refreshToken,
    expiresAt,
    scopes,
    user: { id: user.id, username: user.username, role: user.role },
  }
}

export async function refreshExtensionSession(refreshToken: string, db?: Client): Promise<IssuedExtensionTokenPair | null> {
  const client = getDb(db)
  await ensureExtensionAuthTables(client)

  const raw = refreshToken.trim()
  if (!raw.startsWith('mmr_')) return null

  const oldHash = hashApiToken(raw)
  const now = Date.now()
  const res = await client.execute({
    sql: `SELECT id, user_id, scopes_json, refresh_expires_at, revoked_at
          FROM extension_sessions WHERE refresh_token_hash = ? LIMIT 1`,
    args: [oldHash],
  })
  const row = res.rows[0] as Record<string, unknown> | undefined
  if (!row) return null
  if (row.revoked_at != null) return null
  if (Number(row.refresh_expires_at) < now) return null

  const sessionId = String(row.id)
  const userId = String(row.user_id)
  const user = await getUserById(userId, client)
  if (!user || user.status !== 'active') return null

  const scopes = parseScopes(row.scopes_json)
  const nextRefreshToken = `mmr_${randomBytes(32).toString('base64url')}`
  const nextHash = hashApiToken(nextRefreshToken)
  const nextExpiresAt = now + EXTENSION_REFRESH_TOKEN_TTL_MS

  // Rotate refresh token atomically so replay fails.
  const rotated = await client.execute({
    sql: `UPDATE extension_sessions
          SET refresh_token_hash = ?, refresh_expires_at = ?, last_used_at = ?
          WHERE id = ? AND refresh_token_hash = ? AND revoked_at IS NULL`,
    args: [nextHash, nextExpiresAt, now, sessionId, oldHash],
  })
  if (rotated.rowsAffected !== 1) return null

  const { accessToken, expiresAt } = await mintAccessJwt(sessionId, user, scopes)
  return {
    sessionId,
    accessToken,
    refreshToken: nextRefreshToken,
    expiresAt,
    scopes,
    user: { id: user.id, username: user.username, role: user.role },
  }
}

export async function verifyExtensionAccessToken(rawJwt: string, requiredScope?: ApiTokenScope, db?: Client): Promise<VerifiedExtensionAccessToken | null> {
  const payload = await verifyToken(rawJwt)
  if (!payload || payload.typ !== 'ext_access') return null

  const sessionId = typeof payload.sid === 'string' ? payload.sid.trim() : ''
  const userId = typeof payload.uid === 'string' ? payload.uid.trim() : ''
  if (!sessionId || !userId) return null

  const client = getDb(db)
  await ensureExtensionAuthTables(client)

  const res = await client.execute({
    sql: `SELECT s.id, s.user_id, s.scopes_json, s.revoked_at, s.refresh_expires_at, u.role, u.status
          FROM extension_sessions s
          JOIN users u ON u.id = s.user_id
          WHERE s.id = ? AND s.user_id = ? LIMIT 1`,
    args: [sessionId, userId],
  })
  const row = res.rows[0] as Record<string, unknown> | undefined
  if (!row) return null
  if (row.revoked_at != null) return null
  if (Number(row.refresh_expires_at) < Date.now()) return null
  if (String(row.status) !== 'active') return null

  const scopes = parseScopes(row.scopes_json)
  if (requiredScope && !scopes.includes(requiredScope)) return null

  void client.execute({ sql: 'UPDATE extension_sessions SET last_used_at = ? WHERE id = ?', args: [Date.now(), sessionId] }).catch(() => undefined)

  return {
    sessionId,
    userId,
    role: String(row.role) === 'admin' ? 'admin' : 'user',
    scopes,
  }
}

export async function revokeExtensionSessionById(sessionId: string, userId: string, db?: Client): Promise<boolean> {
  const client = getDb(db)
  await ensureExtensionAuthTables(client)
  const now = Date.now()
  const res = await client.execute({
    sql: 'UPDATE extension_sessions SET revoked_at = ? WHERE id = ? AND user_id = ? AND revoked_at IS NULL',
    args: [now, sessionId, userId],
  })
  return res.rowsAffected > 0
}

export async function revokeExtensionSessionByRefreshToken(refreshToken: string, db?: Client): Promise<boolean> {
  const client = getDb(db)
  await ensureExtensionAuthTables(client)
  const raw = refreshToken.trim()
  if (!raw.startsWith('mmr_')) return false
  const hash = hashApiToken(raw)
  const res = await client.execute({
    sql: 'UPDATE extension_sessions SET revoked_at = ? WHERE refresh_token_hash = ? AND revoked_at IS NULL',
    args: [Date.now(), hash],
  })
  return res.rowsAffected > 0
}

export async function listExtensionSessionsForUser(userId: string, db?: Client): Promise<PublicExtensionSession[]> {
  const client = getDb(db)
  await ensureExtensionAuthTables(client)
  const res = await client.execute({
    sql: `SELECT id, user_id, device_name, device_id, scopes_json, refresh_expires_at, last_used_at, revoked_at, created_at
          FROM extension_sessions WHERE user_id = ? ORDER BY created_at DESC LIMIT 50`,
    args: [userId],
  })
  return res.rows.map((row) => mapSessionRow(row as Record<string, unknown>))
}
