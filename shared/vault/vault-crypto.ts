/**
 * Zero-Knowledge Two-Secret Key Derivation (2SKD) and AES-256-GCM AAD cryptographic primitives
 * for Magky Secret Vault.
 *
 * Security invariants:
 * 1. Combines a 256-bit random `Vault Key` (`MKV1-XXXX-...`, never transmitted to server)
 *    with the user's `Master Passphrase` (`PBKDF2-HMAC-SHA256`, 600,000 iterations) via HMAC-SHA256
 *    to derive the Key Encryption Key (`KEK`).
 * 2. Wraps a random 256-bit Data Encryption Key (`DEK`) under `KEK` with AAD `magky:vault-dek:v1|<vaultId>`.
 * 3. Encrypts each secret item under `DEK` with a fresh 96-bit random IV and binds
 *    `magky:vault-item:v1|<vaultId>|<key>|<type>|<sortedAllowedHosts>|<requireConfirm>`
 *    into AES-256-GCM `additionalData` (AAD), making server-side tampering of `allowedHosts`
 *    cryptographically impossible without triggering an authentication tag failure.
 */

import { deriveCandidateHostPatternsFromRuntimeUrl, doesUrlMatchVaultAllowedHosts, isValidVaultSecretKey, normalizeAndValidateVaultAllowedHosts } from './host-matcher'

/** Default PBKDF2-HMAC-SHA256 iteration count (OWASP 2024+ recommendation for PBKDF2-SHA256) */
export const DEFAULT_VAULT_PBKDF2_ITERATIONS = 600_000

const VAULT_KEY_PREFIX = 'MKV1'
const BASE32_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const IV_BYTE_LENGTH = 12
const SALT_BYTE_LENGTH = 16
const KEY_BYTE_LENGTH = 32

/** Supported Secret Vault item kinds */
export type VaultSecretType = 'login' | 'secret'

/**
 * Decrypted plaintext payload of a Vault item (only held transiently in Background memory or isolated DOM fill).
 */
export interface VaultSecretPayload {
  /** Optional human-readable display label (defaults to `key` when omitted) */
  label?: string
  /** Login username / account identifier (for `type === 'login'`) */
  username?: string
  /** Secret password, API key, or bearer token */
  value: string
  /** Optional encrypted private note */
  note?: string
}

/**
 * Wrapped 256-bit Master Data Encryption Key (`DEK`) persisted locally and synced to Turso.
 * Undecryptable without BOTH the user's Master Passphrase and the 256-bit random Vault Key.
 */
export interface WrappedVaultDek {
  /** Envelope schema version */
  v: 1
  /** Globally unique Vault instance UUID */
  vaultId: string
  /** Base64url-encoded 16-byte PBKDF2 salt */
  kdfSalt: string
  /** PBKDF2-HMAC-SHA256 iteration count */
  kdfIterations: number
  /** Base64url-encoded 12-byte AES-GCM IV */
  iv: string
  /** Base64url-encoded encrypted 32-byte DEK + 16-byte GCM tag */
  ct: string
  /** Last key-wrap epoch timestamp in milliseconds */
  updatedAt: number
}

/**
 * Domain-salted key slot wrapping an item's 256-bit `ItemKey` under
 * `HMAC-SHA256(DEK, "magky:vault-domain-salt:v2|<vaultId>|<key>|<allowedHostPattern>")`.
 * Ensures runtime decryption mathematically requires a matching domain salt derived from `sender.tab.url`.
 */
export interface VaultHostKeySlot {
  /** Base64url-encoded 12-byte AES-GCM IV for wrapping the 32-byte `ItemKey` */
  iv: string
  /** Base64url-encoded wrapped 32-byte `ItemKey` + 16-byte GCM tag */
  ct: string
}

/**
 * Zero-knowledge encrypted Vault item envelope stored in `chrome.storage.local` and synced to Turso.
 */
export interface VaultItemEnvelope {
  /** Unique item identifier (`[a-zA-Z0-9_.-]{1,64}`) */
  key: string
  /** Non-sensitive display alias */
  labelHint: string
  /** Item kind (`login` or `secret`) */
  type: VaultSecretType
  /** Canonical sorted domain allowlist (cryptographically bound in GCM AAD and `hostSlots` key derivation) */
  allowedHosts: string[]
  /** Whether this item participates in multi-device E2EE cloud sync */
  syncEnabled: boolean
  /** When true, prompts user confirmation on every script access (also bound in GCM AAD) */
  requireConfirmEachUse?: boolean
  /** Per-domain-pattern salted key slots wrapping the random 256-bit `ItemKey` */
  hostSlots?: VaultHostKeySlot[]
  /** Base64url-encoded 12-byte random IV */
  iv: string
  /** Base64url-encoded AES-256-GCM ciphertext + 16-byte authentication tag */
  ct: string
  /** Monotonically increasing item revision number */
  version: number
  /** Last update epoch timestamp in milliseconds */
  updatedAt: number
  /** Soft-delete timestamp in milliseconds when deleted */
  deletedAt?: number | null
}

/**
 * Input parameters for encrypting a Vault item into a `VaultItemEnvelope`.
 */
export interface SealVaultItemInput {
  /** Vault instance UUID */
  vaultId: string
  /** Raw 32-byte unlocked DEK (base64url or Uint8Array) */
  dek: Uint8Array | string
  /** Unique item key */
  key: string
  /** Item type */
  type: VaultSecretType
  /** Allowed domain patterns */
  allowedHosts: readonly string[]
  /** Whether to sync across devices */
  syncEnabled: boolean
  /** Require confirmation on each script read */
  requireConfirmEachUse?: boolean
  /** Plaintext secret payload to seal */
  payload: VaultSecretPayload
  /** Explicit version number (defaults to 1) */
  version?: number
  /** Explicit timestamp in ms (defaults to `Date.now()`) */
  updatedAt?: number
}

function getWebCrypto(): Crypto {
  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.subtle) {
    return globalThis.crypto
  }
  throw new Error('Web Crypto API (crypto.subtle) is unavailable in this environment.')
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  return copy.buffer
}

/**
 * Encode a `Uint8Array` into URL-safe Base64 without padding.
 * @param bytes Raw byte array
 * @returns Base64url-encoded string
 */
export function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i])
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/**
 * Decode a URL-safe Base64 string back into a `Uint8Array`.
 * @param encoded Base64url string
 * @returns Decoded byte array
 */
export function base64UrlToBytes(encoded: string): Uint8Array {
  const normalized = encoded.trim().replace(/-/g, '+').replace(/_/g, '/')
  const padLen = (4 - (normalized.length % 4)) % 4
  const padded = normalized + '='.repeat(padLen)
  const binary = atob(padded)
  const out = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i)
  }
  return out
}

function encodeUnambiguousBase32(bytes: Uint8Array): string {
  let bits = 0
  let value = 0
  let output = ''
  for (let i = 0; i < bytes.length; i += 1) {
    value = (value << 8) | bytes[i]
    bits += 8
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31]
      bits -= 5
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31]
  }
  return output
}

function decodeUnambiguousBase32(encoded: string, expectedBytes: number): Uint8Array {
  let bits = 0
  let value = 0
  const out: number[] = []
  for (let i = 0; i < encoded.length; i += 1) {
    const idx = BASE32_ALPHABET.indexOf(encoded[i])
    if (idx < 0) {
      throw new Error(`Invalid character "${encoded[i]}" in Vault Key.`)
    }
    value = (value << 5) | idx
    bits += 5
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff)
      bits -= 8
    }
  }
  if (out.length < expectedBytes) {
    throw new Error('Vault Key is truncated or invalid.')
  }
  return new Uint8Array(out.slice(0, expectedBytes))
}

/**
 * Generate a fresh 256-bit cryptographically random Vault Key formatted as `MKV1-XXXX-...`.
 * @returns Formatted human-recoverable 256-bit Vault Key
 */
export function generateRandomVaultKey(): string {
  const wc = getWebCrypto()
  const raw = wc.getRandomValues(new Uint8Array(KEY_BYTE_LENGTH))
  const encoded = encodeUnambiguousBase32(raw)
  const groups: string[] = [VAULT_KEY_PREFIX]
  for (let i = 0; i < encoded.length; i += 4) {
    groups.push(encoded.slice(i, i + 4))
  }
  return groups.join('-')
}

/**
 * Parse and validate a formatted `MKV1-...` Vault Key back into its 32 raw bytes (256 bits).
 * @param formatted Raw user-pasted Vault Key string
 * @returns Decoded 32-byte `Uint8Array`
 */
export function parseVaultKeyBytes(formatted: string): Uint8Array {
  if (typeof formatted !== 'string') {
    throw new Error('Vault Key is required.')
  }
  const cleaned = formatted
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '')
  if (!cleaned.startsWith(VAULT_KEY_PREFIX)) {
    throw new Error(`Vault Key must start with "${VAULT_KEY_PREFIX}-".`)
  }
  const payload = cleaned.slice(VAULT_KEY_PREFIX.length)
  if (payload.length < 52) {
    throw new Error('Vault Key length is invalid (expected 256-bit MKV1 key).')
  }
  return decodeUnambiguousBase32(payload, KEY_BYTE_LENGTH)
}

async function deriveKekFromTwoSecrets(passphrase: string, vaultKeyFormatted: string, saltBytes: Uint8Array, iterations: number): Promise<CryptoKey> {
  const trimmedPass = typeof passphrase === 'string' ? passphrase : ''
  if (trimmedPass.length < 6) {
    throw new Error('Master Passphrase must be at least 6 characters.')
  }
  const vaultKeyBytes = parseVaultKeyBytes(vaultKeyFormatted)
  const wc = getWebCrypto()

  const basePassKey = await wc.subtle.importKey('raw', toArrayBuffer(new TextEncoder().encode(trimmedPass)), 'PBKDF2', false, ['deriveBits'])
  const pbkdf2Bits = await wc.subtle.deriveBits(
    {
      name: 'PBKDF2',
      hash: 'SHA-256',
      salt: toArrayBuffer(saltBytes),
      iterations,
    },
    basePassKey,
    KEY_BYTE_LENGTH * 8
  )

  // Mix 256-bit random Vault Key with PBKDF2 output via HMAC-SHA256 (2SKD)
  const hmacKey = await wc.subtle.importKey('raw', toArrayBuffer(vaultKeyBytes), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const kekBytes = new Uint8Array(await wc.subtle.sign('HMAC', hmacKey, pbkdf2Bits))

  return wc.subtle.importKey('raw', toArrayBuffer(kekBytes), { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
}

function buildDekAad(vaultId: string): Uint8Array {
  return new TextEncoder().encode(`magky:vault-dek:v1|${vaultId}`)
}

/**
 * Build the deterministic AES-256-GCM AAD string binding an item's identity and `allowedHosts`.
 * @param params Item identity and security policy fields
 * @returns UTF-8 encoded AAD byte array
 */
export function buildVaultItemAad(params: { vaultId: string; key: string; type: VaultSecretType; allowedHosts: readonly string[]; requireConfirmEachUse?: boolean }): Uint8Array {
  const canonicalHosts = normalizeAndValidateVaultAllowedHosts(params.allowedHosts)
  const confirmBit = params.requireConfirmEachUse ? '1' : '0'
  const raw = `magky:vault-item:v1|${params.vaultId.trim()}|${params.key.trim()}|${params.type}|${canonicalHosts.join(',')}|${confirmBit}`
  return new TextEncoder().encode(raw)
}

/**
 * Initialize a brand-new Vault by generating a random `vaultId`, a 256-bit `Vault Key`,
 * a random 256-bit `DEK`, and wrapping the `DEK` under `(Master Passphrase + Vault Key)`.
 * @param passphrase User-chosen Master Passphrase (min 6 characters)
 * @param options Optional iteration override (e.g. for fast unit tests; defaults to `600,000`)
 * @returns Generated `vaultKey`, `wrappedDek`, and session `dekBase64Url`
 */
export async function initializeNewVaultCrypto(
  passphrase: string,
  options?: { kdfIterations?: number; vaultKey?: string; vaultId?: string }
): Promise<{
  vaultId: string
  vaultKey: string
  wrappedDek: WrappedVaultDek
  dekBase64Url: string
}> {
  const wc = getWebCrypto()
  const vaultId = options?.vaultId?.trim() || wc.randomUUID()
  const vaultKey = options?.vaultKey?.trim() || generateRandomVaultKey()
  const dekBytes = wc.getRandomValues(new Uint8Array(KEY_BYTE_LENGTH))
  const saltBytes = wc.getRandomValues(new Uint8Array(SALT_BYTE_LENGTH))
  const ivBytes = wc.getRandomValues(new Uint8Array(IV_BYTE_LENGTH))
  const kdfIterations = options?.kdfIterations ?? DEFAULT_VAULT_PBKDF2_ITERATIONS

  const kek = await deriveKekFromTwoSecrets(passphrase, vaultKey, saltBytes, kdfIterations)
  const aad = buildDekAad(vaultId)
  const cipher = await wc.subtle.encrypt({ name: 'AES-GCM', iv: toArrayBuffer(ivBytes), additionalData: toArrayBuffer(aad) }, kek, toArrayBuffer(dekBytes))

  const wrappedDek: WrappedVaultDek = {
    v: 1,
    vaultId,
    kdfSalt: bytesToBase64Url(saltBytes),
    kdfIterations,
    iv: bytesToBase64Url(ivBytes),
    ct: bytesToBase64Url(new Uint8Array(cipher)),
    updatedAt: Date.now(),
  }

  return {
    vaultId,
    vaultKey,
    wrappedDek,
    dekBase64Url: bytesToBase64Url(dekBytes),
  }
}

/**
 * Unwrap a `WrappedVaultDek` using the user's `Master Passphrase` and paired `Vault Key`.
 * Throws an Error when either the passphrase, Vault Key, or AAD (`vaultId`) is invalid.
 * @param wrappedDek Persisted wrapped DEK envelope
 * @param passphrase Master Passphrase entered by the user
 * @param vaultKey Paired 256-bit `MKV1-...` Vault Key
 * @returns Base64url-encoded 32-byte raw DEK for in-memory session storage
 */
export async function unwrapVaultDek(wrappedDek: WrappedVaultDek, passphrase: string, vaultKey: string): Promise<string> {
  if (!wrappedDek || wrappedDek.v !== 1 || !wrappedDek.vaultId || !wrappedDek.kdfSalt || !wrappedDek.iv || !wrappedDek.ct) {
    throw new Error('Malformed WrappedVaultDek envelope.')
  }
  const wc = getWebCrypto()
  const saltBytes = base64UrlToBytes(wrappedDek.kdfSalt)
  const ivBytes = base64UrlToBytes(wrappedDek.iv)
  const ctBytes = base64UrlToBytes(wrappedDek.ct)
  const kek = await deriveKekFromTwoSecrets(passphrase, vaultKey, saltBytes, wrappedDek.kdfIterations || DEFAULT_VAULT_PBKDF2_ITERATIONS)
  const aad = buildDekAad(wrappedDek.vaultId)

  try {
    const plain = await wc.subtle.decrypt({ name: 'AES-GCM', iv: toArrayBuffer(ivBytes), additionalData: toArrayBuffer(aad) }, kek, toArrayBuffer(ctBytes))
    const dekBytes = new Uint8Array(plain)
    if (dekBytes.byteLength !== KEY_BYTE_LENGTH) {
      throw new Error('Invalid unwrapped DEK byte length.')
    }
    return bytesToBase64Url(dekBytes)
  } catch {
    throw new Error('Invalid Master Passphrase or Vault Key.')
  }
}

/**
 * Re-wrap an existing unlocked `DEK` under a new Master Passphrase without re-encrypting Vault items.
 * @param params Unlocked `dekBase64Url`, `vaultId`, `vaultKey`, and `newPassphrase`
 * @returns Newly wrapped `WrappedVaultDek` envelope
 */
export async function rewrapVaultDekWithNewPassphrase(params: {
  vaultId: string
  dekBase64Url: string
  vaultKey: string
  newPassphrase: string
  kdfIterations?: number
}): Promise<WrappedVaultDek> {
  const wc = getWebCrypto()
  const dekBytes = base64UrlToBytes(params.dekBase64Url)
  if (dekBytes.byteLength !== KEY_BYTE_LENGTH) {
    throw new Error('Invalid unlocked DEK length.')
  }
  const saltBytes = wc.getRandomValues(new Uint8Array(SALT_BYTE_LENGTH))
  const ivBytes = wc.getRandomValues(new Uint8Array(IV_BYTE_LENGTH))
  const kdfIterations = params.kdfIterations ?? DEFAULT_VAULT_PBKDF2_ITERATIONS
  const kek = await deriveKekFromTwoSecrets(params.newPassphrase, params.vaultKey, saltBytes, kdfIterations)
  const aad = buildDekAad(params.vaultId)
  const cipher = await wc.subtle.encrypt({ name: 'AES-GCM', iv: toArrayBuffer(ivBytes), additionalData: toArrayBuffer(aad) }, kek, toArrayBuffer(dekBytes))

  return {
    v: 1,
    vaultId: params.vaultId,
    kdfSalt: bytesToBase64Url(saltBytes),
    kdfIterations,
    iv: bytesToBase64Url(ivBytes),
    ct: bytesToBase64Url(new Uint8Array(cipher)),
    updatedAt: Date.now(),
  }
}

function extractDekBytes(dek: Uint8Array | string): Uint8Array {
  const bytes = typeof dek === 'string' ? base64UrlToBytes(dek) : dek
  if (bytes.byteLength !== KEY_BYTE_LENGTH) {
    throw new Error('Invalid Vault DEK length (expected 256 bits).')
  }
  return bytes
}

async function importAesGcmKey(rawBytes: Uint8Array): Promise<CryptoKey> {
  return getWebCrypto().subtle.importKey('raw', toArrayBuffer(rawBytes), { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
}

function buildHostSlotAad(vaultId: string, secretKey: string): Uint8Array {
  return new TextEncoder().encode(`magky:vault-slot-aad:v2|${vaultId.trim()}|${secretKey.trim()}`)
}

async function deriveDomainSaltedSlotKey(dekBytes: Uint8Array, vaultId: string, secretKey: string, hostPattern: string): Promise<CryptoKey> {
  const wc = getWebCrypto()
  const hmacKey = await wc.subtle.importKey('raw', toArrayBuffer(dekBytes), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const saltPayload = new TextEncoder().encode(`magky:vault-domain-salt:v2|${vaultId.trim()}|${secretKey.trim()}|${hostPattern}`)
  const derivedBytes = new Uint8Array(await wc.subtle.sign('HMAC', hmacKey, toArrayBuffer(saltPayload)))
  return importAesGcmKey(derivedBytes)
}

/**
 * Decryption context required by `openVaultItem`.
 * Runtime script calls MUST supply `runtimeUrl` so the decryption key is derived purely from the real origin salt;
 * only the privileged Extension Admin UI (`admin.html#vault`) may pass `adminMode: true`.
 */
export interface OpenVaultItemContext {
  /** Trusted runtime `sender.tab.url` or outbound XHR URL used to derive candidate domain salts */
  runtimeUrl?: string
  /** Privileged Extension Admin view flag (`chrome-extension://<id>/admin.html#vault` only) */
  adminMode?: boolean
}

/**
 * Encrypt a plaintext secret item into an AAD-authenticated, domain-salted `VaultItemEnvelope`.
 * Generates a fresh 256-bit `ItemKey` for the ciphertext and wraps `ItemKey` into per-domain `hostSlots`
 * salted with each canonical `allowedHosts` entry.
 * @param input Item metadata, allowedHosts, unlocked DEK, and plaintext secret payload
 * @returns Sealed `VaultItemEnvelope` safe for disk persistence and zero-knowledge cloud sync
 */
export async function sealVaultItem(input: SealVaultItemInput): Promise<VaultItemEnvelope> {
  const key = input.key.trim()
  if (!isValidVaultSecretKey(key)) {
    throw new Error(`Invalid Vault key "${key}". Use 1-64 characters from [a-zA-Z0-9_.-].`)
  }
  if (!input.payload || typeof input.payload.value !== 'string' || !input.payload.value.length) {
    throw new Error('Vault secret value cannot be empty.')
  }
  const canonicalHosts = normalizeAndValidateVaultAllowedHosts(input.allowedHosts)
  const requireConfirm = Boolean(input.requireConfirmEachUse)
  const wc = getWebCrypto()
  const dekBytes = extractDekBytes(input.dek)

  const itemKeyBytes = wc.getRandomValues(new Uint8Array(KEY_BYTE_LENGTH))
  const itemCryptoKey = await importAesGcmKey(itemKeyBytes)
  const slotAad = buildHostSlotAad(input.vaultId, key)

  const hostSlots: VaultHostKeySlot[] = await Promise.all(
    canonicalHosts.map(async (hostPattern) => {
      const slotKek = await deriveDomainSaltedSlotKey(dekBytes, input.vaultId, key, hostPattern)
      const slotIv = wc.getRandomValues(new Uint8Array(IV_BYTE_LENGTH))
      const wrapped = await wc.subtle.encrypt({ name: 'AES-GCM', iv: toArrayBuffer(slotIv), additionalData: toArrayBuffer(slotAad) }, slotKek, toArrayBuffer(itemKeyBytes))
      return {
        iv: bytesToBase64Url(slotIv),
        ct: bytesToBase64Url(new Uint8Array(wrapped)),
      }
    })
  )

  const ivBytes = wc.getRandomValues(new Uint8Array(IV_BYTE_LENGTH))
  const aad = buildVaultItemAad({
    vaultId: input.vaultId,
    key,
    type: input.type,
    allowedHosts: canonicalHosts,
    requireConfirmEachUse: requireConfirm,
  })

  const cleanLabel = (input.payload.label || key).trim() || key
  const serialized = JSON.stringify({
    label: cleanLabel,
    ...(input.payload.username ? { username: input.payload.username } : {}),
    value: input.payload.value,
    ...(input.payload.note ? { note: input.payload.note } : {}),
  } satisfies VaultSecretPayload)

  const cipher = await wc.subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(ivBytes), additionalData: toArrayBuffer(aad) },
    itemCryptoKey,
    toArrayBuffer(new TextEncoder().encode(serialized))
  )

  return {
    key,
    labelHint: cleanLabel,
    type: input.type,
    allowedHosts: canonicalHosts,
    syncEnabled: Boolean(input.syncEnabled),
    ...(requireConfirm ? { requireConfirmEachUse: true } : {}),
    hostSlots,
    iv: bytesToBase64Url(ivBytes),
    ct: bytesToBase64Url(new Uint8Array(cipher)),
    version: input.version && input.version > 0 ? Math.floor(input.version) : 1,
    updatedAt: input.updatedAt ?? Date.now(),
  }
}

/**
 * Decrypt and verify a `VaultItemEnvelope` using domain-salted key unwrapping + AES-256-GCM AAD.
 *
 * - In runtime mode (`context.runtimeUrl`), candidate domain salts are derived EXCLUSIVELY from
 *   `context.runtimeUrl` (never reading `envelope.allowedHosts` to compute the key); if the runtime
 *   domain does not match any `hostSlots` salt, key unwrapping fails mathematically.
 * - In Extension Admin mode (`context.adminMode === true`), `canonicalHosts[0]` is used to unwrap
 *   `hostSlots[0]`, which still fails immediately if `allowedHosts` was tampered with.
 *
 * @param envelope Stored or synced encrypted item envelope
 * @param vaultId Active Vault instance UUID
 * @param dek Unlocked 256-bit DEK (`Uint8Array` or base64url string)
 * @param context Required decryption context (`{ runtimeUrl }` or `{ adminMode: true }`)
 * @returns Verified plaintext `VaultSecretPayload`
 */
export async function openVaultItem(envelope: VaultItemEnvelope, vaultId: string, dek: Uint8Array | string, context: OpenVaultItemContext): Promise<VaultSecretPayload> {
  if (!envelope || !isValidVaultSecretKey(envelope.key) || !envelope.iv || !envelope.ct) {
    throw new Error('Malformed VaultItemEnvelope.')
  }
  if (!context || (!context.runtimeUrl && !context.adminMode)) {
    throw new Error('openVaultItem requires either { runtimeUrl } for domain-salted runtime decryption or { adminMode: true }.')
  }

  const canonicalHosts = normalizeAndValidateVaultAllowedHosts(envelope.allowedHosts)
  // Reject unsorted/unnormalized host arrays that deviate from canonical envelope state
  if (canonicalHosts.length !== envelope.allowedHosts.length || canonicalHosts.some((h, idx) => h !== envelope.allowedHosts[idx])) {
    throw new Error(`Vault item "${envelope.key}" allowedHosts failed canonical integrity check.`)
  }

  const wc = getWebCrypto()
  const dekBytes = extractDekBytes(dek)
  let itemCryptoKey: CryptoKey | null = null

  if (Array.isArray(envelope.hostSlots) && envelope.hostSlots.length > 0) {
    const slotAad = buildHostSlotAad(vaultId, envelope.key)
    const saltCandidates = context.runtimeUrl ? deriveCandidateHostPatternsFromRuntimeUrl(context.runtimeUrl) : [canonicalHosts[0]]
    if (saltCandidates.length === 0) {
      throw new Error(`VAULT_HOST_SALT_DENIED: Runtime URL cannot derive a valid domain salt for "${envelope.key}".`)
    }

    for (const candidatePattern of saltCandidates) {
      const slotKek = await deriveDomainSaltedSlotKey(dekBytes, vaultId, envelope.key, candidatePattern)
      for (const slot of envelope.hostSlots) {
        if (!slot?.iv || !slot?.ct) continue
        try {
          const rawItemKey = await wc.subtle.decrypt(
            {
              name: 'AES-GCM',
              iv: toArrayBuffer(base64UrlToBytes(slot.iv)),
              additionalData: toArrayBuffer(slotAad),
            },
            slotKek,
            toArrayBuffer(base64UrlToBytes(slot.ct))
          )
          const itemKeyBytes = new Uint8Array(rawItemKey)
          if (itemKeyBytes.byteLength === KEY_BYTE_LENGTH) {
            itemCryptoKey = await importAesGcmKey(itemKeyBytes)
            break
          }
        } catch {
          // Non-matching domain salt or slot — try next candidate
        }
      }
      if (itemCryptoKey) break
    }

    if (!itemCryptoKey) {
      throw new Error(`VAULT_HOST_SALT_MISMATCH: Domain salt failed to unwrap encryption key for "${envelope.key}".`)
    }
  } else {
    // Legacy v1 envelope fallback (if created prior to v2 hostSlots)
    if (context.runtimeUrl && !doesUrlMatchVaultAllowedHosts(context.runtimeUrl, canonicalHosts)) {
      throw new Error(`VAULT_HOST_DENIED: Runtime URL is not in allowedHosts for "${envelope.key}".`)
    }
    itemCryptoKey = await importAesGcmKey(dekBytes)
  }

  const ivBytes = base64UrlToBytes(envelope.iv)
  const ctBytes = base64UrlToBytes(envelope.ct)
  const aad = buildVaultItemAad({
    vaultId,
    key: envelope.key,
    type: envelope.type,
    allowedHosts: canonicalHosts,
    requireConfirmEachUse: Boolean(envelope.requireConfirmEachUse),
  })

  let plainBuffer: ArrayBuffer
  try {
    plainBuffer = await wc.subtle.decrypt({ name: 'AES-GCM', iv: toArrayBuffer(ivBytes), additionalData: toArrayBuffer(aad) }, itemCryptoKey, toArrayBuffer(ctBytes))
  } catch {
    throw new Error(`Vault item "${envelope.key}" failed AES-256-GCM authentication (corrupted ciphertext, wrong key, or tampered metadata).`)
  }

  const parsed = JSON.parse(new TextDecoder().decode(plainBuffer)) as Partial<VaultSecretPayload>
  if (!parsed || typeof parsed.value !== 'string') {
    throw new Error(`Vault item "${envelope.key}" decrypted to an invalid payload shape.`)
  }
  return {
    label: typeof parsed.label === 'string' && parsed.label.trim() ? parsed.label.trim() : envelope.labelHint || envelope.key,
    ...(typeof parsed.username === 'string' && parsed.username.length > 0 ? { username: parsed.username } : {}),
    value: parsed.value,
    ...(typeof parsed.note === 'string' && parsed.note.length > 0 ? { note: parsed.note } : {}),
  }
}

/**
 * Compute a deterministic zero-knowledge Proof-of-Possession token for a paired `MKV1-...` Vault Key.
 * Allows an already-paired device to prove to `/api/v1/vault` that it possesses the 256-bit `Vault Key`
 * during silent background sync without revealing the `Vault Key`, `Master Passphrase`, or `DEK`.
 * @param vaultKey Formatted `MKV1-...` Vault Key
 * @param vaultId Active Vault instance UUID
 * @returns Base64url-encoded 32-byte HMAC-SHA256 proof string
 */
export async function computeVaultKeyProof(vaultKey: string, vaultId: string): Promise<string> {
  const wc = getWebCrypto()
  const keyBytes = parseVaultKeyBytes(vaultKey)
  const hmacKey = await wc.subtle.importKey('raw', toArrayBuffer(keyBytes), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const data = new TextEncoder().encode(`magky:vault-pop:v1|${vaultId.trim()}`)
  const sig = new Uint8Array(await wc.subtle.sign('HMAC', hmacKey, toArrayBuffer(data)))
  return bytesToBase64Url(sig)
}

/**
 * Hash a `X-Magky-Vault-Key-Proof` token with SHA-256 for server-side verification storage.
 * @param proof Base64url proof token produced by `computeVaultKeyProof`
 * @returns Base64url-encoded SHA-256 digest
 */
export async function hashVaultKeyProof(proof: string): Promise<string> {
  const wc = getWebCrypto()
  const data = new TextEncoder().encode(`magky:vault-pop-hash:v1|${proof.trim()}`)
  const digest = new Uint8Array(await wc.subtle.digest('SHA-256', toArrayBuffer(data)))
  return bytesToBase64Url(digest)
}

async function deriveHardwarePasskeyKek(secretBytes: Uint8Array, vaultId: string, credentialId: string): Promise<CryptoKey> {
  if (secretBytes.byteLength < 16) {
    throw new Error('Hardware secret key material must be at least 16 bytes.')
  }
  const wc = getWebCrypto()
  const hmacKey = await wc.subtle.importKey('raw', toArrayBuffer(secretBytes), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const context = new TextEncoder().encode(`magky:vault-passkey-kek:v1|${vaultId}|${credentialId}`)
  const derived = new Uint8Array(await wc.subtle.sign('HMAC', hmacKey, toArrayBuffer(context)))
  return wc.subtle.importKey('raw', toArrayBuffer(derived), { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
}

/**
 * Wrap the 256-bit `DEK` using hardware-derived or locally sealed WebAuthn key material.
 * @param params `vaultId`, WebAuthn `credentialId`, unlocked `dekBase64Url`, and 32-byte `secretBytes`
 * @returns `{ iv, ct }` Base64url-encoded AES-256-GCM envelope
 */
export async function wrapVaultDekWithHardwareSecret(params: {
  vaultId: string
  credentialId: string
  dekBase64Url: string
  secretBytes: Uint8Array
}): Promise<{ iv: string; ct: string }> {
  const wc = getWebCrypto()
  const dekBytes = base64UrlToBytes(params.dekBase64Url)
  if (dekBytes.byteLength !== KEY_BYTE_LENGTH) {
    throw new Error('Invalid 256-bit DEK byte length.')
  }
  const kek = await deriveHardwarePasskeyKek(params.secretBytes, params.vaultId, params.credentialId)
  const iv = wc.getRandomValues(new Uint8Array(IV_BYTE_LENGTH))
  const aad = new TextEncoder().encode(`magky:vault-passkey-dek:v1|${params.vaultId}|${params.credentialId}`)
  const ct = new Uint8Array(await wc.subtle.encrypt({ name: 'AES-GCM', iv: toArrayBuffer(iv), additionalData: toArrayBuffer(aad) }, kek, toArrayBuffer(dekBytes)))
  return {
    iv: bytesToBase64Url(iv),
    ct: bytesToBase64Url(ct),
  }
}

/**
 * Unwrap the 256-bit `DEK` using hardware-derived or locally sealed WebAuthn key material.
 * @param params `vaultId`, WebAuthn `credentialId`, `{ iv, ct }`, and 32-byte `secretBytes`
 * @returns Unwrapped `dekBase64Url` string
 */
export async function unwrapVaultDekWithHardwareSecret(params: { vaultId: string; credentialId: string; iv: string; ct: string; secretBytes: Uint8Array }): Promise<string> {
  const wc = getWebCrypto()
  const kek = await deriveHardwarePasskeyKek(params.secretBytes, params.vaultId, params.credentialId)
  const ivBytes = base64UrlToBytes(params.iv)
  const ctBytes = base64UrlToBytes(params.ct)
  const aad = new TextEncoder().encode(`magky:vault-passkey-dek:v1|${params.vaultId}|${params.credentialId}`)
  let plain: ArrayBuffer
  try {
    plain = await wc.subtle.decrypt({ name: 'AES-GCM', iv: toArrayBuffer(ivBytes), additionalData: toArrayBuffer(aad) }, kek, toArrayBuffer(ctBytes))
  } catch {
    throw new Error('WebAuthn device key failed to unwrap Vault DEK.')
  }
  const dekBytes = new Uint8Array(plain)
  if (dekBytes.byteLength !== KEY_BYTE_LENGTH) {
    throw new Error('Unwrapped DEK length is invalid.')
  }
  return bytesToBase64Url(dekBytes)
}
