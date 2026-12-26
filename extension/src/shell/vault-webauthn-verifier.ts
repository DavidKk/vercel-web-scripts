/**
 * Pure Web Crypto (`crypto.subtle`) WebAuthn challenge manager & assertion signature verifier
 * for Extension Background (`vault-manager.ts`).
 *
 * Supports both COSE `-7` (ES256 / ECDSA P-256 SHA-256, ASN.1 DER -> IEEE P1363 conversion)
 * and COSE `-257` (RS256 / RSASSA-PKCS1-v1_5 SHA-256), enforcing single-use 60s challenges,
 * extension origin binding, and `UP=1` + `UV=1` authenticator flags.
 */

import { base64UrlToBytes, bytesToBase64Url } from '@shared/vault/vault-crypto'

const CHALLENGE_TTL_MS = 60_000
const MAX_ACTIVE_CHALLENGES = 16

interface PendingWebAuthnChallenge {
  id: string
  challenge: string
  prfSalt: string
  purpose: 'register' | 'unlock'
  expectedOrigin: string
  expiresAt: number
}

const activeChallenges = new Map<string, PendingWebAuthnChallenge>()

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  return copy.buffer
}

function pruneExpiredChallenges(now = Date.now()): void {
  for (const [id, entry] of activeChallenges.entries()) {
    if (entry.expiresAt <= now) {
      activeChallenges.delete(id)
    }
  }
  while (activeChallenges.size >= MAX_ACTIVE_CHALLENGES) {
    const oldestKey = activeChallenges.keys().next().value
    if (!oldestKey) break
    activeChallenges.delete(oldestKey)
  }
}

/**
 * Resolve the canonical `chrome-extension://<id>` origin (without trailing slash).
 * @param fallbackOrigin Optional fallback origin for unit test environments
 * @returns Canonical origin string
 */
export function resolveExtensionWebAuthnOrigin(fallbackOrigin = 'chrome-extension://local-test'): string {
  if (typeof chrome !== 'undefined' && typeof chrome.runtime?.getURL === 'function') {
    const root = chrome.runtime.getURL('')
    if (root) {
      return root.replace(/\/+$/, '')
    }
  }
  if (typeof location !== 'undefined' && location.origin && location.origin !== 'null') {
    return location.origin.replace(/\/+$/, '')
  }
  return fallbackOrigin
}

/**
 * Issue a single-use 60-second cryptographic WebAuthn challenge for device registration or unlock.
 * @param purpose `'register'` or `'unlock'`
 * @param expectedOriginOverride Optional explicit origin override (for tests)
 * @returns Challenge descriptor `{ challengeId, challenge, prfSalt }`
 */
export function issueVaultWebAuthnChallenge(purpose: 'register' | 'unlock', expectedOriginOverride?: string): { challengeId: string; challenge: string; prfSalt: string } {
  const now = Date.now()
  pruneExpiredChallenges(now)

  const id = `wac_${now}_${bytesToBase64Url(crypto.getRandomValues(new Uint8Array(8)))}`
  const challenge = bytesToBase64Url(crypto.getRandomValues(new Uint8Array(32)))
  const prfSalt = bytesToBase64Url(crypto.getRandomValues(new Uint8Array(32)))
  activeChallenges.set(id, {
    id,
    challenge,
    prfSalt,
    purpose,
    expectedOrigin: expectedOriginOverride ?? resolveExtensionWebAuthnOrigin(),
    expiresAt: now + CHALLENGE_TTL_MS,
  })
  return { challengeId: id, challenge, prfSalt }
}

/**
 * Consume and validate a previously issued single-use WebAuthn challenge against `clientDataJSON`.
 * @param params `challengeId`, expected `purpose`, `expectedType`, and Base64url `clientDataJSON`
 * @returns Consumed challenge record (throws on replay, expiry, challenge mismatch, or origin mismatch)
 */
export function consumeAndVerifyWebAuthnClientData(params: {
  challengeId: string
  purpose: 'register' | 'unlock'
  expectedType: 'webauthn.create' | 'webauthn.get'
  clientDataJSON: string
}): PendingWebAuthnChallenge {
  const now = Date.now()
  pruneExpiredChallenges(now)
  const record = activeChallenges.get(params.challengeId)
  activeChallenges.delete(params.challengeId)

  if (!record || record.expiresAt <= now) {
    throw new Error('WebAuthn challenge expired or already used. Please try again.')
  }
  if (record.purpose !== params.purpose) {
    throw new Error('WebAuthn challenge purpose mismatch.')
  }

  const decodedText = new TextDecoder().decode(base64UrlToBytes(params.clientDataJSON))
  let parsed: { type?: unknown; challenge?: unknown; origin?: unknown }
  try {
    parsed = JSON.parse(decodedText) as { type?: unknown; challenge?: unknown; origin?: unknown }
  } catch {
    throw new Error('Malformed WebAuthn clientDataJSON.')
  }

  if (parsed.type !== params.expectedType) {
    throw new Error(`Unexpected WebAuthn clientData type "${String(parsed.type)}".`)
  }
  if (parsed.challenge !== record.challenge) {
    throw new Error('WebAuthn challenge verification failed.')
  }
  const actualOrigin = typeof parsed.origin === 'string' ? parsed.origin.replace(/\/+$/, '') : ''
  if (actualOrigin !== record.expectedOrigin) {
    throw new Error(`WebAuthn origin mismatch (expected ${record.expectedOrigin}, received ${actualOrigin}).`)
  }

  return record
}

/**
 * Convert an ASN.1 DER-encoded ECDSA P-256 signature into a 64-byte IEEE P1363 (`r || s`) buffer
 * accepted by Web Crypto `crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' })`.
 * @param der Raw DER signature bytes returned by `AuthenticatorAssertionResponse.signature`
 * @returns 64-byte `Uint8Array` (`r` 32B big-endian + `s` 32B big-endian)
 */
export function convertDerEcdsaSignatureToP1363(der: Uint8Array): Uint8Array {
  if (der.length < 8 || der[0] !== 0x30) {
    throw new Error('Invalid ASN.1 DER ECDSA signature header.')
  }
  let offset = 1
  let seqLen = der[offset]
  offset += 1
  if ((seqLen & 0x80) !== 0) {
    const lenBytes = seqLen & 0x7f
    if (lenBytes === 0 || lenBytes > 2 || offset + lenBytes > der.length) {
      throw new Error('Invalid DER sequence length.')
    }
    seqLen = 0
    for (let i = 0; i < lenBytes; i += 1) {
      seqLen = (seqLen << 8) | der[offset + i]
    }
    offset += lenBytes
  }

  const readInt32 = (): Uint8Array => {
    if (offset + 2 > der.length || der[offset] !== 0x02) {
      throw new Error('Invalid DER integer tag in ECDSA signature.')
    }
    const intLen = der[offset + 1]
    offset += 2
    if (offset + intLen > der.length || intLen < 1 || intLen > 33) {
      throw new Error('Invalid DER integer length in ECDSA signature.')
    }
    let slice = der.slice(offset, offset + intLen)
    offset += intLen
    while (slice.length > 32 && slice[0] === 0x00) {
      slice = slice.slice(1)
    }
    if (slice.length > 32) {
      throw new Error('ECDSA P-256 integer exceeds 32 bytes.')
    }
    const padded = new Uint8Array(32)
    padded.set(slice, 32 - slice.length)
    return padded
  }

  const r = readInt32()
  const s = readInt32()
  const out = new Uint8Array(64)
  out.set(r, 0)
  out.set(s, 32)
  return out
}

/**
 * Cryptographically verify a WebAuthn `AuthenticatorAssertionResponse` (`UP=1`, `UV=1`, SPKI signature).
 * @param params SPKI public key, COSE algorithm (`-7` or `-257`), and Base64url assertion buffers
 * @returns True when the hardware/biometric assertion signature is authentic
 */
export async function verifyWebAuthnAssertionSignature(params: {
  spkiPublicKeyBase64Url: string
  coseAlg: number
  authenticatorDataBase64Url: string
  clientDataJSONBase64Url: string
  signatureBase64Url: string
}): Promise<boolean> {
  const authData = base64UrlToBytes(params.authenticatorDataBase64Url)
  if (authData.length < 37) {
    throw new Error('WebAuthn authenticatorData is truncated.')
  }

  const flags = authData[32]
  const userPresent = (flags & 0x01) !== 0
  const userVerified = (flags & 0x04) !== 0
  if (!userPresent || !userVerified) {
    throw new Error('WebAuthn biometric / user verification (UV) was not satisfied.')
  }

  const clientDataBytes = base64UrlToBytes(params.clientDataJSONBase64Url)
  const clientDataHash = new Uint8Array(await crypto.subtle.digest('SHA-256', toArrayBuffer(clientDataBytes)))
  const signedPayload = new Uint8Array(authData.length + clientDataHash.length)
  signedPayload.set(authData, 0)
  signedPayload.set(clientDataHash, authData.length)

  const spkiBytes = base64UrlToBytes(params.spkiPublicKeyBase64Url)
  const rawSig = base64UrlToBytes(params.signatureBase64Url)

  if (params.coseAlg === -7) {
    const pubKey = await crypto.subtle.importKey('spki', toArrayBuffer(spkiBytes), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify'])
    const p1363Sig = convertDerEcdsaSignatureToP1363(rawSig)
    return crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pubKey, toArrayBuffer(p1363Sig), toArrayBuffer(signedPayload))
  }

  if (params.coseAlg === -257) {
    const pubKey = await crypto.subtle.importKey('spki', toArrayBuffer(spkiBytes), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify'])
    return crypto.subtle.verify({ name: 'RSASSA-PKCS1-v1_5' }, pubKey, toArrayBuffer(rawSig), toArrayBuffer(signedPayload))
  }

  throw new Error(`Unsupported WebAuthn COSE algorithm: ${params.coseAlg}`)
}
