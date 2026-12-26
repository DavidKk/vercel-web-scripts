import {
  beginVaultTotpSetup,
  beginVaultWebAuthnChallenge,
  completeVaultWebAuthnUnlock,
  confirmVaultTotpSetup,
  finishVaultWebAuthnRegistration,
  getVaultStatus,
  lockVaultSession,
  readVaultItemForAdmin,
  resetVaultCompletely,
  setupNewVault,
  unlockVaultSession,
  unlockVaultWithTotp,
  upsertVaultSecretItem,
} from '@ext/shell/vault-manager'
import { bytesToBase64Url } from '@shared/vault/vault-crypto'
import { computeVaultTotpCode } from '@shared/vault/vault-totp'

const TEST_ORIGIN = 'chrome-extension://iekcknoimjkbjoggncmlnhikfpmpfpfe'

function installChromeStorageMock() {
  const localBag = new Map<string, unknown>()
  const sessionBag = new Map<string, unknown>()

  const makeArea = (bag: Map<string, unknown>) => ({
    get: jest.fn(async (keys?: string | string[] | null) => {
      if (!keys) return Object.fromEntries(bag.entries())
      const list = Array.isArray(keys) ? keys : [keys]
      const out: Record<string, unknown> = {}
      for (const k of list) {
        if (bag.has(k)) out[k] = bag.get(k)
      }
      return out
    }),
    set: jest.fn(async (items: Record<string, unknown>) => {
      for (const [k, v] of Object.entries(items)) {
        bag.set(k, JSON.parse(JSON.stringify(v)))
      }
    }),
    remove: jest.fn(async (keys: string | string[]) => {
      for (const k of Array.isArray(keys) ? keys : [keys]) {
        bag.delete(k)
      }
    }),
  })

  ;(globalThis as Record<string, unknown>).chrome = {
    runtime: {
      getURL: (p = '') => `${TEST_ORIGIN}/${p.replace(/^\/+/, '')}`,
    },
    storage: {
      local: makeArea(localBag),
      session: makeArea(sessionBag),
    },
    tabs: {
      sendMessage: jest.fn(async () => undefined),
    },
  }
}

/** Convert Web Crypto IEEE P1363 64-byte (`r || s`) ECDSA signature into ASN.1 DER as produced by WebAuthn authenticators. */
function p1363ToDerEcdsa(p1363: Uint8Array): Uint8Array {
  const encodeInt = (raw32: Uint8Array): Uint8Array => {
    let start = 0
    while (start < raw32.length - 1 && raw32[start] === 0) {
      start += 1
    }
    const trimmed = raw32.slice(start)
    const needsPad = (trimmed[0] & 0x80) !== 0
    const out = new Uint8Array(2 + trimmed.length + (needsPad ? 1 : 0))
    out[0] = 0x02
    out[1] = trimmed.length + (needsPad ? 1 : 0)
    if (needsPad) {
      out[2] = 0x00
      out.set(trimmed, 3)
    } else {
      out.set(trimmed, 2)
    }
    return out
  }
  const rDer = encodeInt(p1363.slice(0, 32))
  const sDer = encodeInt(p1363.slice(32, 64))
  const seq = new Uint8Array(2 + rDer.length + sDer.length)
  seq[0] = 0x30
  seq[1] = rDer.length + sDer.length
  seq.set(rDer, 2)
  seq.set(sDer, 2 + rDer.length)
  return seq
}

describe('Vault parallel multi-lock unlock (WebAuthn PRF / ES256 assertion + TOTP 5-strike quick-unlock)', () => {
  beforeEach(() => {
    installChromeStorageMock()
  })

  afterEach(async () => {
    await resetVaultCompletely({ purgeCloud: false })
  })

  it('should unlock directly with WebAuthn PRF or 6-digit TOTP independently without requiring Master Passphrase', async () => {
    await setupNewVault('master-pass-999')
    await upsertVaultSecretItem({
      key: 'corp.sso',
      type: 'login',
      allowedHosts: ['sso.corp.test'],
      syncEnabled: false,
      payload: { username: 'alice', value: 'top-secret-pw' },
    })

    // 1. Register a PRF WebAuthn device key
    const regChallenge = await beginVaultWebAuthnChallenge('register', TEST_ORIGIN)
    const hardwarePrfSecret = crypto.getRandomValues(new Uint8Array(32))
    const regClientData = bytesToBase64Url(
      new TextEncoder().encode(
        JSON.stringify({
          type: 'webauthn.create',
          challenge: regChallenge.challenge,
          origin: TEST_ORIGIN,
        })
      )
    )
    const afterPasskey = await finishVaultWebAuthnRegistration({
      challengeId: regChallenge.challengeId,
      credentialId: 'cred_mac_touch_id',
      label: 'MacBook Touch ID',
      clientDataJSON: regClientData,
      prfOutput: bytesToBase64Url(hardwarePrfSecret),
    })
    expect(afterPasskey.passkeys).toHaveLength(1)
    expect(afterPasskey.passkeys?.[0].mode).toBe('prf')

    // 2. Also enable TOTP 2FA on the same Vault
    const draft = await beginVaultTotpSetup()
    const liveCode = await computeVaultTotpCode(draft.secret)
    const { recoveryCodes, status: afterTotp } = await confirmVaultTotpSetup(liveCode)
    expect(recoveryCodes).toHaveLength(8)
    expect(afterTotp.totpEnabled).toBe(true)
    expect(afterTotp.totpQuickUnlockAvailable).toBe(true)

    // 3. Lock Vault -> Unlock with ONLY WebAuthn PRF (no passphrase, no TOTP required!)
    await lockVaultSession()
    expect((await getVaultStatus()).state).toBe('locked')

    const unlockChal = await beginVaultWebAuthnChallenge('unlock', TEST_ORIGIN)
    const unlockClientData = bytesToBase64Url(
      new TextEncoder().encode(
        JSON.stringify({
          type: 'webauthn.get',
          challenge: unlockChal.challenge,
          origin: TEST_ORIGIN,
        })
      )
    )
    const unlockedByWebAuthn = await completeVaultWebAuthnUnlock({
      challengeId: unlockChal.challengeId,
      credentialId: 'cred_mac_touch_id',
      clientDataJSON: unlockClientData,
      authenticatorData: bytesToBase64Url(new Uint8Array(37)),
      signature: bytesToBase64Url(new Uint8Array(64)),
      prfOutput: bytesToBase64Url(hardwarePrfSecret),
    })
    expect(unlockedByWebAuthn.state).toBe('unlocked')
    const decryptedA = await readVaultItemForAdmin('corp.sso')
    expect(decryptedA.payload.value).toBe('top-secret-pw')

    // 4. Lock Vault again -> Unlock with ONLY 6-digit TOTP code (no passphrase, no WebAuthn required!)
    await lockVaultSession()
    const nextTotpCode = await computeVaultTotpCode(draft.secret)
    const unlockedByTotp = await unlockVaultWithTotp(nextTotpCode)
    expect(unlockedByTotp.state).toBe('unlocked')
    const decryptedB = await readVaultItemForAdmin('corp.sso')
    expect(decryptedB.payload.value).toBe('top-secret-pw')
  })

  it('should verify real ECDSA P-256 (ES256) WebAuthn signatures in local-assertion fallback mode and reject tampered assertions', async () => {
    await setupNewVault('master-pass-es256')
    const keyPair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
    const spkiBuf = new Uint8Array(await crypto.subtle.exportKey('spki', keyPair.publicKey))

    const regChal = await beginVaultWebAuthnChallenge('register', TEST_ORIGIN)
    const regClientData = bytesToBase64Url(new TextEncoder().encode(JSON.stringify({ type: 'webauthn.create', challenge: regChal.challenge, origin: TEST_ORIGIN })))
    const status = await finishVaultWebAuthnRegistration({
      challengeId: regChal.challengeId,
      credentialId: 'cred_yubikey_es256',
      label: 'YubiKey 5C',
      clientDataJSON: regClientData,
      spkiPublicKey: bytesToBase64Url(spkiBuf),
      coseAlg: -7,
    })
    expect(status.passkeys?.[0].mode).toBe('local-assertion')

    await lockVaultSession()

    // Sign a real WebAuthn assertion with UP=1 (0x01) and UV=1 (0x04)
    const unlockChal = await beginVaultWebAuthnChallenge('unlock', TEST_ORIGIN)
    const clientDataBytes = new TextEncoder().encode(JSON.stringify({ type: 'webauthn.get', challenge: unlockChal.challenge, origin: TEST_ORIGIN }))
    const authData = new Uint8Array(37)
    authData[32] = 0x05 // UP | UV
    const clientDataHash = new Uint8Array(await crypto.subtle.digest('SHA-256', clientDataBytes))
    const signedPayload = new Uint8Array(authData.length + clientDataHash.length)
    signedPayload.set(authData, 0)
    signedPayload.set(clientDataHash, authData.length)

    const p1363Sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, keyPair.privateKey, signedPayload))
    const derSig = p1363ToDerEcdsa(p1363Sig)

    const unlocked = await completeVaultWebAuthnUnlock({
      challengeId: unlockChal.challengeId,
      credentialId: 'cred_yubikey_es256',
      clientDataJSON: bytesToBase64Url(clientDataBytes),
      authenticatorData: bytesToBase64Url(authData),
      signature: bytesToBase64Url(derSig),
    })
    expect(unlocked.state).toBe('unlocked')

    // Tampered signature or missing UV flag must be rejected
    await lockVaultSession()
    const badChal = await beginVaultWebAuthnChallenge('unlock', TEST_ORIGIN)
    const badClientBytes = new TextEncoder().encode(JSON.stringify({ type: 'webauthn.get', challenge: badChal.challenge, origin: TEST_ORIGIN }))
    const tamperedDer = new Uint8Array(derSig)
    tamperedDer[tamperedDer.length - 1] ^= 0xff

    await expect(
      completeVaultWebAuthnUnlock({
        challengeId: badChal.challengeId,
        credentialId: 'cred_yubikey_es256',
        clientDataJSON: bytesToBase64Url(badClientBytes),
        authenticatorData: bytesToBase64Url(authData),
        signature: bytesToBase64Url(tamperedDer),
      })
    ).rejects.toThrow(/verification failed/i)
  })

  it('should auto-destroy the local TOTP quick-unlock slot after 5 consecutive wrong codes and restore it after Master Passphrase unlock', async () => {
    await setupNewVault('strong-master-pass')
    const draft = await beginVaultTotpSetup()
    const validCode = await computeVaultTotpCode(draft.secret)
    await confirmVaultTotpSetup(validCode)

    await lockVaultSession()
    const wrongCode = validCode === '111111' ? '222222' : '111111'

    for (let i = 1; i <= 4; i += 1) {
      await expect(unlockVaultWithTotp(wrongCode)).rejects.toThrow(/Invalid 6-digit 2FA code/i)
      expect((await getVaultStatus()).totpQuickUnlockAvailable).toBe(true)
    }

    // 5th consecutive wrong attempt wipes quickUnlockSealedDek immediately!
    await expect(unlockVaultWithTotp(wrongCode)).rejects.toThrow(/wiped for security/i)
    const statusAfterWipe = await getVaultStatus()
    expect(statusAfterWipe.totpEnabled).toBe(true)
    expect(statusAfterWipe.totpQuickUnlockAvailable).toBe(false)

    // Clear cooldown clock in mock storage to verify Master Passphrase unlock restores quick-unlock slot
    await (globalThis as unknown as { chrome: typeof chrome }).chrome.storage.local.remove('vws_vault_lockout_v1')
    const restored = await unlockVaultSession('strong-master-pass')
    expect(restored.state).toBe('unlocked')
    expect(restored.totpQuickUnlockAvailable).toBe(true)
  })
})
