/**
 * Turso zero-knowledge persistence store for E2EE Secret Vault envelopes + optional Cloud 2FA (TOTP) gate.
 * Stores ONLY wrapped DEK metadata and AES-256-GCM ciphertext envelopes;
 * rejects any payload containing unexpected plaintext fields (`value`, `password`, `username`, `vaultKey`).
 */

import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'

import type { Client } from '@libsql/client'

import { requireTursoClient } from '@/services/turso/client'
import { decryptSecret, encryptSecret } from '@/services/turso/crypto'
import { isValidVaultSecretKey, normalizeAndValidateVaultAllowedHosts } from '@/shared/vault/host-matcher'
import { hashVaultKeyProof, type VaultHostKeySlot, type VaultItemEnvelope, type VaultSecretType, type WrappedVaultDek } from '@/shared/vault/vault-crypto'
import { hashVaultTotpRecoveryCode, verifyVaultTotpCode } from '@/shared/vault/vault-totp'

let vaultSchemaEnsured = false
const FALLBACK_TOTP_ENC_PREFIX = 'enc:v1-fallback'

function resolveFallbackServerCipherKey(): Buffer {
  const seed = process.env.JWT_SECRET?.trim() || process.env.ACCESS_PASSWORD?.trim() || 'magky-local-dev-totp-key-seed'
  return createHash('sha256').update(`magky:vault-totp-col:${seed}`, 'utf8').digest()
}

function sealCloudTotpSecret(secret: string): string {
  try {
    return encryptSecret(secret)
  } catch {
    const key = resolveFallbackServerCipherKey()
    const iv = randomBytes(12)
    const cipher = createCipheriv('aes-256-gcm', key, iv)
    const encrypted = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()])
    const authTag = cipher.getAuthTag()
    return `${FALLBACK_TOTP_ENC_PREFIX}:${iv.toString('base64')}:${authTag.toString('base64')}:${encrypted.toString('base64')}`
  }
}

function openCloudTotpSecret(encoded: string): string | null {
  if (!encoded) return null
  if (encoded.startsWith(`${FALLBACK_TOTP_ENC_PREFIX}:`)) {
    try {
      const parts = encoded.split(':')
      if (parts.length !== 5) return null
      const key = resolveFallbackServerCipherKey()
      const iv = Buffer.from(parts[2], 'base64')
      const authTag = Buffer.from(parts[3], 'base64')
      const ct = Buffer.from(parts[4], 'base64')
      const decipher = createDecipheriv('aes-256-gcm', key, iv)
      decipher.setAuthTag(authTag)
      return Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8')
    } catch {
      return null
    }
  }
  try {
    return decryptSecret(encoded)
  } catch {
    return null
  }
}

/**
 * Idempotently ensure `user_vault_configs` and `user_vault_items` exist in Turso.
 * @param db Optional Turso client override
 * @returns Promise resolved once schema DDL has been ensured
 */
export async function ensureVaultTables(db?: Client): Promise<void> {
  if (vaultSchemaEnsured && !db) return
  const client = db ?? requireTursoClient()
  await client.execute(`
    CREATE TABLE IF NOT EXISTS user_vault_configs (
      user_id TEXT PRIMARY KEY,
      vault_id TEXT NOT NULL,
      wrapped_dek_json TEXT NOT NULL,
      vault_key_proof_hash TEXT,
      totp_enabled INTEGER NOT NULL DEFAULT 0,
      totp_secret_enc TEXT,
      totp_recovery_hashes_json TEXT NOT NULL DEFAULT '[]',
      updated_at INTEGER NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    )
  `)
  await client.execute(`
    CREATE TABLE IF NOT EXISTS user_vault_items (
      user_id TEXT NOT NULL,
      secret_key TEXT NOT NULL,
      item_type TEXT NOT NULL CHECK (item_type IN ('login', 'secret')),
      allowed_hosts_json TEXT NOT NULL,
      host_slots_json TEXT NOT NULL DEFAULT '[]',
      label_hint TEXT NOT NULL DEFAULT '',
      require_confirm INTEGER NOT NULL DEFAULT 0,
      iv TEXT NOT NULL,
      ciphertext TEXT NOT NULL,
      version INTEGER NOT NULL DEFAULT 1,
      updated_at INTEGER NOT NULL,
      deleted_at INTEGER,
      PRIMARY KEY (user_id, secret_key),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    )
  `)
  await client.execute(`
    CREATE INDEX IF NOT EXISTS idx_user_vault_items_user_updated
      ON user_vault_items(user_id, updated_at)
  `)
  // Idempotent column migrations for existing databases
  await client.execute(`ALTER TABLE user_vault_items ADD COLUMN host_slots_json TEXT NOT NULL DEFAULT '[]'`).catch(() => undefined)
  await client.execute(`ALTER TABLE user_vault_configs ADD COLUMN vault_key_proof_hash TEXT`).catch(() => undefined)
  await client.execute(`ALTER TABLE user_vault_configs ADD COLUMN totp_enabled INTEGER NOT NULL DEFAULT 0`).catch(() => undefined)
  await client.execute(`ALTER TABLE user_vault_configs ADD COLUMN totp_secret_enc TEXT`).catch(() => undefined)
  await client.execute(`ALTER TABLE user_vault_configs ADD COLUMN totp_recovery_hashes_json TEXT NOT NULL DEFAULT '[]'`).catch(() => undefined)
  if (!db) {
    vaultSchemaEnsured = true
  }
}

function validateWrappedDekShape(raw: unknown): WrappedVaultDek {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Invalid vaultConfig object.')
  }
  const rec = raw as Record<string, unknown>
  if ('vaultKey' in rec || 'passphrase' in rec || 'dek' in rec) {
    throw new Error('Rejected vaultConfig: raw keys or passphrases must never be sent to server.')
  }
  if (
    rec.v !== 1 ||
    typeof rec.vaultId !== 'string' ||
    !rec.vaultId.trim() ||
    typeof rec.kdfSalt !== 'string' ||
    !rec.kdfSalt.trim() ||
    typeof rec.kdfIterations !== 'number' ||
    rec.kdfIterations < 1_000 ||
    typeof rec.iv !== 'string' ||
    !rec.iv.trim() ||
    typeof rec.ct !== 'string' ||
    !rec.ct.trim()
  ) {
    throw new Error('Malformed WrappedVaultDek fields.')
  }
  return {
    v: 1,
    vaultId: rec.vaultId.trim(),
    kdfSalt: rec.kdfSalt.trim(),
    kdfIterations: Math.floor(rec.kdfIterations),
    iv: rec.iv.trim(),
    ct: rec.ct.trim(),
    updatedAt: typeof rec.updatedAt === 'number' && Number.isFinite(rec.updatedAt) ? rec.updatedAt : Date.now(),
  }
}

function validateIncomingItemEnvelope(raw: unknown): VaultItemEnvelope {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Invalid Vault item envelope.')
  }
  const rec = raw as Record<string, unknown>
  if ('value' in rec || 'password' in rec || 'username' in rec || 'note' in rec || 'plaintext' in rec) {
    throw new Error('Rejected Vault item: plaintext credential fields must never be uploaded to server.')
  }
  const key = typeof rec.key === 'string' ? rec.key.trim() : ''
  if (!isValidVaultSecretKey(key)) {
    throw new Error(`Invalid Vault secret key: "${key}".`)
  }
  const type: VaultSecretType = rec.type === 'login' ? 'login' : rec.type === 'secret' ? 'secret' : ('' as VaultSecretType)
  if (!type) {
    throw new Error(`Invalid Vault item type for "${key}".`)
  }
  const rawHosts = Array.isArray(rec.allowedHosts) ? rec.allowedHosts.filter((h): h is string => typeof h === 'string') : []
  const allowedHosts = normalizeAndValidateVaultAllowedHosts(rawHosts)
  const iv = typeof rec.iv === 'string' ? rec.iv.trim() : ''
  const ct = typeof rec.ct === 'string' ? rec.ct.trim() : ''
  if (!iv || !ct) {
    throw new Error(`Missing AES-GCM iv or ct on Vault item "${key}".`)
  }
  const labelHint = typeof rec.labelHint === 'string' && rec.labelHint.trim() ? rec.labelHint.trim().slice(0, 120) : key
  const version = typeof rec.version === 'number' && rec.version >= 1 ? Math.floor(rec.version) : 1
  const updatedAt = typeof rec.updatedAt === 'number' && Number.isFinite(rec.updatedAt) ? rec.updatedAt : Date.now()
  const deletedAt = typeof rec.deletedAt === 'number' && Number.isFinite(rec.deletedAt) ? rec.deletedAt : null
  const hostSlots: VaultHostKeySlot[] = Array.isArray(rec.hostSlots)
    ? rec.hostSlots
        .filter((s): s is { iv: string; ct: string } =>
          Boolean(s && typeof s === 'object' && typeof (s as { iv?: unknown }).iv === 'string' && typeof (s as { ct?: unknown }).ct === 'string')
        )
        .map((s) => ({ iv: s.iv.trim(), ct: s.ct.trim() }))
        .filter((s) => Boolean(s.iv && s.ct))
    : []

  return {
    key,
    labelHint,
    type,
    allowedHosts,
    syncEnabled: true,
    ...(rec.requireConfirmEachUse ? { requireConfirmEachUse: true } : {}),
    ...(hostSlots.length > 0 ? { hostSlots } : {}),
    iv,
    ct,
    version,
    updatedAt,
    ...(deletedAt ? { deletedAt } : {}),
  }
}

/**
 * Snapshot returned by `getVaultSyncSnapshot`.
 */
export interface VaultSyncSnapshot {
  /** Wrapped 256-bit DEK config or null when the user has not synced a Vault yet */
  vaultConfig: WrappedVaultDek | null
  /** Encrypted item envelopes (includes soft-deleted tombstones when `since > 0`) */
  items: VaultItemEnvelope[]
  /** True when server-side TOTP 2FA gate is enabled on this cloud Vault */
  totpEnabled: boolean
  /** True when a cloud Vault exists on the server but ciphertext pull is gated behind TOTP verification */
  totpRequired?: boolean
  /** Server response timestamp in milliseconds */
  serverTime: number
}

/**
 * Verify a 6-digit TOTP token or one-time recovery code against the user's cloud Vault 2FA record.
 * Consumes a matched one-time recovery code atomically.
 * @param userId Authenticated owner user ID
 * @param code User-provided 6-digit TOTP or recovery code
 * @param db Optional Turso client override
 * @returns `{ ok, totpEnabled, consumedRecovery }`
 */
export async function verifyVaultCloudTotpOrRecovery(
  userId: string,
  code: string | null | undefined,
  db?: Client
): Promise<{ ok: boolean; totpEnabled: boolean; consumedRecovery?: boolean }> {
  const client = db ?? requireTursoClient()
  await ensureVaultTables(client)

  const res = await client.execute({
    sql: `SELECT vault_id, totp_enabled, totp_secret_enc, totp_recovery_hashes_json FROM user_vault_configs WHERE user_id = ? LIMIT 1`,
    args: [userId],
  })
  const row = res.rows[0] as Record<string, unknown> | undefined
  if (!row || Number(row.totp_enabled ?? 0) !== 1) {
    return { ok: true, totpEnabled: false }
  }

  const trimmed = (code ?? '').trim()
  if (!trimmed) {
    return { ok: false, totpEnabled: true }
  }

  const secretEnc = typeof row.totp_secret_enc === 'string' ? row.totp_secret_enc : ''
  const secret = openCloudTotpSecret(secretEnc)
  if (secret && (await verifyVaultTotpCode({ secret, code: trimmed }))) {
    return { ok: true, totpEnabled: true }
  }

  const vaultId = String(row.vault_id ?? '')
  let recoveryHashes: string[] = []
  try {
    const parsed = JSON.parse(String(row.totp_recovery_hashes_json ?? '[]')) as unknown
    if (Array.isArray(parsed)) {
      recoveryHashes = parsed.filter((h): h is string => typeof h === 'string')
    }
  } catch {
    recoveryHashes = []
  }

  if (vaultId && recoveryHashes.length > 0) {
    try {
      const candidateHash = await hashVaultTotpRecoveryCode(vaultId, trimmed)
      const hitIdx = recoveryHashes.indexOf(candidateHash)
      if (hitIdx !== -1) {
        const remaining = recoveryHashes.filter((_, idx) => idx !== hitIdx)
        await client.execute({
          sql: `UPDATE user_vault_configs SET totp_recovery_hashes_json = ? WHERE user_id = ?`,
          args: [JSON.stringify(remaining), userId],
        })
        return { ok: true, totpEnabled: true, consumedRecovery: true }
      }
    } catch {
      // Not a valid recovery code shape
    }
  }

  return { ok: false, totpEnabled: true }
}

/**
 * Evaluate whether a `/api/v1/vault` sync call is authorized when cloud TOTP 2FA is active.
 * Paired devices pass silently via `X-Magky-Vault-Key-Proof` (zero-knowledge HMAC proof of the 256-bit `MKV1` key);
 * unpaired new devices must provide a valid `X-Magky-Vault-Totp` 6-digit code or recovery code.
 * @param userId Authenticated owner user ID
 * @param authHeaders Proof-of-Possession and TOTP headers from request
 * @param db Optional Turso client override
 * @returns Gate evaluation result
 */
export async function checkVaultSyncAccessGate(
  userId: string,
  authHeaders: { vaultKeyProof?: string | null; totpCode?: string | null },
  db?: Client
): Promise<{ allowed: boolean; totpEnabled: boolean; hasCloudVault: boolean }> {
  const client = db ?? requireTursoClient()
  await ensureVaultTables(client)

  const res = await client.execute({
    sql: `SELECT vault_id, vault_key_proof_hash, totp_enabled FROM user_vault_configs WHERE user_id = ? LIMIT 1`,
    args: [userId],
  })
  const row = res.rows[0] as Record<string, unknown> | undefined
  if (!row) {
    return { allowed: true, totpEnabled: false, hasCloudVault: false }
  }

  const totpEnabled = Number(row.totp_enabled ?? 0) === 1
  if (!totpEnabled) {
    return { allowed: true, totpEnabled: false, hasCloudVault: true }
  }

  const storedProofHash = typeof row.vault_key_proof_hash === 'string' ? row.vault_key_proof_hash.trim() : ''
  const rawProof = authHeaders.vaultKeyProof?.trim() ?? ''
  if (storedProofHash && rawProof) {
    const incomingHash = await hashVaultKeyProof(rawProof)
    if (incomingHash === storedProofHash) {
      return { allowed: true, totpEnabled: true, hasCloudVault: true }
    }
  }

  const totpCheck = await verifyVaultCloudTotpOrRecovery(userId, authHeaders.totpCode, client)
  return {
    allowed: totpCheck.ok,
    totpEnabled: true,
    hasCloudVault: true,
  }
}

/**
 * Enable or disable server-side TOTP 2FA protection on a user's cloud Vault.
 * @param userId Authenticated owner user ID
 * @param input Enable (`secret`, `recoveryHashes`, `code`, optional `vaultKeyProof`) or disable (`code`) payload
 * @param db Optional Turso client override
 * @returns Updated `{ totpEnabled: boolean }`
 */
export async function configureVaultCloudTotp(
  userId: string,
  input: { action: 'enable'; vaultId: string; secret: string; recoveryHashes: string[]; code: string; vaultKeyProof?: string | null } | { action: 'disable'; code: string },
  db?: Client
): Promise<{ totpEnabled: boolean }> {
  const client = db ?? requireTursoClient()
  await ensureVaultTables(client)

  if (input.action === 'enable') {
    const valid = await verifyVaultTotpCode({ secret: input.secret, code: input.code })
    if (!valid) {
      throw new Error('Invalid 6-digit TOTP verification code.')
    }
    const existing = await client.execute({
      sql: `SELECT user_id FROM user_vault_configs WHERE user_id = ? LIMIT 1`,
      args: [userId],
    })
    if (existing.rows.length === 0) {
      throw new Error('Sync your Vault configuration to the server first before enabling cloud 2FA.')
    }
    const secretEnc = sealCloudTotpSecret(input.secret.trim().toUpperCase())
    const cleanHashes = input.recoveryHashes.filter((h) => typeof h === 'string' && h.length >= 32).slice(0, 16)
    const proofHash = input.vaultKeyProof?.trim() ? await hashVaultKeyProof(input.vaultKeyProof.trim()) : null

    if (proofHash) {
      await client.execute({
        sql: `UPDATE user_vault_configs
              SET totp_enabled = 1, totp_secret_enc = ?, totp_recovery_hashes_json = ?, vault_key_proof_hash = COALESCE(vault_key_proof_hash, ?)
              WHERE user_id = ?`,
        args: [secretEnc, JSON.stringify(cleanHashes), proofHash, userId],
      })
    } else {
      await client.execute({
        sql: `UPDATE user_vault_configs
              SET totp_enabled = 1, totp_secret_enc = ?, totp_recovery_hashes_json = ?
              WHERE user_id = ?`,
        args: [secretEnc, JSON.stringify(cleanHashes), userId],
      })
    }
    return { totpEnabled: true }
  }

  const check = await verifyVaultCloudTotpOrRecovery(userId, input.code, client)
  if (!check.ok) {
    throw new Error('Invalid 6-digit TOTP or recovery code.')
  }
  await client.execute({
    sql: `UPDATE user_vault_configs
          SET totp_enabled = 0, totp_secret_enc = NULL, totp_recovery_hashes_json = '[]'
          WHERE user_id = ?`,
    args: [userId],
  })
  return { totpEnabled: false }
}

/**
 * Read a user's zero-knowledge Vault config and encrypted items from Turso.
 * @param userId Authenticated owner user ID
 * @param options Optional incremental `since` epoch timestamp and DB override
 * @returns Zero-knowledge Vault sync snapshot
 */
export async function getVaultSyncSnapshot(userId: string, options?: { since?: number; db?: Client }): Promise<VaultSyncSnapshot> {
  const db = options?.db ?? requireTursoClient()
  await ensureVaultTables(db)

  const since = typeof options?.since === 'number' && Number.isFinite(options.since) && options.since > 0 ? Math.floor(options.since) : 0
  const [cfgRes, itemsRes] = await Promise.all([
    db.execute({
      sql: `SELECT wrapped_dek_json, totp_enabled FROM user_vault_configs WHERE user_id = ? LIMIT 1`,
      args: [userId],
    }),
    since > 0
      ? db.execute({
          sql: `SELECT * FROM user_vault_items WHERE user_id = ? AND updated_at >= ? ORDER BY secret_key ASC`,
          args: [userId, since],
        })
      : db.execute({
          sql: `SELECT * FROM user_vault_items WHERE user_id = ? AND deleted_at IS NULL ORDER BY secret_key ASC`,
          args: [userId],
        }),
  ])

  let vaultConfig: WrappedVaultDek | null = null
  const cfgRow = cfgRes.rows[0] as Record<string, unknown> | undefined
  const rawCfgJson = cfgRow?.wrapped_dek_json
  const totpEnabled = Number(cfgRow?.totp_enabled ?? 0) === 1
  if (typeof rawCfgJson === 'string' && rawCfgJson.trim()) {
    try {
      vaultConfig = validateWrappedDekShape(JSON.parse(rawCfgJson))
    } catch {
      vaultConfig = null
    }
  }

  const items: VaultItemEnvelope[] = itemsRes.rows.map((r) => {
    const row = r as Record<string, unknown>
    let hosts: string[] = []
    try {
      const parsed = JSON.parse(String(row.allowed_hosts_json ?? '[]')) as unknown
      if (Array.isArray(parsed)) {
        hosts = parsed.filter((h): h is string => typeof h === 'string')
      }
    } catch {
      hosts = []
    }
    let hostSlots: VaultHostKeySlot[] = []
    try {
      const parsedSlots = JSON.parse(String(row.host_slots_json ?? '[]')) as unknown
      if (Array.isArray(parsedSlots)) {
        hostSlots = parsedSlots
          .filter((s): s is { iv: string; ct: string } =>
            Boolean(s && typeof s === 'object' && typeof (s as { iv?: unknown }).iv === 'string' && typeof (s as { ct?: unknown }).ct === 'string')
          )
          .map((s) => ({ iv: s.iv.trim(), ct: s.ct.trim() }))
          .filter((s) => Boolean(s.iv && s.ct))
      }
    } catch {
      hostSlots = []
    }
    const deletedAt = row.deleted_at != null ? Number(row.deleted_at) : null
    return {
      key: String(row.secret_key),
      labelHint: String(row.label_hint ?? row.secret_key),
      type: row.item_type === 'login' ? 'login' : 'secret',
      allowedHosts: hosts,
      syncEnabled: true,
      ...(Number(row.require_confirm ?? 0) === 1 ? { requireConfirmEachUse: true } : {}),
      ...(hostSlots.length > 0 ? { hostSlots } : {}),
      iv: String(row.iv),
      ct: String(row.ciphertext),
      version: Number(row.version ?? 1),
      updatedAt: Number(row.updated_at ?? 0),
      ...(deletedAt ? { deletedAt } : {}),
    }
  })

  return {
    vaultConfig,
    items,
    totpEnabled,
    serverTime: Date.now(),
  }
}

/**
 * Upsert a user's `vaultConfig` (`WrappedVaultDek`) and/or batch of encrypted `VaultItemEnvelope`s.
 * Uses optimistic `(version, updatedAt)` conflict resolution so stale device pushes never overwrite newer revisions.
 * @param userId Authenticated owner user ID
 * @param payload Incoming `vaultConfig` and/or `items` envelopes
 * @param db Optional Turso client override
 * @param options Optional `vaultKeyProof` token to bind Proof-of-Possession on initial sync
 * @returns Summary counts of updated config and items
 */
export async function upsertVaultSyncPayload(
  userId: string,
  payload: { vaultConfig?: unknown; items?: unknown[] },
  db?: Client,
  options?: { vaultKeyProof?: string | null }
): Promise<{ configUpdated: boolean; itemsUpdated: number; serverTime: number }> {
  const client = db ?? requireTursoClient()
  await ensureVaultTables(client)

  const proofHash = options?.vaultKeyProof?.trim() ? await hashVaultKeyProof(options.vaultKeyProof.trim()) : null

  let configUpdated = false
  if (payload.vaultConfig !== undefined && payload.vaultConfig !== null) {
    const validCfg = validateWrappedDekShape(payload.vaultConfig)
    const existingCfg = await client.execute({
      sql: `SELECT vault_id, updated_at, vault_key_proof_hash FROM user_vault_configs WHERE user_id = ? LIMIT 1`,
      args: [userId],
    })
    const prevRow = existingCfg.rows[0] as Record<string, unknown> | undefined
    if (!prevRow || validCfg.updatedAt >= Number(prevRow.updated_at ?? 0)) {
      const nextProofHash = prevRow && String(prevRow.vault_id) === validCfg.vaultId && prevRow.vault_key_proof_hash ? String(prevRow.vault_key_proof_hash) : proofHash
      await client.execute({
        sql: `INSERT INTO user_vault_configs (user_id, vault_id, wrapped_dek_json, vault_key_proof_hash, updated_at)
              VALUES (?, ?, ?, ?, ?)
              ON CONFLICT(user_id) DO UPDATE SET
                vault_id = excluded.vault_id,
                wrapped_dek_json = excluded.wrapped_dek_json,
                vault_key_proof_hash = COALESCE(excluded.vault_key_proof_hash, user_vault_configs.vault_key_proof_hash),
                updated_at = excluded.updated_at`,
        args: [userId, validCfg.vaultId, JSON.stringify(validCfg), nextProofHash, validCfg.updatedAt],
      })
      configUpdated = true
    } else if (proofHash && prevRow && !prevRow.vault_key_proof_hash && String(prevRow.vault_id) === validCfg.vaultId) {
      await client.execute({
        sql: `UPDATE user_vault_configs SET vault_key_proof_hash = ? WHERE user_id = ?`,
        args: [proofHash, userId],
      })
    }
  }

  let itemsUpdated = 0
  if (Array.isArray(payload.items)) {
    for (const rawItem of payload.items) {
      const item = validateIncomingItemEnvelope(rawItem)
      const existingRes = await client.execute({
        sql: `SELECT version, updated_at FROM user_vault_items WHERE user_id = ? AND secret_key = ? LIMIT 1`,
        args: [userId, item.key],
      })
      const prev = existingRes.rows[0] as Record<string, unknown> | undefined
      if (prev) {
        const prevVer = Number(prev.version ?? 0)
        const prevTs = Number(prev.updated_at ?? 0)
        if (item.version < prevVer || (item.version === prevVer && item.updatedAt < prevTs)) {
          continue
        }
      }
      await client.execute({
        sql: `INSERT INTO user_vault_items (
                user_id, secret_key, item_type, allowed_hosts_json, host_slots_json, label_hint, require_confirm,
                iv, ciphertext, version, updated_at, deleted_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(user_id, secret_key) DO UPDATE SET
                item_type = excluded.item_type,
                allowed_hosts_json = excluded.allowed_hosts_json,
                host_slots_json = excluded.host_slots_json,
                label_hint = excluded.label_hint,
                require_confirm = excluded.require_confirm,
                iv = excluded.iv,
                ciphertext = excluded.ciphertext,
                version = excluded.version,
                updated_at = excluded.updated_at,
                deleted_at = excluded.deleted_at`,
        args: [
          userId,
          item.key,
          item.type,
          JSON.stringify(item.allowedHosts),
          JSON.stringify(item.hostSlots ?? []),
          item.labelHint,
          item.requireConfirmEachUse ? 1 : 0,
          item.iv,
          item.ct,
          item.version,
          item.updatedAt,
          item.deletedAt ?? null,
        ],
      })
      itemsUpdated += 1
    }
  }

  return {
    configUpdated,
    itemsUpdated,
    serverTime: Date.now(),
  }
}

/**
 * Soft-delete an encrypted Vault item on the server so paired devices prune their local copy on next sync.
 * @param userId Authenticated owner user ID
 * @param secretKey Target Vault secret key
 * @param db Optional Turso client override
 * @returns True if an active record was marked deleted
 */
export async function softDeleteVaultSyncItem(userId: string, secretKey: string, db?: Client): Promise<boolean> {
  const key = secretKey.trim()
  if (!isValidVaultSecretKey(key)) {
    throw new Error(`Invalid Vault secret key: "${key}".`)
  }
  const client = db ?? requireTursoClient()
  await ensureVaultTables(client)
  const now = Date.now()
  const res = await client.execute({
    sql: `UPDATE user_vault_items
          SET deleted_at = ?, version = version + 1, updated_at = ?
          WHERE user_id = ? AND secret_key = ? AND deleted_at IS NULL`,
    args: [now, now, userId, key],
  })
  return (res.rowsAffected ?? 0) > 0
}

/**
 * Completely purge a user's cloud-synced Vault config and all encrypted Vault items from Turso.
 * Invoked when the user explicitly executes a full Vault reset to start fresh.
 * @param userId Authenticated owner user ID
 * @param db Optional Turso client override
 * @returns Counts of deleted config and item rows
 */
export async function purgeUserVault(userId: string, db?: Client): Promise<{ deletedItems: number; deletedConfig: number }> {
  const client = db ?? requireTursoClient()
  await ensureVaultTables(client)
  const [itemsRes, cfgRes] = await Promise.all([
    client.execute({
      sql: `DELETE FROM user_vault_items WHERE user_id = ?`,
      args: [userId],
    }),
    client.execute({
      sql: `DELETE FROM user_vault_configs WHERE user_id = ?`,
      args: [userId],
    }),
  ])
  return {
    deletedItems: itemsRes.rowsAffected ?? 0,
    deletedConfig: cfgRes.rowsAffected ?? 0,
  }
}
