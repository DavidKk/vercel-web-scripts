/**
 * Encrypted GitHub repository connection storage backed by Turso `git_connections`.
 * Tokens are encrypted with AES-256-GCM via `SETTINGS_ENCRYPTION_KEY` and never returned in plaintext to clients.
 */

import type { Client } from '@libsql/client'
import { randomUUID } from 'crypto'

import { requireTursoClient } from './client'
import { decryptSecret, encryptSecret } from './crypto'

export type GitAuthMode = 'oauth' | 'app' | 'pat'

export interface PublicGitConnection {
  id: string
  userId: string
  provider: 'github'
  authMode: GitAuthMode
  repoOwner: string | null
  repoName: string | null
  defaultBranch: string
  installationId: string | null
  hasAccessToken: boolean
  tokenExpiresAt: number | null
  updatedAt: number
}

export interface ResolvedGitConnection extends PublicGitConnection {
  accessToken: string | null
  refreshToken: string | null
}

export interface SaveGitConnectionInput {
  userId: string
  authMode: GitAuthMode
  repoOwner?: string | null
  repoName?: string | null
  defaultBranch?: string
  installationId?: string | null
  /** Plaintext token to encrypt (omit to preserve the existing stored token). */
  accessToken?: string
  refreshToken?: string | null
  tokenExpiresAt?: number | null
}

function getDb(db?: Client): Client {
  return db ?? requireTursoClient()
}

function mapPublicRow(row: Record<string, unknown>): PublicGitConnection {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    provider: 'github',
    authMode: row.auth_mode === 'oauth' || row.auth_mode === 'app' ? row.auth_mode : 'pat',
    repoOwner: row.repo_owner == null ? null : String(row.repo_owner),
    repoName: row.repo_name == null ? null : String(row.repo_name),
    defaultBranch: String(row.default_branch ?? 'main'),
    installationId: row.installation_id == null ? null : String(row.installation_id),
    hasAccessToken: Boolean(row.access_token_enc),
    tokenExpiresAt: row.token_expires_at == null ? null : Number(row.token_expires_at),
    updatedAt: Number(row.updated_at),
  }
}

export async function getPublicGitConnection(userId: string, db?: Client): Promise<PublicGitConnection | null> {
  const client = getDb(db)
  const res = await client.execute({
    sql: `SELECT id, user_id, provider, auth_mode, repo_owner, repo_name, default_branch,
                 installation_id, access_token_enc, token_expires_at, updated_at
          FROM git_connections WHERE user_id = ? AND provider = 'github' LIMIT 1`,
    args: [userId],
  })
  return res.rows.length > 0 ? mapPublicRow(res.rows[0] as Record<string, unknown>) : null
}

const TOKEN_REFRESH_SKEW_MS = 60_000
const inFlightRefreshByUser = new Map<string, Promise<ResolvedGitConnection>>()

async function refreshGitHubOAuthToken(conn: ResolvedGitConnection, db: Client): Promise<ResolvedGitConnection> {
  const clientId = process.env.GITHUB_CLIENT_ID?.trim()
  const clientSecret = process.env.GITHUB_CLIENT_SECRET?.trim()
  if (!clientId || !clientSecret || !conn.refreshToken) {
    throw new Error('GitHub authorization expired. Please reconnect GitHub in Settings → Git Repository.')
  }

  const res = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: 'refresh_token',
      refresh_token: conn.refreshToken,
    }),
    cache: 'no-store',
  })

  if (!res.ok) {
    throw new Error(`GitHub token refresh failed (HTTP ${res.status}). Please reconnect GitHub in Settings → Git Repository.`)
  }

  const data = (await res.json().catch(() => null)) as {
    access_token?: string
    refresh_token?: string
    expires_in?: number
    error?: string
    error_description?: string
  } | null

  if (!data?.access_token) {
    const detail = data?.error_description || data?.error || 'missing_access_token'
    throw new Error(`GitHub token refresh failed (${detail}). Please reconnect GitHub in Settings → Git Repository.`)
  }

  const nextExpiresAt = typeof data.expires_in === 'number' ? Date.now() + data.expires_in * 1000 : null
  const nextRefreshToken = data.refresh_token?.trim() || conn.refreshToken
  const saved = await saveGitConnection(
    {
      userId: conn.userId,
      authMode: conn.authMode,
      installationId: conn.installationId,
      accessToken: data.access_token,
      refreshToken: nextRefreshToken,
      tokenExpiresAt: nextExpiresAt,
    },
    db
  )
  return {
    ...saved,
    accessToken: data.access_token,
    refreshToken: nextRefreshToken,
  }
}

export async function getResolvedGitConnection(userId: string, db?: Client, options?: { forceRefresh?: boolean }): Promise<ResolvedGitConnection | null> {
  const client = getDb(db)
  const res = await client.execute({
    sql: `SELECT * FROM git_connections WHERE user_id = ? AND provider = 'github' LIMIT 1`,
    args: [userId],
  })
  if (res.rows.length === 0) return null
  const row = res.rows[0] as Record<string, unknown>
  const conn: ResolvedGitConnection = {
    ...mapPublicRow(row),
    accessToken: typeof row.access_token_enc === 'string' && row.access_token_enc ? decryptSecret(row.access_token_enc) : null,
    refreshToken: typeof row.refresh_token_enc === 'string' && row.refresh_token_enc ? decryptSecret(row.refresh_token_enc) : null,
  }

  const needsRefresh =
    conn.authMode === 'oauth' &&
    Boolean(conn.refreshToken) &&
    (Boolean(options?.forceRefresh) || (conn.tokenExpiresAt != null && Date.now() >= conn.tokenExpiresAt - TOKEN_REFRESH_SKEW_MS))
  if (!needsRefresh) {
    return conn
  }

  let pending = inFlightRefreshByUser.get(userId)
  if (!pending) {
    pending = refreshGitHubOAuthToken(conn, client).finally(() => {
      inFlightRefreshByUser.delete(userId)
    })
    inFlightRefreshByUser.set(userId, pending)
  }
  return pending
}

export async function saveGitConnection(input: SaveGitConnectionInput, db?: Client): Promise<PublicGitConnection> {
  const client = getDb(db)
  const now = Date.now()
  const existing = await client.execute({
    sql: `SELECT id, repo_owner, repo_name, default_branch, access_token_enc, refresh_token_enc, token_expires_at
          FROM git_connections WHERE user_id = ? AND provider = 'github' LIMIT 1`,
    args: [input.userId],
  })

  if (existing.rows.length === 0) {
    const id = randomUUID()
    const accessEnc = input.accessToken?.trim() ? encryptSecret(input.accessToken.trim()) : null
    const refreshEnc = input.refreshToken?.trim() ? encryptSecret(input.refreshToken.trim()) : null

    await client.execute({
      sql: `INSERT INTO git_connections (
              id, user_id, provider, auth_mode, repo_owner, repo_name, default_branch,
              installation_id, access_token_enc, refresh_token_enc, token_expires_at,
              created_at, updated_at
            ) VALUES (?, ?, 'github', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        id,
        input.userId,
        input.authMode,
        input.repoOwner?.trim() || null,
        input.repoName?.trim() || null,
        input.defaultBranch?.trim() || 'main',
        input.installationId ?? null,
        accessEnc,
        refreshEnc,
        input.tokenExpiresAt ?? null,
        now,
        now,
      ],
    })
  } else {
    const prev = existing.rows[0] as Record<string, unknown>
    const nextOwner = input.repoOwner !== undefined ? input.repoOwner?.trim() || null : (prev.repo_owner as string | null)
    const nextName = input.repoName !== undefined ? input.repoName?.trim() || null : (prev.repo_name as string | null)
    const nextBranch = input.defaultBranch?.trim() || (prev.default_branch as string | null) || 'main'
    const accessEnc = input.accessToken?.trim() ? encryptSecret(input.accessToken.trim()) : (prev.access_token_enc as string | null)
    const refreshEnc = input.refreshToken === undefined ? (prev.refresh_token_enc as string | null) : input.refreshToken ? encryptSecret(input.refreshToken.trim()) : null

    await client.execute({
      sql: `UPDATE git_connections
            SET auth_mode = ?, repo_owner = ?, repo_name = ?, default_branch = ?,
                installation_id = ?, access_token_enc = ?, refresh_token_enc = ?,
                token_expires_at = ?, updated_at = ?
            WHERE user_id = ? AND provider = 'github'`,
      args: [
        input.authMode,
        nextOwner,
        nextName,
        nextBranch,
        input.installationId ?? null,
        accessEnc,
        refreshEnc,
        input.tokenExpiresAt !== undefined ? input.tokenExpiresAt : (prev.token_expires_at as number | null),
        now,
        input.userId,
      ],
    })
  }

  const saved = await getPublicGitConnection(input.userId, client)
  if (!saved) throw new Error('Failed to load saved Git connection.')
  return saved
}

export async function deleteGitConnection(userId: string, db?: Client): Promise<boolean> {
  const client = getDb(db)
  const res = await client.execute({
    sql: "DELETE FROM git_connections WHERE user_id = ? AND provider = 'github'",
    args: [userId],
  })
  return res.rowsAffected > 0
}
