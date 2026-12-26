/**
 * `<mm-vault-app>` — Pure Credential Management view (`admin.html#vault`).
 *
 * - When Vault is unconfigured (`uninitialized` / `needs_pairing`): displays a centered `.mm-nodata`
 *   state without any left-right split and guides the user to `#vault/settings`.
 * - When Vault is locked (`locked`): displays a centered Master Passphrase unlock card without left-right split.
 * - When Vault is unlocked (`unlocked`): displays the clean left-list + right-editor split layout.
 */

import { sendShellMessage } from '@ext/shared/messages'
import { autoLocalize, subscribeLocale, t } from '@shared/i18n'
import { showCustomConfirm } from '@shared/ui/confirm-dialog'
import { isValidVaultSecretKey, normalizeAndValidateVaultAllowedHosts } from '@shared/vault/host-matcher'
import type { VaultSecretPayload, VaultSecretType } from '@shared/vault/vault-crypto'
import type { VaultPublicItemSummary, VaultStatusSnapshot } from '@shared/vault/vault-types'

import { subscribeAdminViewActivated } from '../admin/mm-admin-view-lifecycle'
import type { MmSecretInput } from '../mm-form-components/mm-secret-input'
import { bindScrollIndicator, refreshScrollIndicator } from '../mm-form-components/scroll-indicator'
import { hydrateIconSlot, hydrateMmIcons, setIconSlotLoading } from '../mm-icons'
import { showMmNotification } from '../mm-notification'
import { bindTagInput, commitTagEntry, parseTagValues, syncTagInputFromHidden } from '../shared/mm-tag-input'
import { isVaultWebAuthnSupported, unlockVaultWithWebAuthn } from './vault-webauthn-client'

export const VAULT_STATUS_CHANGED_EVENT = 'mm-vault-status-changed'
const DRAFT_CREDENTIAL_ID = '__vault_draft__'

/**
 * Broadcast a local UI refresh signal so `<mm-vault-app>` and `<mm-vault-settings-app>` stay synchronized.
 * @returns Void
 */
export function emitVaultStatusChanged(): void {
  document.dispatchEvent(new CustomEvent(VAULT_STATUS_CHANGED_EVENT))
}

/**
 * Admin Credential Vault custom element controller (`#vault`).
 */
export class MmVaultApp extends HTMLElement {
  private bound = false
  private status: VaultStatusSnapshot | null = null
  private searchQuery = ''
  private syncing = false
  private saving = false
  private isCreateMode = false
  private selectedKey: string | null = null
  private formSnapshot = ''
  private lockedTab: 'totp' | 'passphrase' = 'totp'
  private lockedTabInitialized = false
  private lastRenderedListSig = ''
  private cooldownTimer: ReturnType<typeof setInterval> | null = null

  private unsubAutoLocalize: (() => void) | undefined
  private unsubLocale: (() => void) | undefined
  private unsubViewActivated: (() => void) | undefined
  private onVaultStatusChanged = (): void => {
    void this.loadStatus()
  }

  /**
   * Mount lifecycle listeners and load initial Vault status snapshot.
   * @returns Void
   */
  connectedCallback(): void {
    if (this.bound) {
      return
    }
    this.bound = true
    this.unsubAutoLocalize = autoLocalize(this)
    this.unsubLocale = subscribeLocale(() => {
      this.renderAll()
    })
    this.unsubViewActivated = subscribeAdminViewActivated('vault', (route) => {
      if (!route.subview || route.subview === 'vault') {
        void this.loadStatus()
      }
    })
    document.addEventListener(VAULT_STATUS_CHANGED_EVENT, this.onVaultStatusChanged)

    for (const ref of ['list-scroll', 'form-scroll']) {
      const scroller = this.querySelector<HTMLElement>(`[data-ref="${ref}"]`)
      if (scroller) {
        bindScrollIndicator(scroller)
      }
    }

    hydrateMmIcons(this)
    this.bindEvents()
    void this.loadStatus()
  }

  /**
   * Tear down timers and subscriptions on disconnect.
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

  private bindEvents(): void {
    const goSettings = (): void => {
      location.hash = 'vault/settings'
    }
    this.querySelector('[data-action="goto-vault-settings"]')?.addEventListener('click', goSettings)
    this.querySelector('[data-action="goto-vault-settings-from-lock"]')?.addEventListener('click', goSettings)

    // Locked stage form & WebAuthn / 2FA tabs
    const unlockForm = this.querySelector<HTMLFormElement>('[data-ref="unlock-form"]')
    unlockForm?.addEventListener('submit', (e) => {
      e.preventDefault()
      void this.handleUnlockSubmit()
    })

    this.querySelector('[data-action="locked-webauthn-unlock"]')?.addEventListener('click', () => {
      void this.handleWebAuthnUnlock()
    })

    this.querySelectorAll<HTMLButtonElement>('[data-locked-tab]').forEach((tabBtn) => {
      tabBtn.addEventListener('click', () => {
        const nextTab = tabBtn.dataset.lockedTab
        if (nextTab === 'totp' || nextTab === 'passphrase') {
          this.lockedTab = nextTab
          this.querySelector<HTMLElement>('[data-ref="unlock-error"]')?.classList.add('hidden')
          this.renderLockedStage()
        }
      })
    })

    // Split stage toolbar & search
    const searchInput = this.querySelector<HTMLInputElement>('[data-ref="search"]')
    searchInput?.addEventListener('input', () => {
      this.searchQuery = searchInput.value.trim().toLowerCase()
      this.renderList()
    })

    this.querySelector('[data-action="sync-vault"]')?.addEventListener('click', () => {
      void this.handleSyncNow()
    })

    this.querySelector('[data-action="lock-vault"]')?.addEventListener('click', () => {
      void this.handleLockNow()
    })

    this.querySelector('[data-action="add-credential"]')?.addEventListener('click', () => {
      void (async () => {
        if (!(await this.confirmDiscardBeforeSwitch())) return
        this.enterCreateMode()
      })()
    })

    const listEl = this.querySelector<HTMLUListElement>('[data-ref="vault-list"]')
    listEl?.addEventListener('click', (event) => {
      const row = (event.target as HTMLElement).closest<HTMLElement>('[data-vault-key]')
      if (!row) return
      const key = row.dataset.vaultKey
      if (!key || key === DRAFT_CREDENTIAL_ID) return
      if (!this.isCreateMode && key === this.selectedKey) return

      void (async () => {
        if (!(await this.confirmDiscardBeforeSwitch())) return
        await this.selectExistingKey(key)
      })()
    })

    // Detail form bindings
    const typeSelect = this.querySelector('#vaultTypeSelect')
    typeSelect?.addEventListener('mm-select-change', (event: Event) => {
      const customEv = event as CustomEvent<{ value: string }>
      const nextType = (customEv.detail?.value === 'secret' ? 'secret' : 'login') as VaultSecretType
      this.setTypeSelectValue(nextType)
      this.updateDraftCardPreview()
    })

    bindTagInput(this, 'field-hosts')

    this.querySelector<HTMLElement>('[data-ref="field-key"]')?.addEventListener('input', () => {
      this.updateDraftCardPreview()
    })
    this.querySelector<HTMLElement>('[data-ref="field-hosts"]')?.addEventListener('change', () => {
      this.updateDraftCardPreview()
    })
    this.querySelector<HTMLInputElement>('[data-ref="field-sync-enabled"]')?.addEventListener('change', () => {
      this.updateDraftCardPreview()
    })

    this.querySelector('[data-action="copy-snippet"]')?.addEventListener('click', () => {
      const key = this.selectedKey
      if (!key) return
      const snippet = `const secret = await GME_getSecret('${key}')`
      void navigator.clipboard.writeText(snippet).then(() => {
        showMmNotification(t('vault.copiedSnippetToast', { key }), 'success')
      })
    })

    this.querySelector('[data-action="cancel-create"]')?.addEventListener('click', () => {
      this.isCreateMode = false
      this.formSnapshot = ''
      const firstKey = this.status?.items[0]?.key ?? null
      if (firstKey) {
        void this.selectExistingKey(firstKey)
      } else {
        this.selectedKey = null
        this.renderAll()
      }
    })

    this.querySelector('[data-action="delete-item"]')?.addEventListener('click', () => {
      if (!this.selectedKey) return
      void this.confirmAndDeleteItem(this.selectedKey)
    })

    this.querySelector('[data-action="save-item"]')?.addEventListener('click', () => {
      void this.submitDetailForm()
    })
  }

  private readDetailSecretValue(): string {
    const host = this.querySelector<HTMLElement>('[data-ref="field-value"]')
    if (!host) return ''
    if ('getRawValue' in host && typeof (host as MmSecretInput).getRawValue === 'function') {
      return (host as MmSecretInput).getRawValue()
    }
    if (host instanceof HTMLInputElement) return host.value
    return host.querySelector<HTMLInputElement>('input')?.value ?? ''
  }

  private writeDetailSecretValue(val: string): void {
    const host = this.querySelector<HTMLElement>('[data-ref="field-value"]')
    if (!host) return
    if ('setEditableValue' in host && typeof (host as MmSecretInput).setEditableValue === 'function') {
      ;(host as MmSecretInput).setEditableValue(val)
      return
    }
    const input = host instanceof HTMLInputElement ? host : host.querySelector<HTMLInputElement>('input')
    if (input) input.value = val
  }

  private readFormSnapshot(): string {
    if (!this.isCreateMode && !this.selectedKey) return ''
    const key = this.querySelector<HTMLInputElement>('[data-ref="field-key"]')?.value ?? ''
    const type = this.querySelector<HTMLInputElement>('[data-ref="field-type"]')?.value ?? 'login'
    const username = this.querySelector<HTMLInputElement>('[data-ref="field-username"]')?.value ?? ''
    const value = this.readDetailSecretValue()
    const note = this.querySelector<HTMLInputElement>('[data-ref="field-note"]')?.value ?? ''
    const hosts = this.querySelector<HTMLInputElement>('[data-ref="field-hosts"]')?.value ?? ''
    const sync = Boolean(this.querySelector<HTMLInputElement>('[data-ref="field-sync-enabled"]')?.checked)
    const confirm = Boolean(this.querySelector<HTMLInputElement>('[data-ref="field-require-confirm"]')?.checked)
    return JSON.stringify({ key, type, username, value, note, hosts, sync, confirm })
  }

  private isFormDirty(): boolean {
    if (this.status?.state !== 'unlocked') return false
    if (!this.isCreateMode && !this.selectedKey) return false
    if (!this.formSnapshot) return false
    return this.readFormSnapshot() !== this.formSnapshot
  }

  private async confirmDiscardBeforeSwitch(): Promise<boolean> {
    if (!this.isFormDirty()) return true
    return showCustomConfirm({
      title: t('models.discardConfirmTitle'),
      message: this.isCreateMode ? t('models.discardDraftMessage') : t('models.discardChangesMessage'),
      confirmLabel: t('models.discardConfirmBtn'),
      cancelLabel: t('common.cancel'),
      danger: true,
    })
  }

  /**
   * Prompt the user before leaving the Vault tab when the right-pane editor has unsaved changes.
   * @returns Promise resolving to `true` when navigation may proceed
   */
  async confirmDiscardDetailChanges(): Promise<boolean> {
    return this.confirmDiscardBeforeSwitch()
  }

  private async loadStatus(): Promise<void> {
    const res = await sendShellMessage({ type: 'VAULT_GET_STATUS' })
    if (!res.ok) {
      showMmNotification(res.error, 'error')
      return
    }
    if ('vaultStatus' in res && res.vaultStatus) {
      await this.applyStatus(res.vaultStatus)
    }
  }

  private async applyStatus(next: VaultStatusSnapshot): Promise<void> {
    const prevState = this.status?.state
    this.status = next

    if (next.state !== 'unlocked') {
      this.isCreateMode = false
      this.formSnapshot = ''
    } else {
      if (this.selectedKey && !next.items.some((i) => i.key === this.selectedKey)) {
        this.selectedKey = null
      }
      if (!this.isCreateMode && !this.selectedKey && next.items.length > 0) {
        this.selectedKey = next.items[0].key
      }
      if (this.selectedKey && !this.isCreateMode && (prevState !== 'unlocked' || !this.formSnapshot)) {
        await this.populateFormFromBackend(this.selectedKey)
      }
    }

    this.syncCooldownTicker()
    this.renderAll()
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
      this.renderLockedStage()
    }, 1000)
  }

  private renderAll(): void {
    const state = this.status?.state ?? 'uninitialized'
    const unconfEl = this.querySelector<HTMLElement>('[data-ref="unconfigured-stage"]')
    const lockedEl = this.querySelector<HTMLElement>('[data-ref="locked-stage"]')
    const splitEl = this.querySelector<HTMLElement>('[data-ref="split-stage"]')

    const isUnconf = state === 'uninitialized' || state === 'needs_pairing'
    const isLocked = state === 'locked'
    const isUnlocked = state === 'unlocked'

    unconfEl?.classList.toggle('hidden', !isUnconf)
    unconfEl?.classList.toggle('flex', isUnconf)

    lockedEl?.classList.toggle('hidden', !isLocked)
    lockedEl?.classList.toggle('flex', isLocked)

    splitEl?.classList.toggle('hidden', !isUnlocked)

    if (isLocked) {
      this.renderLockedStage()
      return
    }
    if (!isUnlocked) {
      return
    }

    const hasItemsOrSearch = (this.status?.items.length ?? 0) > 0 || Boolean(this.searchQuery)
    this.querySelector('[data-ref="search-wrap"]')?.classList.toggle('hidden', !hasItemsOrSearch)

    this.renderList()
    this.renderDetailPane()
  }

  private renderLockedStage(): void {
    const now = Date.now()
    const cooldownSec = this.status && this.status.lockedUntil > now ? Math.ceil((this.status.lockedUntil - now) / 1000) : 0
    const cooldownEl = this.querySelector<HTMLElement>('[data-ref="locked-cooldown"]')
    const passHost = this.querySelector<HTMLElement>('[data-ref="unlock-passphrase"]')
    const passInput = passHost instanceof HTMLInputElement ? passHost : passHost?.querySelector<HTMLInputElement>('input')
    const totpInput = this.querySelector<HTMLInputElement>('[data-ref="unlock-totp-code"]')
    const totpSubmit = this.querySelector<HTMLButtonElement>('[data-ref="unlock-totp-submit"]')
    const passSubmit = this.querySelector<HTMLButtonElement>('[data-ref="unlock-pass-submit"]')

    const canWebAuthn = Boolean((this.status?.passkeys?.length ?? 0) > 0 && isVaultWebAuthnSupported())
    const canTotpQuick = Boolean(this.status?.totpQuickUnlockAvailable)
    if (!this.lockedTabInitialized) {
      this.lockedTab = canTotpQuick ? 'totp' : 'passphrase'
      this.lockedTabInitialized = true
    } else if (!canTotpQuick && this.lockedTab === 'totp') {
      this.lockedTab = 'passphrase'
    }

    const webauthnWrap = this.querySelector<HTMLElement>('[data-ref="locked-webauthn-wrap"]')
    webauthnWrap?.classList.toggle('hidden', !canWebAuthn)
    webauthnWrap?.classList.toggle('flex', canWebAuthn)

    const modeTabs = this.querySelector<HTMLElement>('[data-ref="locked-mode-tabs"]')
    modeTabs?.classList.toggle('hidden', !canTotpQuick)
    modeTabs?.classList.toggle('grid', canTotpQuick)

    this.querySelectorAll<HTMLButtonElement>('[data-locked-tab]').forEach((btn) => {
      const active = btn.dataset.lockedTab === this.lockedTab
      btn.classList.toggle('bg-mm-surface', active)
      btn.classList.toggle('text-mm-ink', active)
      btn.classList.toggle('shadow-mm-sm', active)
      btn.classList.toggle('bg-transparent', !active)
      btn.classList.toggle('text-mm-text-muted', !active)
    })

    const activeTotp = canTotpQuick && this.lockedTab === 'totp'
    this.querySelector<HTMLElement>('[data-ref="locked-totp-field"]')?.classList.toggle('hidden', !activeTotp)
    this.querySelector<HTMLElement>('[data-ref="locked-passphrase-field"]')?.classList.toggle('hidden', activeTotp)

    if (cooldownEl) {
      if (cooldownSec > 0) {
        cooldownEl.textContent = t('vault.lockedCooldownMsg', { seconds: cooldownSec })
        cooldownEl.classList.remove('hidden')
      } else {
        cooldownEl.textContent = ''
        cooldownEl.classList.add('hidden')
      }
    }
    if (passInput) passInput.disabled = cooldownSec > 0
    if (totpInput) totpInput.disabled = cooldownSec > 0
    if (totpSubmit) totpSubmit.disabled = cooldownSec > 0
    if (passSubmit) passSubmit.disabled = cooldownSec > 0
  }

  private async handleWebAuthnUnlock(): Promise<void> {
    const errBox = this.querySelector<HTMLElement>('[data-ref="unlock-error"]')
    const btn = this.querySelector<HTMLButtonElement>('[data-action="locked-webauthn-unlock"]')
    if (btn) btn.disabled = true
    errBox?.classList.add('hidden')
    try {
      const nextStatus = await unlockVaultWithWebAuthn()
      this.lockedTabInitialized = false
      await this.applyStatus(nextStatus)
      emitVaultStatusChanged()
    } catch (err) {
      if (errBox) {
        errBox.textContent = err instanceof Error ? err.message : String(err)
        errBox.classList.remove('hidden')
      }
    } finally {
      if (btn) btn.disabled = false
    }
  }

  private async handleUnlockSubmit(): Promise<void> {
    const canTotpQuick = Boolean(this.status?.totpQuickUnlockAvailable)
    const activeTotp = canTotpQuick && this.lockedTab === 'totp'
    const passHost = this.querySelector<HTMLElement>('[data-ref="unlock-passphrase"]')
    const passInput = passHost instanceof HTMLInputElement ? passHost : passHost?.querySelector<HTMLInputElement>('input')
    const totpInput = this.querySelector<HTMLInputElement>('[data-ref="unlock-totp-code"]')
    const errBox = this.querySelector<HTMLElement>('[data-ref="unlock-error"]')
    const submitBtn = this.querySelector<HTMLButtonElement>(activeTotp ? '[data-ref="unlock-totp-submit"]' : '[data-ref="unlock-pass-submit"]')

    if (activeTotp) {
      const code = totpInput?.value.trim() ?? ''
      if (!code) {
        if (errBox) {
          errBox.textContent = t('vault.totpCodePlaceholder')
          errBox.classList.remove('hidden')
        }
        totpInput?.focus()
        return
      }
      if (submitBtn) submitBtn.disabled = true
      errBox?.classList.add('hidden')
      const res = await sendShellMessage({ type: 'VAULT_TOTP_UNLOCK', details: { code } })
      if (submitBtn) submitBtn.disabled = false
      if (!res.ok) {
        if (errBox) {
          errBox.textContent = res.error || t('vault.unlockFailed')
          errBox.classList.remove('hidden')
        }
        await this.loadStatus()
        return
      }
      if (totpInput) totpInput.value = ''
      this.lockedTabInitialized = false
      if ('vaultStatus' in res && res.vaultStatus) {
        await this.applyStatus(res.vaultStatus)
        emitVaultStatusChanged()
      }
      return
    }

    const passphrase = passInput?.value ?? ''
    if (!passphrase) {
      if (errBox) {
        errBox.textContent = t('vault.passphraseRequired')
        errBox.classList.remove('hidden')
      }
      passInput?.focus()
      return
    }

    if (submitBtn) submitBtn.disabled = true
    errBox?.classList.add('hidden')
    const res = await sendShellMessage({ type: 'VAULT_UNLOCK', details: { passphrase } })
    if (submitBtn) submitBtn.disabled = false

    if (!res.ok) {
      if (errBox) {
        errBox.textContent = res.error || t('vault.unlockFailed')
        errBox.classList.remove('hidden')
      }
      await this.loadStatus()
      return
    }

    if (passHost && 'reset' in passHost && typeof (passHost as MmSecretInput).reset === 'function') {
      ;(passHost as MmSecretInput).reset(false)
    } else if (passInput) {
      passInput.value = ''
    }
    this.lockedTabInitialized = false
    if ('vaultStatus' in res && res.vaultStatus) {
      await this.applyStatus(res.vaultStatus)
      emitVaultStatusChanged()
    }
  }

  private filterItems(items: VaultPublicItemSummary[]): VaultPublicItemSummary[] {
    if (!this.searchQuery) return items
    return items.filter((item) => {
      if (item.key.toLowerCase().includes(this.searchQuery)) return true
      return item.allowedHosts.some((h) => h.toLowerCase().includes(this.searchQuery))
    })
  }

  private getDraftCardData(): { key: string; hostsMeta: string; typeLabel: string; syncEnabled: boolean } {
    const key = this.querySelector<HTMLInputElement>('[data-ref="field-key"]')?.value.trim() || t('vault.addCredential')
    const type = (this.querySelector<HTMLInputElement>('[data-ref="field-type"]')?.value || 'login') as VaultSecretType
    const rawHosts = parseTagValues(this.querySelector<HTMLInputElement>('[data-ref="field-hosts"]')?.value ?? '')
    const hostsMeta = rawHosts.length > 0 ? rawHosts.join(', ') : t('vault.fieldHostsPlaceholder').replace(/\n/g, ', ')
    const syncEnabled = Boolean(this.querySelector<HTMLInputElement>('[data-ref="field-sync-enabled"]')?.checked)
    return {
      key,
      hostsMeta,
      typeLabel: type === 'secret' ? t('vault.typeSecret') : t('vault.typeLogin'),
      syncEnabled,
    }
  }

  private updateDraftCardPreview(): void {
    if (!this.isCreateMode) return
    const draftCard = this.querySelector<HTMLElement>(`[data-vault-key="${DRAFT_CREDENTIAL_ID}"]`)
    if (!draftCard) return
    const data = this.getDraftCardData()
    const labelEl = draftCard.querySelector<HTMLElement>('[data-ref="draft-label"]')
    const metaEl = draftCard.querySelector<HTMLElement>('[data-ref="draft-meta"]')
    const typeEl = draftCard.querySelector<HTMLElement>('[data-ref="draft-type"]')
    const syncEl = draftCard.querySelector<HTMLElement>('[data-ref="draft-sync"]')
    if (labelEl) labelEl.textContent = data.key
    if (metaEl) metaEl.textContent = data.hostsMeta
    if (typeEl) typeEl.textContent = data.typeLabel
    if (syncEl) {
      syncEl.textContent = data.syncEnabled ? t('vault.syncCloud') : t('vault.syncLocalOnly')
      syncEl.classList.toggle('is-active', data.syncEnabled)
    }
  }

  private renderList(): void {
    const listEl = this.querySelector<HTMLUListElement>('[data-ref="vault-list"]')
    const emptyNotice = this.querySelector<HTMLElement>('[data-ref="vault-list-empty"]')
    const scrollContainer = this.querySelector<HTMLElement>('[data-ref="list-scroll"]')
    if (!listEl) return

    const allItems = this.status?.items ?? []
    const items = this.filterItems(allItems)
    const draftSig = this.isCreateMode ? JSON.stringify(this.getDraftCardData()) : ''
    const nextSig = JSON.stringify({
      items,
      totalCount: allItems.length,
      selectedKey: this.isCreateMode ? DRAFT_CREDENTIAL_ID : this.selectedKey,
      draftSig,
    })
    if (nextSig === this.lastRenderedListSig) {
      return
    }
    this.lastRenderedListSig = nextSig
    listEl.replaceChildren()

    if (items.length === 0 && !this.isCreateMode) {
      listEl.classList.add('hidden')
      if (emptyNotice) {
        emptyNotice.textContent = allItems.length > 0 ? t('common.noData') : t('vault.emptyDesc')
        emptyNotice.classList.remove('hidden')
      }
      scrollContainer?.classList.add('is-empty')
      if (scrollContainer) refreshScrollIndicator(scrollContainer)
      return
    }

    listEl.classList.remove('hidden')
    emptyNotice?.classList.add('hidden')
    scrollContainer?.classList.remove('is-empty')

    for (const item of items) {
      const isSelected = !this.isCreateMode && item.key === this.selectedKey
      const li = document.createElement('li')
      li.className = 'mm-options-service-row'
      li.dataset.vaultKey = item.key

      const card = document.createElement('div')
      card.className = 'mm-options-service-card'
      card.setAttribute('role', 'option')
      card.dataset.vaultKey = item.key
      card.setAttribute('aria-selected', String(isSelected))

      const body = document.createElement('button')
      body.type = 'button'
      body.className = 'mm-options-service-item-body'

      const label = document.createElement('span')
      label.className = 'mm-options-service-item-label font-mono'
      label.textContent = item.key

      const meta = document.createElement('span')
      meta.className = 'mm-options-service-item-meta font-mono'
      meta.textContent = item.allowedHosts.join(' · ')

      const badges = document.createElement('span')
      badges.className = 'mm-options-service-item-badges'

      const typeBadge = document.createElement('span')
      typeBadge.className = 'mm-options-service-badge'
      typeBadge.textContent = item.type === 'login' ? t('vault.typeLogin') : t('vault.typeSecret')
      badges.appendChild(typeBadge)

      const syncBadge = document.createElement('span')
      syncBadge.className = `mm-options-service-badge${item.syncEnabled ? ' is-active' : ''}`
      syncBadge.textContent = item.syncEnabled ? t('vault.syncCloud') : t('vault.syncLocalOnly')
      badges.appendChild(syncBadge)

      if (item.requireConfirmEachUse) {
        const confirmBadge = document.createElement('span')
        confirmBadge.className = 'mm-options-service-badge'
        confirmBadge.textContent = t('vault.confirmEachUseBadge')
        badges.appendChild(confirmBadge)
      }

      body.append(label, meta, badges)
      card.appendChild(body)
      li.appendChild(card)
      listEl.appendChild(li)
    }

    if (this.isCreateMode) {
      const draft = this.getDraftCardData()
      const li = document.createElement('li')
      li.className = 'mm-options-service-row'
      li.dataset.vaultKey = DRAFT_CREDENTIAL_ID

      const card = document.createElement('div')
      card.className = 'mm-options-service-card is-draft'
      card.setAttribute('role', 'option')
      card.dataset.vaultKey = DRAFT_CREDENTIAL_ID
      card.setAttribute('aria-selected', 'true')

      const body = document.createElement('button')
      body.type = 'button'
      body.className = 'mm-options-service-item-body'

      const label = document.createElement('span')
      label.className = 'mm-options-service-item-label font-mono'
      label.dataset.ref = 'draft-label'
      label.textContent = draft.key

      const meta = document.createElement('span')
      meta.className = 'mm-options-service-item-meta font-mono'
      meta.dataset.ref = 'draft-meta'
      meta.textContent = draft.hostsMeta

      const badges = document.createElement('span')
      badges.className = 'mm-options-service-item-badges'

      const draftBadge = document.createElement('span')
      draftBadge.className = 'mm-options-service-badge is-draft'
      draftBadge.textContent = t('models.draftBadge')

      const typeBadge = document.createElement('span')
      typeBadge.className = 'mm-options-service-badge'
      typeBadge.dataset.ref = 'draft-type'
      typeBadge.textContent = draft.typeLabel

      const syncBadge = document.createElement('span')
      syncBadge.className = `mm-options-service-badge${draft.syncEnabled ? ' is-active' : ''}`
      syncBadge.dataset.ref = 'draft-sync'
      syncBadge.textContent = draft.syncEnabled ? t('vault.syncCloud') : t('vault.syncLocalOnly')

      badges.append(draftBadge, typeBadge, syncBadge)
      body.append(label, meta, badges)
      card.appendChild(body)
      li.appendChild(card)
      listEl.prepend(li)
    }

    if (scrollContainer) {
      refreshScrollIndicator(scrollContainer)
    }
  }

  private renderDetailPane(): void {
    const detailBody = this.querySelector<HTMLElement>('[data-ref="detail-body"]')
    const emptyPane = this.querySelector<HTMLElement>('[data-ref="detail-empty"]')
    const formPane = this.querySelector<HTMLElement>('[data-ref="detail-form"]')
    const titleEl = this.querySelector<HTMLElement>('[data-ref="detail-pane-title"]')
    const descEl = this.querySelector<HTMLElement>('[data-ref="detail-pane-desc"]')
    if (!detailBody || !emptyPane || !formPane) return

    if (!this.isCreateMode && !this.selectedKey) {
      if (titleEl) titleEl.textContent = t('vault.editCredential')
      if (descEl) descEl.textContent = t('vault.desc')
      detailBody.classList.add('is-empty')
      emptyPane.classList.remove('hidden')
      formPane.classList.add('hidden')
      return
    }

    if (titleEl) titleEl.textContent = this.isCreateMode ? t('vault.addCredential') : t('vault.editCredential')
    if (descEl) descEl.textContent = t('vault.desc')
    detailBody.classList.remove('is-empty')
    emptyPane.classList.add('hidden')
    formPane.classList.remove('hidden')
    this.syncFormActionButtons()
    const formScroll = this.querySelector<HTMLElement>('[data-ref="form-scroll"]')
    if (formScroll) {
      refreshScrollIndicator(formScroll)
    }
  }

  private setTypeSelectValue(type: VaultSecretType): void {
    const typeInput = this.querySelector<HTMLInputElement>('[data-ref="field-type"]')
    if (!typeInput) return
    typeInput.value = type

    const selectEl = typeInput.closest('mm-select')
    if (selectEl) {
      const option = selectEl.querySelector<HTMLElement>(`[data-value="${type}"]`)
      const valueEl = selectEl.querySelector<HTMLElement>('[data-ref="select-value"]')
      const leadingEl = selectEl.querySelector<HTMLElement>('[data-ref="select-leading"]')
      if (option && valueEl) {
        valueEl.textContent = type === 'secret' ? t('vault.typeSecret') : t('vault.typeLogin')
        selectEl.querySelectorAll<HTMLElement>('[data-value]').forEach((opt) => {
          opt.setAttribute('aria-selected', String(opt === option))
        })
      }
      if (leadingEl) {
        leadingEl.setAttribute('data-icon', type === 'secret' ? 'vault' : 'userAvatar')
        hydrateIconSlot(leadingEl)
      }
    }

    this.querySelector<HTMLElement>('[data-ref="username-row"]')?.classList.toggle('hidden', type === 'secret')
  }

  private enterCreateMode(): void {
    this.isCreateMode = true
    this.selectedKey = null

    const keyInput = this.querySelector<HTMLInputElement>('[data-ref="field-key"]')
    const userInput = this.querySelector<HTMLInputElement>('[data-ref="field-username"]')
    const noteInput = this.querySelector<HTMLInputElement>('[data-ref="field-note"]')
    const hostsInput = this.querySelector<HTMLInputElement>('[data-ref="field-hosts"]')
    const hostsEntry = this.querySelector<HTMLInputElement>('[data-tag-input="field-hosts"] [data-ref="tag-entry"]')
    const syncInput = this.querySelector<HTMLInputElement>('[data-ref="field-sync-enabled"]')
    const confirmInput = this.querySelector<HTMLInputElement>('[data-ref="field-require-confirm"]')

    if (keyInput) keyInput.value = ''
    if (userInput) userInput.value = ''
    this.writeDetailSecretValue('')
    if (noteInput) noteInput.value = ''
    if (hostsInput) hostsInput.value = ''
    if (hostsEntry) hostsEntry.value = ''
    syncTagInputFromHidden(this, 'field-hosts')
    if (syncInput) syncInput.checked = true
    if (confirmInput) confirmInput.checked = false

    this.setTypeSelectValue('login')
    this.setFormError('')
    this.formSnapshot = this.readFormSnapshot()
    this.renderAll()
    keyInput?.focus()
  }

  private async selectExistingKey(key: string): Promise<void> {
    this.isCreateMode = false
    this.selectedKey = key
    await this.populateFormFromBackend(key)
    this.renderAll()
  }

  private async populateFormFromBackend(key: string): Promise<void> {
    const res = await sendShellMessage({ type: 'VAULT_READ_ADMIN_ITEM', details: { key } })
    if (!res.ok) {
      showMmNotification(res.error, 'error')
      return
    }
    if (!('vaultItem' in res) || !res.vaultItem) {
      return
    }
    const { summary, payload } = res.vaultItem
    const keyInput = this.querySelector<HTMLInputElement>('[data-ref="field-key"]')
    const userInput = this.querySelector<HTMLInputElement>('[data-ref="field-username"]')
    const noteInput = this.querySelector<HTMLInputElement>('[data-ref="field-note"]')
    const hostsInput = this.querySelector<HTMLInputElement>('[data-ref="field-hosts"]')
    const hostsEntry = this.querySelector<HTMLInputElement>('[data-tag-input="field-hosts"] [data-ref="tag-entry"]')
    const syncInput = this.querySelector<HTMLInputElement>('[data-ref="field-sync-enabled"]')
    const confirmInput = this.querySelector<HTMLInputElement>('[data-ref="field-require-confirm"]')

    if (keyInput) keyInput.value = summary.key
    if (userInput) userInput.value = payload.username ?? ''
    this.writeDetailSecretValue(payload.value)
    if (noteInput) noteInput.value = payload.note ?? ''
    if (hostsInput) hostsInput.value = summary.allowedHosts.join(', ')
    if (hostsEntry) hostsEntry.value = ''
    syncTagInputFromHidden(this, 'field-hosts')
    if (syncInput) syncInput.checked = summary.syncEnabled
    if (confirmInput) confirmInput.checked = Boolean(summary.requireConfirmEachUse)

    this.setTypeSelectValue(summary.type)
    this.setFormError('')
    this.formSnapshot = this.readFormSnapshot()
  }

  private async submitDetailForm(): Promise<void> {
    if (this.saving) return
    const key = (this.isCreateMode ? this.querySelector<HTMLInputElement>('[data-ref="field-key"]')?.value : this.selectedKey)?.trim() ?? ''
    const type = (this.querySelector<HTMLInputElement>('[data-ref="field-type"]')?.value === 'secret' ? 'secret' : 'login') as VaultSecretType
    const username = this.querySelector<HTMLInputElement>('[data-ref="field-username"]')?.value.trim() ?? ''
    const value = this.readDetailSecretValue()
    const note = this.querySelector<HTMLInputElement>('[data-ref="field-note"]')?.value.trim() ?? ''
    commitTagEntry(this, 'field-hosts')
    const hostsText = this.querySelector<HTMLInputElement>('[data-ref="field-hosts"]')?.value ?? ''
    const syncEnabled = Boolean(this.querySelector<HTMLInputElement>('[data-ref="field-sync-enabled"]')?.checked)
    const requireConfirmEachUse = Boolean(this.querySelector<HTMLInputElement>('[data-ref="field-require-confirm"]')?.checked)

    if (!isValidVaultSecretKey(key)) {
      this.setFormError(t('vault.fieldKeyInvalidError'))
      return
    }
    if (!value) {
      this.setFormError(t('vault.fieldValueRequiredError'))
      return
    }

    const rawHosts = parseTagValues(hostsText)
    let canonicalHosts: string[]
    try {
      canonicalHosts = normalizeAndValidateVaultAllowedHosts(rawHosts)
    } catch (err) {
      this.setFormError(err instanceof Error ? err.message : t('vault.fieldHostsRequiredError'))
      return
    }

    this.saving = true
    this.setFormError('')
    const saveBtn = this.querySelector<HTMLButtonElement>('[data-action="save-item"]')
    if (saveBtn) saveBtn.disabled = true

    try {
      const payload: VaultSecretPayload = {
        value,
        ...(type === 'login' && username ? { username } : {}),
        ...(note ? { note } : {}),
      }
      const res = await sendShellMessage({
        type: 'VAULT_UPSERT_ITEM',
        details: {
          key,
          type,
          allowedHosts: canonicalHosts,
          syncEnabled,
          requireConfirmEachUse,
          payload,
        },
      })

      if (!res.ok) {
        this.setFormError(res.error)
        return
      }

      this.isCreateMode = false
      this.selectedKey = key
      if ('vaultStatus' in res && res.vaultStatus) {
        this.status = res.vaultStatus
      } else {
        await this.loadStatus()
      }
      await this.populateFormFromBackend(key)
      this.renderAll()
      emitVaultStatusChanged()
      showMmNotification(t('vault.savedToast', { key }), 'success')
    } finally {
      this.saving = false
      if (saveBtn) saveBtn.disabled = false
    }
  }

  private async confirmAndDeleteItem(key: string): Promise<void> {
    const confirmed = await showCustomConfirm({
      title: t('vault.deleteConfirmTitle', { key }),
      message: t('vault.deleteConfirmMsg', { key }),
      confirmLabel: t('common.delete'),
      cancelLabel: t('common.cancel'),
      danger: true,
    })
    if (!confirmed) return

    const res = await sendShellMessage({ type: 'VAULT_DELETE_ITEM', details: { key } })
    if (!res.ok) {
      showMmNotification(res.error, 'error')
      return
    }

    this.isCreateMode = false
    this.selectedKey = null
    this.formSnapshot = ''
    if ('vaultStatus' in res && res.vaultStatus) {
      await this.applyStatus(res.vaultStatus)
    } else {
      await this.loadStatus()
    }
    emitVaultStatusChanged()
    showMmNotification(t('vault.deletedToast', { key }), 'info')
  }

  private async handleSyncNow(): Promise<void> {
    if (this.syncing) return
    this.syncing = true
    const icon = this.querySelector<HTMLElement>('[data-ref="sync-icon"]')
    if (icon) setIconSlotLoading(icon, true)
    try {
      const res = await sendShellMessage({ type: 'VAULT_SYNC' })
      if (!res.ok) {
        showMmNotification(res.error, 'error')
        return
      }
      if ('vaultStatus' in res && res.vaultStatus) {
        await this.applyStatus(res.vaultStatus)
        emitVaultStatusChanged()
        showMmNotification(t('vault.syncSuccessToast'), 'success')
      }
    } finally {
      this.syncing = false
      if (icon) setIconSlotLoading(icon, false)
    }
  }

  private syncFormActionButtons(): void {
    this.querySelector<HTMLElement>('[data-ref="copy-snippet-wrap"]')?.classList.toggle('hidden', this.isCreateMode)
    this.querySelector<HTMLElement>('[data-ref="delete-item-wrap"]')?.classList.toggle('hidden', this.isCreateMode)
    this.querySelector<HTMLElement>('[data-ref="cancel-create-wrap"]')?.classList.toggle('hidden', !this.isCreateMode)
    const keyInput = this.querySelector<HTMLInputElement>('[data-ref="field-key"]')
    if (keyInput) {
      keyInput.readOnly = !this.isCreateMode
    }
  }

  private setFormError(msg: string): void {
    const errEl = this.querySelector<HTMLElement>('[data-ref="form-error"]')
    if (!errEl) return
    errEl.textContent = msg
    errEl.classList.toggle('hidden', !msg)
  }

  private async handleLockNow(): Promise<void> {
    const res = await sendShellMessage({ type: 'VAULT_LOCK' })
    if (!res.ok) {
      showMmNotification(res.error, 'error')
      return
    }
    this.isCreateMode = false
    this.formSnapshot = ''
    if ('vaultStatus' in res && res.vaultStatus) {
      await this.applyStatus(res.vaultStatus)
      emitVaultStatusChanged()
      showMmNotification(t('vault.lockedToast'), 'info')
    }
  }
}

/**
 * Register `<mm-vault-app>` custom element once.
 * @returns Void
 */
export function defineMmVaultApp(): void {
  if (!customElements.get('mm-vault-app')) {
    customElements.define('mm-vault-app', MmVaultApp)
  }
}
