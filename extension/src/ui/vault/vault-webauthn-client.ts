/**
 * Browser-side WebAuthn (`navigator.credentials`) helper for Magky Secret Vault
 * across `admin.html#vault/settings`, `admin.html#vault`, and `sidepanel.html`.
 *
 * Uses WebAuthn `prf` extension when the authenticator produces hardware key material directly,
 * and falls back seamlessly to SPKI ES256/RS256 verified assertions (`mode: 'local-assertion'`)
 * so Touch ID, Face ID, Windows Hello, and YubiKey all work in a single biometric touch.
 */

import { sendShellMessage } from '@ext/shared/messages'
import { base64UrlToBytes, bytesToBase64Url } from '@shared/vault/vault-crypto'
import type { VaultStatusSnapshot } from '@shared/vault/vault-types'

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  return copy.buffer
}

function bufferToBase64Url(buf: ArrayBuffer | ArrayBufferView): string {
  if (buf instanceof ArrayBuffer) {
    return bytesToBase64Url(new Uint8Array(buf))
  }
  return bytesToBase64Url(new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength))
}

interface PrfExtensionOutput {
  prf?: {
    enabled?: boolean
    results?: {
      first?: ArrayBuffer
    }
  }
}

/**
 * Check whether the current browser context supports WebAuthn `PublicKeyCredential`.
 * @returns True when `navigator.credentials.create` and `PublicKeyCredential` are available
 */
export function isVaultWebAuthnSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.PublicKeyCredential !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    typeof navigator.credentials?.create === 'function' &&
    typeof navigator.credentials?.get === 'function'
  )
}

/**
 * Register a new WebAuthn device key on an unlocked Vault (Touch ID / Windows Hello / YubiKey).
 * @param label Human-readable device label (e.g. `MacBook Touch ID`)
 * @returns Updated `VaultStatusSnapshot`
 */
export async function registerVaultWebAuthnDevice(label: string): Promise<VaultStatusSnapshot> {
  if (!isVaultWebAuthnSupported()) {
    throw new Error('WebAuthn is not supported in this browser context.')
  }

  const beginRes = await sendShellMessage({
    type: 'VAULT_WEBAUTHN_BEGIN_CHALLENGE',
    details: { purpose: 'register' },
  })
  if (!beginRes.ok || !('vaultWebAuthnChallenge' in beginRes) || !beginRes.vaultWebAuthnChallenge) {
    throw new Error(!beginRes.ok ? beginRes.error : 'Failed to start WebAuthn registration challenge.')
  }

  const { challengeId, challenge, prfSalt, vaultId, passkeys } = beginRes.vaultWebAuthnChallenge
  const prfSaltBytes = base64UrlToBytes(prfSalt)
  const userIdBytes = new TextEncoder().encode(`magky-vault:${vaultId}`).slice(0, 64)
  const displayLabel = label.trim() || 'Magky Device Key'

  const created = (await navigator.credentials.create({
    publicKey: {
      challenge: toArrayBuffer(base64UrlToBytes(challenge)),
      rp: { name: 'Magky Credential Vault' },
      user: {
        id: toArrayBuffer(userIdBytes),
        name: `vault-${vaultId.slice(0, 8)}`,
        displayName: displayLabel,
      },
      pubKeyCredParams: [
        { type: 'public-key', alg: -7 },
        { type: 'public-key', alg: -257 },
      ],
      excludeCredentials: passkeys.map((pk) => ({
        type: 'public-key' as const,
        id: toArrayBuffer(base64UrlToBytes(pk.id)),
      })),
      authenticatorSelection: {
        userVerification: 'required',
        residentKey: 'preferred',
      },
      timeout: 60_000,
      extensions: {
        prf: {
          eval: {
            first: toArrayBuffer(prfSaltBytes),
          },
        },
      } as AuthenticationExtensionsClientInputs,
    },
  })) as PublicKeyCredential | null

  if (!created) {
    throw new Error('WebAuthn registration was cancelled.')
  }

  const attResp = created.response as AuthenticatorAttestationResponse
  const extResults = created.getClientExtensionResults() as unknown as PrfExtensionOutput
  const prfFirst = extResults?.prf?.results?.first
  const spkiBuf = typeof attResp.getPublicKey === 'function' ? attResp.getPublicKey() : null
  const coseAlg = typeof attResp.getPublicKeyAlgorithm === 'function' ? attResp.getPublicKeyAlgorithm() : undefined
  const transports = typeof attResp.getTransports === 'function' ? attResp.getTransports() : undefined

  const finishRes = await sendShellMessage({
    type: 'VAULT_WEBAUTHN_FINISH_REGISTER',
    details: {
      challengeId,
      credentialId: bufferToBase64Url(created.rawId),
      label: displayLabel,
      clientDataJSON: bufferToBase64Url(attResp.clientDataJSON),
      ...(prfFirst ? { prfOutput: bufferToBase64Url(prfFirst) } : {}),
      ...(spkiBuf ? { spkiPublicKey: bufferToBase64Url(spkiBuf) } : {}),
      ...(typeof coseAlg === 'number' ? { coseAlg } : {}),
      ...(Array.isArray(transports) ? { transports } : {}),
    },
  })

  if (!finishRes.ok || !('vaultStatus' in finishRes) || !finishRes.vaultStatus) {
    throw new Error(!finishRes.ok ? finishRes.error : 'Failed to save WebAuthn device key.')
  }
  return finishRes.vaultStatus
}

/**
 * Unlock the paired local Secret Vault via WebAuthn biometric / security key assertion.
 * @returns Unlocked `VaultStatusSnapshot`
 */
export async function unlockVaultWithWebAuthn(): Promise<VaultStatusSnapshot> {
  if (!isVaultWebAuthnSupported()) {
    throw new Error('WebAuthn is not supported in this browser context.')
  }

  const beginRes = await sendShellMessage({
    type: 'VAULT_WEBAUTHN_BEGIN_CHALLENGE',
    details: { purpose: 'unlock' },
  })
  if (!beginRes.ok || !('vaultWebAuthnChallenge' in beginRes) || !beginRes.vaultWebAuthnChallenge) {
    throw new Error(!beginRes.ok ? beginRes.error : 'Failed to start WebAuthn unlock challenge.')
  }

  const { challengeId, challenge, passkeys } = beginRes.vaultWebAuthnChallenge
  const evalByCredential: Record<string, { first: ArrayBuffer }> = {}
  let hasPrfCreds = false
  for (const pk of passkeys) {
    if (pk.mode === 'prf' && pk.prfSalt) {
      evalByCredential[pk.id] = { first: toArrayBuffer(base64UrlToBytes(pk.prfSalt)) }
      hasPrfCreds = true
    }
  }

  const assertion = (await navigator.credentials.get({
    publicKey: {
      challenge: toArrayBuffer(base64UrlToBytes(challenge)),
      allowCredentials: passkeys.map((pk) => ({
        type: 'public-key' as const,
        id: toArrayBuffer(base64UrlToBytes(pk.id)),
        ...(pk.transports && pk.transports.length > 0 ? { transports: pk.transports as AuthenticatorTransport[] } : {}),
      })),
      userVerification: 'required',
      timeout: 60_000,
      ...(hasPrfCreds
        ? {
            extensions: {
              prf: {
                evalByCredential,
              },
            } as AuthenticationExtensionsClientInputs,
          }
        : {}),
    },
  })) as PublicKeyCredential | null

  if (!assertion) {
    throw new Error('WebAuthn authentication was cancelled.')
  }

  const assertResp = assertion.response as AuthenticatorAssertionResponse
  const extResults = assertion.getClientExtensionResults() as unknown as PrfExtensionOutput
  const prfFirst = extResults?.prf?.results?.first

  const unlockRes = await sendShellMessage({
    type: 'VAULT_WEBAUTHN_UNLOCK',
    details: {
      challengeId,
      credentialId: bufferToBase64Url(assertion.rawId),
      clientDataJSON: bufferToBase64Url(assertResp.clientDataJSON),
      authenticatorData: bufferToBase64Url(assertResp.authenticatorData),
      signature: bufferToBase64Url(assertResp.signature),
      ...(prfFirst ? { prfOutput: bufferToBase64Url(prfFirst) } : {}),
    },
  })

  if (!unlockRes.ok || !('vaultStatus' in unlockRes) || !unlockRes.vaultStatus) {
    throw new Error(!unlockRes.ok ? unlockRes.error : 'WebAuthn unlock failed.')
  }
  return unlockRes.vaultStatus
}
