/**
 * Turso (libSQL) singleton client for MagickMonkey's hot runtime & business layer.
 * Follows the same convention as sibling project `vercel-openapi`.
 *
 * Configure `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` (authToken is optional for `file:` URLs).
 */

import { type Client, createClient } from '@libsql/client'

let client: Client | null = null

/**
 * Get the Turso client singleton, or null when `TURSO_DATABASE_URL` is not configured.
 */
export function getTursoClient(): Client | null {
  if (client !== null) {
    return client
  }

  const url = process.env.TURSO_DATABASE_URL?.trim()
  if (!url) {
    return null
  }

  const authToken = process.env.TURSO_AUTH_TOKEN?.trim()
  if (!url.startsWith('file:') && !authToken) {
    return null
  }

  client = createClient(authToken ? { url, authToken } : { url })
  return client
}

/**
 * Get the Turso client singleton or throw a descriptive configuration error.
 */
export function requireTursoClient(): Client {
  const db = getTursoClient()
  if (!db) {
    throw new Error('Turso is not configured. Set TURSO_DATABASE_URL (and TURSO_AUTH_TOKEN for remote libsql:// URLs).')
  }
  return db
}

/**
 * Reset the cached client (used in unit tests).
 */
export function resetTursoClientForTests(): void {
  client = null
}
