/**
 * Extension Background Secret Vault Manager — the single privileged decryption authority.
 *
 * Responsibilities:
 * 1. Persists zero-knowledge `WrappedVaultDek`, device-sealed `Vault Key` (`credential-vault.ts`),
 *    local WebAuthn device key wrappers, local TOTP quick-unlock slot, and encrypted `VaultItemEnvelope`s
 *    in `chrome.storage.local` (never storing raw DEK on disk).
 * 2. Enforces mandatory First-Unlock Session Authentication: unlocked DEK lives ONLY in volatile
 *    `chrome.storage.session` (wiped automatically on browser exit or idle auto-lock timeout).
 * 3. Supports three parallel unlock locks on a paired device (like `vercel-2fa` sign-in):
 *    - Lock 1: Master Passphrase + paired `MKV1` Vault Key
 *    - Lock 2: WebAuthn Device Key (Touch ID / Windows Hello / YubiKey via hardware PRF or verified assertion)
 *    - Lock 3: 6-digit TOTP Quick-Unlock (auto-destroys local quick-unlock slot after 5 consecutive bad codes)
 * 4. Enforces triple runtime script gate: `allowedHosts` URL validation + `permission-manager` (`vault`)
 *    + interactive Native Side Panel unlock/capture + domain-salted AES-256-GCM AAD decryption.
 * 5. Performs asynchronous zero-knowledge E2EE sync with `/api/v1/vault` using `X-Magky-Vault-Key-Proof`
 *    and cloud TOTP 2FA gates for new-device pairing and cloud reset.
 */

import { openExtensionSecret, type SealedExtensionSecret, sealExtensionSecret } from '@ext/shared/credential-vault'
import { fetchWithServiceAuth } from '@ext/shared/extension-auth'
import { ensureExtensionServicesState } from '@ext/shared/extension-storage'
import { buildScriptPermissionRegistryKey, PERMISSION_DENIED_CODE, type ScriptPermissionRequest } from '@shared/script-permission'
import { clearRuntimeSecretsForMasking, registerRuntimeSecretForMasking } from '@shared/security/runtime-secret-mask'
import { doesUrlMatchVaultAllowedHosts, isValidVaultSecretKey, normalizeAndValidateVaultAllowedHosts, normalizeVaultAllowedHostPattern } from '@shared/vault/host-matcher'
import { renderQrCodeSvg } from '@shared/vault/qr-svg'
import {
  base64UrlToBytes,
  bytesToBase64Url,
  computeVaultKeyProof,
  initializeNewVaultCrypto,
  openVaultItem,
  parseVaultKeyBytes,
  rewrapVaultDekWithNewPassphrase,
  sealVaultItem,
  unwrapVaultDek,
  unwrapVaultDekWithHardwareSecret,
  type VaultItemEnvelope,
  type VaultSecretPayload,
  type VaultSecretType,
  type WrappedVaultDek,
  wrapVaultDekWithHardwareSecret,
} from '@shared/vault/vault-crypto'
import { buildVaultTotpUri, generateVaultTotpRecoveryCodes, generateVaultTotpSecret, hashVaultTotpRecoveryCode, verifyVaultTotpCode } from '@shared/vault/vault-totp'
import {
  type GME_EnsureSecretOptions,
  type GME_VaultSecretResult,
  type PendingVaultSidepanelPrompt,
  VAULT_PENDING_PROMPT_SESSION_KEY,
  type VaultPasskeyMode,
  type VaultPasskeySummary,
  type VaultPublicItemSummary,
  type VaultStatusSnapshot,
  type VaultTotpSetupDraft,
} from '@shared/vault/vault-types'

import { ensureScriptPermissionForTab, removeSessionPermissionByKey } from './permission-manager'
import { consumeAndVerifyWebAuthnClientData, issueVaultWebAuthnChallenge, verifyWebAuthnAssertionSignature } from './vault-webauthn-verifier'

export const VAULT_LOCAL_STORE_KEY = 'vws_vault_local_store_v1'
export const VAULT_LOCKOUT_STORE_KEY = 'vws_vault_lockout_v1'
export const VAULT_SESSION_STORE_KEY = 'vws_vault_session_v1'
export const VAULT_UNLOCK_MODAL_MESSAGE_TYPE = 'VWS_VAULT_UNLOCK_MODAL_SHOW'
export const VAULT_UNLOCK_MODAL_HIDE_MESSAGE_TYPE = 'VWS_VAULT_UNLOCK_MODAL_HIDE'

const PAIRED_VAULT_KEY_AAD = 'vault-paired-key:v1'
const DEFAULT_AUTO_LOCK_MINUTES = 30
const UNLOCK_PROMPT_TIMEOUT_MS = 3 * 60 * 1000
const MAX_TOTP_QUICK_UNLOCK_STRIKES = 5

interface StoredVaultPasskeyRecord {
  id: string
  label: string
  mode: VaultPasskeyMode
  prfSalt?: string
  spkiPublicKey?: string
  coseAlg?: number
  sealedWrapKey?: SealedExtensionSecret | string
  wrappedDekIv: string
  wrappedDekCt: string
  transports?: string[]
  createdAt: number
  lastUsedAt: number | null
}

interface StoredVaultTotpConfig {
  enabled: boolean
  sealedSecret: SealedExtensionSecret | string
  quickUnlockSealedDek: SealedExtensionSecret | string | null
  quickUnlockFailedAttempts: number
  recoveryCodeHashes: string[]
  enabledAt: number
}

interface VaultLocalStoreData {
  wrappedDek: WrappedVaultDek | null
  pairedVaultKeySealed: SealedExtensionSecret | string | null
  items: Record<string, VaultItemEnvelope>
  passkeys: StoredVaultPasskeyRecord[]
  totpConfig: StoredVaultTotpConfig | null
  cloudTotpEnabled: boolean
  cloudTotpRequired: boolean
  autoLockMinutes: number
  lastSyncAt: number | null
}

interface VaultLockoutData {
  failedAttempts: number
  lockedUntil: number
}

interface VaultSessionData {
  vaultId: string
  dekBase64Url: string
  unlockedAt: number
  lastAccessedAt: number
}

interface PendingUnlockWaiter {
  requestId?: string
  tabId?: number
  resolve: (unlocked: boolean) => void
  timer: ReturnType<typeof setTimeout>
}

const pendingUnlockWaiters = new Set<PendingUnlockWaiter>()
let activeSidepanelPrompt: PendingVaultSidepanelPrompt | null = null
let pendingTotpDraftSecret: { vaultId: string; secret: string; expiresAt: number } | null = null

function buildTotpSecretAad(vaultId: string): string {
  return `vault-totp-secret:v1|${vaultId}`
}

function buildTotpQuickDekAad(vaultId: string): string {
  return `vault-totp-quick-dek:v1|${vaultId}`
}

function buildPasskeyLocalWrapAad(vaultId: string, credentialId: string): string {
  return `vault-passkey-wrap:v1|${vaultId}|${credentialId}`
}

function toPasskeySummary(rec: StoredVaultPasskeyRecord): VaultPasskeySummary {
  return {
    id: rec.id,
    label: rec.label,
    mode: rec.mode,
    ...(rec.prfSalt ? { prfSalt: rec.prfSalt } : {}),
    ...(rec.transports && rec.transports.length > 0 ? { transports: [...rec.transports] } : {}),
    createdAt: rec.createdAt,
    lastUsedAt: rec.lastUsedAt,
  }
}

async function persistActiveSidepanelPrompt(prompt: PendingVaultSidepanelPrompt | null): Promise<void> {
  activeSidepanelPrompt = prompt
  if (typeof chrome === 'undefined' || !chrome.storage?.session) return
  if (prompt) {
    await chrome.storage.session.set({ [VAULT_PENDING_PROMPT_SESSION_KEY]: prompt }).catch(() => undefined)
  } else {
    await chrome.storage.session.remove(VAULT_PENDING_PROMPT_SESSION_KEY).catch(() => undefined)
  }
}

function notifyTabHideVaultBanner(tabId?: number): void {
  if (tabId == null || typeof chrome === 'undefined' || !chrome.tabs?.sendMessage) return
  void chrome.tabs
    .sendMessage(tabId, {
      type: VAULT_UNLOCK_MODAL_HIDE_MESSAGE_TYPE,
    })
    .catch(() => undefined)
}

function createEmptyLocalStore(): VaultLocalStoreData {
  return {
    wrappedDek: null,
    pairedVaultKeySealed: null,
    items: {},
    passkeys: [],
    totpConfig: null,
    cloudTotpEnabled: false,
    cloudTotpRequired: false,
    autoLockMinutes: DEFAULT_AUTO_LOCK_MINUTES,
    lastSyncAt: null,
  }
}

async function readLocalStore(): Promise<VaultLocalStoreData> {
  if (typeof chrome === 'undefined' || !chrome.storage?.local) {
    return createEmptyLocalStore()
  }
  const data = await chrome.storage.local.get(VAULT_LOCAL_STORE_KEY)
  const raw = data?.[VAULT_LOCAL_STORE_KEY] as Partial<VaultLocalStoreData> | undefined
  if (!raw || typeof raw !== 'object') {
    return createEmptyLocalStore()
  }
  return {
    wrappedDek: raw.wrappedDek ?? null,
    pairedVaultKeySealed: raw.pairedVaultKeySealed ?? null,
    items: raw.items && typeof raw.items === 'object' ? { ...raw.items } : {},
    passkeys: Array.isArray(raw.passkeys) ? [...raw.passkeys] : [],
    totpConfig: raw.totpConfig && typeof raw.totpConfig === 'object' ? { ...raw.totpConfig } : null,
    cloudTotpEnabled: Boolean(raw.cloudTotpEnabled),
    cloudTotpRequired: Boolean(raw.cloudTotpRequired),
    autoLockMinutes: typeof raw.autoLockMinutes === 'number' && raw.autoLockMinutes >= 0 ? Math.floor(raw.autoLockMinutes) : DEFAULT_AUTO_LOCK_MINUTES,
    lastSyncAt: typeof raw.lastSyncAt === 'number' ? raw.lastSyncAt : null,
  }
}

async function writeLocalStore(next: VaultLocalStoreData): Promise<void> {
  if (typeof chrome === 'undefined' || !chrome.storage?.local) return
  await chrome.storage.local.set({ [VAULT_LOCAL_STORE_KEY]: next })
}

async function readLockout(): Promise<VaultLockoutData> {
  if (typeof chrome === 'undefined' || !chrome.storage?.local) {
    return { failedAttempts: 0, lockedUntil: 0 }
  }
  const data = await chrome.storage.local.get(VAULT_LOCKOUT_STORE_KEY)
  const raw = data?.[VAULT_LOCKOUT_STORE_KEY] as Partial<VaultLockoutData> | undefined
  return {
    failedAttempts: typeof raw?.failedAttempts === 'number' && raw.failedAttempts > 0 ? Math.floor(raw.failedAttempts) : 0,
    lockedUntil: typeof raw?.lockedUntil === 'number' && raw.lockedUntil > 0 ? raw.lockedUntil : 0,
  }
}

async function writeLockout(next: VaultLockoutData): Promise<void> {
  if (typeof chrome === 'undefined' || !chrome.storage?.local) return
  await chrome.storage.local.set({ [VAULT_LOCKOUT_STORE_KEY]: next })
}

function computeLockoutCooldownMs(failedAttempts: number): number {
  if (failedAttempts < 5) return 0
  if (failedAttempts === 5) return 30_000
  if (failedAttempts === 6) return 120_000
  if (failedAttempts === 7) return 300_000
  return 600_000
}

async function readActiveSession(autoLockMinutes: number, touchAccess = false): Promise<VaultSessionData | null> {
  if (typeof chrome === 'undefined' || !chrome.storage?.session) {
    return null
  }
  const data = await chrome.storage.session.get(VAULT_SESSION_STORE_KEY)
  const raw = data?.[VAULT_SESSION_STORE_KEY] as Partial<VaultSessionData> | undefined
  if (!raw || typeof raw.dekBase64Url !== 'string' || !raw.dekBase64Url || typeof raw.vaultId !== 'string' || !raw.vaultId) {
    return null
  }
  const now = Date.now()
  const lastAccessedAt = typeof raw.lastAccessedAt === 'number' ? raw.lastAccessedAt : now
  if (autoLockMinutes > 0 && now - lastAccessedAt > autoLockMinutes * 60_000) {
    await lockVaultSession()
    return null
  }
  const session: VaultSessionData = {
    vaultId: raw.vaultId,
    dekBase64Url: raw.dekBase64Url,
    unlockedAt: typeof raw.unlockedAt === 'number' ? raw.unlockedAt : now,
    lastAccessedAt: touchAccess ? now : lastAccessedAt,
  }
  if (touchAccess) {
    await chrome.storage.session.set({ [VAULT_SESSION_STORE_KEY]: session }).catch(() => undefined)
  }
  return session
}

async function writeActiveSession(vaultId: string, dekBase64Url: string): Promise<void> {
  if (typeof chrome === 'undefined' || !chrome.storage?.session) return
  const now = Date.now()
  const payload: VaultSessionData = {
    vaultId,
    dekBase64Url,
    unlockedAt: now,
    lastAccessedAt: now,
  }
  await chrome.storage.session.set({ [VAULT_SESSION_STORE_KEY]: payload })
}

function settlePendingUnlockWaiters(unlocked: boolean, requestId?: string): void {
  const prevPrompt = activeSidepanelPrompt
  const notifiedTabs = new Set<number>()
  if (!requestId || prevPrompt?.requestId === requestId) {
    void persistActiveSidepanelPrompt(null)
    if (prevPrompt?.tabId != null) {
      notifiedTabs.add(prevPrompt.tabId)
      notifyTabHideVaultBanner(prevPrompt.tabId)
    }
  }
  if (pendingUnlockWaiters.size === 0) return
  const waiters = Array.from(pendingUnlockWaiters)
  for (const w of waiters) {
    if (requestId && w.requestId && w.requestId !== requestId) {
      continue
    }
    pendingUnlockWaiters.delete(w)
    clearTimeout(w.timer)
    if (w.tabId != null && !notifiedTabs.has(w.tabId)) {
      notifiedTabs.add(w.tabId)
      notifyTabHideVaultBanner(w.tabId)
    }
    w.resolve(unlocked)
  }
}

function notifyUnlockSucceededForActivePrompts(): void {
  if (activeSidepanelPrompt && activeSidepanelPrompt.kind === 'capture' && activeSidepanelPrompt.needsUnlock) {
    // Keep capture card open with `needsUnlock: false` so user can finish entering the new secret!
    void persistActiveSidepanelPrompt({
      ...activeSidepanelPrompt,
      needsUnlock: false,
      hasPasskeyUnlock: false,
      hasTotpQuickUnlock: false,
    })
    return
  }
  settlePendingUnlockWaiters(true)
}

async function maybeRestoreTotpQuickUnlockSlot(store: VaultLocalStoreData, vaultId: string, dekBase64Url: string): Promise<void> {
  if (!store.totpConfig?.enabled) return
  if (!store.totpConfig.quickUnlockSealedDek || store.totpConfig.quickUnlockFailedAttempts > 0) {
    store.totpConfig.quickUnlockSealedDek = await sealExtensionSecret(dekBase64Url, buildTotpQuickDekAad(vaultId))
    store.totpConfig.quickUnlockFailedAttempts = 0
    await writeLocalStore(store)
  }
}

async function resolveVaultKeyProofHeader(store: VaultLocalStoreData): Promise<Record<string, string>> {
  if (!store.wrappedDek || !store.pairedVaultKeySealed) {
    return {}
  }
  const pairedKey = await openExtensionSecret(store.pairedVaultKeySealed, PAIRED_VAULT_KEY_AAD)
  if (!pairedKey) {
    return {}
  }
  try {
    const proof = await computeVaultKeyProof(pairedKey, store.wrappedDek.vaultId)
    return { 'X-Magky-Vault-Key-Proof': proof }
  } catch {
    return {}
  }
}

function toPublicSummary(item: VaultItemEnvelope): VaultPublicItemSummary {
  return {
    key: item.key,
    labelHint: item.labelHint || item.key,
    type: item.type,
    allowedHosts: [...item.allowedHosts],
    syncEnabled: item.syncEnabled,
    ...(item.requireConfirmEachUse ? { requireConfirmEachUse: true } : {}),
    version: item.version,
    updatedAt: item.updatedAt,
  }
}

async function resolvePrimarySyncService(): Promise<{ id: string; baseUrl: string; scriptKey: string } | null> {
  const state = await ensureExtensionServicesState()
  const found = state.services.find((s) => s.enabled !== false && s.baseUrl.trim() && s.scriptKey.trim())
  if (!found) return null
  return {
    id: found.id,
    baseUrl: found.baseUrl.trim().replace(/\/+$/, ''),
    scriptKey: found.scriptKey.trim(),
  }
}

/**
 * Return the public status snapshot of the Secret Vault (safe for locked Admin view, Popup, and `ext_vault_list`).
 * @returns Current `VaultStatusSnapshot` without any plaintext or ciphertext fields
 */
export async function getVaultStatus(): Promise<VaultStatusSnapshot> {
  const [store, lockout] = await Promise.all([readLocalStore(), readLockout()])
  const session = await readActiveSession(store.autoLockMinutes, false)
  const now = Date.now()

  let state: VaultStatusSnapshot['state'] = 'uninitialized'
  if (store.wrappedDek) {
    if (!store.pairedVaultKeySealed) {
      state = 'needs_pairing'
    } else if (session && session.vaultId === store.wrappedDek.vaultId) {
      state = 'unlocked'
    } else {
      state = 'locked'
    }
  } else if (store.cloudTotpRequired) {
    state = 'needs_pairing'
  }

  const items = Object.values(store.items)
    .filter((item) => !item.deletedAt)
    .map(toPublicSummary)
    .sort((a, b) => a.key.localeCompare(b.key))

  const totpEnabled = Boolean(store.totpConfig?.enabled)
  const totpQuickUnlockAvailable = Boolean(totpEnabled && store.totpConfig?.quickUnlockSealedDek)

  return {
    state,
    vaultId: store.wrappedDek?.vaultId ?? null,
    autoLockMinutes: store.autoLockMinutes,
    lockedUntil: lockout.lockedUntil > now ? lockout.lockedUntil : 0,
    failedAttempts: lockout.failedAttempts,
    lastSyncAt: store.lastSyncAt,
    items,
    passkeys: store.passkeys.map(toPasskeySummary),
    totpEnabled,
    totpQuickUnlockAvailable,
    totpRemainingRecoveryCodes: store.totpConfig?.recoveryCodeHashes?.length ?? 0,
    cloudTotpEnabled: store.cloudTotpEnabled || totpEnabled,
    cloudTotpRequired: store.cloudTotpRequired,
  }
}

/**
 * Immediately lock the Secret Vault, wiping the session DEK from `chrome.storage.session`
 * and purging all dynamically tracked runtime secret substrings from log redaction memory.
 * @returns Updated `VaultStatusSnapshot`
 */
export async function lockVaultSession(): Promise<VaultStatusSnapshot> {
  clearRuntimeSecretsForMasking()
  pendingTotpDraftSecret = null
  if (typeof chrome !== 'undefined' && chrome.storage?.session) {
    await chrome.storage.session.remove(VAULT_SESSION_STORE_KEY).catch(() => undefined)
  }
  settlePendingUnlockWaiters(false)
  return getVaultStatus()
}

/**
 * Completely wipe and reset the Secret Vault locally (wrapped DEK, paired MKV1 key, passkeys, TOTP config,
 * lockout counter, session DEK, and all encrypted items) AND purge cloud-synced Vault rows on the connected server.
 * When cloud 2FA is enabled and `purgeCloud !== false`, passes `X-Magky-Vault-Totp` for server authorization.
 * @param options Optional `purgeCloud` flag (defaults to `true`) and `totpCode` for cloud 2FA verification
 * @returns Fresh `uninitialized` `VaultStatusSnapshot`
 */
export async function resetVaultCompletely(options?: { purgeCloud?: boolean; totpCode?: string }): Promise<VaultStatusSnapshot> {
  if (options?.purgeCloud !== false) {
    const service = await resolvePrimarySyncService().catch(() => null)
    if (service) {
      const headers: Record<string, string> = {}
      if (options?.totpCode?.trim()) {
        headers['X-Magky-Vault-Totp'] = options.totpCode.trim()
      }
      const res = await fetchWithServiceAuth(service, '/api/v1/vault', {
        method: 'DELETE',
        headers,
      }).catch(() => null)
      if (res && res.status === 403) {
        const body = (await res.json().catch(() => null)) as { message?: string } | null
        throw new Error(body?.message || 'VAULT_TOTP_REQUIRED: Enter your 6-digit 2FA code or recovery code to reset cloud Vault.')
      }
    }
  }

  clearRuntimeSecretsForMasking()
  pendingTotpDraftSecret = null
  settlePendingUnlockWaiters(false)

  if (typeof chrome !== 'undefined') {
    if (chrome.storage?.session) {
      await chrome.storage.session.remove([VAULT_SESSION_STORE_KEY, VAULT_PENDING_PROMPT_SESSION_KEY]).catch(() => undefined)
    }
    if (chrome.storage?.local) {
      await chrome.storage.local.remove([VAULT_LOCAL_STORE_KEY, VAULT_LOCKOUT_STORE_KEY]).catch(() => undefined)
    }
  }

  return getVaultStatus()
}

/**
 * Initialize a brand-new Secret Vault on this device, returning the one-time 256-bit `MKV1-...` Vault Key
 * for user backup and unlocking the current browser session.
 * @param passphrase User-chosen Master Passphrase (min 6 characters)
 * @param options Optional auto-lock timeout override
 * @returns Generated `vaultKey` and updated `VaultStatusSnapshot`
 */
export async function setupNewVault(passphrase: string, options?: { autoLockMinutes?: number }): Promise<{ vaultKey: string; status: VaultStatusSnapshot }> {
  const existing = await readLocalStore()
  if (existing.wrappedDek && existing.pairedVaultKeySealed) {
    throw new Error('Vault is already initialized on this device.')
  }

  const initialized = await initializeNewVaultCrypto(passphrase)
  const sealedVaultKey = await sealExtensionSecret(initialized.vaultKey, PAIRED_VAULT_KEY_AAD)
  const nextStore: VaultLocalStoreData = {
    wrappedDek: initialized.wrappedDek,
    pairedVaultKeySealed: sealedVaultKey,
    items: {},
    passkeys: [],
    totpConfig: null,
    cloudTotpEnabled: false,
    cloudTotpRequired: false,
    autoLockMinutes: typeof options?.autoLockMinutes === 'number' && options.autoLockMinutes >= 0 ? Math.floor(options.autoLockMinutes) : DEFAULT_AUTO_LOCK_MINUTES,
    lastSyncAt: null,
  }

  await writeLocalStore(nextStore)
  await writeLockout({ failedAttempts: 0, lockedUntil: 0 })
  await writeActiveSession(initialized.vaultId, initialized.dekBase64Url)
  void syncVaultWithServer().catch(() => undefined)

  return {
    vaultKey: initialized.vaultKey,
    status: await getVaultStatus(),
  }
}

/**
 * Pair this browser with an existing cloud-synced Secret Vault using the user's 256-bit `MKV1-...` Vault Key
 * and Master Passphrase (plus 6-digit TOTP or recovery code when cloud 2FA is enabled).
 * @param vaultKey User-pasted `MKV1-...` recovery Vault Key
 * @param passphrase Master Passphrase
 * @param totpCode Optional 6-digit TOTP or recovery code required when cloud Vault has 2FA enabled
 * @returns Updated `VaultStatusSnapshot` after pairing and decryption verification
 */
export async function pairExistingVault(vaultKey: string, passphrase: string, totpCode?: string): Promise<VaultStatusSnapshot> {
  parseVaultKeyBytes(vaultKey)

  let store = await readLocalStore()
  if (!store.wrappedDek) {
    await syncVaultWithServer({ pullOnly: true, strictPair: true, totpCode })
    store = await readLocalStore()
  }
  if (!store.wrappedDek) {
    throw new Error('No cloud Vault configuration found on the connected Magky server. Initialize a new Vault first or check your server sign-in.')
  }

  const dekBase64Url = await unwrapVaultDek(store.wrappedDek, passphrase, vaultKey)
  const sealedVaultKey = await sealExtensionSecret(vaultKey.trim().toUpperCase(), PAIRED_VAULT_KEY_AAD)
  store.pairedVaultKeySealed = sealedVaultKey
  store.cloudTotpRequired = false
  await writeLocalStore(store)
  await writeLockout({ failedAttempts: 0, lockedUntil: 0 })
  await writeActiveSession(store.wrappedDek.vaultId, dekBase64Url)
  notifyUnlockSucceededForActivePrompts()
  return getVaultStatus()
}

/**
 * Unlock the paired local Secret Vault for the active browser session using the Master Passphrase (Lock 1).
 * Automatically restores the local TOTP quick-unlock slot if it was previously wiped after failed attempts.
 * @param passphrase Master Passphrase entered by the user
 * @returns Updated `VaultStatusSnapshot`
 */
export async function unlockVaultSession(passphrase: string): Promise<VaultStatusSnapshot> {
  const [store, lockout] = await Promise.all([readLocalStore(), readLockout()])
  const now = Date.now()
  if (lockout.lockedUntil > now) {
    const waitSec = Math.ceil((lockout.lockedUntil - now) / 1000)
    throw new Error(`Too many failed attempts. Try again in ${waitSec}s.`)
  }
  if (!store.wrappedDek) {
    throw new Error('Secret Vault is not initialized.')
  }
  if (!store.pairedVaultKeySealed) {
    throw new Error('This device requires one-time Vault Key pairing in Admin -> Vault.')
  }

  const pairedVaultKey = await openExtensionSecret(store.pairedVaultKeySealed, PAIRED_VAULT_KEY_AAD)
  if (!pairedVaultKey) {
    throw new Error('Paired device Vault Key could not be opened. Re-pair using your MKV1 Vault Key in Admin -> Vault.')
  }

  try {
    const dekBase64Url = await unwrapVaultDek(store.wrappedDek, passphrase, pairedVaultKey)
    await writeLockout({ failedAttempts: 0, lockedUntil: 0 })
    await writeActiveSession(store.wrappedDek.vaultId, dekBase64Url)
    await maybeRestoreTotpQuickUnlockSlot(store, store.wrappedDek.vaultId, dekBase64Url)
    notifyUnlockSucceededForActivePrompts()
    return getVaultStatus()
  } catch {
    const failedAttempts = lockout.failedAttempts + 1
    const cooldownMs = computeLockoutCooldownMs(failedAttempts)
    const lockedUntil = cooldownMs > 0 ? Date.now() + cooldownMs : 0
    await writeLockout({ failedAttempts, lockedUntil })
    if (cooldownMs > 0) {
      throw new Error(`Invalid Master Passphrase. Vault locked for ${Math.ceil(cooldownMs / 1000)}s after ${failedAttempts} failed attempts.`)
    }
    throw new Error('Invalid Master Passphrase.')
  }
}

async function verifyLocalTotpOrRecovery(store: VaultLocalStoreData, vaultId: string, code: string): Promise<{ valid: boolean; consumedRecovery: boolean }> {
  if (!store.totpConfig?.enabled) {
    return { valid: false, consumedRecovery: false }
  }
  const trimmed = code.trim()
  if (!trimmed) {
    return { valid: false, consumedRecovery: false }
  }
  const secret = await openExtensionSecret(store.totpConfig.sealedSecret, buildTotpSecretAad(vaultId))
  if (secret && (await verifyVaultTotpCode({ secret, code: trimmed }))) {
    return { valid: true, consumedRecovery: false }
  }
  try {
    const candidateHash = await hashVaultTotpRecoveryCode(vaultId, trimmed)
    const hitIdx = store.totpConfig.recoveryCodeHashes.indexOf(candidateHash)
    if (hitIdx !== -1) {
      store.totpConfig.recoveryCodeHashes.splice(hitIdx, 1)
      return { valid: true, consumedRecovery: true }
    }
  } catch {
    // Not a recovery code format
  }
  return { valid: false, consumedRecovery: false }
}

/**
 * Begin offline TOTP 2FA setup on an unlocked Vault, returning a Base32 secret, `otpauth://` URI, and offline QR `<svg>`.
 * @returns Ephemeral `VaultTotpSetupDraft`
 */
export async function beginVaultTotpSetup(): Promise<VaultTotpSetupDraft> {
  const store = await readLocalStore()
  if (!store.wrappedDek) {
    throw new Error('Vault is not initialized.')
  }
  const session = await readActiveSession(store.autoLockMinutes, true)
  if (!session || session.vaultId !== store.wrappedDek.vaultId) {
    throw new Error('Unlock the Vault first before configuring 2FA.')
  }
  const secret = generateVaultTotpSecret()
  const otpauthUri = buildVaultTotpUri({
    secret,
    accountName: store.wrappedDek.vaultId.slice(0, 8),
    issuer: 'Magky Vault',
  })
  const qrSvg = renderQrCodeSvg(otpauthUri, { sizePx: 168, margin: 2 })
  pendingTotpDraftSecret = {
    vaultId: store.wrappedDek.vaultId,
    secret,
    expiresAt: Date.now() + 10 * 60_000,
  }
  return { secret, otpauthUri, qrSvg }
}

/**
 * Verify the 6-digit TOTP code against the active setup draft, seal the local TOTP quick-unlock DEK slot,
 * register cloud 2FA protection if a server is connected, and return 8 one-time recovery codes.
 * @param code 6-digit code from the user's Authenticator app
 * @returns One-time `recoveryCodes` and updated `VaultStatusSnapshot`
 */
export async function confirmVaultTotpSetup(code: string): Promise<{ recoveryCodes: string[]; status: VaultStatusSnapshot }> {
  const store = await readLocalStore()
  if (!store.wrappedDek) {
    throw new Error('Vault is not initialized.')
  }
  const session = await readActiveSession(store.autoLockMinutes, true)
  if (!session || session.vaultId !== store.wrappedDek.vaultId) {
    throw new Error('Unlock the Vault first before enabling 2FA.')
  }
  if (!pendingTotpDraftSecret || pendingTotpDraftSecret.vaultId !== store.wrappedDek.vaultId || pendingTotpDraftSecret.expiresAt <= Date.now()) {
    throw new Error('TOTP setup session expired. Click Enable 2FA again to generate a fresh QR code.')
  }

  const secret = pendingTotpDraftSecret.secret
  const valid = await verifyVaultTotpCode({ secret, code })
  if (!valid) {
    throw new Error('Invalid 6-digit verification code. Check your device clock and Authenticator app.')
  }

  const recoveryCodes = generateVaultTotpRecoveryCodes(8)
  const recoveryCodeHashes = await Promise.all(recoveryCodes.map((rc) => hashVaultTotpRecoveryCode(store.wrappedDek!.vaultId, rc)))
  const sealedSecret = await sealExtensionSecret(secret, buildTotpSecretAad(store.wrappedDek.vaultId))
  const quickUnlockSealedDek = await sealExtensionSecret(session.dekBase64Url, buildTotpQuickDekAad(store.wrappedDek.vaultId))

  // Sync Vault config + activate cloud 2FA when connected to a Magky server
  const service = await resolvePrimarySyncService().catch(() => null)
  let cloudActivated = false
  if (service) {
    const proofHeaders = await resolveVaultKeyProofHeader(store)
    await fetchWithServiceAuth(service, '/api/v1/vault', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...proofHeaders },
      body: JSON.stringify({ vaultConfig: store.wrappedDek, items: [] }),
    }).catch(() => null)

    const cloudRes = await fetchWithServiceAuth(service, '/api/v1/vault/totp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...proofHeaders },
      body: JSON.stringify({
        action: 'enable',
        vaultId: store.wrappedDek.vaultId,
        secret,
        recoveryHashes: recoveryCodeHashes,
        code: code.trim(),
      }),
    }).catch(() => null)
    cloudActivated = Boolean(cloudRes?.ok)
  }

  store.totpConfig = {
    enabled: true,
    sealedSecret,
    quickUnlockSealedDek,
    quickUnlockFailedAttempts: 0,
    recoveryCodeHashes,
    enabledAt: Date.now(),
  }
  store.cloudTotpEnabled = cloudActivated || store.cloudTotpEnabled
  pendingTotpDraftSecret = null
  await writeLocalStore(store)

  return {
    recoveryCodes,
    status: await getVaultStatus(),
  }
}

/**
 * Disable TOTP 2FA locally and on the connected cloud server after verifying a valid 6-digit TOTP or recovery code.
 * @param code Current 6-digit TOTP code or one-time recovery code
 * @returns Updated `VaultStatusSnapshot`
 */
export async function disableVaultTotp(code: string): Promise<VaultStatusSnapshot> {
  const store = await readLocalStore()
  if (!store.wrappedDek) {
    throw new Error('Vault is not initialized.')
  }
  if (store.totpConfig?.enabled) {
    const verified = await verifyLocalTotpOrRecovery(store, store.wrappedDek.vaultId, code)
    if (!verified.valid) {
      throw new Error('Invalid 6-digit 2FA code or recovery code.')
    }
  }

  const service = await resolvePrimarySyncService().catch(() => null)
  if (service && (store.cloudTotpEnabled || store.totpConfig?.enabled)) {
    const res = await fetchWithServiceAuth(service, '/api/v1/vault/totp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'disable', code: code.trim() }),
    }).catch(() => null)
    if (res && !res.ok && !store.totpConfig?.enabled) {
      throw new Error('Invalid 6-digit 2FA code or recovery code.')
    }
  }

  store.totpConfig = null
  store.cloudTotpEnabled = false
  await writeLocalStore(store)
  return getVaultStatus()
}

/**
 * Unlock the paired local Secret Vault using a 6-digit TOTP code or recovery code (Lock 3).
 * Auto-destroys the local quick-unlock DEK slot after 5 consecutive wrong attempts to prevent brute-forcing.
 * @param code 6-digit Authenticator code or one-time recovery code
 * @returns Updated `VaultStatusSnapshot`
 */
export async function unlockVaultWithTotp(code: string): Promise<VaultStatusSnapshot> {
  const [store, lockout] = await Promise.all([readLocalStore(), readLockout()])
  const now = Date.now()
  if (lockout.lockedUntil > now) {
    const waitSec = Math.ceil((lockout.lockedUntil - now) / 1000)
    throw new Error(`Too many failed attempts. Try again in ${waitSec}s.`)
  }
  if (!store.wrappedDek || !store.pairedVaultKeySealed) {
    throw new Error('Vault is not paired on this device.')
  }
  if (!store.totpConfig?.enabled) {
    throw new Error('TOTP 2FA is not enabled on this device.')
  }
  if (!store.totpConfig.quickUnlockSealedDek) {
    throw new Error('2FA quick-unlock is disabled after repeated failures. Unlock once with your Master Passphrase to restore it.')
  }

  const check = await verifyLocalTotpOrRecovery(store, store.wrappedDek.vaultId, code)
  if (!check.valid) {
    const quickStrikes = (store.totpConfig.quickUnlockFailedAttempts ?? 0) + 1
    store.totpConfig.quickUnlockFailedAttempts = quickStrikes
    const wipedQuickSlot = quickStrikes >= MAX_TOTP_QUICK_UNLOCK_STRIKES
    if (wipedQuickSlot) {
      store.totpConfig.quickUnlockSealedDek = null
    }
    await writeLocalStore(store)

    const failedAttempts = Math.max(lockout.failedAttempts + 1, wipedQuickSlot ? 5 : 0)
    const cooldownMs = computeLockoutCooldownMs(failedAttempts)
    const lockedUntil = cooldownMs > 0 ? Date.now() + cooldownMs : 0
    await writeLockout({ failedAttempts, lockedUntil })

    if (wipedQuickSlot) {
      throw new Error('Too many wrong 2FA codes. Local 2FA quick-unlock slot was wiped for security — please unlock with your Master Passphrase.')
    }
    throw new Error('Invalid 6-digit 2FA code.')
  }

  const dekBase64Url = await openExtensionSecret(store.totpConfig.quickUnlockSealedDek, buildTotpQuickDekAad(store.wrappedDek.vaultId))
  if (!dekBase64Url) {
    store.totpConfig.quickUnlockSealedDek = null
    await writeLocalStore(store)
    throw new Error('Local 2FA quick-unlock key is unavailable. Please unlock with your Master Passphrase.')
  }

  store.totpConfig.quickUnlockFailedAttempts = 0
  await writeLocalStore(store)
  await writeLockout({ failedAttempts: 0, lockedUntil: 0 })
  await writeActiveSession(store.wrappedDek.vaultId, dekBase64Url)
  notifyUnlockSucceededForActivePrompts()
  return getVaultStatus()
}

/**
 * Issue a single-use WebAuthn challenge for registering a new device key (`purpose: 'register'`)
 * or unlocking a locked Vault (`purpose: 'unlock'`).
 * @param purpose `'register'` or `'unlock'`
 * @param expectedOriginOverride Optional explicit origin override for tests
 * @returns Challenge payload + registered local passkey summaries
 */
export async function beginVaultWebAuthnChallenge(
  purpose: 'register' | 'unlock',
  expectedOriginOverride?: string
): Promise<{ challengeId: string; challenge: string; prfSalt: string; vaultId: string; passkeys: VaultPasskeySummary[] }> {
  const store = await readLocalStore()
  if (!store.wrappedDek || !store.pairedVaultKeySealed) {
    throw new Error('Vault is not initialized on this device.')
  }
  if (purpose === 'register') {
    const session = await readActiveSession(store.autoLockMinutes, true)
    if (!session || session.vaultId !== store.wrappedDek.vaultId) {
      throw new Error('Unlock the Vault first before registering a WebAuthn device key.')
    }
  } else if (store.passkeys.length === 0) {
    throw new Error('No WebAuthn device key is registered on this browser yet.')
  }

  const issued = issueVaultWebAuthnChallenge(purpose, expectedOriginOverride)
  return {
    ...issued,
    vaultId: store.wrappedDek.vaultId,
    passkeys: store.passkeys.map(toPasskeySummary),
  }
}

/**
 * Complete WebAuthn device key registration on an unlocked Vault (supports both hardware `prf` and verified SPKI `local-assertion` modes).
 * @param input Attestation & PRF/SPKI material returned by `navigator.credentials.create`
 * @returns Updated `VaultStatusSnapshot`
 */
export async function finishVaultWebAuthnRegistration(input: {
  challengeId: string
  credentialId: string
  label: string
  clientDataJSON: string
  prfOutput?: string
  spkiPublicKey?: string
  coseAlg?: number
  transports?: string[]
}): Promise<VaultStatusSnapshot> {
  const store = await readLocalStore()
  if (!store.wrappedDek) {
    throw new Error('Vault is not initialized.')
  }
  const session = await readActiveSession(store.autoLockMinutes, true)
  if (!session || session.vaultId !== store.wrappedDek.vaultId) {
    throw new Error('Vault must be unlocked to register a WebAuthn device key.')
  }

  const consumed = consumeAndVerifyWebAuthnClientData({
    challengeId: input.challengeId,
    purpose: 'register',
    expectedType: 'webauthn.create',
    clientDataJSON: input.clientDataJSON,
  })

  const credentialId = input.credentialId.trim()
  if (!credentialId) {
    throw new Error('Missing WebAuthn credentialId.')
  }
  const cleanLabel = input.label.trim().slice(0, 64) || 'Device Passkey'

  let record: StoredVaultPasskeyRecord
  if (input.prfOutput && input.prfOutput.trim()) {
    const prfBytes = base64UrlToBytes(input.prfOutput)
    const wrapped = await wrapVaultDekWithHardwareSecret({
      vaultId: store.wrappedDek.vaultId,
      credentialId,
      dekBase64Url: session.dekBase64Url,
      secretBytes: prfBytes,
    })
    record = {
      id: credentialId,
      label: cleanLabel,
      mode: 'prf',
      prfSalt: consumed.prfSalt,
      wrappedDekIv: wrapped.iv,
      wrappedDekCt: wrapped.ct,
      ...(input.transports && input.transports.length > 0 ? { transports: input.transports } : {}),
      createdAt: Date.now(),
      lastUsedAt: null,
    }
  } else {
    if (!input.spkiPublicKey || (input.coseAlg !== -7 && input.coseAlg !== -257)) {
      throw new Error('Authenticator did not provide PRF key material or supported ES256/RS256 public key.')
    }
    const randomWrapBytes = crypto.getRandomValues(new Uint8Array(32))
    const wrapped = await wrapVaultDekWithHardwareSecret({
      vaultId: store.wrappedDek.vaultId,
      credentialId,
      dekBase64Url: session.dekBase64Url,
      secretBytes: randomWrapBytes,
    })
    const sealedWrapKey = await sealExtensionSecret(bytesToBase64Url(randomWrapBytes), buildPasskeyLocalWrapAad(store.wrappedDek.vaultId, credentialId))
    record = {
      id: credentialId,
      label: cleanLabel,
      mode: 'local-assertion',
      spkiPublicKey: input.spkiPublicKey,
      coseAlg: input.coseAlg,
      sealedWrapKey,
      wrappedDekIv: wrapped.iv,
      wrappedDekCt: wrapped.ct,
      ...(input.transports && input.transports.length > 0 ? { transports: input.transports } : {}),
      createdAt: Date.now(),
      lastUsedAt: null,
    }
  }

  store.passkeys = [...store.passkeys.filter((p) => p.id !== credentialId), record]
  await writeLocalStore(store)
  return getVaultStatus()
}

/**
 * Unlock the paired local Secret Vault via WebAuthn device key assertion (Lock 2 — Touch ID / Windows Hello / YubiKey).
 * Requires single-use challenge verification + either hardware PRF output or cryptographic ECDSA/RS256 signature verification (`UV=1`).
 * @param input Assertion response payload from `navigator.credentials.get`
 * @returns Updated `VaultStatusSnapshot`
 */
export async function completeVaultWebAuthnUnlock(input: {
  challengeId: string
  credentialId: string
  clientDataJSON: string
  authenticatorData: string
  signature: string
  prfOutput?: string
}): Promise<VaultStatusSnapshot> {
  const store = await readLocalStore()
  if (!store.wrappedDek || !store.pairedVaultKeySealed) {
    throw new Error('Vault is not initialized on this device.')
  }

  consumeAndVerifyWebAuthnClientData({
    challengeId: input.challengeId,
    purpose: 'unlock',
    expectedType: 'webauthn.get',
    clientDataJSON: input.clientDataJSON,
  })

  const passkey = store.passkeys.find((p) => p.id === input.credentialId)
  if (!passkey) {
    throw new Error('Unrecognized WebAuthn device key.')
  }

  let dekBase64Url: string
  if (passkey.mode === 'prf') {
    if (!input.prfOutput) {
      throw new Error('Authenticator did not return WebAuthn PRF secret.')
    }
    dekBase64Url = await unwrapVaultDekWithHardwareSecret({
      vaultId: store.wrappedDek.vaultId,
      credentialId: passkey.id,
      iv: passkey.wrappedDekIv,
      ct: passkey.wrappedDekCt,
      secretBytes: base64UrlToBytes(input.prfOutput),
    })
  } else {
    if (!passkey.spkiPublicKey || !passkey.coseAlg || !passkey.sealedWrapKey) {
      throw new Error('Corrupted local WebAuthn credential metadata.')
    }
    const verified = await verifyWebAuthnAssertionSignature({
      spkiPublicKeyBase64Url: passkey.spkiPublicKey,
      coseAlg: passkey.coseAlg,
      authenticatorDataBase64Url: input.authenticatorData,
      clientDataJSONBase64Url: input.clientDataJSON,
      signatureBase64Url: input.signature,
    })
    if (!verified) {
      throw new Error('WebAuthn assertion signature verification failed.')
    }
    const wrapKeyB64 = await openExtensionSecret(passkey.sealedWrapKey, buildPasskeyLocalWrapAad(store.wrappedDek.vaultId, passkey.id))
    if (!wrapKeyB64) {
      throw new Error('Local WebAuthn wrap key could not be unsealed.')
    }
    dekBase64Url = await unwrapVaultDekWithHardwareSecret({
      vaultId: store.wrappedDek.vaultId,
      credentialId: passkey.id,
      iv: passkey.wrappedDekIv,
      ct: passkey.wrappedDekCt,
      secretBytes: base64UrlToBytes(wrapKeyB64),
    })
  }

  passkey.lastUsedAt = Date.now()
  await writeLocalStore(store)
  await writeLockout({ failedAttempts: 0, lockedUntil: 0 })
  await writeActiveSession(store.wrappedDek.vaultId, dekBase64Url)
  await maybeRestoreTotpQuickUnlockSlot(store, store.wrappedDek.vaultId, dekBase64Url)
  notifyUnlockSucceededForActivePrompts()
  return getVaultStatus()
}

/**
 * Remove a registered local WebAuthn device key from this browser.
 * @param credentialId Base64url credential ID to remove
 * @returns Updated `VaultStatusSnapshot`
 */
export async function deleteVaultWebAuthnPasskey(credentialId: string): Promise<VaultStatusSnapshot> {
  const store = await readLocalStore()
  if (!store.wrappedDek) {
    throw new Error('Vault is not initialized.')
  }
  const session = await readActiveSession(store.autoLockMinutes, true)
  if (!session || session.vaultId !== store.wrappedDek.vaultId) {
    throw new Error('Unlock the Vault first before removing a device key.')
  }
  store.passkeys = store.passkeys.filter((p) => p.id !== credentialId)
  await writeLocalStore(store)
  return getVaultStatus()
}

/**
 * Cancel any in-flight Side Panel Vault prompt (called when user dismisses the launcher banner or Side Panel card).
 * @param requestId Optional specific prompt `requestId` to cancel
 * @returns Void
 */
export function cancelPendingVaultUnlockPrompts(requestId?: string): void {
  settlePendingUnlockWaiters(false, requestId)
}

/**
 * Read the currently active pending Side Panel Vault prompt (if any).
 * @param tabId Optional active tab filter
 * @returns Active `PendingVaultSidepanelPrompt` or `null`
 */
export async function getPendingVaultSidepanelPrompt(tabId?: number): Promise<PendingVaultSidepanelPrompt | null> {
  let prompt = activeSidepanelPrompt
  if (!prompt && typeof chrome !== 'undefined' && chrome.storage?.session) {
    const data = await chrome.storage.session.get(VAULT_PENDING_PROMPT_SESSION_KEY).catch(() => ({}))
    const raw = (data as Record<string, unknown>)?.[VAULT_PENDING_PROMPT_SESSION_KEY] as PendingVaultSidepanelPrompt | undefined
    if (raw && typeof raw.requestId === 'string') {
      prompt = raw
      activeSidepanelPrompt = raw
    }
  }
  if (!prompt) return null
  if (tabId != null && prompt.tabId !== tabId) {
    return prompt
  }
  return prompt
}

/**
 * Resolve an active Side Panel Vault prompt (`unlock` or `capture`), performing session unlock
 * (via Master Passphrase or 6-digit TOTP quick-unlock) and/or encrypted item creation inside Background.
 * @param input Resolution payload submitted from `sidepanel.html`
 * @returns Updated `VaultStatusSnapshot`
 */
export async function resolvePendingVaultSidepanelPrompt(input: {
  requestId: string
  passphrase?: string
  totpCode?: string
  type?: VaultSecretType
  username?: string
  value?: string
  syncEnabled?: boolean
}): Promise<VaultStatusSnapshot> {
  const prompt = await getPendingVaultSidepanelPrompt()
  if (!prompt || prompt.requestId !== input.requestId) {
    throw new Error('Vault prompt has expired or was already handled.')
  }

  const store = await readLocalStore()
  if (!store.wrappedDek || !store.pairedVaultKeySealed) {
    throw new Error('Secret Vault is not initialized on this device.')
  }

  let session = await readActiveSession(store.autoLockMinutes, true)
  if (!session || session.vaultId !== store.wrappedDek.vaultId) {
    const totp = (input.totpCode ?? '').trim()
    const pass = (input.passphrase ?? '').trim()

    if (totp && !pass) {
      if (prompt.kind === 'unlock') {
        const unlockedStatus = await unlockVaultWithTotp(totp)
        settlePendingUnlockWaiters(true, prompt.requestId)
        return unlockedStatus
      }
      // Unlock via TOTP for capture without settling capture waiter yet
      await unlockVaultWithTotp(totp)
      session = await readActiveSession(store.autoLockMinutes, true)
    } else {
      if (!pass) {
        throw new Error('Master Passphrase is required to unlock the Vault.')
      }
      if (prompt.kind === 'unlock') {
        const unlockedStatus = await unlockVaultSession(pass)
        settlePendingUnlockWaiters(true, prompt.requestId)
        return unlockedStatus
      }
      const lockout = await readLockout()
      const now = Date.now()
      if (lockout.lockedUntil > now) {
        throw new Error(`Too many failed attempts. Try again in ${Math.ceil((lockout.lockedUntil - now) / 1000)}s.`)
      }
      const pairedVaultKey = await openExtensionSecret(store.pairedVaultKeySealed, PAIRED_VAULT_KEY_AAD)
      if (!pairedVaultKey) {
        throw new Error('Paired Vault Key could not be opened.')
      }
      try {
        const dekBase64Url = await unwrapVaultDek(store.wrappedDek, pass, pairedVaultKey)
        await writeLockout({ failedAttempts: 0, lockedUntil: 0 })
        await writeActiveSession(store.wrappedDek.vaultId, dekBase64Url)
        await maybeRestoreTotpQuickUnlockSlot(store, store.wrappedDek.vaultId, dekBase64Url)
        session = await readActiveSession(store.autoLockMinutes, true)
      } catch {
        const failedAttempts = lockout.failedAttempts + 1
        const cooldownMs = computeLockoutCooldownMs(failedAttempts)
        const lockedUntil = cooldownMs > 0 ? Date.now() + cooldownMs : 0
        await writeLockout({ failedAttempts, lockedUntil })
        if (cooldownMs > 0) {
          throw new Error(`Invalid Master Passphrase. Vault locked for ${Math.ceil(cooldownMs / 1000)}s.`)
        }
        throw new Error('Invalid Master Passphrase.')
      }
    }
  }

  if (prompt.kind === 'capture') {
    const secretVal = input.value ?? ''
    if (!secretVal) {
      throw new Error('Secret value is required.')
    }
    const existing = store.items[prompt.secretKey]
    const allowedHosts = existing && !existing.deletedAt && doesUrlMatchVaultAllowedHosts(`https://${prompt.host}/`, existing.allowedHosts) ? existing.allowedHosts : [prompt.host]

    const fixedType: VaultSecretType = prompt.secretType ?? input.type ?? 'login'
    await upsertVaultSecretItem({
      key: prompt.secretKey,
      type: fixedType,
      allowedHosts,
      syncEnabled: input.syncEnabled ?? prompt.defaultSyncEnabled ?? true,
      payload: {
        label: prompt.label || prompt.secretKey,
        ...(fixedType === 'login' && input.username?.trim() ? { username: input.username.trim() } : {}),
        value: secretVal,
      },
    })
  }

  settlePendingUnlockWaiters(true, prompt.requestId)
  return getVaultStatus()
}

/**
 * Change the Master Passphrase of an unlocked Vault by re-wrapping the 256-bit DEK.
 * Existing WebAuthn device keys and local TOTP quick-unlock slots remain valid because the underlying DEK is unchanged.
 * @param currentPassphrase Current Master Passphrase for verification
 * @param newPassphrase New Master Passphrase (min 6 characters)
 * @returns Updated `VaultStatusSnapshot`
 */
export async function changeVaultPassphrase(currentPassphrase: string, newPassphrase: string): Promise<VaultStatusSnapshot> {
  const store = await readLocalStore()
  if (!store.wrappedDek || !store.pairedVaultKeySealed) {
    throw new Error('Vault is not initialized and paired on this device.')
  }
  const pairedVaultKey = await openExtensionSecret(store.pairedVaultKeySealed, PAIRED_VAULT_KEY_AAD)
  if (!pairedVaultKey) {
    throw new Error('Paired Vault Key unavailable.')
  }
  const dekBase64Url = await unwrapVaultDek(store.wrappedDek, currentPassphrase, pairedVaultKey)
  const rewrapped = await rewrapVaultDekWithNewPassphrase({
    vaultId: store.wrappedDek.vaultId,
    dekBase64Url,
    vaultKey: pairedVaultKey,
    newPassphrase,
  })
  store.wrappedDek = rewrapped
  await writeLocalStore(store)
  await writeActiveSession(rewrapped.vaultId, dekBase64Url)
  void syncVaultWithServer().catch(() => undefined)
  return getVaultStatus()
}

/**
 * Update the idle auto-lock timeout in minutes (`0` = lock on browser close only).
 * @param autoLockMinutes Idle minutes before automatic session lock
 * @returns Updated `VaultStatusSnapshot`
 */
export async function updateVaultAutoLockMinutes(autoLockMinutes: number): Promise<VaultStatusSnapshot> {
  const store = await readLocalStore()
  store.autoLockMinutes = Math.max(0, Math.min(24 * 60, Math.floor(autoLockMinutes)))
  await writeLocalStore(store)
  return getVaultStatus()
}

/**
 * Create or update an encrypted secret item inside an unlocked Secret Vault.
 * @param input Secret key, type, allowedHosts, sync flag, and plaintext payload
 * @returns Public summary of the saved item
 */
export async function upsertVaultSecretItem(input: {
  key: string
  type: VaultSecretType
  allowedHosts: string[]
  syncEnabled: boolean
  requireConfirmEachUse?: boolean
  payload: VaultSecretPayload
}): Promise<VaultPublicItemSummary> {
  const store = await readLocalStore()
  if (!store.wrappedDek) {
    throw new Error('Vault is not initialized.')
  }
  const session = await readActiveSession(store.autoLockMinutes, true)
  if (!session || session.vaultId !== store.wrappedDek.vaultId) {
    throw new Error('Vault is locked. Unlock the Vault first.')
  }

  const key = input.key.trim()
  if (!isValidVaultSecretKey(key)) {
    throw new Error(`Invalid Vault key "${key}". Use 1-64 characters from [a-zA-Z0-9_.-].`)
  }
  const canonicalHosts = normalizeAndValidateVaultAllowedHosts(input.allowedHosts)
  const prev = store.items[key]
  const nextVersion = prev ? prev.version + 1 : 1
  const envelope = await sealVaultItem({
    vaultId: store.wrappedDek.vaultId,
    dek: session.dekBase64Url,
    key,
    type: input.type,
    allowedHosts: canonicalHosts,
    syncEnabled: input.syncEnabled,
    requireConfirmEachUse: input.requireConfirmEachUse,
    payload: input.payload,
    version: nextVersion,
  })

  store.items[key] = envelope
  await writeLocalStore(store)
  if (envelope.syncEnabled) {
    void syncVaultWithServer().catch(() => undefined)
  }
  return toPublicSummary(envelope)
}

/**
 * Decrypt and read a single Vault item specifically for the privileged `admin.html#vault` UI when unlocked.
 * @param key Target Vault secret key
 * @returns Plaintext payload + public metadata
 */
export async function readVaultItemForAdmin(key: string): Promise<{ summary: VaultPublicItemSummary; payload: VaultSecretPayload }> {
  const store = await readLocalStore()
  if (!store.wrappedDek) {
    throw new Error('Vault is not initialized.')
  }
  const session = await readActiveSession(store.autoLockMinutes, true)
  if (!session || session.vaultId !== store.wrappedDek.vaultId) {
    throw new Error('Vault is locked. Authenticate first.')
  }
  const item = store.items[key.trim()]
  if (!item || item.deletedAt) {
    throw new Error(`Vault secret "${key}" not found.`)
  }
  const payload = await openVaultItem(item, store.wrappedDek.vaultId, session.dekBase64Url, { adminMode: true })
  return {
    summary: toPublicSummary(item),
    payload,
  }
}

/**
 * Delete a Vault item locally and propagate soft-deletion to the server when `syncEnabled` was active.
 * @param key Target Vault secret key
 * @returns Updated `VaultStatusSnapshot`
 */
export async function deleteVaultSecretItem(key: string): Promise<VaultStatusSnapshot> {
  const store = await readLocalStore()
  if (!store.wrappedDek) {
    throw new Error('Vault is not initialized.')
  }
  const session = await readActiveSession(store.autoLockMinutes, true)
  if (!session || session.vaultId !== store.wrappedDek.vaultId) {
    throw new Error('Vault is locked. Authenticate first.')
  }
  const cleanKey = key.trim()
  const existing = store.items[cleanKey]
  if (!existing) {
    return getVaultStatus()
  }
  const wasSynced = existing.syncEnabled
  delete store.items[cleanKey]
  await writeLocalStore(store)

  if (wasSynced) {
    const service = await resolvePrimarySyncService()
    if (service) {
      const proofHeaders = await resolveVaultKeyProofHeader(store)
      void fetchWithServiceAuth(service, `/api/v1/vault/items/${encodeURIComponent(cleanKey)}`, {
        method: 'DELETE',
        headers: proofHeaders,
      }).catch(() => undefined)
    }
  }
  return getVaultStatus()
}

/**
 * Synchronize zero-knowledge E2EE Vault envelopes (`syncEnabled: true`) with the connected Magky server.
 * Attaches `X-Magky-Vault-Key-Proof` automatically on paired devices so cloud 2FA never interrupts background sync.
 * @param options Optional `pullOnly`, `strictPair`, and `totpCode` parameters
 * @returns Updated `VaultStatusSnapshot`
 */
export async function syncVaultWithServer(options?: { pullOnly?: boolean; strictPair?: boolean; totpCode?: string }): Promise<VaultStatusSnapshot> {
  const service = await resolvePrimarySyncService()
  if (!service) {
    return getVaultStatus()
  }

  const store = await readLocalStore()
  const since = store.lastSyncAt && store.lastSyncAt > 0 ? Math.max(0, store.lastSyncAt - 5_000) : 0
  const proofHeaders = await resolveVaultKeyProofHeader(store)
  const reqHeaders: Record<string, string> = { ...proofHeaders }
  if (options?.totpCode?.trim()) {
    reqHeaders['X-Magky-Vault-Totp'] = options.totpCode.trim()
  }

  const queryParams = new URLSearchParams()
  if (since > 0) queryParams.set('since', String(since))
  if (options?.strictPair) queryParams.set('requirePair', '1')
  const qs = queryParams.toString()

  // 1. Pull remote snapshot
  const getRes = await fetchWithServiceAuth(service, `/api/v1/vault${qs ? `?${qs}` : ''}`, {
    method: 'GET',
    headers: reqHeaders,
  })
  if (getRes.status === 403 && options?.strictPair) {
    const errBody = (await getRes.json().catch(() => null)) as { message?: string } | null
    store.cloudTotpEnabled = true
    store.cloudTotpRequired = true
    await writeLocalStore(store)
    throw new Error(errBody?.message || 'VAULT_TOTP_REQUIRED: Enter your 6-digit 2FA code or recovery code to pair this device.')
  }
  if (getRes.ok) {
    const body = (await getRes.json()) as {
      data?: {
        vaultConfig?: WrappedVaultDek | null
        items?: VaultItemEnvelope[]
        totpEnabled?: boolean
        totpRequired?: boolean
        serverTime?: number
      }
    }
    if (typeof body.data?.totpEnabled === 'boolean') {
      store.cloudTotpEnabled = body.data.totpEnabled
    }
    store.cloudTotpRequired = Boolean(body.data?.totpRequired && !store.pairedVaultKeySealed)

    const remoteCfg = body.data?.vaultConfig ?? null
    if (remoteCfg && (!store.wrappedDek || (store.wrappedDek.vaultId === remoteCfg.vaultId && remoteCfg.updatedAt > store.wrappedDek.updatedAt))) {
      store.wrappedDek = remoteCfg
    }

    const activeVaultId = store.wrappedDek?.vaultId
    for (const remoteItem of body.data?.items ?? []) {
      if (!remoteItem || !isValidVaultSecretKey(remoteItem.key)) continue
      const localItem = store.items[remoteItem.key]
      if (localItem && !localItem.syncEnabled) {
        continue
      }
      if (remoteItem.deletedAt) {
        if (!localItem || remoteItem.version >= localItem.version) {
          delete store.items[remoteItem.key]
        }
        continue
      }
      if (!localItem || remoteItem.version > localItem.version || (remoteItem.version === localItem.version && remoteItem.updatedAt > localItem.updatedAt)) {
        try {
          const canonicalHosts = normalizeAndValidateVaultAllowedHosts(remoteItem.allowedHosts)
          if (activeVaultId) {
            store.items[remoteItem.key] = {
              ...remoteItem,
              allowedHosts: canonicalHosts,
              syncEnabled: true,
            }
          }
        } catch {
          // Skip malformed/tampered host list
        }
      }
    }
    if (!body.data?.totpRequired) {
      store.lastSyncAt = typeof body.data?.serverTime === 'number' ? body.data.serverTime : Date.now()
    }
    await writeLocalStore(store)
  }

  // 2. Push local `syncEnabled: true` envelopes when Vault is initialized & paired
  if (!options?.pullOnly && store.wrappedDek && store.pairedVaultKeySealed) {
    const syncableItems = Object.values(store.items).filter((item) => item.syncEnabled && !item.deletedAt)
    const putHeaders = await resolveVaultKeyProofHeader(store)
    const putRes = await fetchWithServiceAuth(service, '/api/v1/vault', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...putHeaders },
      body: JSON.stringify({
        vaultConfig: store.wrappedDek,
        items: syncableItems,
      }),
    })
    if (putRes.ok) {
      const putBody = (await putRes.json().catch(() => null)) as { data?: { serverTime?: number } } | null
      store.lastSyncAt = typeof putBody?.data?.serverTime === 'number' ? putBody.data.serverTime : Date.now()
      await writeLocalStore(store)
    }
  }

  return getVaultStatus()
}

async function requestSidepanelVaultInteraction(params: {
  kind: 'unlock' | 'capture'
  tabId: number
  host: string
  scriptFile?: string
  secretKey: string
  needsUnlock: boolean
  secretType?: VaultSecretType
  label?: string
  description?: string
  defaultSyncEnabled?: boolean
}): Promise<boolean> {
  const store = await readLocalStore()
  const requestId = `vp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
  const prompt: PendingVaultSidepanelPrompt = {
    requestId,
    kind: params.kind,
    tabId: params.tabId,
    host: params.host,
    scriptFile: params.scriptFile || 'userscript',
    secretKey: params.secretKey,
    needsUnlock: params.needsUnlock,
    ...(params.secretType ? { secretType: params.secretType } : {}),
    ...(params.label ? { label: params.label } : {}),
    ...(params.description ? { description: params.description } : {}),
    ...(typeof params.defaultSyncEnabled === 'boolean' ? { defaultSyncEnabled: params.defaultSyncEnabled } : {}),
    hasPasskeyUnlock: params.needsUnlock && store.passkeys.length > 0,
    hasTotpQuickUnlock: Boolean(params.needsUnlock && store.totpConfig?.enabled && store.totpConfig.quickUnlockSealedDek),
    createdAt: Date.now(),
  }

  await persistActiveSidepanelPrompt(prompt)

  if (typeof chrome !== 'undefined' && chrome.sidePanel?.open) {
    void chrome.sidePanel.open({ tabId: params.tabId }).catch(() => undefined)
  }

  return new Promise<boolean>((resolve) => {
    const waiter: PendingUnlockWaiter = {
      requestId,
      tabId: params.tabId,
      resolve,
      timer: setTimeout(() => {
        pendingUnlockWaiters.delete(waiter)
        if (activeSidepanelPrompt?.requestId === requestId) {
          void persistActiveSidepanelPrompt(null)
        }
        notifyTabHideVaultBanner(params.tabId)
        resolve(false)
      }, UNLOCK_PROMPT_TIMEOUT_MS),
    }
    pendingUnlockWaiters.add(waiter)

    chrome.tabs
      .sendMessage(params.tabId, {
        type: VAULT_UNLOCK_MODAL_MESSAGE_TYPE,
        payload: prompt,
      })
      .catch(() => undefined)
  })
}

function extractCanonicalTabHost(tabUrl?: string): string {
  if (!tabUrl) {
    throw new Error('VAULT_HOST_DENIED: Missing active tab URL.')
  }
  let parsed: URL
  try {
    parsed = new URL(tabUrl)
  } catch {
    throw new Error('VAULT_HOST_DENIED: Invalid tab URL.')
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('VAULT_HOST_DENIED: Secret Vault is restricted to http/https origins.')
  }
  const normalized = normalizeVaultAllowedHostPattern(parsed.hostname)
  if (!normalized) {
    throw new Error(`VAULT_HOST_DENIED: Unsupported tab hostname "${parsed.hostname}".`)
  }
  return normalized
}

/**
 * Privileged runtime secret consumption gate for webpage scripts (`GME_getSecret`, `GME_fillSecret`,
 * and `GM_xmlhttpRequest` `{{vault:key}}` templates).
 * @param params Tab context, requested `secretKey`, URLs to validate, and script permission descriptor
 * @returns Decrypted `GME_VaultSecretResult` and matched `allowedHosts`
 */
export async function consumeVaultSecretForTab(params: {
  tabId?: number
  tabUrl?: string
  outboundUrl?: string
  secretKey: string
  permission?: ScriptPermissionRequest
}): Promise<{ secret: GME_VaultSecretResult; allowedHosts: string[] }> {
  const key = params.secretKey.trim()
  if (!isValidVaultSecretKey(key)) {
    throw new Error(`VAULT_INVALID_KEY: Invalid Vault key "${key}".`)
  }

  const store = await readLocalStore()
  if (!store.wrappedDek) {
    throw new Error('VAULT_UNINITIALIZED: Secret Vault is not initialized. Open Extension Admin -> Vault to set it up.')
  }
  if (!store.pairedVaultKeySealed) {
    throw new Error('VAULT_NEEDS_PAIRING: Secret Vault needs one-time Vault Key pairing in Extension Admin -> Vault.')
  }

  const item = store.items[key]
  if (!item || item.deletedAt) {
    throw new Error(`VAULT_KEY_NOT_FOUND: Secret "${key}" does not exist in Vault.`)
  }

  if (params.outboundUrl) {
    if (!doesUrlMatchVaultAllowedHosts(params.outboundUrl, item.allowedHosts)) {
      throw new Error(`VAULT_HOST_DENIED: Outbound URL is not in allowedHosts (${item.allowedHosts.join(', ')}) for secret "${key}".`)
    }
  } else {
    if (!params.tabUrl || !doesUrlMatchVaultAllowedHosts(params.tabUrl, item.allowedHosts)) {
      throw new Error(`VAULT_HOST_DENIED: Current page origin is not in allowedHosts (${item.allowedHosts.join(', ')}) for secret "${key}".`)
    }
  }

  if (params.tabId == null) {
    throw new Error(PERMISSION_DENIED_CODE)
  }
  if (params.permission) {
    const vaultPermRequest: ScriptPermissionRequest = {
      scriptKey: params.permission.scriptKey,
      file: params.permission.file,
      contentHash: params.permission.contentHash,
      capability: 'vault',
      resource: key,
    }
    if (item.requireConfirmEachUse) {
      const regKey = buildScriptPermissionRegistryKey(vaultPermRequest.scriptKey, vaultPermRequest.file, 'vault', key)
      removeSessionPermissionByKey(params.tabId, regKey)
    }
    const allowed = await ensureScriptPermissionForTab(params.tabId, vaultPermRequest, {
      disallowPersistent: Boolean(item.requireConfirmEachUse),
    })
    if (!allowed) {
      throw new Error(PERMISSION_DENIED_CODE)
    }
  }

  let session = await readActiveSession(store.autoLockMinutes, true)
  if (!session || session.vaultId !== store.wrappedDek.vaultId) {
    const host = (() => {
      try {
        return extractCanonicalTabHost(params.tabUrl || params.outboundUrl)
      } catch {
        return item.allowedHosts[0] || 'unknown'
      }
    })()
    const unlocked = await requestSidepanelVaultInteraction({
      kind: 'unlock',
      tabId: params.tabId,
      host,
      scriptFile: params.permission?.file,
      secretKey: key,
      needsUnlock: true,
    })
    if (!unlocked) {
      throw new Error('VAULT_LOCKED: Secret Vault unlock was cancelled or timed out.')
    }
    session = await readActiveSession(store.autoLockMinutes, true)
    if (!session || session.vaultId !== store.wrappedDek.vaultId) {
      throw new Error('VAULT_LOCKED: Secret Vault remains locked.')
    }
  }

  const runtimeUrl = params.outboundUrl || params.tabUrl || ''
  const payload = await openVaultItem(item, store.wrappedDek.vaultId, session.dekBase64Url, { runtimeUrl })
  registerRuntimeSecretForMasking(payload.value)

  return {
    secret: {
      key: item.key,
      type: item.type,
      ...(payload.username ? { username: payload.username } : {}),
      value: payload.value,
    },
    allowedHosts: [...item.allowedHosts],
  }
}

/**
 * Ensure a Vault credential exists for the current tab via `GME_ensureSecret(key, options?)`.
 * @param params Tab context, requested `secretKey`, capture options, and script permission descriptor
 * @returns Decrypted `GME_VaultSecretResult` (with `value: ''` when `options.returnValue === false`)
 */
export async function ensureVaultSecretForTab(params: {
  tabId?: number
  tabUrl?: string
  secretKey: string
  options?: GME_EnsureSecretOptions
  permission?: ScriptPermissionRequest
}): Promise<GME_VaultSecretResult> {
  const key = params.secretKey.trim()
  if (!isValidVaultSecretKey(key)) {
    throw new Error(`VAULT_INVALID_KEY: Invalid Vault key "${key}".`)
  }
  if (params.tabId == null) {
    throw new Error(PERMISSION_DENIED_CODE)
  }

  const host = extractCanonicalTabHost(params.tabUrl)
  let store = await readLocalStore()
  if (!store.wrappedDek) {
    throw new Error('VAULT_UNINITIALIZED: Secret Vault is not initialized. Open Extension Admin -> Vault to set it up.')
  }
  if (!store.pairedVaultKeySealed) {
    throw new Error('VAULT_NEEDS_PAIRING: Secret Vault needs one-time Vault Key pairing in Extension Admin -> Vault.')
  }

  const existing = store.items[key] && !store.items[key].deletedAt ? store.items[key] : null
  if (existing && !doesUrlMatchVaultAllowedHosts(params.tabUrl!, existing.allowedHosts)) {
    throw new Error(`VAULT_HOST_DENIED: Current page origin is not in allowedHosts (${existing.allowedHosts.join(', ')}) for secret "${key}".`)
  }

  if (params.permission) {
    const vaultPermRequest: ScriptPermissionRequest = {
      scriptKey: params.permission.scriptKey,
      file: params.permission.file,
      contentHash: params.permission.contentHash,
      capability: 'vault',
      resource: key,
    }
    if (existing?.requireConfirmEachUse) {
      const regKey = buildScriptPermissionRegistryKey(vaultPermRequest.scriptKey, vaultPermRequest.file, 'vault', key)
      removeSessionPermissionByKey(params.tabId, regKey)
    }
    const allowed = await ensureScriptPermissionForTab(params.tabId, vaultPermRequest, {
      disallowPersistent: Boolean(existing?.requireConfirmEachUse),
    })
    if (!allowed) {
      throw new Error(PERMISSION_DENIED_CODE)
    }
  }

  let session = await readActiveSession(store.autoLockMinutes, true)
  const needsCapture = !existing || Boolean(params.options?.forceUpdate)

  if (needsCapture) {
    const completed = await requestSidepanelVaultInteraction({
      kind: 'capture',
      tabId: params.tabId,
      host,
      scriptFile: params.permission?.file,
      secretKey: key,
      needsUnlock: !session || session.vaultId !== store.wrappedDek.vaultId,
      secretType: params.options?.type ?? existing?.type ?? 'login',
      label: params.options?.label?.trim() || existing?.labelHint || key,
      description: params.options?.description?.trim(),
      defaultSyncEnabled: params.options?.syncEnabled ?? existing?.syncEnabled ?? true,
    })
    if (!completed) {
      throw new Error('VAULT_CAPTURE_CANCELLED: Credential input in Side Panel was cancelled or timed out.')
    }
    store = await readLocalStore()
    session = await readActiveSession(store.autoLockMinutes, true)
  } else if (!session || session.vaultId !== store.wrappedDek.vaultId) {
    const unlocked = await requestSidepanelVaultInteraction({
      kind: 'unlock',
      tabId: params.tabId,
      host,
      scriptFile: params.permission?.file,
      secretKey: key,
      needsUnlock: true,
    })
    if (!unlocked) {
      throw new Error('VAULT_LOCKED: Secret Vault unlock was cancelled or timed out.')
    }
    session = await readActiveSession(store.autoLockMinutes, true)
  }

  const finalItem = store.items[key]
  if (!finalItem || finalItem.deletedAt) {
    throw new Error(`VAULT_KEY_NOT_FOUND: Secret "${key}" was not saved.`)
  }
  if (!session || !store.wrappedDek || session.vaultId !== store.wrappedDek.vaultId) {
    throw new Error('VAULT_LOCKED: Secret Vault remains locked.')
  }

  const payload = await openVaultItem(finalItem, store.wrappedDek.vaultId, session.dekBase64Url, { runtimeUrl: params.tabUrl! })
  registerRuntimeSecretForMasking(payload.value)

  return {
    key: finalItem.key,
    type: finalItem.type,
    ...(payload.username ? { username: payload.username } : {}),
    value: params.options?.returnValue === false ? '' : payload.value,
  }
}
