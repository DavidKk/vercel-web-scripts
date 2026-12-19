import { createHash } from 'crypto'

import { getGistInfo } from '@/services/gist'

/**
 * Derive the stable SHA-256 script key identifying this deployment's workspace.
 * Prefers `SCRIPT_KEY` env var (for post-Gist deployments), falling back to `sha256(GIST_ID)`.
 */
export function getTampermonkeyScriptKey(): string {
  const explicitKey = process.env.SCRIPT_KEY?.trim()
  if (explicitKey) {
    return explicitKey
  }
  const { gistId } = getGistInfo()
  return createHash('sha256').update(gistId).digest('hex')
}
