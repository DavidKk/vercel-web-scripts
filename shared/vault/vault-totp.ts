/**
 * Pure Web Crypto (`crypto.subtle`) RFC 6238 TOTP & one-time Recovery Code helpers for Secret Vault.
 *
 * Fully interoperable with `vercel-2fa` (`otplib`), Google Authenticator, 1Password, and Apple Passwords
 * (SHA-1, 6 digits, 30-second period, RFC 4648 Base32 secret encoding).
 */

const RFC4648_BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
const RECOVERY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const DEFAULT_TOTP_PERIOD_SEC = 30
const DEFAULT_TOTP_DIGITS = 6

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  return copy.buffer
}

function bytesToHex(bytes: Uint8Array): string {
  let hex = ''
  for (let i = 0; i < bytes.length; i += 1) {
    hex += bytes[i].toString(16).padStart(2, '0')
  }
  return hex
}

function constantTimeEqualStrings(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  }
  return diff === 0
}

/**
 * Encode raw bytes into RFC 4648 uppercase Base32 without `=` padding.
 * @param bytes Input byte array
 * @returns Uppercase Base32 secret string
 */
export function encodeTotpBase32(bytes: Uint8Array): string {
  let bits = 0
  let value = 0
  let out = ''
  for (let i = 0; i < bytes.length; i += 1) {
    value = (value << 8) | bytes[i]
    bits += 8
    while (bits >= 5) {
      out += RFC4648_BASE32_ALPHABET[(value >>> (bits - 5)) & 31]
      bits -= 5
    }
  }
  if (bits > 0) {
    out += RFC4648_BASE32_ALPHABET[(value << (5 - bits)) & 31]
  }
  return out
}

/**
 * Decode an RFC 4648 Base32 TOTP secret string into raw bytes (ignoring spaces, hyphens, and `=` padding).
 * @param secret Base32 secret string
 * @returns Decoded `Uint8Array`
 */
export function decodeTotpBase32(secret: string): Uint8Array {
  const cleaned = secret
    .trim()
    .toUpperCase()
    .replace(/[\s=-]+/g, '')
  if (!cleaned) {
    throw new Error('TOTP Base32 secret is empty.')
  }
  let bits = 0
  let value = 0
  const out: number[] = []
  for (let i = 0; i < cleaned.length; i += 1) {
    const idx = RFC4648_BASE32_ALPHABET.indexOf(cleaned[i])
    if (idx === -1) {
      throw new Error(`Invalid Base32 character "${cleaned[i]}" in TOTP secret.`)
    }
    value = (value << 5) | idx
    bits += 5
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff)
      bits -= 8
    }
  }
  return new Uint8Array(out)
}

/**
 * Generate a fresh 160-bit (20-byte / 32-char Base32) random TOTP secret.
 * @param byteLength Entropy byte length (defaults to `20`)
 * @returns Uppercase RFC 4648 Base32 secret string
 */
export function generateVaultTotpSecret(byteLength = 20): string {
  const bytes = crypto.getRandomValues(new Uint8Array(byteLength))
  return encodeTotpBase32(bytes)
}

/**
 * Build a standard `otpauth://totp/...` URI compatible with Google Authenticator, 1Password, and iOS Passwords.
 * @param params TOTP secret, optional account label, and optional issuer name
 * @returns Formatted `otpauth://totp/...` URI string
 */
export function buildVaultTotpUri(params: { secret: string; accountName?: string; issuer?: string }): string {
  const issuer = (params.issuer?.trim() || 'Magky Vault').replace(/:/g, ' ')
  const account = (params.accountName?.trim() || 'vault').replace(/:/g, ' ')
  const cleanSecret = params.secret
    .trim()
    .toUpperCase()
    .replace(/[\s=-]+/g, '')
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(account)}`
  const query = new URLSearchParams({
    secret: cleanSecret,
    issuer,
    algorithm: 'SHA1',
    digits: String(DEFAULT_TOTP_DIGITS),
    period: String(DEFAULT_TOTP_PERIOD_SEC),
  })
  return `otpauth://totp/${label}?${query.toString()}`
}

async function computeHotpAtCounter(keyBytes: Uint8Array, counter: number): Promise<string> {
  const counterBuf = new Uint8Array(8)
  let c = Math.floor(counter)
  for (let i = 7; i >= 0; i -= 1) {
    counterBuf[i] = c & 0xff
    c = Math.floor(c / 256)
  }

  const cryptoKey = await crypto.subtle.importKey('raw', toArrayBuffer(keyBytes), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign'])
  const hmac = new Uint8Array(await crypto.subtle.sign('HMAC', cryptoKey, toArrayBuffer(counterBuf)))
  const offset = hmac[hmac.length - 1] & 0x0f
  const binary = ((hmac[offset] & 0x7f) << 24) | ((hmac[offset + 1] & 0xff) << 16) | ((hmac[offset + 2] & 0xff) << 8) | (hmac[offset + 3] & 0xff)
  const otp = binary % 10 ** DEFAULT_TOTP_DIGITS
  return String(otp).padStart(DEFAULT_TOTP_DIGITS, '0')
}

/**
 * Compute the 6-digit RFC 6238 TOTP code for a Base32 secret at `timestampMs`.
 * @param secret Base32 TOTP secret
 * @param timestampMs Optional epoch timestamp in milliseconds (defaults to `Date.now()`)
 * @returns 6-digit numeric TOTP code string
 */
export async function computeVaultTotpCode(secret: string, timestampMs = Date.now()): Promise<string> {
  const keyBytes = decodeTotpBase32(secret)
  const counter = Math.floor(timestampMs / 1000 / DEFAULT_TOTP_PERIOD_SEC)
  return computeHotpAtCounter(keyBytes, counter)
}

/**
 * Verify a user-entered 6-digit TOTP code against a Base32 secret with clock-drift tolerance (`±window` steps).
 * @param params Base32 secret, user-entered code, optional timestamp, and step tolerance window (defaults to `1`, i.e. ±30s)
 * @returns True when the 6-digit TOTP code is valid
 */
export async function verifyVaultTotpCode(params: { secret: string; code: string; timestampMs?: number; window?: number }): Promise<boolean> {
  const normalizedCode = params.code.trim().replace(/\s+/g, '')
  if (!/^\d{6}$/.test(normalizedCode)) {
    return false
  }
  let keyBytes: Uint8Array
  try {
    keyBytes = decodeTotpBase32(params.secret)
  } catch {
    return false
  }
  const nowMs = params.timestampMs ?? Date.now()
  const baseCounter = Math.floor(nowMs / 1000 / DEFAULT_TOTP_PERIOD_SEC)
  const windowSteps = Math.max(0, Math.min(2, params.window ?? 1))

  let matched = false
  for (let delta = -windowSteps; delta <= windowSteps; delta += 1) {
    const candidate = await computeHotpAtCounter(keyBytes, baseCounter + delta)
    if (constantTimeEqualStrings(candidate, normalizedCode)) {
      matched = true
    }
  }
  return matched
}

/**
 * Normalize a human-entered TOTP recovery code (`XXXX-XXXX` -> uppercase 8 chars without dashes/spaces).
 * @param raw Raw recovery code string
 * @returns Canonical uppercase recovery token
 */
export function normalizeTotpRecoveryCode(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '')
}

/**
 * Generate a batch of one-time human-readable TOTP recovery codes (`XXXX-XXXX`).
 * @param count Number of codes to generate (defaults to `8`)
 * @returns Array of formatted recovery codes
 */
export function generateVaultTotpRecoveryCodes(count = 8): string[] {
  const codes: string[] = []
  for (let c = 0; c < count; c += 1) {
    const rand = crypto.getRandomValues(new Uint8Array(8))
    let partA = ''
    let partB = ''
    for (let i = 0; i < 4; i += 1) {
      partA += RECOVERY_ALPHABET[rand[i] % RECOVERY_ALPHABET.length]
      partB += RECOVERY_ALPHABET[rand[i + 4] % RECOVERY_ALPHABET.length]
    }
    codes.push(`${partA}-${partB}`)
  }
  return codes
}

/**
 * Compute a domain-separated SHA-256 hex digest for storing & verifying one-time TOTP recovery codes.
 * @param vaultId Active Vault UUID
 * @param recoveryCode Plaintext recovery code
 * @returns Lowercase hex SHA-256 digest
 */
export async function hashVaultTotpRecoveryCode(vaultId: string, recoveryCode: string): Promise<string> {
  const normalized = normalizeTotpRecoveryCode(recoveryCode)
  if (normalized.length < 8) {
    throw new Error('Invalid recovery code length.')
  }
  const data = new TextEncoder().encode(`magky:vault-totp-recovery:v1|${vaultId}|${normalized}`)
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', toArrayBuffer(data)))
  return bytesToHex(digest)
}
