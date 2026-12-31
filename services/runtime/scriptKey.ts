import { createHash } from 'crypto'

/**
 * Derive the stable 64-character SHA-256 script key identifying this deployment's workspace.
 *
 * Resolution order:
 * 1. Explicit `SCRIPT_KEY` env var (recommended for self-hosted / post-Gist deployments).
 * 2. Legacy `sha256(GIST_ID)` (backward compatible with Gist-backed deployments).
 * 3. Deterministic `sha256("magky-workspace:" + (SETTINGS_ENCRYPTION_KEY || JWT_SECRET))`
 *    so fresh Docker / local SQLite deployments work out of the box without legacy Gist vars.
 *
 * @returns Stable 64-character lowercase hexadecimal SHA-256 workspace script key
 */
export function getTampermonkeyScriptKey(): string {
  const explicitKey = process.env.SCRIPT_KEY?.trim()
  if (explicitKey) {
    return explicitKey
  }

  const gistId = process.env.GIST_ID?.trim()
  if (gistId) {
    return createHash('sha256').update(gistId).digest('hex')
  }

  const localSeed = process.env.SETTINGS_ENCRYPTION_KEY?.trim() || process.env.JWT_SECRET?.trim()
  if (localSeed) {
    return createHash('sha256').update(`magky-workspace:${localSeed}`).digest('hex')
  }

  throw new Error('Workspace script key is not configured. Set SCRIPT_KEY (or SETTINGS_ENCRYPTION_KEY / JWT_SECRET / GIST_ID).')
}
