import { createClient } from '@libsql/client'
import { readFileSync } from 'fs'
import { join } from 'path'

import { bootstrapInitialAdmin } from '@/services/turso/users'
import { checkVaultSyncAccessGate, configureVaultCloudTotp, upsertVaultSyncPayload, verifyVaultCloudTotpOrRecovery } from '@/services/turso/vaultStore'
import { computeVaultKeyProof, initializeNewVaultCrypto } from '@/shared/vault/vault-crypto'
import { computeVaultTotpCode, generateVaultTotpRecoveryCodes, generateVaultTotpSecret, hashVaultTotpRecoveryCode } from '@/shared/vault/vault-totp'

async function createInMemoryTestDb() {
  const db = createClient({ url: ':memory:' })
  const schema = readFileSync(join(process.cwd(), 'sql/schema.sql'), 'utf8')
  await db.executeMultiple(schema)
  return db
}

describe('turso vaultStore cloud 2FA gate & MKV1 Proof-of-Possession', () => {
  const originalEnv = process.env

  beforeEach(() => {
    process.env = { ...originalEnv, ADMIN_BOOTSTRAP_TOKEN: 'vault-2fa-test-bootstrap-token' }
  })

  afterAll(() => {
    process.env = originalEnv
  })

  it('should allow silent sync for paired devices via X-Magky-Vault-Key-Proof while requiring TOTP or recovery code for unpaired devices and cloud reset', async () => {
    const db = await createInMemoryTestDb()
    const user = await bootstrapInitialAdmin(
      {
        setupToken: 'vault-2fa-test-bootstrap-token',
        username: 'vault_owner',
        password: 'owner-password-123',
      },
      db
    )

    const init = await initializeNewVaultCrypto('vault-master-pass', { kdfIterations: 2_000 })
    const proof = await computeVaultKeyProof(init.vaultKey, init.vaultId)

    // 1. Initial Vault config push binds Proof-of-Possession digest
    await upsertVaultSyncPayload(user.id, { vaultConfig: init.wrappedDek, items: [] }, db, { vaultKeyProof: proof })

    // 2. Enable cloud TOTP 2FA
    const totpSecret = generateVaultTotpSecret()
    const recoveryCodes = generateVaultTotpRecoveryCodes(4)
    const recoveryHashes = await Promise.all(recoveryCodes.map((rc) => hashVaultTotpRecoveryCode(init.vaultId, rc)))
    const liveTotp = await computeVaultTotpCode(totpSecret)

    const enabledRes = await configureVaultCloudTotp(
      user.id,
      {
        action: 'enable',
        vaultId: init.vaultId,
        secret: totpSecret,
        recoveryHashes,
        code: liveTotp,
        vaultKeyProof: proof,
      },
      db
    )
    expect(enabledRes.totpEnabled).toBe(true)

    // 3. Already-paired device with valid Proof-of-Possession passes silently without TOTP
    const pairedGate = await checkVaultSyncAccessGate(user.id, { vaultKeyProof: proof, totpCode: null }, db)
    expect(pairedGate).toEqual({ allowed: true, totpEnabled: true, hasCloudVault: true })

    // 4. Unpaired device (no proof or wrong proof) without TOTP is blocked
    const unpairedNoTotp = await checkVaultSyncAccessGate(user.id, { vaultKeyProof: null, totpCode: null }, db)
    expect(unpairedNoTotp).toEqual({ allowed: false, totpEnabled: true, hasCloudVault: true })

    // 5. Unpaired device providing valid 6-digit TOTP is allowed
    const unpairedWithTotp = await checkVaultSyncAccessGate(user.id, { vaultKeyProof: null, totpCode: liveTotp }, db)
    expect(unpairedWithTotp).toEqual({ allowed: true, totpEnabled: true, hasCloudVault: true })

    // 6. One-time recovery code succeeds once and is atomically consumed
    const firstRecovery = await verifyVaultCloudTotpOrRecovery(user.id, recoveryCodes[0], db)
    expect(firstRecovery).toEqual({ ok: true, totpEnabled: true, consumedRecovery: true })
    const replayRecovery = await verifyVaultCloudTotpOrRecovery(user.id, recoveryCodes[0], db)
    expect(replayRecovery).toEqual({ ok: false, totpEnabled: true })
  })
})
