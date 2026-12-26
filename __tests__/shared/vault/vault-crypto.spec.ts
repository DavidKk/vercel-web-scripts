import { clearRuntimeSecretsForMasking, maskRegisteredRuntimeSecrets, registerRuntimeSecretForMasking } from '@/shared/security/runtime-secret-mask'
import {
  generateRandomVaultKey,
  initializeNewVaultCrypto,
  openVaultItem,
  parseVaultKeyBytes,
  rewrapVaultDekWithNewPassphrase,
  sealVaultItem,
  unwrapVaultDek,
} from '@/shared/vault/vault-crypto'

describe('Vault 2SKD & AES-256-GCM AAD Cryptography', () => {
  const FAST_TEST_ITERATIONS = 5_000

  afterEach(() => {
    clearRuntimeSecretsForMasking()
  })

  it('should generate and parse 256-bit MKV1 Vault Keys round-trip', () => {
    const key = generateRandomVaultKey()
    expect(key.startsWith('MKV1-')).toBe(true)
    const bytes = parseVaultKeyBytes(key)
    expect(bytes.byteLength).toBe(32)
    // Lowercase and whitespace variations should parse identically
    expect(Array.from(parseVaultKeyBytes(key.toLowerCase().replace(/-/g, ' ')))).toEqual(Array.from(bytes))
  })

  it('should wrap and unwrap DEK only when both Master Passphrase and Vault Key match', async () => {
    const initialized = await initializeNewVaultCrypto('correct-horse-battery', { kdfIterations: FAST_TEST_ITERATIONS })
    const unwrapped = await unwrapVaultDek(initialized.wrappedDek, 'correct-horse-battery', initialized.vaultKey)
    expect(unwrapped).toBe(initialized.dekBase64Url)

    // Wrong passphrase must fail
    await expect(unwrapVaultDek(initialized.wrappedDek, 'wrong-passphrase', initialized.vaultKey)).rejects.toThrow()

    // Wrong 256-bit Vault Key must fail even with the exact right passphrase
    const otherVaultKey = generateRandomVaultKey()
    await expect(unwrapVaultDek(initialized.wrappedDek, 'correct-horse-battery', otherVaultKey)).rejects.toThrow()
  })

  it('should allow changing Master Passphrase by rewrapping DEK without re-encrypting items', async () => {
    const initialized = await initializeNewVaultCrypto('initial-pass-123', { kdfIterations: FAST_TEST_ITERATIONS })
    const item = await sealVaultItem({
      vaultId: initialized.vaultId,
      dek: initialized.dekBase64Url,
      key: 'gitlab_prod',
      type: 'login',
      allowedHosts: ['gitlab.example.com'],
      syncEnabled: true,
      payload: {
        label: 'GitLab Prod',
        username: 'david@example.com',
        value: 'S3cr3t!Pass#2026',
      },
    })

    const rewrapped = await rewrapVaultDekWithNewPassphrase({
      vaultId: initialized.vaultId,
      dekBase64Url: initialized.dekBase64Url,
      vaultKey: initialized.vaultKey,
      newPassphrase: 'updated-pass-456',
      kdfIterations: FAST_TEST_ITERATIONS,
    })

    await expect(unwrapVaultDek(rewrapped, 'initial-pass-123', initialized.vaultKey)).rejects.toThrow()
    const dekAfterChange = await unwrapVaultDek(rewrapped, 'updated-pass-456', initialized.vaultKey)
    const opened = await openVaultItem(item, initialized.vaultId, dekAfterChange, {
      runtimeUrl: 'https://gitlab.example.com/users/sign_in',
    })
    expect(opened.username).toBe('david@example.com')
    expect(opened.value).toBe('S3cr3t!Pass#2026')
  })

  it('should require matching runtime domain salt to unwrap hostSlots and reject non-matching domains cryptographically', async () => {
    const initialized = await initializeNewVaultCrypto('domain-salt-pass', { kdfIterations: FAST_TEST_ITERATIONS })
    const multiDomainItem = await sealVaultItem({
      vaultId: initialized.vaultId,
      dek: initialized.dekBase64Url,
      key: 'corp_sso',
      type: 'login',
      allowedHosts: ['sso.corp.com', '*.internal.corp.com'],
      syncEnabled: true,
      payload: {
        label: 'Corp SSO',
        username: 'ops@corp.com',
        value: 'SaltedByDomainKey#2026',
      },
    })

    expect(multiDomainItem.hostSlots).toHaveLength(2)

    // Matching exact domain salt unwraps ItemKey
    const fromExact = await openVaultItem(multiDomainItem, initialized.vaultId, initialized.dekBase64Url, {
      runtimeUrl: 'https://sso.corp.com/oauth',
    })
    expect(fromExact.value).toBe('SaltedByDomainKey#2026')

    // Matching subdomain wildcard salt unwraps ItemKey
    const fromWildcard = await openVaultItem(multiDomainItem, initialized.vaultId, initialized.dekBase64Url, {
      runtimeUrl: 'https://grafana.internal.corp.com/login',
    })
    expect(fromWildcard.value).toBe('SaltedByDomainKey#2026')

    // Non-matching runtime URL derives completely different domain salts and fails cryptographically
    await expect(
      openVaultItem(multiDomainItem, initialized.vaultId, initialized.dekBase64Url, {
        runtimeUrl: 'https://evil.attacker.com/phish',
      })
    ).rejects.toThrow(/VAULT_HOST_SALT_MISMATCH/)

    // Plain HTTP on public domain yields no valid salt and fails before slot unwrapping
    await expect(
      openVaultItem(multiDomainItem, initialized.vaultId, initialized.dekBase64Url, {
        runtimeUrl: 'http://sso.corp.com/oauth',
      })
    ).rejects.toThrow(/VAULT_HOST_SALT_DENIED/)
  })

  it('should reject decryption if server tampers with allowedHosts, key, type, or requireConfirmEachUse (Domain Salt + GCM AAD)', async () => {
    const initialized = await initializeNewVaultCrypto('vault-pass-999', { kdfIterations: FAST_TEST_ITERATIONS })
    const sealed = await sealVaultItem({
      vaultId: initialized.vaultId,
      dek: initialized.dekBase64Url,
      key: 'shopline_admin',
      type: 'login',
      allowedHosts: ['*.myshopline.com'],
      syncEnabled: true,
      requireConfirmEachUse: true,
      payload: {
        label: 'Shopline Admin',
        username: 'staff@shopline.com',
        value: 'UltraSecretPwd!99',
        note: 'Test lab account',
      },
    })

    // Authentic envelope opens cleanly via runtime domain salt and via Admin mode
    const validRuntime = await openVaultItem(sealed, initialized.vaultId, initialized.dekBase64Url, {
      runtimeUrl: 'https://admin.myshopline.com/dashboard',
    })
    expect(validRuntime.value).toBe('UltraSecretPwd!99')
    expect(validRuntime.note).toBe('Test lab account')

    const validAdmin = await openVaultItem(sealed, initialized.vaultId, initialized.dekBase64Url, {
      adminMode: true,
    })
    expect(validAdmin.value).toBe('UltraSecretPwd!99')

    // Attack 1: Server replaces allowedHosts with attacker domain — fails BOTH on attacker runtime URL (slot salt mismatch) and Admin mode
    await expect(
      openVaultItem({ ...sealed, allowedHosts: ['*.attacker.com'] }, initialized.vaultId, initialized.dekBase64Url, {
        runtimeUrl: 'https://pwn.attacker.com/',
      })
    ).rejects.toThrow()
    await expect(
      openVaultItem({ ...sealed, allowedHosts: ['*.attacker.com'] }, initialized.vaultId, initialized.dekBase64Url, {
        adminMode: true,
      })
    ).rejects.toThrow()

    // Attack 2: Server downgrades requireConfirmEachUse from true to false (fails GCM AAD even on valid domain!)
    await expect(
      openVaultItem({ ...sealed, requireConfirmEachUse: false }, initialized.vaultId, initialized.dekBase64Url, {
        runtimeUrl: 'https://admin.myshopline.com/',
      })
    ).rejects.toThrow()

    // Attack 3: Server swaps item key
    await expect(
      openVaultItem({ ...sealed, key: 'other_key' }, initialized.vaultId, initialized.dekBase64Url, {
        runtimeUrl: 'https://admin.myshopline.com/',
      })
    ).rejects.toThrow()
  })

  it('should dynamically scrub unlocked runtime secrets from log strings and clear on lock', () => {
    registerRuntimeSecretForMasking('MySuperPrivatePwd!88')
    expect(maskRegisteredRuntimeSecrets('Login debug payload: pwd=MySuperPrivatePwd!88 ok')).toBe('Login debug payload: pwd=[MASKED_VAULT_SECRET] ok')

    clearRuntimeSecretsForMasking()
    expect(maskRegisteredRuntimeSecrets('After lock: MySuperPrivatePwd!88')).toBe('After lock: MySuperPrivatePwd!88')
  })
})
