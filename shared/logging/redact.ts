/**
 * Redaction and payload-bounding helpers for local logs (service IndexedDB + extension store).
 * Delegates credential detection to `@shared/security/secret-rules` (YGGIT-aligned).
 * Never persists plaintext API keys, tokens, secrets, passwords, cookies, or auth headers.
 */

import { maskRegisteredRuntimeSecrets } from '../security/runtime-secret-mask'
import { isSensitiveObjectKey, maskSensitiveTokens, redactSensitiveValue } from '../security/secret-rules'

const EXTRA_LOG_SENSITIVE_KEY_RE = /^script[-_]?key$/i
const MAX_STRING_CHARS = 512
const MAX_META_BYTES = 4096
const MAX_DEPTH = 4
const MAX_ARRAY_ITEMS = 20

/**
 * Redact credential patterns inside a plain log message string and cap its length.
 */
export function redactLogString(raw: string): string {
  if (!raw || typeof raw !== 'string') return ''
  const cleaned = maskSensitiveTokens(maskRegisteredRuntimeSecrets(raw))
  return cleaned.length > MAX_STRING_CHARS ? `${cleaned.slice(0, MAX_STRING_CHARS)}…[truncated]` : cleaned
}

function redactLogValue(value: unknown, depth: number): unknown {
  if (value === null || value === undefined) return value
  if (typeof value === 'string') return redactLogString(value)
  if (typeof value === 'number' || typeof value === 'boolean') return value
  if (depth >= MAX_DEPTH) return '[max-depth]'

  if (Array.isArray(value)) {
    const slice = value.slice(0, MAX_ARRAY_ITEMS).map((item) => redactLogValue(item, depth + 1))
    if (value.length > MAX_ARRAY_ITEMS) {
      slice.push(`…+${value.length - MAX_ARRAY_ITEMS} items`)
    }
    return slice
  }

  if (typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (isSensitiveObjectKey(k) || EXTRA_LOG_SENSITIVE_KEY_RE.test(k)) {
        out[k] = '[MASKED_CREDENTIAL]'
      } else {
        out[k] = redactLogValue(v, depth + 1)
      }
    }
    return out
  }

  return redactSensitiveValue(String(value))
}

/**
 * Recursively redact sensitive keys and cap serialized size of structured log metadata.
 */
export function redactLogMeta(meta: Record<string, unknown> | undefined): Record<string, unknown> | undefined {
  if (!meta || typeof meta !== 'object') return undefined
  const redacted = redactLogValue(meta, 0) as Record<string, unknown>
  try {
    const serialized = JSON.stringify(redacted)
    if (serialized.length <= MAX_META_BYTES) {
      return redacted
    }
    return {
      truncated: true,
      originalBytes: serialized.length,
      preview: serialized.slice(0, 600),
    }
  } catch {
    return { truncated: true, error: 'unserializable meta' }
  }
}
