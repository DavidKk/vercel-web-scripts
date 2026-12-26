/**
 * Volatile in-memory registry of decrypted Vault secret substrings for dynamic log & trace redaction.
 * Ensures that even if a userscript accidentally logs a secret returned by `GME_getSecret`,
 * extension Debug Logs and Agent Traces scrub it to `[MASKED_VAULT_SECRET]` before storage or display.
 * Cleared immediately when the Vault transitions to Locked.
 */

const MIN_MASKABLE_SECRET_LENGTH = 4
const MAX_TRACKED_SECRETS = 256
const activeRuntimeSecrets = new Set<string>()
let sortedSecretsCache: string[] | null = null

/**
 * Register a decrypted Vault secret value in volatile memory for runtime log scrubbing.
 * Values shorter than 4 characters are skipped to avoid over-redacting normal words.
 * @param secretValue Plaintext secret string recently unlocked/consumed
 * @returns Void
 */
export function registerRuntimeSecretForMasking(secretValue: string): void {
  if (typeof secretValue !== 'string') return
  const trimmed = secretValue.trim()
  if (trimmed.length < MIN_MASKABLE_SECRET_LENGTH) return
  if (activeRuntimeSecrets.has(trimmed)) return
  if (activeRuntimeSecrets.size >= MAX_TRACKED_SECRETS) {
    const oldest = activeRuntimeSecrets.values().next().value
    if (oldest !== undefined) {
      activeRuntimeSecrets.delete(oldest)
    }
  }
  activeRuntimeSecrets.add(trimmed)
  sortedSecretsCache = null
}

/**
 * Purge all tracked runtime secret values from memory (invoked immediately when locking the Vault).
 * @returns Void
 */
export function clearRuntimeSecretsForMasking(): void {
  activeRuntimeSecrets.clear()
  sortedSecretsCache = null
}

/**
 * Replace any exact occurrences of currently unlocked Vault secret values in `text`
 * with `[MASKED_VAULT_SECRET]`. Longer secrets are matched first to prevent partial prefix leaks.
 * @param text Input log line, error message, or serialized trace string
 * @returns Sanitized text with active Vault secrets masked
 */
export function maskRegisteredRuntimeSecrets(text: string): string {
  if (!text || typeof text !== 'string' || activeRuntimeSecrets.size === 0) {
    return text
  }
  if (!sortedSecretsCache) {
    sortedSecretsCache = Array.from(activeRuntimeSecrets).sort((a, b) => b.length - a.length)
  }
  let out = text
  for (const secret of sortedSecretsCache) {
    if (out.includes(secret)) {
      out = out.split(secret).join('[MASKED_VAULT_SECRET]')
    }
  }
  return out
}
