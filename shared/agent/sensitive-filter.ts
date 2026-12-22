/**
 * Machine-level sensitive data detection and redaction engine.
 * Delegates secret/token rules to `@shared/security/secret-rules` (YGGIT-aligned),
 * and strips credit cards, cookies, and password inputs before sending to LLM.
 */

import { isSensitiveObjectKey, maskSensitiveTokens, SENSITIVE_OBJECT_KEY_RE } from '../security/secret-rules'

export const SENSITIVE_KEY_REGEX = SENSITIVE_OBJECT_KEY_RE
export const CREDIT_CARD_REGEX = /\b(?:\d{4}[ -]?){3}\d{4}\b/g
export const JWT_REGEX = /eyJ[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{10,}/g
export const BEARER_AUTH_REGEX = /Bearer\s+[a-zA-Z0-9_\-.:_+=/]+/gi
export const COOKIE_IN_TEXT_REGEX = /(?:document\.cookie\s*=\s*[^;,\n]+|document\.cookie)/gi
export const PASSWORD_VALUE_ATTR_REGEX = /(<input[^>]*type=["']password["'][^>]*\bvalue=)(["'][^"']*["'])/gi

/**
 * Sanitize a raw string by masking API keys, Magky tokens, PATs, credit cards, JWTs,
 * Bearer/Basic tokens, DB URIs, private keys, inline assignments, and cookie strings.
 * @param text Source text
 * @returns Sanitized string with sensitive patterns redacted
 */
export function sanitizeString(text: string): string {
  if (!text || typeof text !== 'string') {
    return ''
  }

  return maskSensitiveTokens(text)
    .replace(CREDIT_CARD_REGEX, '[PROTECTED_CARD_NUMBER]')
    .replace(COOKIE_IN_TEXT_REGEX, '""')
    .replace(PASSWORD_VALUE_ATTR_REGEX, '$1"[PROTECTED_PASSWORD_INPUT]"')
}

/**
 * Recursively sanitize observation data payload before passing to the agent prompt.
 * Redacts object keys matching sensitive patterns and sanitizes all nested strings.
 * @param data Observation data payload of any type
 * @returns Deeply sanitized data copy
 */
export function sanitizePageObservation<T>(data: T): T {
  if (data === null || data === undefined) {
    return data
  }

  if (typeof data === 'string') {
    return sanitizeString(data) as unknown as T
  }

  if (Array.isArray(data)) {
    return data.map((item) => sanitizePageObservation(item)) as unknown as T
  }

  if (typeof data === 'object') {
    const record = data as Record<string, unknown>
    const result: Record<string, unknown> = {}

    for (const [key, value] of Object.entries(record)) {
      if (isSensitiveObjectKey(key)) {
        result[key] = '[MASKED_CREDENTIAL]'
      } else {
        result[key] = sanitizePageObservation(value)
      }
    }
    return result as T
  }

  return data
}

/**
 * Check if a form element descriptor or input matches password field criteria.
 * @param descriptor Object with type, autocomplete, name, or id properties
 * @returns True if the field is a password/credential field
 */
export function isPasswordField(descriptor: { type?: string; autocomplete?: string; name?: string; id?: string }): boolean {
  if (!descriptor) return false

  const type = (descriptor.type || '').toLowerCase()
  if (type === 'password') return true

  const autocomplete = (descriptor.autocomplete || '').toLowerCase()
  if (autocomplete.includes('password') || autocomplete.includes('current-password') || autocomplete.includes('new-password')) {
    return true
  }

  const name = (descriptor.name || '').toLowerCase()
  const id = (descriptor.id || '').toLowerCase()
  if (name.includes('password') || id.includes('password') || name === 'passwd' || id === 'passwd') {
    return true
  }

  return false
}

/**
 * Filter form input values, enforcing the "write-only" rule for password inputs.
 * Passwords can be filled, but their existing values cannot be read.
 * @param inputs List of input field descriptors with optional values
 * @returns Sanitized list where password field values are masked
 */
export function sanitizeFormInputs(
  inputs: Array<{ type?: string; name?: string; id?: string; value?: string; autocomplete?: string }>
): Array<{ type?: string; name?: string; id?: string; value?: string; autocomplete?: string }> {
  return inputs.map((input) => {
    if (isPasswordField(input)) {
      return {
        ...input,
        value: '[PROTECTED_PASSWORD_INPUT]',
      }
    }
    return {
      ...input,
      value: input.value !== undefined ? sanitizeString(input.value) : undefined,
    }
  })
}
