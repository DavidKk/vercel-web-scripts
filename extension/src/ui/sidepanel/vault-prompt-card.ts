/**
 * Native Side Panel Vault Security Card (`extension/src/ui/sidepanel/vault-prompt-card.ts`).
 *
 * Uses the unified `mm-*` extension form component system (`<mm-input>`, `<mm-secret-input>`,
 * `mm-input-combobox` merged input+action boxes, `<mm-checkbox>`, `<mm-button>`) inside
 * `chrome-extension://<id>/sidepanel.html` so host webpages never render password inputs.
 */

import { sendShellMessage } from '@ext/shared/messages'
import type { MmSecretInput } from '@ext/ui/mm-form-components/mm-secret-input'
import { hydrateMmIcons, mmIcon, mmPopupIcons } from '@ext/ui/mm-icons'
import { showMmNotification } from '@ext/ui/mm-notification'
import { isVaultWebAuthnSupported, unlockVaultWithWebAuthn } from '@ext/ui/vault/vault-webauthn-client'
import { subscribeLocale, t } from '@shared/i18n'
import type { VaultSecretType } from '@shared/vault/vault-crypto'
import { type PendingVaultSidepanelPrompt, VAULT_PENDING_PROMPT_SESSION_KEY } from '@shared/vault/vault-types'

function escapeHtml(raw: string): string {
  return raw.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
}

function readSecretHostValue(root: ParentNode, selector: string): string {
  const host = root.querySelector<HTMLElement>(selector)
  if (!host) return ''
  if ('getRawValue' in host && typeof (host as MmSecretInput).getRawValue === 'function') {
    return (host as MmSecretInput).getRawValue()
  }
  if (host instanceof HTMLInputElement) return host.value
  return host.querySelector<HTMLInputElement>('input')?.value ?? ''
}

function restoreSecretHostValue(root: ParentNode, selector: string, val: string): void {
  if (!val) return
  const host = root.querySelector<HTMLElement>(selector)
  if (!host) return
  if ('setEditableValue' in host && typeof (host as MmSecretInput).setEditableValue === 'function') {
    ;(host as MmSecretInput).setEditableValue(val)
  }
}

/**
 * Controller mounting and syncing the pending Vault prompt card at the top of the Side Panel.
 */
export class VaultSidepanelPromptController {
  private hostContainer: HTMLElement
  private cardEl: HTMLElement | null = null
  private prompt: PendingVaultSidepanelPrompt | null = null
  private unlockTab: 'totp' | 'passphrase' = 'totp'
  private draftType: VaultSecretType = 'login'
  private draftUsername = ''
  private draftValue = ''
  private draftPassphrase = ''
  private draftTotpCode = ''
  private draftSyncEnabled = true
  private submitting = false
  private errorText = ''
  private unsubLocale: (() => void) | undefined
  private storageListener: ((changes: Record<string, chrome.storage.StorageChange>, area: string) => void) | undefined

  /**
   * Create a Side Panel Vault prompt controller attached to `hostContainer` (`[data-ref="chat-main"]`).
   * @param hostContainer Parent flex column inside `sidepanel.html`
   */
  constructor(hostContainer: HTMLElement) {
    this.hostContainer = hostContainer
    this.unsubLocale = subscribeLocale(() => {
      if (this.prompt) {
        this.render()
      }
    })
    if (typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
      this.storageListener = (changes, area) => {
        if (area === 'session' && changes[VAULT_PENDING_PROMPT_SESSION_KEY]) {
          const next = (changes[VAULT_PENDING_PROMPT_SESSION_KEY].newValue as PendingVaultSidepanelPrompt | undefined) ?? null
          this.applyPrompt(next)
        }
      }
      chrome.storage.onChanged.addListener(this.storageListener)
    }
  }

  /**
   * Synchronize active pending Vault prompt from Background session state.
   * @param activeTabId Optional active tab ID
   * @returns Promise resolving once prompt state is synced
   */
  async refresh(activeTabId?: number | null): Promise<void> {
    const res = await sendShellMessage({
      type: 'VAULT_GET_PENDING_PROMPT',
      details: activeTabId != null ? { tabId: activeTabId } : undefined,
    }).catch(() => null)
    if (res && res.ok && 'vaultPendingPrompt' in res) {
      this.applyPrompt(res.vaultPendingPrompt ?? null)
    }
  }

  /**
   * Tear down listeners and remove any mounted card element.
   * @returns Void
   */
  destroy(): void {
    this.unsubLocale?.()
    this.unsubLocale = undefined
    if (this.storageListener && typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
      chrome.storage.onChanged.removeListener(this.storageListener)
      this.storageListener = undefined
    }
    this.cardEl?.remove()
    this.cardEl = null
    this.prompt = null
  }

  private applyPrompt(next: PendingVaultSidepanelPrompt | null): void {
    if (!next) {
      this.prompt = null
      this.errorText = ''
      this.submitting = false
      this.cardEl?.remove()
      this.cardEl = null
      return
    }
    if (this.cardEl && this.prompt && JSON.stringify(this.prompt) === JSON.stringify(next)) {
      return
    }
    const isNewRequest = this.prompt?.requestId !== next.requestId
    this.prompt = next
    if (isNewRequest) {
      this.unlockTab = next.hasTotpQuickUnlock ? 'totp' : 'passphrase'
      this.draftType = next.secretType ?? 'login'
      this.draftUsername = ''
      this.draftValue = ''
      this.draftPassphrase = ''
      this.draftTotpCode = ''
      this.draftSyncEnabled = next.defaultSyncEnabled ?? true
      this.submitting = false
      this.errorText = ''
    } else if (!next.hasTotpQuickUnlock) {
      this.unlockTab = 'passphrase'
    }
    this.render()
  }

  private render(): void {
    const prompt = this.prompt
    if (!prompt) {
      this.cardEl?.remove()
      this.cardEl = null
      return
    }

    if (!this.cardEl) {
      this.cardEl = document.createElement('div')
      this.cardEl.setAttribute('data-ref', 'vault-sidepanel-card')
      this.hostContainer.prepend(this.cardEl)
    }

    const isCapture = prompt.kind === 'capture'
    const canPasskey = Boolean(prompt.needsUnlock && prompt.hasPasskeyUnlock && isVaultWebAuthnSupported())
    const canTotp = Boolean(prompt.needsUnlock && prompt.hasTotpQuickUnlock)
    const activeTab = canTotp && this.unlockTab === 'totp' ? 'totp' : 'passphrase'
    const titleText = isCapture ? t('vault.sidepanelCaptureTitle') : t('vault.unlockModalTitle')
    const descText = isCapture
      ? t('vault.sidepanelCaptureDesc', {
          script: prompt.scriptFile,
          key: prompt.label && prompt.label !== prompt.secretKey ? `${prompt.label} (${prompt.secretKey})` : prompt.secretKey,
          host: prompt.host,
        })
      : t('vault.unlockModalDesc', {
          script: prompt.scriptFile,
          key: prompt.secretKey,
        })

    const inlineUnlockTrailingHtml = !isCapture
      ? `<div class="mm-input-trailing-group">
          <span class="mm-input-inline-divider" aria-hidden="true"></span>
          <button type="submit" class="mm-input-inline-btn mm-input-inline-btn--accent" ${this.submitting ? 'disabled' : ''}>
            <span data-icon="unlock" class="mm-icon-slot" aria-hidden="true"></span>
            <span>${escapeHtml(t('vault.unlockAction'))}</span>
          </button>
          <button
            type="button"
            class="mm-input-inline-chevron"
            data-action="cancel-prompt"
            ${this.submitting ? 'disabled' : ''}
            aria-label="${escapeHtml(t('common.cancel'))}"
            data-mm-tooltip="${escapeHtml(t('common.cancel'))}"
            data-mm-tooltip-placement="bottom"
          >
            <span data-icon="close" class="mm-icon-slot" aria-hidden="true"></span>
          </button>
        </div>`
      : ''

    this.cardEl.className = 'mx-2.5 mt-2.5 shrink-0 rounded-xl border border-solid border-mm-accent/40 bg-mm-surface p-3.5 text-mm-ink shadow-mm-sm'
    this.cardEl.innerHTML = `
      <div class="flex items-start justify-between gap-2">
        <div class="flex items-center gap-2">
          <span class="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-mm-accent/10 text-mm-accent">
            ${mmIcon(isCapture ? mmPopupIcons.vault : mmPopupIcons.lock, 'h-3.5 w-3.5')}
          </span>
          <div class="text-xs font-semibold text-mm-ink">${escapeHtml(titleText)}</div>
        </div>
        <code class="rounded border border-solid border-mm-border-light bg-mm-canvas px-1.5 py-0.5 font-mono text-[10px] text-mm-secondary">${escapeHtml(prompt.host)}</code>
      </div>
      <p class="mt-1.5 mb-0 text-[11px] leading-relaxed text-mm-text-muted">${escapeHtml(descText)}</p>
      ${prompt.description ? `<div class="mt-1.5 rounded-md bg-mm-canvas px-2 py-1 text-[11px] text-mm-secondary">${escapeHtml(prompt.description)}</div>` : ''}

      <form data-ref="vault-sp-form" class="mt-2.5 flex flex-col gap-2">
        ${
          prompt.needsUnlock
            ? `
              ${
                canPasskey
                  ? `<mm-button variant="primary" block>
                      <button type="button" data-action="sp-webauthn-unlock" ${this.submitting ? 'disabled' : ''}>
                        <span data-icon="fingerprint" class="mm-icon-slot" aria-hidden="true"></span>
                        <span>${escapeHtml(t('vault.passkeyUnlockBtn'))}</span>
                      </button>
                    </mm-button>`
                  : ''
              }
              ${
                canTotp
                  ? `<div class="grid grid-cols-2 gap-1 rounded-lg border border-solid border-mm-border-light bg-mm-canvas p-0.5">
                      <button
                        type="button"
                        data-sp-unlock-tab="totp"
                        class="cursor-pointer rounded-md border-0 px-2 py-1 font-sans text-[11px] font-medium transition-colors ${
                          activeTab === 'totp' ? 'bg-mm-surface text-mm-ink shadow-mm-sm' : 'bg-transparent text-mm-text-muted hover:text-mm-ink'
                        }"
                      >${escapeHtml(t('vault.totpUnlockTab'))}</button>
                      <button
                        type="button"
                        data-sp-unlock-tab="passphrase"
                        class="cursor-pointer rounded-md border-0 px-2 py-1 font-sans text-[11px] font-medium transition-colors ${
                          activeTab === 'passphrase' ? 'bg-mm-surface text-mm-ink shadow-mm-sm' : 'bg-transparent text-mm-text-muted hover:text-mm-ink'
                        }"
                      >${escapeHtml(t('vault.passphraseUnlockTab'))}</button>
                    </div>`
                  : ''
              }
              ${
                activeTab === 'totp'
                  ? `<mm-input class="${!isCapture ? 'mm-input-combobox ' : ''}w-full">
                      <input
                        type="text"
                        class="mm-input-script-key"
                        data-field="totpCode"
                        inputmode="numeric"
                        value="${escapeHtml(this.draftTotpCode)}"
                        placeholder="${escapeHtml(t('vault.totpCodePlaceholder'))}"
                        autocomplete="one-time-code"
                        spellcheck="false"
                      />
                      ${inlineUnlockTrailingHtml}
                    </mm-input>`
                  : `<div>
                      ${isCapture ? `<label class="mb-1 block text-[11px] font-medium text-mm-ink">${escapeHtml(t('vault.passphraseLabel'))}</label>` : ''}
                      <mm-secret-input
                        class="${!isCapture ? 'mm-input-combobox ' : ''}w-full"
                        input-id="vaultSidepanelPassphraseInput"
                        data-field="passphrase"
                        aria-label="${escapeHtml(t('vault.passphraseLabel'))}"
                        placeholder="${escapeHtml(t('vault.passphrasePlaceholder'))}"
                      >${inlineUnlockTrailingHtml}</mm-secret-input>
                    </div>`
              }
            `
            : ''
        }

        ${
          isCapture
            ? `<div class="grid grid-cols-2 gap-1 rounded-lg border border-solid border-mm-border-light bg-mm-canvas p-0.5">
                <button
                  type="button"
                  data-type-choice="login"
                  class="cursor-pointer rounded-md border-0 px-2 py-1 font-sans text-[11px] font-medium transition-colors ${
                    this.draftType === 'login' ? 'bg-mm-surface text-mm-ink shadow-mm-sm' : 'bg-transparent text-mm-text-muted hover:text-mm-ink'
                  }"
                >${escapeHtml(t('vault.typeLogin'))}</button>
                <button
                  type="button"
                  data-type-choice="secret"
                  class="cursor-pointer rounded-md border-0 px-2 py-1 font-sans text-[11px] font-medium transition-colors ${
                    this.draftType === 'secret' ? 'bg-mm-surface text-mm-ink shadow-mm-sm' : 'bg-transparent text-mm-text-muted hover:text-mm-ink'
                  }"
                >${escapeHtml(t('vault.typeSecret'))}</button>
              </div>
              ${
                this.draftType === 'login'
                  ? `<mm-input class="w-full">
                      <input
                        type="text"
                        data-field="username"
                        value="${escapeHtml(this.draftUsername)}"
                        placeholder="${escapeHtml(t('vault.fieldUsernamePlaceholder'))}"
                        autocomplete="off"
                      />
                    </mm-input>`
                  : ''
              }
              <mm-secret-input
                class="w-full"
                input-id="vaultSidepanelSecretValueInput"
                data-field="value"
                aria-label="${escapeHtml(t('vault.fieldValue'))}"
                placeholder="${escapeHtml(t('vault.fieldValuePlaceholder'))}"
              ></mm-secret-input>
              <mm-checkbox>
                <label class="mm-checkbox">
                  <input type="checkbox" data-field="syncEnabled" ${this.draftSyncEnabled ? 'checked' : ''} />
                  <span>${escapeHtml(t('vault.fieldSyncEnabled'))}</span>
                </label>
              </mm-checkbox>`
            : ''
        }

        ${this.errorText ? `<div class="rounded-md bg-red-500/10 px-2 py-1 text-[11px] text-red-500">${escapeHtml(this.errorText)}</div>` : ''}

        ${
          isCapture
            ? `<div class="mt-0.5 flex items-center justify-end gap-1.5">
                <mm-button variant="secondary">
                  <button type="button" data-action="cancel-prompt" ${this.submitting ? 'disabled' : ''}>${escapeHtml(t('common.cancel'))}</button>
                </mm-button>
                <mm-button variant="primary">
                  <button type="submit" ${this.submitting ? 'disabled' : ''}>${escapeHtml(t('vault.sidepanelSaveAndContinue'))}</button>
                </mm-button>
              </div>`
            : ''
        }
      </form>
    `

    restoreSecretHostValue(this.cardEl, '[data-field="passphrase"]', this.draftPassphrase)
    restoreSecretHostValue(this.cardEl, '[data-field="value"]', this.draftValue)
    hydrateMmIcons(this.cardEl)

    const syncFromDom = (): void => {
      if (!this.cardEl) return
      if (this.cardEl.querySelector('[data-field="passphrase"]')) {
        this.draftPassphrase = readSecretHostValue(this.cardEl, '[data-field="passphrase"]')
      }
      if (this.cardEl.querySelector('[data-field="value"]')) {
        this.draftValue = readSecretHostValue(this.cardEl, '[data-field="value"]')
      }
      const totpEl = this.cardEl.querySelector<HTMLInputElement>('[data-field="totpCode"]')
      const userEl = this.cardEl.querySelector<HTMLInputElement>('[data-field="username"]')
      const syncEl = this.cardEl.querySelector<HTMLInputElement>('[data-field="syncEnabled"]')
      if (totpEl) this.draftTotpCode = totpEl.value
      if (userEl) this.draftUsername = userEl.value
      if (syncEl) this.draftSyncEnabled = syncEl.checked
    }

    this.cardEl.querySelectorAll<HTMLButtonElement>('[data-sp-unlock-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        syncFromDom()
        const nextTab = btn.dataset.spUnlockTab
        if (nextTab === 'totp' || nextTab === 'passphrase') {
          this.unlockTab = nextTab
          this.errorText = ''
          this.render()
        }
      })
    })

    this.cardEl.querySelector('[data-action="sp-webauthn-unlock"]')?.addEventListener('click', () => {
      syncFromDom()
      if (this.submitting) return
      this.submitting = true
      this.errorText = ''
      this.render()
      void unlockVaultWithWebAuthn()
        .then(() => {
          this.submitting = false
          if (this.prompt?.kind === 'unlock') {
            this.applyPrompt(null)
          }
        })
        .catch((err: unknown) => {
          this.submitting = false
          this.errorText = err instanceof Error ? err.message : String(err)
          this.render()
        })
    })

    this.cardEl.querySelectorAll<HTMLButtonElement>('[data-type-choice]').forEach((btn) => {
      btn.addEventListener('click', () => {
        syncFromDom()
        const nextType = btn.dataset.typeChoice
        if (nextType === 'login' || nextType === 'secret') {
          this.draftType = nextType
          this.render()
        }
      })
    })

    this.cardEl.querySelector('[data-action="cancel-prompt"]')?.addEventListener('click', () => {
      const reqId = this.prompt?.requestId
      this.applyPrompt(null)
      void sendShellMessage({
        type: 'VAULT_UNLOCK_CANCEL',
        details: reqId ? { requestId: reqId } : undefined,
      })
    })

    this.cardEl.querySelector<HTMLFormElement>('[data-ref="vault-sp-form"]')?.addEventListener('submit', (e) => {
      e.preventDefault()
      syncFromDom()
      void this.handleSubmit(activeTab)
    })
  }

  private async handleSubmit(activeTab: 'totp' | 'passphrase'): Promise<void> {
    const prompt = this.prompt
    if (!prompt || this.submitting) return

    if (prompt.needsUnlock) {
      if (activeTab === 'totp' && !this.draftTotpCode.trim()) {
        this.errorText = t('vault.totpCodePlaceholder')
        this.render()
        return
      }
      if (activeTab === 'passphrase' && !this.draftPassphrase.trim()) {
        this.errorText = t('vault.passphraseRequired')
        this.render()
        return
      }
    }
    if (prompt.kind === 'capture' && !this.draftValue) {
      this.errorText = t('vault.fieldValueRequiredError')
      this.render()
      return
    }

    this.submitting = true
    this.errorText = ''
    this.render()

    const res = await sendShellMessage({
      type: 'VAULT_RESOLVE_PROMPT',
      details: {
        requestId: prompt.requestId,
        ...(prompt.needsUnlock ? (activeTab === 'totp' ? { totpCode: this.draftTotpCode.trim() } : { passphrase: this.draftPassphrase }) : {}),
        ...(prompt.kind === 'capture'
          ? {
              type: this.draftType,
              username: this.draftType === 'login' ? this.draftUsername.trim() : undefined,
              value: this.draftValue,
              syncEnabled: this.draftSyncEnabled,
            }
          : {}),
      },
    })

    if (!res.ok) {
      this.submitting = false
      this.errorText = res.error || t('vault.unlockFailed')
      if (res.error?.includes('wiped') && this.prompt) {
        this.prompt = { ...this.prompt, hasTotpQuickUnlock: false }
        this.unlockTab = 'passphrase'
      }
      this.render()
      return
    }

    if (prompt.kind === 'capture') {
      showMmNotification(t('vault.savedToast', { key: prompt.secretKey }), 'success')
    }
    this.applyPrompt(null)
  }
}
