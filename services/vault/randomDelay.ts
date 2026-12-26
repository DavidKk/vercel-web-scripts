/**
 * Mandatory cryptographic random response-delay tarpit for all Secret Vault server endpoints.
 * Ensures every `/api/v1/vault/*` request (success, empty, validation error, or 401/403 unauthorized)
 * waits a uniform random total duration in `[2000ms, 5000ms]` before returning, eliminating timing
 * side-channels and throttling automated scraping/enumeration.
 */

import { randomInt } from 'node:crypto'

/** Minimum total wall-clock response delay for Vault endpoints in milliseconds */
export const VAULT_MIN_DELAY_MS = 2_000

/** Maximum total wall-clock response delay for Vault endpoints in milliseconds */
export const VAULT_MAX_DELAY_MS = 5_000

/**
 * Optional delay range override for deterministic unit testing.
 */
export interface VaultRandomDelayRange {
  /** Minimum delay in milliseconds (inclusive) */
  minMs?: number
  /** Maximum delay in milliseconds (inclusive) */
  maxMs?: number
}

/**
 * Execute an async Vault handler and hold the response until a cryptographically random
 * target duration within `[minMs, maxMs]` has elapsed from start to finish.
 * Applies identically on normal returns and thrown exceptions.
 * @param work Async handler producing a Next.js Response or data payload
 * @param range Optional min/max millisecond bounds (defaults to `2,000ms ~ 5,000ms`)
 * @returns Resolved result of `work` after the random total delay window completes
 */
export async function withVaultRandomDelay<T>(work: () => Promise<T>, range?: VaultRandomDelayRange): Promise<T> {
  const minMs = Math.max(0, Math.floor(range?.minMs ?? VAULT_MIN_DELAY_MS))
  const maxMs = Math.max(minMs, Math.floor(range?.maxMs ?? VAULT_MAX_DELAY_MS))
  const targetTotalMs = maxMs > minMs ? randomInt(minMs, maxMs + 1) : minMs
  const startedAt = Date.now()

  try {
    return await work()
  } finally {
    const elapsed = Date.now() - startedAt
    const remaining = targetTotalMs - elapsed
    if (remaining > 0) {
      await new Promise<void>((resolve) => setTimeout(resolve, remaining))
    }
  }
}
