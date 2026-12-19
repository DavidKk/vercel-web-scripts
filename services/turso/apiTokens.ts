/**
 * Scoped API token service backed by Turso `api_tokens`.
 * Raw tokens are returned ONLY once upon creation; only SHA-256 hashes are stored in the DB.
 */

import type { Client } from '@libsql/client'
import { randomBytes, randomUUID } from 'crypto'

import { requireTursoClient } from './client'
import { hashApiToken } from './crypto'

export type ApiTokenScope = 'scripts:read' | 'scripts:write' | 'skills:read' | 'skills:write' | 'settings:read' | 'settings:write'

export const ALL_API_TOKEN_SCOPES: ApiTokenScope[] = ['scripts:read', 'scripts:write', 'skills:read', 'skills:write', 'settings:read', 'settings:write']

export interface PublicApiToken {
  id: string
  userId: string
  name: string
  tokenPrefix: string
  scopes: ApiTokenScope[]
  lastUsedAt: number | null
  expiresAt: number | null
  revokedAt: number | null
  createdAt: number
}

export interface VerifiedApiToken {
  id: string
  userId: string
  scopes: ApiTokenScope[]
}

function getDb(db?: Client): Client {
  return db ?? requireTursoClient()
}

function parseScopes(raw: unknown): ApiTokenScope[] {
  if (typeof raw !== 'string') return []
  try {
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter((item): item is ApiTokenScope => ALL_API_TOKEN_SCOPES.includes(item as ApiTokenScope))
  } catch {
    return []
  }
}

function mapPublicRow(row: Record<string, unknown>): PublicApiToken {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    name: String(row.name),
    tokenPrefix: String(row.token_prefix),
    scopes: parseScopes(row.scopes_json),
    lastUsedAt: row.last_used_at == null ? null : Number(row.last_used_at),
    expiresAt: row.expires_at == null ? null : Number(row.expires_at),
    revokedAt: row.revoked_at == null ? null : Number(row.revoked_at),
    createdAt: Number(row.created_at),
  }
}

export async function createApiToken(
  userId: string,
  input: { name: string; scopes: ApiTokenScope[]; expiresInDays?: number },
  db?: Client
): Promise<{ token: string; record: PublicApiToken }> {
  const client = getDb(db)
  const name = input.name.trim()
  if (!name) {
    throw new Error('Token name is required.')
  }

  const scopes = input.scopes.filter((s) => ALL_API_TOKEN_SCOPES.includes(s))
  if (scopes.length === 0) {
    throw new Error('Select at least one scope.')
  }

  const rawToken = `mm_${randomBytes(24).toString('base64url')}`
  const tokenPrefix = rawToken.slice(0, 10)
  const tokenHash = hashApiToken(rawToken)
  const now = Date.now()
  const expiresAt = input.expiresInDays && input.expiresInDays > 0 ? now + input.expiresInDays * 86_400_000 : null
  const id = randomUUID()

  await client.batch(
    [
      {
        sql: `INSERT INTO api_tokens (id, user_id, name, token_prefix, token_hash, scopes_json, expires_at, created_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        args: [id, userId, name, tokenPrefix, tokenHash, JSON.stringify(scopes), expiresAt, now],
      },
      {
        sql: `INSERT INTO audit_logs (id, user_id, actor_kind, action, target_type, target_id, meta_json, created_at)
              VALUES (?, ?, 'user', 'token.create', 'api_token', ?, ?, ?)`,
        args: [randomUUID(), userId, id, JSON.stringify({ name, tokenPrefix, scopes }), now],
      },
    ],
    'write'
  )

  const res = await client.execute({
    sql: 'SELECT id, user_id, name, token_prefix, scopes_json, last_used_at, expires_at, revoked_at, created_at FROM api_tokens WHERE id = ? LIMIT 1',
    args: [id],
  })
  return {
    token: rawToken,
    record: mapPublicRow(res.rows[0] as Record<string, unknown>),
  }
}

export async function listApiTokensForUser(userId: string, db?: Client): Promise<PublicApiToken[]> {
  const client = getDb(db)
  const res = await client.execute({
    sql: `SELECT id, user_id, name, token_prefix, scopes_json, last_used_at, expires_at, revoked_at, created_at
          FROM api_tokens WHERE user_id = ? ORDER BY created_at DESC`,
    args: [userId],
  })
  return res.rows.map((row) => mapPublicRow(row as Record<string, unknown>))
}

export async function getPublicApiTokenById(userId: string, tokenId: string, db?: Client): Promise<PublicApiToken | null> {
  const client = getDb(db)
  const res = await client.execute({
    sql: `SELECT id, user_id, name, token_prefix, scopes_json, last_used_at, expires_at, revoked_at, created_at
          FROM api_tokens WHERE id = ? AND user_id = ? LIMIT 1`,
    args: [tokenId, userId],
  })
  return res.rows.length > 0 ? mapPublicRow(res.rows[0] as Record<string, unknown>) : null
}

export async function updateApiToken(userId: string, tokenId: string, patch: { name?: string; scopes?: ApiTokenScope[] }, db?: Client): Promise<PublicApiToken> {
  const client = getDb(db)
  const existing = await getPublicApiTokenById(userId, tokenId, client)
  if (!existing) {
    throw new Error('Token not found.')
  }
  if (existing.revokedAt != null) {
    throw new Error('Revoked tokens cannot be edited.')
  }

  const nextName = patch.name !== undefined ? patch.name.trim() : existing.name
  if (!nextName) {
    throw new Error('Token name is required.')
  }

  const nextScopes = patch.scopes !== undefined ? patch.scopes.filter((s) => ALL_API_TOKEN_SCOPES.includes(s)) : existing.scopes
  if (nextScopes.length === 0) {
    throw new Error('Select at least one scope.')
  }

  const now = Date.now()
  await client.batch(
    [
      {
        sql: 'UPDATE api_tokens SET name = ?, scopes_json = ? WHERE id = ? AND user_id = ?',
        args: [nextName, JSON.stringify(nextScopes), tokenId, userId],
      },
      {
        sql: `INSERT INTO audit_logs (id, user_id, actor_kind, action, target_type, target_id, meta_json, created_at)
              VALUES (?, ?, 'user', 'token.update', 'api_token', ?, ?, ?)`,
        args: [randomUUID(), userId, tokenId, JSON.stringify({ name: nextName, scopes: nextScopes }), now],
      },
    ],
    'write'
  )

  const updated = await getPublicApiTokenById(userId, tokenId, client)
  if (!updated) {
    throw new Error('Failed to load updated token.')
  }
  return updated
}

export async function revokeApiToken(userId: string, tokenId: string, db?: Client): Promise<boolean> {
  const client = getDb(db)
  const now = Date.now()
  const res = await client.execute({
    sql: 'UPDATE api_tokens SET revoked_at = ? WHERE id = ? AND user_id = ? AND revoked_at IS NULL',
    args: [now, tokenId, userId],
  })
  if (res.rowsAffected > 0) {
    await client.execute({
      sql: `INSERT INTO audit_logs (id, user_id, actor_kind, action, target_type, target_id, meta_json, created_at)
            VALUES (?, ?, 'user', 'token.revoke', 'api_token', ?, '{}', ?)`,
      args: [randomUUID(), userId, tokenId, now],
    })
    return true
  }
  return false
}

export async function verifyApiToken(rawToken: string, requiredScope?: ApiTokenScope, db?: Client): Promise<VerifiedApiToken | null> {
  const trimmed = rawToken.trim()
  if (!trimmed.startsWith('mm_')) {
    return null
  }
  const client = getDb(db)
  const tokenHash = hashApiToken(trimmed)
  const res = await client.execute({
    sql: `SELECT t.id, t.user_id, t.scopes_json, t.expires_at, t.revoked_at, u.status
          FROM api_tokens t
          INNER JOIN users u ON u.id = t.user_id
          WHERE t.token_hash = ? LIMIT 1`,
    args: [tokenHash],
  })
  if (res.rows.length === 0) return null
  const row = res.rows[0] as Record<string, unknown>
  if (row.revoked_at != null) return null
  if (row.status !== 'active') return null
  if (row.expires_at != null && Number(row.expires_at) < Date.now()) return null

  const scopes = parseScopes(row.scopes_json)
  if (requiredScope && !scopes.includes(requiredScope)) {
    return null
  }

  // Best-effort last_used_at update
  client.execute({ sql: 'UPDATE api_tokens SET last_used_at = ? WHERE id = ?', args: [Date.now(), String(row.id)] }).catch(() => {})

  return {
    id: String(row.id),
    userId: String(row.user_id),
    scopes,
  }
}
