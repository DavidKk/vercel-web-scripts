/**
 * Extension-local Web Crypto AES-256-GCM credential vault (modeled after YGGIT's `credential-vault.ts`).
 *
 * Security model:
 * - Stores a non-extractable 256-bit AES-GCM `CryptoKey` inside the extension-origin IndexedDB (`magky-vault`).
 * - Seals secrets with a random 12-byte IV and AAD binding (`context`) before persisting to `chrome.storage.local`.
 * - Prevents plaintext API keys / access tokens / refresh tokens from appearing in `chrome.storage.local`
 *   inspection, dumps, or accidental logs.
 * - Backward compatible: `openExtensionSecret()` returns legacy plaintext strings untouched so existing
 *   installations migrate seamlessly on the next write.
 * - Gracefully degrades when Web Crypto / IndexedDB is unavailable (e.g. Jest unit tests).
 */

export interface SealedExtensionSecret {
  __magkySealed: 1
  iv: string
  ct: string
}

const VAULT_DB_NAME = 'magky-vault'
const VAULT_DB_VERSION = 1
const VAULT_STORE_NAME = 'keys'
const MASTER_KEY_ID = 'master-aes-gcm-v1'
const IV_BYTES = 12

let masterKeyPromise: Promise<CryptoKey | null> | null = null

function canUseVault(): boolean {
  return typeof indexedDB !== 'undefined' && typeof crypto !== 'undefined' && typeof crypto.subtle !== 'undefined' && typeof crypto.getRandomValues === 'function'
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i])
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function base64UrlToBytes(encoded: string): Uint8Array {
  const padded = encoded.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (encoded.length % 4)) % 4)
  const binary = atob(padded)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i)
  }
  return bytes
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  return copy.buffer
}

function openVaultDb(): Promise<IDBDatabase | null> {
  if (!canUseVault()) return Promise.resolve(null)
  return new Promise<IDBDatabase | null>((resolve) => {
    try {
      const req = indexedDB.open(VAULT_DB_NAME, VAULT_DB_VERSION)
      req.onupgradeneeded = () => {
        const db = req.result
        if (!db.objectStoreNames.contains(VAULT_STORE_NAME)) {
          db.createObjectStore(VAULT_STORE_NAME, { keyPath: 'id' })
        }
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => resolve(null)
      req.onblocked = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
}

async function loadOrCreateMasterKey(): Promise<CryptoKey | null> {
  if (!canUseVault()) return null
  if (masterKeyPromise) return masterKeyPromise

  masterKeyPromise = (async (): Promise<CryptoKey | null> => {
    const db = await openVaultDb()
    if (!db) return null

    const existing = await new Promise<CryptoKey | null>((resolve) => {
      try {
        const tx = db.transaction(VAULT_STORE_NAME, 'readonly')
        const req = tx.objectStore(VAULT_STORE_NAME).get(MASTER_KEY_ID)
        req.onsuccess = () => {
          const rec = req.result as { key?: CryptoKey } | undefined
          resolve(rec?.key ?? null)
        }
        req.onerror = () => resolve(null)
      } catch {
        resolve(null)
      }
    })
    if (existing) {
      return existing
    }

    try {
      const generated = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
      await new Promise<void>((resolve) => {
        try {
          const tx = db.transaction(VAULT_STORE_NAME, 'readwrite')
          tx.objectStore(VAULT_STORE_NAME).put({ id: MASTER_KEY_ID, key: generated, createdAt: Date.now() })
          tx.oncomplete = () => resolve()
          tx.onerror = () => resolve()
        } catch {
          resolve()
        }
      })
      return generated
    } catch {
      return null
    }
  })()

  return masterKeyPromise
}

/**
 * Type guard checking whether a persisted value is a sealed AES-256-GCM envelope.
 */
export function isSealedExtensionSecret(value: unknown): value is SealedExtensionSecret {
  if (!value || typeof value !== 'object') return false
  const rec = value as Partial<SealedExtensionSecret>
  return rec.__magkySealed === 1 && typeof rec.iv === 'string' && rec.iv.length > 0 && typeof rec.ct === 'string' && rec.ct.length > 0
}

/**
 * Encrypt a plaintext secret string into a versioned envelope bound to `aadContext`.
 * Falls back to returning plaintext only when Web Crypto / IndexedDB is unavailable (e.g. Node unit tests).
 */
export async function sealExtensionSecret(plaintext: string, aadContext: string): Promise<SealedExtensionSecret | string> {
  if (!plaintext) return ''
  const key = await loadOrCreateMasterKey()
  if (!key) {
    return plaintext
  }
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES))
  const aad = new TextEncoder().encode(`magky:ext:${aadContext}`)
  const data = new TextEncoder().encode(plaintext)
  const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: toArrayBuffer(iv), additionalData: toArrayBuffer(aad) }, key, toArrayBuffer(data))
  return {
    __magkySealed: 1,
    iv: bytesToBase64Url(iv),
    ct: bytesToBase64Url(new Uint8Array(cipher)),
  }
}

/**
 * Decrypt a sealed envelope using the extension-local master key.
 * Transparently returns legacy plaintext strings so upgrades never lose credentials.
 * Returns `null` when decryption fails (e.g. tampered payload or missing key).
 */
export async function openExtensionSecret(value: unknown, aadContext: string): Promise<string | null> {
  if (typeof value === 'string') {
    return value || null
  }
  if (!isSealedExtensionSecret(value)) {
    return null
  }
  const key = await loadOrCreateMasterKey()
  if (!key) {
    return null
  }
  try {
    const iv = base64UrlToBytes(value.iv)
    const ct = base64UrlToBytes(value.ct)
    const aad = new TextEncoder().encode(`magky:ext:${aadContext}`)
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: toArrayBuffer(iv), additionalData: toArrayBuffer(aad) }, key, toArrayBuffer(ct))
    return new TextDecoder().decode(plain)
  } catch {
    return null
  }
}
