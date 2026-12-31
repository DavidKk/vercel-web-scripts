/**
 * Turso / Local SQLite (libSQL) singleton client for Magky's hot runtime & business layer.
 *
 * - Cloud / Vercel deployments: configure `TURSO_DATABASE_URL="libsql://..."` and `TURSO_AUTH_TOKEN`.
 * - Local / Docker / self-hosted deployments: defaults automatically to a local SQLite file
 *   (`file:./.local/magickmonkey.db`, or custom `TURSO_DATABASE_URL="file:/path/to/magky.db"`)
 *   with parent directories created automatically and zero cloud database dependency.
 */

import { type Client, createClient } from '@libsql/client'

/** Default local SQLite database URL used for self-hosted / local deployments when `TURSO_DATABASE_URL` is omitted. */
export const DEFAULT_LOCAL_SQLITE_URL = 'file:./.local/magickmonkey.db'

let client: Client | null = null

function hasLegacyGistEnv(): boolean {
  return Boolean(process.env.GIST_ID?.trim() && process.env.GIST_TOKEN?.trim())
}

function isServerlessEphemeralEnv(): boolean {
  return Boolean(process.env.VERCEL?.trim() || process.env.VERCEL_ENV?.trim())
}

/**
 * Resolve the effective libSQL / local SQLite database URL for the current environment.
 * @returns Effective database URL string, or empty string when unconfigured
 */
export function resolveTursoDatabaseUrl(): string {
  const configured = process.env.TURSO_DATABASE_URL?.trim()
  if (configured) {
    return configured
  }
  if (process.env.NODE_ENV === 'test' || isServerlessEphemeralEnv() || hasLegacyGistEnv()) {
    return ''
  }
  return DEFAULT_LOCAL_SQLITE_URL
}

function ensureLocalSqliteParentDir(fileUrl: string): void {
  if (typeof window !== 'undefined' || typeof process === 'undefined' || typeof process.getBuiltinModule !== 'function') {
    return
  }
  const rawTarget = fileUrl.slice('file:'.length).split('?')[0]?.trim() ?? ''
  if (!rawTarget || rawTarget === ':memory:' || rawTarget.startsWith(':memory:')) {
    return
  }
  const fs = process.getBuiltinModule('node:fs')
  const path = process.getBuiltinModule('node:path')
  if (!fs || !path) {
    return
  }
  const normalizedPath = rawTarget.startsWith('//') ? rawTarget.replace(/^\/\/localhost/i, '') : rawTarget
  const resolvedFile = path.isAbsolute(normalizedPath) ? normalizedPath : path.resolve(process.cwd(), normalizedPath)
  const parentDir = path.dirname(resolvedFile)
  if (!fs.existsSync(parentDir)) {
    fs.mkdirSync(parentDir, { recursive: true })
  }
}

/**
 * Get the Turso / local SQLite client singleton, or null when no database is configured.
 * @returns Connected libSQL client or null
 */
export function getTursoClient(): Client | null {
  if (client !== null) {
    return client
  }

  const url = resolveTursoDatabaseUrl()
  if (!url) {
    return null
  }

  const authToken = process.env.TURSO_AUTH_TOKEN?.trim()
  if (url.startsWith('file:')) {
    ensureLocalSqliteParentDir(url)
    client = createClient({ url })
    return client
  }

  if (!authToken) {
    return null
  }

  client = createClient({ url, authToken })
  return client
}

/**
 * Get the Turso / local SQLite client singleton or throw a descriptive configuration error.
 * @returns Connected libSQL client
 */
export function requireTursoClient(): Client {
  const db = getTursoClient()
  if (!db) {
    throw new Error('Database is not configured. Set TURSO_DATABASE_URL (e.g. file:./.local/magickmonkey.db for local SQLite, or libsql://... with TURSO_AUTH_TOKEN).')
  }
  return db
}

/**
 * Reset the cached database client singleton (used in unit tests).
 * @returns Nothing
 */
export function resetTursoClientForTests(): void {
  client = null
}
