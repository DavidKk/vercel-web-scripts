/**
 * `<mm-vault-settings-app>` — Dedicated Vault Configuration & Inner Sub-Pages controller
 * (`admin.html#vault/settings` and `admin.html#vault/settings/<page>`).
 *
 * Architecture:
 * - Pre-renders all overview cards and inner action pages (`setup`, `backup`, `overview`,
 *   `passphrase`, `pair`, `webauthn`, `totp`, `reset`) statically in `vault-settings-panel.ejs`.
 * - Never wipes or rebuilds the page container with `innerHTML`, keeping custom elements
 *   (`<mm-input>`, `<mm-secret-input>`, `<mm-select>`, `<mm-checkbox>`, `<mm-button>`) stably
 *   mounted without DOM flicker or focus loss.
 * - Multi-field actions (Change Passphrase, MKV1 Re-pair, WebAuthn Device Registration,
 *   2FA TOTP Setup/Disable, and Vault Reset) run in dedicated inner sub-routes with a header
 *   Back button modeled after YGGIT's `AdminConsoleShell`.
 */

import { sendShellMessage } from '@ext/shared/messages'
import { autoLocalize, subscribeLocale, t } from '@shared/i18n'
import { showCustomConfirm } from '@shared/ui/confirm-dialog'
import type { VaultPasskeySummary, VaultStatusSnapshot, VaultTotpSetupDraft } from '@shared/vault/vault-types'

import { buildAdminHash, parseAdminHash, type VaultSettingsPage } from '../admin/mm-admin-hash'
import { subscribeAdminViewActivated } from '../admin/mm-admin-view-lifecycle'
import type { MmSecretInput } from '../mm-form-components/mm-secret-input'
import { hydrateIconSlot, hydrateMmIcons } from '../mm-icons'
import { showMmNotification } from '../mm-notification'
import { emitVaultStatusChanged, VAULT_STATUS_CHANGED_EVENT } from './mm-vault-app'
import { isVaultWebAuthnSupported, registerVaultWebAuthnDevice, unlockVaultWithWebAuthn } from './vault-webauthn-client'

type SetupTabMode = 'create' | 'pair'
type InlineUnlockTab = 'totp' | 'passphrase'
type EffectiveSettingsPage = 'setup' | 'backup' | 'overview' | 'passphrase' | 'pair' | 'webauthn' | 'totp' | 'reset'

function readSecretFieldValue(root: ParentNode, ref: string): string {
  const host = root.querySelector<HTMLElement>(`[data-ref="${ref}"]`)
  if (!host) return ''
  if ('getRawValue' in host && typeof (host as MmSecretInput).getRawValue === 'function') {
    return (host as MmSecretInput).getRawValue()
  }
  if (host instanceof HTMLInputElement) return host.value
  return host.querySelector<HTMLInputElement>('input')?.value ?? ''
}

function resetSecretField(root: ParentNode, ref: string): void {
  const host = root.querySelector<HTMLElement>(`[data-ref="${ref}"]`)
  if (!host) return
  if ('reset' in host && typeof (host as MmSecretInput).reset === 'function') {
    ;(host as MmSecretInput).reset(false)
    return
  }
  const input = host instanceof HTMLInputElement ? host : host.querySelector<HTMLInputElement>('input')
  if (input) input.value = ''
}

function setErrorText(root: ParentNode, ref: string, msg: string): void {
  const el = root.querySelector<HTMLElement>(`[data-ref="${ref}"]`)
  if (!el) return
  el.textContent = msg
  el.classList.toggle('hidden', !msg)
}

function toggleFlexBlock(el: HTMLElement | null, visible: boolean): void {
  if (!el) return
  el.classList.toggle('hidden', !visible)
  el.classList.toggle('flex', visible)
}

function formatSyncTimestamp(ts: number | null | undefined): string {
  if (!ts || !Number.isFinite(ts)) {
    return `(${t('vault.syncNever')})`
  }
  try {
    const formatted = new Date(ts).toLocaleString(undefined, {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    })
    return `(${t('vault.syncLastAt', { time: formatted })})`
  } catch {
    return `(${t('vault.syncNever')})`
  }
}

function formatShortDate(ts: number | null | undefined): string {
  if (!ts || !Number.isFinite(ts)) return '—'
  try {
    const d = new Date(ts)
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  } catch {
    return '—'
  }
}

function suggestDefaultDeviceLabel(): string {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : ''
  if (/Mac/i.test(ua)) return 'Mac Touch ID'
  if (/Win/i.test(ua)) return 'Windows Hello'
  if (/Linux/i.test(ua)) return 'Linux Security Key'
  return 'Device Passkey'
}

/**
 * Admin Vault Settings custom element controller (`#vault/settings` and `#vault/settings/*`).
 */
export class MmVaultSettingsApp extends HTMLElement {
  private bound = false
  private status: VaultStatusSnapshot | null = null
  private routePage: VaultSettingsPage | undefined = undefined
  private activeEffectivePage: EffectiveSettingsPage = 'overview'
  private setupMode: SetupTabMode = 'create'
  private setupPairShowTotp = false
  private repairShowTotp = false
  private inlineUnlockTab: InlineUnlockTab = 'totp'
  private inlineUnlockInitialized = false

  private totpDraft: VaultTotpSetupDraft | null = null
  private totpLoadingDraft = false
  private pendingBackupVaultKey: string | null = null
  private pendingRecoveryCodes: string[] | null = null
  private backupAcknowledged = false

  private syncing = false
  private resetting = false
  private unlocking = false
  private busyPasskey = false
  private busyTotp = false

  private lastPasskeysSig = ''
  private lastTotpQrSvg = ''
  private lastRecoveryCodesSig = ''
  private cooldownTimer: ReturnType<typeof setInterval> | null = null

  private unsubAutoLocalize: (() => void) | undefined
  private unsubLocale: (() => void) | undefined
  private unsubViewActivated: (() => void) | undefined
  private onVaultStatusChanged = (): void => {
    void this.loadStatus()
  }

  /**
   * Mount static DOM listeners once and load initial Vault status snapshot.
   * @returns Void
   */
  connectedCallback(): void {
    if (this.bound) {
      return
    }
    this.bound = true
    const parsed = parseAdminHash(location.hash)
    if (parsed.tab === 'vault' && parsed.subview === 'settings') {
      this.routePage = parsed.vaultSettingsPage
    }

    this.unsubAutoLocalize = autoLocalize(this)
    this.unsubLocale = subscribeLocale(() => {
      this.lastPasskeysSig = ''
      this.syncDom()
    })
    this.unsubViewActivated = subscribeAdminViewActivated('vault', (route) => {
      if (route.subview === 'settings') {
        const prevRoutePage = this.routePage
        this.routePage = route.vaultSettingsPage
        if (prevRoutePage !== this.routePage) {
          this.onRoutePageChanged(this.routePage)
        }
        this.syncDom()
        void this.loadStatus()
      }
    })
    document.addEventListener(VAULT_STATUS_CHANGED_EVENT, this.onVaultStatusChanged)

    const defaultLabelInput = this.querySelector<HTMLInputElement>('[data-ref="passkey-label-input"]')
    if (defaultLabelInput && !defaultLabelInput.value) {
      defaultLabelInput.value = suggestDefaultDeviceLabel()
    }

    hydrateMmIcons(this)
    this.bindStaticEvents()
    void this.loadStatus()
  }

  /**
   * Tear down listeners and timers on disconnect.
   * @returns Void
   */
  disconnectedCallback(): void {
    this.clearCooldownTimer()
    document.removeEventListener(VAULT_STATUS_CHANGED_EVENT, this.onVaultStatusChanged)
    this.unsubAutoLocalize?.()
    this.unsubAutoLocalize = undefined
    this.unsubLocale?.()
    this.unsubLocale = undefined
    this.unsubViewActivated?.()
    this.unsubViewActivated = undefined
  }

  private clearCooldownTimer(): void {
    if (this.cooldownTimer) {
      clearInterval(this.cooldownTimer)
      this.cooldownTimer = null
    }
  }

  private syncCooldownTicker(): void {
    this.clearCooldownTimer()
    if (!this.status || this.status.lockedUntil <= Date.now()) {
      return
    }
    this.cooldownTimer = setInterval(() => {
      if (!this.status || this.status.lockedUntil <= Date.now()) {
        this.clearCooldownTimer()
        if (this.status) {
          this.status = { ...this.status, lockedUntil: 0 }
        }
      }
      this.syncOverviewSessionRow()
    }, 1000)
  }

  private navigateToSubpage(page?: VaultSettingsPage): void {
    const nextHash = buildAdminHash({ tab: 'vault', subview: 'settings', vaultSettingsPage: page })
    if (location.hash === nextHash) {
      this.routePage = page
      this.onRoutePageChanged(page)
      this.syncDom()
      return
    }
    location.hash = nextHash.slice(1)
  }

  private onRoutePageChanged(nextPage: VaultSettingsPage | undefined): void {
    setErrorText(this, 'change-pass-error', '')
    setErrorText(this, 'repair-error', '')
    setErrorText(this, 'totp-setup-error', '')
    setErrorText(this, 'reset-error', '')

    if (nextPage === 'passphrase') {
      resetSecretField(this, 'curr-pass')
      resetSecretField(this, 'new-pass')
      resetSecretField(this, 'confirm-new-pass')
    } else if (nextPage === 'pair') {
      const keyInput = this.querySelector<HTMLInputElement>('[data-ref="repair-vault-key"]')
      const totpInput = this.querySelector<HTMLInputElement>('[data-ref="repair-totp-code"]')
      if (keyInput) keyInput.value = ''
      if (totpInput) totpInput.value = ''
      resetSecretField(this, 'repair-passphrase')
      this.repairShowTotp = Boolean(this.status?.cloudTotpRequired || this.status?.cloudTotpEnabled || this.status?.totpEnabled)
    } else if (nextPage === 'webauthn') {
      const labelInput = this.querySelector<HTMLInputElement>('[data-ref="passkey-label-input"]')
      if (labelInput && !labelInput.value.trim()) {
        labelInput.value = suggestDefaultDeviceLabel()
      }
    } else if (nextPage === 'totp') {
      const verifyInput = this.querySelector<HTMLInputElement>('[data-ref="totp-verify-code"]')
      const disableInput = this.querySelector<HTMLInputElement>('[data-ref="totp-disable-code"]')
      if (verifyInput) verifyInput.value = ''
      if (disableInput) disableInput.value = ''
      void this.ensureTotpDraftIfNeeded()
    } else if (nextPage === 'reset') {
      const resetTotp = this.querySelector<HTMLInputElement>('[data-ref="danger-reset-totp"]')
      if (resetTotp) resetTotp.value = ''
    } else {
      this.pendingRecoveryCodes = null
      this.totpDraft = null
    }
  }

  private async ensureTotpDraftIfNeeded(): Promise<void> {
    if (this.routePage !== 'totp') return
    if (!this.status || this.status.state !== 'unlocked' || this.status.totpEnabled) return
    if (this.pendingRecoveryCodes || this.totpDraft || this.totpLoadingDraft) return

    this.totpLoadingDraft = true
    this.syncTotpPage()
    try {
      const res = await sendShellMessage({ type: 'VAULT_TOTP_BEGIN_SETUP' })
      if (!res.ok || !('vaultTotpDraft' in res) || !res.vaultTotpDraft) {
        setErrorText(this, 'totp-setup-error', !res.ok ? res.error : 'Failed to prepare TOTP QR code.')
        return
      }
      this.totpDraft = res.vaultTotpDraft
    } finally {
      this.totpLoadingDraft = false
      this.syncTotpPage()
    }
  }

  private async loadStatus(): Promise<void> {
    const res = await sendShellMessage({ type: 'VAULT_GET_STATUS' })
    if (!res.ok) {
      showMmNotification(res.error, 'error')
      return
    }
    if ('vaultStatus' in res && res.vaultStatus) {
      this.status = res.vaultStatus
      if (this.status.state === 'needs_pairing') {
        this.setupMode = 'pair'
      }
      if (this.status.cloudTotpRequired) {
        this.setupPairShowTotp = true
        this.repairShowTotp = true
      }
      if (!this.inlineUnlockInitialized) {
        this.inlineUnlockTab = this.status.totpQuickUnlockAvailable ? 'totp' : 'passphrase'
        this.inlineUnlockInitialized = true
      } else if (!this.status.totpQuickUnlockAvailable) {
        this.inlineUnlockTab = 'passphrase'
      }
      this.syncCooldownTicker()
      this.syncDom()
      if (this.routePage === 'totp') {
        void this.ensureTotpDraftIfNeeded()
      }
    }
  }

  private resolveEffectivePage(): EffectiveSettingsPage {
    if (this.pendingBackupVaultKey) {
      return 'backup'
    }
    const state = this.status?.state ?? 'uninitialized'
    if (state === 'uninitialized') {
      return 'setup'
    }
    if (state === 'needs_pairing') {
      return this.routePage === 'reset' ? 'reset' : 'setup'
    }
    if (this.routePage && this.routePage !== 'backup') {
      return this.routePage
    }
    return 'overview'
  }

  private getHeaderMeta(page: EffectiveSettingsPage): { title: string; desc: string; showBack: boolean } {
    switch (page) {
      case 'passphrase':
        return { title: t('vault.changePassphraseTitle'), desc: t('vault.changePassphraseDesc'), showBack: true }
      case 'pair':
        return { title: t('vault.pairTitle'), desc: t('vault.pairDesc'), showBack: true }
      case 'webauthn':
        return { title: t('vault.passkeysRowTitle'), desc: t('vault.passkeysRowDesc'), showBack: true }
      case 'totp':
        return {
          title: this.pendingRecoveryCodes ? t('vault.totpRecoveryCardTitle') : t('vault.totpRowTitle'),
          desc: this.pendingRecoveryCodes ? t('vault.totpRecoveryCardDesc') : t('vault.totpRowDesc'),
          showBack: !this.pendingRecoveryCodes,
        }
      case 'reset':
        return { title: t('vault.dangerZoneTitle'), desc: t('vault.dangerZoneDesc'), showBack: true }
      case 'backup':
        return { title: t('vault.backupTitle'), desc: t('vault.backupDesc'), showBack: false }
      case 'setup':
      case 'overview':
      default:
        return { title: t('vault.settingsTitle'), desc: t('vault.settingsDesc'), showBack: false }
    }
  }

  private syncDom(): void {
    if (!this.status) return

    const effective = this.resolveEffectivePage()
    this.activeEffectivePage = effective

    // 1. Header back button + title + description (updated strictly via textContent & classList)
    const meta = this.getHeaderMeta(effective)
    const backBtn = this.querySelector<HTMLButtonElement>('[data-ref="settings-back-btn"]')
    const headTitle = this.querySelector<HTMLElement>('[data-ref="settings-head-title"]')
    const headDesc = this.querySelector<HTMLElement>('[data-ref="settings-head-desc"]')
    toggleFlexBlock(backBtn, meta.showBack)
    if (headTitle && headTitle.textContent !== meta.title) headTitle.textContent = meta.title
    if (headDesc && headDesc.textContent !== meta.desc) headDesc.textContent = meta.desc

    // 2. Toggle active static page container without destroying any DOM nodes
    this.querySelectorAll<HTMLElement>('[data-settings-page]').forEach((pane) => {
      const isActive = pane.dataset.settingsPage === effective
      toggleFlexBlock(pane, isActive)
    })

    // 3. Update only the relevant sub-sections in place
    if (effective === 'setup') {
      this.syncSetupPage()
    } else if (effective === 'backup') {
      this.syncBackupPage()
    } else if (effective === 'overview') {
      this.syncOverviewPage()
    } else if (effective === 'pair') {
      this.syncRepairPage()
    } else if (effective === 'webauthn') {
      this.syncWebAuthnPage()
    } else if (effective === 'totp') {
      this.syncTotpPage()
    } else if (effective === 'reset') {
      this.syncResetPage()
    }
  }

  private syncSetupPage(): void {
    const needsPairingOnly = this.status?.state === 'needs_pairing'
    const mode: SetupTabMode = needsPairingOnly ? 'pair' : this.setupMode
    const isCreate = mode === 'create'
    const showPairTotp = !isCreate && Boolean(this.setupPairShowTotp || this.status?.cloudTotpRequired || this.status?.cloudTotpEnabled)

    const cardTitle = this.querySelector<HTMLElement>('[data-ref="setup-card-title"]')
    const cardDesc = this.querySelector<HTMLElement>('[data-ref="setup-card-desc"]')
    const passHint = this.querySelector<HTMLElement>('[data-ref="setup-passphrase-hint"]')
    const submitBtn = this.querySelector<HTMLButtonElement>('[data-ref="setup-submit"]')
    const modeTabs = this.querySelector<HTMLElement>('[data-ref="setup-mode-tabs"]')

    if (cardTitle) cardTitle.textContent = isCreate ? t('vault.setupTitle') : t('vault.pairTitle')
    if (cardDesc) cardDesc.textContent = isCreate ? t('vault.setupDesc') : t('vault.pairDesc')
    if (passHint) passHint.textContent = isCreate ? t('vault.setupPassphraseHint') : t('vault.pairPassphraseHint')
    if (submitBtn) submitBtn.textContent = isCreate ? t('vault.createAction') : t('vault.pairAction')

    if (modeTabs) {
      modeTabs.classList.toggle('hidden', needsPairingOnly)
      modeTabs.classList.toggle('inline-flex', !needsPairingOnly)
    }

    this.querySelectorAll<HTMLButtonElement>('[data-setup-tab]').forEach((tabBtn) => {
      const active = tabBtn.dataset.setupTab === mode
      tabBtn.setAttribute('aria-selected', String(active))
      tabBtn.classList.toggle('bg-mm-surface', active)
      tabBtn.classList.toggle('text-mm-ink', active)
      tabBtn.classList.toggle('shadow-mm-sm', active)
      tabBtn.classList.toggle('bg-transparent', !active)
      tabBtn.classList.toggle('text-mm-text-muted', !active)
    })

    toggleFlexBlock(this.querySelector<HTMLElement>('[data-ref="setup-pair-key-row"]'), !isCreate)
    toggleFlexBlock(this.querySelector<HTMLElement>('[data-ref="setup-pair-totp-row"]'), showPairTotp)
    toggleFlexBlock(this.querySelector<HTMLElement>('[data-ref="setup-confirm-row"]'), isCreate)

    const dangerCard = this.querySelector<HTMLElement>('[data-ref="setup-danger-card"]')
    dangerCard?.classList.toggle('hidden', this.status?.state === 'uninitialized')
  }

  private syncBackupPage(): void {
    const keyInput = this.querySelector<HTMLInputElement>('[data-ref="backup-key-input"]')
    const ackInput = this.querySelector<HTMLInputElement>('[data-ref="backup-ack"]')
    const finishBtn = this.querySelector<HTMLButtonElement>('[data-ref="finish-backup-btn"]')
    if (keyInput) keyInput.value = this.pendingBackupVaultKey ?? ''
    if (ackInput) ackInput.checked = this.backupAcknowledged
    if (finishBtn) finishBtn.disabled = !this.backupAcknowledged
  }

  private syncOverviewSessionRow(): void {
    const isUnlocked = this.status?.state === 'unlocked'
    const cooldownRemMs = this.status?.lockedUntil ? Math.max(0, this.status.lockedUntil - Date.now()) : 0
    const cooldownDisabled = this.unlocking || cooldownRemMs > 0

    const badge = this.querySelector<HTMLElement>('[data-ref="overview-status-badge"]')
    const badgeIcon = this.querySelector<HTMLElement>('[data-ref="overview-status-icon"]')
    const badgeText = this.querySelector<HTMLElement>('[data-ref="overview-status-text"]')
    if (badge) {
      badge.classList.toggle('bg-emerald-500/10', isUnlocked)
      badge.classList.toggle('text-emerald-600', isUnlocked)
      badge.classList.toggle('dark:text-emerald-400', isUnlocked)
      badge.classList.toggle('bg-amber-500/10', !isUnlocked)
      badge.classList.toggle('text-amber-600', !isUnlocked)
      badge.classList.toggle('dark:text-amber-400', !isUnlocked)
    }
    const desiredIcon = isUnlocked ? 'unlock' : 'lock'
    if (badgeIcon && badgeIcon.getAttribute('data-icon') !== desiredIcon) {
      badgeIcon.setAttribute('data-icon', desiredIcon)
      hydrateIconSlot(badgeIcon)
    }
    if (badgeText) {
      badgeText.textContent = isUnlocked ? t('vault.statusUnlockedBadge') : t('vault.statusLockedBadge')
    }

    const sessionDesc = this.querySelector<HTMLElement>('[data-ref="overview-session-desc"]')
    if (sessionDesc) {
      sessionDesc.textContent = isUnlocked
        ? t('vault.sessionUnlockedDesc')
        : cooldownRemMs > 0
          ? t('vault.lockedCooldownMsg', { seconds: Math.ceil(cooldownRemMs / 1000) })
          : t('vault.lockedDesc')
    }

    this.querySelector<HTMLElement>('[data-ref="overview-unlocked-actions"]')?.classList.toggle('hidden', !isUnlocked)
    this.querySelector<HTMLElement>('[data-ref="overview-locked-actions"]')?.classList.toggle('hidden', isUnlocked)

    if (!isUnlocked) {
      const canQuickTotp = Boolean(this.status?.totpQuickUnlockAvailable)
      const canWebAuthn = Boolean((this.status?.passkeys?.length ?? 0) > 0 && isVaultWebAuthnSupported())
      const activeTotp = canQuickTotp && this.inlineUnlockTab === 'totp'

      this.querySelector<HTMLElement>('[data-ref="overview-totp-combobox"]')?.classList.toggle('hidden', !activeTotp)
      this.querySelector<HTMLElement>('[data-ref="overview-pass-combobox"]')?.classList.toggle('hidden', activeTotp)
      this.querySelector<HTMLElement>('[data-ref="inline-switch-to-totp-btn"]')?.classList.toggle('hidden', !canQuickTotp)

      for (const ref of ['inline-webauthn-btn-totp', 'inline-webauthn-btn-pass']) {
        const btn = this.querySelector<HTMLButtonElement>(`[data-ref="${ref}"]`)
        if (btn) {
          btn.classList.toggle('hidden', !canWebAuthn)
          btn.disabled = this.unlocking
        }
      }

      const totpInput = this.querySelector<HTMLInputElement>('[data-ref="inline-unlock-totp"]')
      const passHost = this.querySelector<HTMLElement>('[data-ref="inline-unlock-pass"]')
      const passInput = passHost?.querySelector<HTMLInputElement>('input')
      const totpSubmit = this.querySelector<HTMLButtonElement>('[data-ref="inline-unlock-totp-submit"]')
      const passSubmit = this.querySelector<HTMLButtonElement>('[data-ref="inline-unlock-pass-submit"]')
      if (totpInput) totpInput.disabled = cooldownDisabled
      if (passInput) passInput.disabled = cooldownDisabled
      if (totpSubmit) totpSubmit.disabled = cooldownDisabled
      if (passSubmit) passSubmit.disabled = cooldownDisabled
    }
  }

  private syncOverviewPage(): void {
    this.syncOverviewSessionRow()

    // Auto-lock select sync in place
    const autoLock = this.status?.autoLockMinutes ?? 30
    const autoLockLabelEl = this.querySelector<HTMLElement>('[data-ref="overview-autolock-label"]')
    if (autoLockLabelEl) {
      autoLockLabelEl.textContent = t('vault.autoLockLabel').replace(/[:：]\s*$/, '')
    }
    const autoLockSelect = this.querySelector<HTMLElement>('[data-ref="autolock-select"]')
    if (autoLockSelect) {
      const hiddenVal = autoLockSelect.querySelector<HTMLInputElement>('[data-ref="autolock-value"]')
      const displayVal = autoLockSelect.querySelector<HTMLElement>('[data-ref="select-value"]')
      if (hiddenVal) hiddenVal.value = String(autoLock)
      const labelMap: Record<number, string> = {
        15: t('vault.autoLock15m'),
        30: t('vault.autoLock30m'),
        60: t('vault.autoLock60m'),
        0: t('vault.autoLockSession'),
      }
      if (displayVal) displayVal.textContent = labelMap[autoLock] ?? labelMap[30]
      autoLockSelect.querySelectorAll<HTMLElement>('[data-value]').forEach((opt) => {
        opt.setAttribute('aria-selected', String(Number(opt.dataset.value) === autoLock))
      })
    }

    // Cloud sync button & timestamp
    const syncTime = this.querySelector<HTMLElement>('[data-ref="overview-sync-time"]')
    const syncBtn = this.querySelector<HTMLButtonElement>('[data-ref="overview-sync-btn"]')
    const syncText = this.querySelector<HTMLElement>('[data-ref="overview-sync-text"]')
    if (syncTime) syncTime.textContent = formatSyncTimestamp(this.status?.lastSyncAt)
    if (syncBtn) syncBtn.disabled = this.syncing
    if (syncText) syncText.textContent = this.syncing ? t('vault.syncing') : t('vault.syncNow')

    // WebAuthn overview card
    const passkeys = this.status?.passkeys ?? []
    const isUnlocked = this.status?.state === 'unlocked'
    const hasPasskeys = passkeys.length > 0
    const countBadge = this.querySelector<HTMLElement>('[data-ref="overview-passkey-count"]')
    if (countBadge) {
      countBadge.textContent = hasPasskeys ? t('vault.passkeyRegisteredBadge', { count: passkeys.length }) : t('vault.passkeyNotRegisteredBadge')
      countBadge.classList.toggle('bg-emerald-500/10', hasPasskeys)
      countBadge.classList.toggle('text-emerald-600', hasPasskeys)
      countBadge.classList.toggle('dark:text-emerald-400', hasPasskeys)
      countBadge.classList.toggle('font-semibold', hasPasskeys)
      countBadge.classList.toggle('bg-mm-muted', !hasPasskeys)
      countBadge.classList.toggle('text-mm-text-muted', !hasPasskeys)
      countBadge.classList.toggle('font-medium', !hasPasskeys)
    }
    const webauthnSupported = isVaultWebAuthnSupported()
    const webauthnDisabled = !webauthnSupported || !isUnlocked
    const webauthnReason = !webauthnSupported ? t('vault.passkeyUnsupportedTooltip') : !isUnlocked ? t('vault.passkeyUnlockRequiredTooltip') : ''
    const webauthnBtn = this.querySelector<HTMLButtonElement>('[data-ref="overview-webauthn-btn"]')
    const webauthnBtnWrap = this.querySelector<HTMLElement>('[data-ref="overview-webauthn-btn-wrap"]')
    if (webauthnBtn) {
      webauthnBtn.disabled = webauthnDisabled
      webauthnBtn.classList.toggle('pointer-events-none', webauthnDisabled)
    }
    if (webauthnBtnWrap) {
      webauthnBtnWrap.classList.toggle('cursor-not-allowed', webauthnDisabled)
      if (webauthnReason) {
        webauthnBtnWrap.setAttribute('data-mm-tooltip', webauthnReason)
      } else {
        webauthnBtnWrap.removeAttribute('data-mm-tooltip')
      }
    }

    // 2FA TOTP overview card
    const totpEnabled = Boolean(this.status?.totpEnabled)
    const totpIconWrap = this.querySelector<HTMLElement>('[data-ref="overview-totp-icon-wrap"]')
    const totpBadge = this.querySelector<HTMLElement>('[data-ref="overview-totp-badge"]')
    const totpBtn = this.querySelector<HTMLButtonElement>('[data-ref="overview-totp-btn"]')
    const totpBtnWrap = this.querySelector<HTMLElement>('[data-ref="overview-totp-btn-wrap"]')
    const totpBtnText = this.querySelector<HTMLElement>('[data-ref="overview-totp-btn-text"]')
    if (totpIconWrap) {
      totpIconWrap.classList.toggle('text-emerald-500', totpEnabled)
      totpIconWrap.classList.toggle('text-mm-accent', !totpEnabled)
    }
    if (totpBadge) {
      totpBadge.textContent = totpEnabled ? t('vault.totpEnabledBadge', { count: this.status?.totpRemainingRecoveryCodes ?? 0 }) : t('vault.totpNotEnabledBadge')
      totpBadge.classList.toggle('bg-emerald-500/10', totpEnabled)
      totpBadge.classList.toggle('text-emerald-600', totpEnabled)
      totpBadge.classList.toggle('dark:text-emerald-400', totpEnabled)
      totpBadge.classList.toggle('font-semibold', totpEnabled)
      totpBadge.classList.toggle('bg-mm-muted', !totpEnabled)
      totpBadge.classList.toggle('text-mm-text-muted', !totpEnabled)
      totpBadge.classList.toggle('font-medium', !totpEnabled)
    }
    const totpDisabled = !totpEnabled && !isUnlocked
    const totpReason = totpDisabled ? t('vault.totpUnlockRequiredTooltip') : ''
    if (totpBtn) {
      totpBtn.disabled = totpDisabled
      totpBtn.classList.toggle('pointer-events-none', totpDisabled)
    }
    if (totpBtnWrap) {
      totpBtnWrap.classList.toggle('cursor-not-allowed', totpDisabled)
      if (totpReason) {
        totpBtnWrap.setAttribute('data-mm-tooltip', totpReason)
      } else {
        totpBtnWrap.removeAttribute('data-mm-tooltip')
      }
    }
    if (totpBtnText) {
      totpBtnText.textContent = totpEnabled ? t('vault.totpDisableBtn') : t('vault.totpEnableBtn')
    }
  }

  private syncPasskeyListInPlace(passkeys: VaultPasskeySummary[], isUnlocked: boolean): void {
    const pageEmpty = this.querySelector<HTMLElement>('[data-ref="webauthn-page-empty"]')
    const pageList = this.querySelector<HTMLElement>('[data-ref="webauthn-page-list"]')

    const hasItems = passkeys.length > 0
    pageEmpty?.classList.toggle('hidden', hasItems)
    pageList?.classList.toggle('hidden', !hasItems)

    const sig = JSON.stringify({ passkeys, isUnlocked })
    if (sig === this.lastPasskeysSig) {
      return
    }
    this.lastPasskeysSig = sig

    if (!pageList) return
    pageList.replaceChildren()
    for (const pk of passkeys) {
      pageList.appendChild(this.createPasskeyRowElement(pk, isUnlocked))
    }
    hydrateMmIcons(pageList)
  }

  private createPasskeyRowElement(pk: VaultPasskeySummary, isUnlocked: boolean): HTMLElement {
    const row = document.createElement('div')
    row.className = 'flex flex-wrap items-center justify-between gap-2.5 px-3.5 py-2.5 text-xs'

    const left = document.createElement('div')
    left.className = 'flex min-w-0 items-center gap-2.5'

    const iconWrap = document.createElement('span')
    iconWrap.className = 'inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-solid border-mm-accent/30 bg-mm-accent/10 text-mm-accent'
    const iconSlot = document.createElement('span')
    iconSlot.className = 'mm-icon-slot h-3.5 w-3.5'
    iconSlot.setAttribute('data-icon', 'fingerprint')
    iconSlot.setAttribute('aria-hidden', 'true')
    iconWrap.appendChild(iconSlot)

    const copy = document.createElement('div')
    copy.className = 'min-w-0'

    const titleLine = document.createElement('div')
    titleLine.className = 'flex flex-wrap items-center gap-1.5'
    const nameEl = document.createElement('span')
    nameEl.className = 'truncate font-semibold text-mm-ink'
    nameEl.textContent = pk.label
    const modeEl = document.createElement('span')
    modeEl.className = 'rounded border border-solid border-mm-border-light bg-mm-surface px-1.5 py-0.5 font-mono text-[10px] text-mm-secondary'
    modeEl.textContent = pk.mode === 'prf' ? 'PRF' : 'WebAuthn'
    titleLine.append(nameEl, modeEl)

    const dateLine = document.createElement('div')
    dateLine.className = 'mt-0.5 text-[11px] text-mm-text-muted'
    dateLine.textContent = `${formatShortDate(pk.createdAt)}${pk.lastUsedAt ? ` · ${formatShortDate(pk.lastUsedAt)}` : ''}`

    copy.append(titleLine, dateLine)
    left.append(iconWrap, copy)
    row.appendChild(left)

    if (isUnlocked) {
      const delBtn = document.createElement('button')
      delBtn.type = 'button'
      delBtn.dataset.action = 'delete-passkey'
      delBtn.dataset.passkeyId = pk.id
      delBtn.dataset.passkeyLabel = pk.label
      delBtn.className = 'mm-icon-btn-sm shrink-0 text-mm-text-muted hover:text-red-500'
      delBtn.title = t('common.delete')
      const delIcon = document.createElement('span')
      delIcon.className = 'mm-icon-slot'
      delIcon.setAttribute('data-icon', 'delete')
      delIcon.setAttribute('aria-hidden', 'true')
      delBtn.appendChild(delIcon)
      row.appendChild(delBtn)
    }

    return row
  }

  private syncRepairPage(): void {
    const showTotp = Boolean(this.repairShowTotp || this.status?.cloudTotpRequired || this.status?.cloudTotpEnabled || this.status?.totpEnabled)
    toggleFlexBlock(this.querySelector<HTMLElement>('[data-ref="repair-totp-row"]'), showTotp)
  }

  private syncWebAuthnPage(): void {
    const isUnlocked = this.status?.state === 'unlocked'
    const supported = isVaultWebAuthnSupported()
    toggleFlexBlock(this.querySelector<HTMLElement>('[data-ref="webauthn-locked-guard"]'), !isUnlocked)

    const labelInput = this.querySelector<HTMLInputElement>('[data-ref="passkey-label-input"]')
    const submitBtn = this.querySelector<HTMLButtonElement>('[data-ref="add-passkey-submit"]')
    if (labelInput) labelInput.disabled = !isUnlocked || !supported || this.busyPasskey
    if (submitBtn) submitBtn.disabled = !isUnlocked || !supported || this.busyPasskey

    this.syncPasskeyListInPlace(this.status?.passkeys ?? [], isUnlocked)
  }

  private syncTotpPage(): void {
    const isUnlocked = this.status?.state === 'unlocked'
    const totpEnabled = Boolean(this.status?.totpEnabled)
    const showingRecovery = Boolean(this.pendingRecoveryCodes && this.pendingRecoveryCodes.length > 0)

    const cardTitle = this.querySelector<HTMLElement>('[data-ref="totp-page-card-title"]')
    const cardDesc = this.querySelector<HTMLElement>('[data-ref="totp-page-card-desc"]')
    if (cardTitle) {
      cardTitle.textContent = showingRecovery ? t('vault.totpRecoveryCardTitle') : t('vault.totpRowTitle')
    }
    if (cardDesc) {
      cardDesc.textContent = showingRecovery ? t('vault.totpRecoveryCardDesc') : t('vault.totpRowDesc')
    }

    const showLockedGuard = !showingRecovery && !totpEnabled && !isUnlocked
    const showEnableForm = !showingRecovery && !totpEnabled && isUnlocked
    const showDisableForm = !showingRecovery && totpEnabled

    toggleFlexBlock(this.querySelector<HTMLElement>('[data-ref="totp-locked-guard"]'), showLockedGuard)
    toggleFlexBlock(this.querySelector<HTMLElement>('[data-ref="totp-confirm-form"]'), showEnableForm)
    this.querySelector<HTMLElement>('[data-ref="totp-recovery-box"]')?.classList.toggle('hidden', !showingRecovery)
    this.querySelector<HTMLElement>('[data-ref="totp-disable-form"]')?.classList.toggle('hidden', !showDisableForm)

    if (showEnableForm) {
      const qrBox = this.querySelector<HTMLElement>('[data-ref="totp-qr-box"]')
      const secretInput = this.querySelector<HTMLInputElement>('[data-ref="totp-secret-readonly"]')
      const verifySubmit = this.querySelector<HTMLButtonElement>('[data-ref="totp-verify-submit"]')
      const nextSvg = this.totpDraft?.qrSvg ?? ''
      if (qrBox && nextSvg !== this.lastTotpQrSvg) {
        this.lastTotpQrSvg = nextSvg
        qrBox.innerHTML = nextSvg
      }
      if (secretInput) secretInput.value = this.totpDraft?.secret ?? ''
      if (verifySubmit) verifySubmit.disabled = this.busyTotp || this.totpLoadingDraft || !this.totpDraft
    }

    if (showingRecovery && this.pendingRecoveryCodes) {
      const sig = this.pendingRecoveryCodes.join('|')
      const grid = this.querySelector<HTMLElement>('[data-ref="totp-recovery-grid"]')
      if (grid && sig !== this.lastRecoveryCodesSig) {
        this.lastRecoveryCodesSig = sig
        grid.replaceChildren()
        for (const code of this.pendingRecoveryCodes) {
          const codeEl = document.createElement('code')
          codeEl.className = 'select-all rounded border border-solid border-mm-border-light bg-mm-surface px-2.5 py-1.5 text-center font-mono text-xs font-semibold text-mm-ink'
          codeEl.textContent = code
          grid.appendChild(codeEl)
        }
      }
    }

    if (showDisableForm) {
      const statusHint = this.querySelector<HTMLElement>('[data-ref="totp-disable-status-hint"]')
      const disableSubmit = this.querySelector<HTMLButtonElement>('[data-ref="totp-disable-submit"]')
      if (statusHint) {
        statusHint.textContent = t('vault.totpEnabledBadge', { count: this.status?.totpRemainingRecoveryCodes ?? 0 })
      }
      if (disableSubmit) disableSubmit.disabled = this.busyTotp
    }
  }

  private syncResetPage(): void {
    const needs2fa = Boolean(this.status?.cloudTotpEnabled || this.status?.totpEnabled)
    toggleFlexBlock(this.querySelector<HTMLElement>('[data-ref="reset-totp-row"]'), needs2fa)
    const submitBtn = this.querySelector<HTMLButtonElement>('[data-ref="danger-reset-submit"]')
    if (submitBtn) submitBtn.disabled = this.resetting
  }

  private bindStaticEvents(): void {
    // Subpage navigation & back buttons
    this.querySelectorAll<HTMLButtonElement>('[data-nav-settings]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.dataset.navSettings as VaultSettingsPage | undefined
        this.navigateToSubpage(target)
      })
    })

    this.querySelectorAll<HTMLButtonElement>('[data-action="back-to-overview"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.navigateToSubpage(undefined)
      })
    })

    // Setup / initial pair tabs & form
    this.querySelectorAll<HTMLButtonElement>('[data-setup-tab]').forEach((tabBtn) => {
      tabBtn.addEventListener('click', () => {
        const nextTab = tabBtn.dataset.setupTab as SetupTabMode
        if (nextTab === 'create' || nextTab === 'pair') {
          this.setupMode = nextTab
          setErrorText(this, 'setup-error', '')
          this.syncSetupPage()
        }
      })
    })

    this.querySelector<HTMLFormElement>('[data-ref="setup-form"]')?.addEventListener('submit', (e) => {
      e.preventDefault()
      void this.handleSetupSubmit()
    })

    // Backup key page
    this.querySelector('[data-action="copy-backup-key"]')?.addEventListener('click', () => {
      if (!this.pendingBackupVaultKey) return
      void navigator.clipboard.writeText(this.pendingBackupVaultKey).then(() => {
        showMmNotification(t('common.copied'), 'success')
      })
    })
    const ackInput = this.querySelector<HTMLInputElement>('[data-ref="backup-ack"]')
    ackInput?.addEventListener('change', () => {
      this.backupAcknowledged = Boolean(ackInput.checked)
      this.syncBackupPage()
    })
    this.querySelector('[data-action="finish-backup"]')?.addEventListener('click', () => {
      if (!this.backupAcknowledged) return
      this.pendingBackupVaultKey = null
      this.backupAcknowledged = false
      emitVaultStatusChanged()
      location.hash = 'vault'
    })

    // Overview session lock / inline unlock / auto-lock / cloud sync
    this.querySelector('[data-action="lock-now"]')?.addEventListener('click', () => {
      void sendShellMessage({ type: 'VAULT_LOCK' }).then((res) => {
        if (!res.ok) {
          showMmNotification(res.error, 'error')
          return
        }
        this.totpDraft = null
        if ('vaultStatus' in res && res.vaultStatus) {
          this.status = res.vaultStatus
        }
        emitVaultStatusChanged()
        this.syncDom()
        showMmNotification(t('vault.lockedToast'), 'info')
      })
    })

    this.querySelectorAll<HTMLButtonElement>('[data-inline-unlock-switch]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextTab = btn.dataset.inlineUnlockSwitch as InlineUnlockTab
        if (nextTab === 'totp' || nextTab === 'passphrase') {
          this.inlineUnlockTab = nextTab
          this.syncOverviewSessionRow()
        }
      })
    })

    this.querySelectorAll<HTMLButtonElement>('[data-action="webauthn-unlock"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        void this.handleInlineWebAuthnUnlock()
      })
    })

    this.querySelector<HTMLFormElement>('[data-ref="inline-unlock-form"]')?.addEventListener('submit', (e) => {
      e.preventDefault()
      void this.handleInlineUnlockSubmit()
    })

    this.querySelector('[data-ref="autolock-select"]')?.addEventListener('mm-select-change', (event) => {
      const customEvt = event as CustomEvent<{ value?: string }>
      const minutes = Number(customEvt.detail?.value ?? '30')
      if (!Number.isFinite(minutes)) return
      void sendShellMessage({ type: 'VAULT_SET_AUTO_LOCK', details: { autoLockMinutes: minutes } }).then((res) => {
        if (!res.ok) {
          showMmNotification(res.error, 'error')
          return
        }
        if ('vaultStatus' in res && res.vaultStatus) {
          this.status = res.vaultStatus
        }
        this.syncOverviewPage()
        showMmNotification(t('vault.autoLockUpdatedToast'), 'success')
      })
    })

    this.querySelector('[data-action="sync-now"]')?.addEventListener('click', () => {
      void this.handleSyncNow()
    })

    // Inner Page: Change Master Passphrase
    this.querySelector<HTMLFormElement>('[data-ref="change-pass-form"]')?.addEventListener('submit', (e) => {
      e.preventDefault()
      void this.handleChangePassphraseSubmit()
    })

    // Inner Page: Re-pair MKV1 Recovery Key
    this.querySelector<HTMLFormElement>('[data-ref="repair-form"]')?.addEventListener('submit', (e) => {
      e.preventDefault()
      void this.handleRepairSubmit()
    })

    // Inner Page: WebAuthn Device Registration + Delegated Delete on both passkey lists
    this.querySelector<HTMLFormElement>('[data-ref="add-passkey-form"]')?.addEventListener('submit', (e) => {
      e.preventDefault()
      void this.handleAddPasskeySubmit()
    })

    const onPasskeyListClick = (event: Event): void => {
      const delBtn = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-action="delete-passkey"]')
      if (!delBtn) return
      const credId = delBtn.dataset.passkeyId ?? ''
      const label = delBtn.dataset.passkeyLabel ?? 'Passkey'
      if (credId) {
        void this.handleDeletePasskey(credId, label)
      }
    }
    this.querySelector('[data-ref="webauthn-page-list"]')?.addEventListener('click', onPasskeyListClick)

    // Inner Page: 2FA TOTP Setup, Recovery Codes & Disable
    this.querySelector('[data-action="copy-totp-secret"]')?.addEventListener('click', () => {
      if (!this.totpDraft) return
      void navigator.clipboard.writeText(this.totpDraft.secret).then(() => {
        showMmNotification(t('common.copied'), 'success')
      })
    })

    this.querySelector<HTMLFormElement>('[data-ref="totp-confirm-form"]')?.addEventListener('submit', (e) => {
      e.preventDefault()
      void this.handleTotpConfirmSubmit()
    })

    this.querySelector('[data-action="copy-recovery-codes"]')?.addEventListener('click', () => {
      if (!this.pendingRecoveryCodes) return
      void navigator.clipboard.writeText(this.pendingRecoveryCodes.join('\n')).then(() => {
        showMmNotification(t('common.copied'), 'success')
      })
    })

    this.querySelector('[data-action="dismiss-recovery-codes"]')?.addEventListener('click', () => {
      this.pendingRecoveryCodes = null
      this.navigateToSubpage(undefined)
    })

    this.querySelector<HTMLFormElement>('[data-ref="totp-disable-form"]')?.addEventListener('submit', (e) => {
      e.preventDefault()
      void this.handleTotpDisableSubmit()
    })

    // Inner Page: Danger Zone Reset
    this.querySelector<HTMLFormElement>('[data-ref="danger-reset-form"]')?.addEventListener('submit', (e) => {
      e.preventDefault()
      void this.handleDangerResetSubmit()
    })
  }

  private async handleSetupSubmit(): Promise<void> {
    const needsPairingOnly = this.status?.state === 'needs_pairing'
    const isCreate = (needsPairingOnly ? 'pair' : this.setupMode) === 'create'
    const submitBtn = this.querySelector<HTMLButtonElement>('[data-ref="setup-submit"]')
    const passphrase = readSecretFieldValue(this, 'setup-passphrase')

    if (passphrase.length < 6) {
      setErrorText(this, 'setup-error', t('vault.passphraseMinLenError'))
      return
    }

    if (isCreate) {
      const confirmVal = readSecretFieldValue(this, 'setup-confirm')
      if (passphrase !== confirmVal) {
        setErrorText(this, 'setup-error', t('vault.passphraseMismatchError'))
        return
      }
      if (submitBtn) submitBtn.disabled = true
      setErrorText(this, 'setup-error', '')
      try {
        const res = await sendShellMessage({ type: 'VAULT_SETUP', details: { passphrase } })
        if (!res.ok) {
          setErrorText(this, 'setup-error', res.error)
          return
        }
        resetSecretField(this, 'setup-passphrase')
        resetSecretField(this, 'setup-confirm')
        if ('vaultKey' in res && res.vaultKey) {
          this.pendingBackupVaultKey = res.vaultKey
          this.backupAcknowledged = false
        }
        if ('vaultStatus' in res && res.vaultStatus) {
          this.status = res.vaultStatus
        }
        emitVaultStatusChanged()
        this.syncDom()
      } finally {
        if (submitBtn) submitBtn.disabled = false
      }
      return
    }

    const vaultKey = this.querySelector<HTMLInputElement>('[data-ref="setup-pair-key"]')?.value.trim() ?? ''
    const totpCode = this.querySelector<HTMLInputElement>('[data-ref="setup-pair-totp"]')?.value.trim() ?? ''
    if (!vaultKey) {
      setErrorText(this, 'setup-error', t('vault.vaultKeyRequiredError'))
      return
    }

    if (submitBtn) submitBtn.disabled = true
    setErrorText(this, 'setup-error', '')
    try {
      const res = await sendShellMessage({
        type: 'VAULT_PAIR',
        details: { vaultKey, passphrase, ...(totpCode ? { totpCode } : {}) },
      })
      if (!res.ok) {
        if (res.error.includes('VAULT_TOTP_REQUIRED') && !this.setupPairShowTotp) {
          this.setupPairShowTotp = true
          this.syncSetupPage()
          setErrorText(this, 'setup-error', t('vault.totpRequiredForCloudHint'))
          return
        }
        setErrorText(this, 'setup-error', res.error)
        return
      }
      this.setupPairShowTotp = false
      resetSecretField(this, 'setup-passphrase')
      const keyInput = this.querySelector<HTMLInputElement>('[data-ref="setup-pair-key"]')
      const totpInput = this.querySelector<HTMLInputElement>('[data-ref="setup-pair-totp"]')
      if (keyInput) keyInput.value = ''
      if (totpInput) totpInput.value = ''
      if ('vaultStatus' in res && res.vaultStatus) {
        this.status = res.vaultStatus
      }
      emitVaultStatusChanged()
      showMmNotification(t('vault.pairedToast'), 'success')
      location.hash = 'vault'
    } finally {
      if (submitBtn) submitBtn.disabled = false
    }
  }

  private async handleInlineWebAuthnUnlock(): Promise<void> {
    if (this.unlocking) return
    this.unlocking = true
    this.syncOverviewSessionRow()
    try {
      const nextStatus = await unlockVaultWithWebAuthn()
      this.status = nextStatus
      emitVaultStatusChanged()
    } catch (err) {
      showMmNotification(err instanceof Error ? err.message : String(err), 'error')
    } finally {
      this.unlocking = false
      await this.loadStatus()
    }
  }

  private async handleInlineUnlockSubmit(): Promise<void> {
    if (this.unlocking) return
    const canQuickTotp = Boolean(this.status?.totpQuickUnlockAvailable)
    const activeTotp = canQuickTotp && this.inlineUnlockTab === 'totp'

    if (activeTotp) {
      const totpInput = this.querySelector<HTMLInputElement>('[data-ref="inline-unlock-totp"]')
      const code = totpInput?.value.trim() ?? ''
      if (!code) {
        showMmNotification(t('vault.totpCodePlaceholder'), 'error')
        totpInput?.focus()
        return
      }
      this.unlocking = true
      this.syncOverviewSessionRow()
      try {
        const res = await sendShellMessage({ type: 'VAULT_TOTP_UNLOCK', details: { code } })
        if (!res.ok) {
          showMmNotification(res.error || t('vault.unlockFailed'), 'error')
          return
        }
        if (totpInput) totpInput.value = ''
        if ('vaultStatus' in res && res.vaultStatus) {
          this.status = res.vaultStatus
        }
        emitVaultStatusChanged()
      } finally {
        this.unlocking = false
        await this.loadStatus()
      }
      return
    }

    const passphrase = readSecretFieldValue(this, 'inline-unlock-pass')
    if (!passphrase) {
      showMmNotification(t('vault.passphraseRequired'), 'error')
      this.querySelector<HTMLElement>('[data-ref="inline-unlock-pass"]')?.querySelector('input')?.focus()
      return
    }
    this.unlocking = true
    this.syncOverviewSessionRow()
    try {
      const res = await sendShellMessage({ type: 'VAULT_UNLOCK', details: { passphrase } })
      if (!res.ok) {
        showMmNotification(res.error || t('vault.unlockFailed'), 'error')
        return
      }
      resetSecretField(this, 'inline-unlock-pass')
      if ('vaultStatus' in res && res.vaultStatus) {
        this.status = res.vaultStatus
      }
      emitVaultStatusChanged()
    } finally {
      this.unlocking = false
      await this.loadStatus()
    }
  }

  private async handleSyncNow(): Promise<void> {
    if (this.syncing) return
    this.syncing = true
    this.syncOverviewPage()
    try {
      const res = await sendShellMessage({ type: 'VAULT_SYNC' })
      if (!res.ok) {
        showMmNotification(res.error, 'error')
        return
      }
      if ('vaultStatus' in res && res.vaultStatus) {
        this.status = res.vaultStatus
      }
      emitVaultStatusChanged()
      showMmNotification(t('vault.syncSuccessToast'), 'success')
    } finally {
      this.syncing = false
      this.syncOverviewPage()
    }
  }

  private async handleChangePassphraseSubmit(): Promise<void> {
    const currentPassphrase = readSecretFieldValue(this, 'curr-pass')
    const newPassphrase = readSecretFieldValue(this, 'new-pass')
    const confirmPass = readSecretFieldValue(this, 'confirm-new-pass')
    const submitBtn = this.querySelector<HTMLButtonElement>('[data-ref="change-pass-submit"]')

    if (!currentPassphrase) {
      setErrorText(this, 'change-pass-error', t('vault.passphraseRequired'))
      return
    }
    if (newPassphrase.length < 6) {
      setErrorText(this, 'change-pass-error', t('vault.passphraseMinLenError'))
      return
    }
    if (newPassphrase !== confirmPass) {
      setErrorText(this, 'change-pass-error', t('vault.passphraseMismatchError'))
      return
    }

    if (submitBtn) submitBtn.disabled = true
    setErrorText(this, 'change-pass-error', '')
    try {
      const res = await sendShellMessage({
        type: 'VAULT_CHANGE_PASSPHRASE',
        details: { currentPassphrase, newPassphrase },
      })
      if (!res.ok) {
        setErrorText(this, 'change-pass-error', res.error)
        return
      }
      resetSecretField(this, 'curr-pass')
      resetSecretField(this, 'new-pass')
      resetSecretField(this, 'confirm-new-pass')
      if ('vaultStatus' in res && res.vaultStatus) {
        this.status = res.vaultStatus
      }
      emitVaultStatusChanged()
      showMmNotification(t('vault.passphraseChangedToast'), 'success')
      this.navigateToSubpage(undefined)
    } finally {
      if (submitBtn) submitBtn.disabled = false
    }
  }

  private async handleRepairSubmit(): Promise<void> {
    const vaultKey = this.querySelector<HTMLInputElement>('[data-ref="repair-vault-key"]')?.value.trim() ?? ''
    const passphrase = readSecretFieldValue(this, 'repair-passphrase')
    const totpCode = this.querySelector<HTMLInputElement>('[data-ref="repair-totp-code"]')?.value.trim() ?? ''
    const submitBtn = this.querySelector<HTMLButtonElement>('[data-ref="repair-submit"]')

    if (!vaultKey) {
      setErrorText(this, 'repair-error', t('vault.vaultKeyRequiredError'))
      return
    }
    if (passphrase.length < 6) {
      setErrorText(this, 'repair-error', t('vault.passphraseMinLenError'))
      return
    }

    if (submitBtn) submitBtn.disabled = true
    setErrorText(this, 'repair-error', '')
    try {
      const res = await sendShellMessage({
        type: 'VAULT_PAIR',
        details: { vaultKey, passphrase, ...(totpCode ? { totpCode } : {}) },
      })
      if (!res.ok) {
        if (res.error.includes('VAULT_TOTP_REQUIRED') && !this.repairShowTotp) {
          this.repairShowTotp = true
          this.syncRepairPage()
          setErrorText(this, 'repair-error', t('vault.totpRequiredForCloudHint'))
          return
        }
        setErrorText(this, 'repair-error', res.error)
        return
      }
      this.repairShowTotp = false
      resetSecretField(this, 'repair-passphrase')
      if ('vaultStatus' in res && res.vaultStatus) {
        this.status = res.vaultStatus
      }
      emitVaultStatusChanged()
      showMmNotification(t('vault.pairedToast'), 'success')
      this.navigateToSubpage(undefined)
    } finally {
      if (submitBtn) submitBtn.disabled = false
    }
  }

  private async handleAddPasskeySubmit(): Promise<void> {
    if (this.busyPasskey || this.status?.state !== 'unlocked') return
    const labelInput = this.querySelector<HTMLInputElement>('[data-ref="passkey-label-input"]')
    const label = labelInput?.value.trim() || suggestDefaultDeviceLabel()

    this.busyPasskey = true
    this.syncWebAuthnPage()
    try {
      const nextStatus = await registerVaultWebAuthnDevice(label)
      this.status = nextStatus
      emitVaultStatusChanged()
      showMmNotification(t('vault.passkeyAddedToast'), 'success')
      this.navigateToSubpage(undefined)
    } catch (err) {
      showMmNotification(err instanceof Error ? err.message : String(err), 'error')
    } finally {
      this.busyPasskey = false
      this.syncDom()
    }
  }

  private async handleDeletePasskey(credId: string, label: string): Promise<void> {
    const confirmed = await showCustomConfirm({
      title: t('vault.passkeyDeleteConfirmTitle', { name: label }),
      message: t('vault.passkeyDeleteConfirmMsg'),
      confirmLabel: t('common.delete'),
      cancelLabel: t('common.cancel'),
      danger: true,
    })
    if (!confirmed) return

    const res = await sendShellMessage({ type: 'VAULT_WEBAUTHN_DELETE', details: { credentialId: credId } })
    if (!res.ok) {
      showMmNotification(res.error, 'error')
      return
    }
    if ('vaultStatus' in res && res.vaultStatus) {
      this.status = res.vaultStatus
    }
    emitVaultStatusChanged()
    this.syncDom()
    showMmNotification(t('vault.passkeyRemovedToast'), 'info')
  }

  private async handleTotpConfirmSubmit(): Promise<void> {
    if (this.busyTotp) return
    const codeInput = this.querySelector<HTMLInputElement>('[data-ref="totp-verify-code"]')
    const code = codeInput?.value.trim() ?? ''
    if (!code) {
      setErrorText(this, 'totp-setup-error', t('vault.totpCodePlaceholder'))
      codeInput?.focus()
      return
    }

    this.busyTotp = true
    setErrorText(this, 'totp-setup-error', '')
    this.syncTotpPage()
    try {
      const res = await sendShellMessage({ type: 'VAULT_TOTP_CONFIRM_SETUP', details: { code } })
      if (!res.ok) {
        setErrorText(this, 'totp-setup-error', res.error)
        return
      }
      if (codeInput) codeInput.value = ''
      this.totpDraft = null
      this.inlineUnlockTab = 'totp'
      if ('vaultStatus' in res && res.vaultStatus) {
        this.status = res.vaultStatus
      }
      if ('vaultRecoveryCodes' in res && Array.isArray(res.vaultRecoveryCodes) && res.vaultRecoveryCodes.length > 0) {
        this.pendingRecoveryCodes = res.vaultRecoveryCodes
      } else {
        this.navigateToSubpage(undefined)
      }
      emitVaultStatusChanged()
      showMmNotification(t('vault.totpEnabledToast'), 'success')
    } finally {
      this.busyTotp = false
      this.syncDom()
    }
  }

  private async handleTotpDisableSubmit(): Promise<void> {
    if (this.busyTotp) return
    const codeInput = this.querySelector<HTMLInputElement>('[data-ref="totp-disable-code"]')
    const code = codeInput?.value.trim() ?? ''
    if (!code) {
      showMmNotification(t('vault.totpCodePlaceholder'), 'error')
      codeInput?.focus()
      return
    }

    this.busyTotp = true
    this.syncTotpPage()
    try {
      const res = await sendShellMessage({ type: 'VAULT_TOTP_DISABLE', details: { code } })
      if (!res.ok) {
        showMmNotification(res.error, 'error')
        return
      }
      if (codeInput) codeInput.value = ''
      if ('vaultStatus' in res && res.vaultStatus) {
        this.status = res.vaultStatus
      }
      emitVaultStatusChanged()
      showMmNotification(t('vault.totpDisabledToast'), 'info')
      this.navigateToSubpage(undefined)
    } finally {
      this.busyTotp = false
      this.syncDom()
    }
  }

  private async handleDangerResetSubmit(): Promise<void> {
    if (this.resetting) return
    const totpInput = this.querySelector<HTMLInputElement>('[data-ref="danger-reset-totp"]')
    const totpCode = totpInput?.value.trim() ?? ''
    const needs2fa = Boolean(this.status?.cloudTotpEnabled || this.status?.totpEnabled)
    if (needs2fa && !totpCode) {
      setErrorText(this, 'reset-error', t('vault.totpRequiredForCloudHint'))
      totpInput?.focus()
      return
    }

    const confirmed = await showCustomConfirm({
      title: t('vault.resetConfirmTitle'),
      message: t('vault.resetConfirmMsg'),
      confirmLabel: t('vault.resetConfirmBtn'),
      cancelLabel: t('common.cancel'),
      danger: true,
    })
    if (!confirmed) return

    this.resetting = true
    setErrorText(this, 'reset-error', '')
    this.syncResetPage()
    try {
      const res = await sendShellMessage({
        type: 'VAULT_RESET',
        details: { purgeCloud: true, ...(totpCode ? { totpCode } : {}) },
      })
      if (!res.ok) {
        setErrorText(this, 'reset-error', res.error)
        return
      }
      if (totpInput) totpInput.value = ''
      this.pendingBackupVaultKey = null
      this.pendingRecoveryCodes = null
      this.totpDraft = null
      this.backupAcknowledged = false
      this.setupPairShowTotp = false
      this.repairShowTotp = false
      this.setupMode = 'create'
      this.inlineUnlockInitialized = false
      if ('vaultStatus' in res && res.vaultStatus) {
        this.status = res.vaultStatus
      }
      emitVaultStatusChanged()
      showMmNotification(t('vault.resetSuccessToast'), 'info')
      this.navigateToSubpage(undefined)
    } finally {
      this.resetting = false
      this.syncDom()
    }
  }
}

/**
 * Register `<mm-vault-settings-app>` custom element once.
 * @returns Void
 */
export function defineMmVaultSettingsApp(): void {
  if (!customElements.get('mm-vault-settings-app')) {
    customElements.define('mm-vault-settings-app', MmVaultSettingsApp)
  }
}
