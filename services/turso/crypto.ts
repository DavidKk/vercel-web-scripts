/**
 * AES-256-GCM encryption helper for sensitive database columns
 * (`git_connections.access_token_enc`, `ai_channels.api_key_enc`, etc.).
 * Requires `SETTINGS_ENCRYPTION_KEY` (at least 16 chars; derived via SHA-256).
 */

import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'crypto'

const CIPHER_PREFIX = 'enc:v1'
const IV_BYTES = 12

function deriveKey(): Buffer {
  const raw = process.env.SETTINGS_ENCRYPTION_KEY?.trim()
  if (!raw || raw.length < 16) {
    throw new Error('SETTINGS_ENCRYPTION_KEY must be set and at least 16 characters long.')
  }
  return createHash('sha256').update(raw, 'utf8').digest()
}

/**
 * Encrypt a plaintext secret string into a versioned base64 payload.
 */
export function encryptSecret(plaintext: string): string {
  const key = deriveKey()
  const iv = randomBytes(IV_BYTES)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
  const authTag = cipher.getAuthTag()
  return `${CIPHER_PREFIX}:${iv.toString('base64')}:${authTag.toString('base64')}:${encrypted.toString('base64')}`
}

/**
 * Decrypt a payload produced by `encryptSecret`.
 */
export function decryptSecret(payload: string): string {
  const parts = payload.split(':')
  if (parts.length !== 5 || parts[0] !== 'enc' || parts[1] !== 'v1') {
    throw new Error('Invalid encrypted secret format.')
  }
  const key = deriveKey()
  const iv = Buffer.from(parts[2], 'base64')
  const authTag = Buffer.from(parts[3], 'base64')
  const ciphertext = Buffer.from(parts[4], 'base64')
  const decipher = createDecipheriv('aes-256-gcm', key, iv)
  decipher.setAuthTag(authTag)
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()])
  return decrypted.toString('utf8')
}

/**
 * Hash a high-entropy bearer/API token (SHA-256 hex) so raw tokens are never stored.
 */
export function hashApiToken(rawToken: string): string {
  return createHash('sha256').update(rawToken, 'utf8').digest('hex')
}
