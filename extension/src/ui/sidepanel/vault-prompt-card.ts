/**
 * Exclusive Full-Screen Side Panel Vault Security Page (`extension/src/ui/sidepanel/vault-prompt-card.ts`).
 *
 * Completely separated from the Agent chat view inside `chrome-extension://<id>/sidepanel.html`:
 * - When one or more `PendingVaultSidepanelPrompt` requests are active, `.mm-sidepanel-page.is-vault-active`
 *   smoothly cross-fades out `<mm-sidepanel-app>` (header, chat stage, composer) and reveals this
 *   exclusive full-height Vault screen so the user must either Cancel or Confirm to return to Agent.
 * - Supports FIFO queueing when multiple scripts/Agent calls request credentials sequentially.
 * - Uses the unified `mm-*` form components (`<mm-input>`, `<mm-secret-input>`, `<mm-checkbox>`, `<mm-button>`).
 */

import { sendShellMessage } from '@ext/shared/messages'
import type { MmSecretInput } from '@ext/ui/mm-form-components/mm-secret-input'
import { hydrateMmIcons, mmIcon, mmPopupIcons } from '@ext/ui/mm-icons'
import { showMmNotification } from '@ext/ui/mm-notification'
import { isVaultWebAuthnSupported, unlockVaultWithWebAuthn } from '@ext/ui/vault/vault-webauthn-client'
import { subscribeLocale, t } from '@shared/i18n'
import type { VaultSecretType } from '@shared/vault/vault-crypto'
import { type PendingVaultSidepanelPrompt, VAULT_PENDING_PROMPT_SESSION_KEY } from '@shared/vault/vault-types'

import { VAULT_DEBUG_PROMPT_EVENT } from './mm-sidepanel-debug-panel'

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
 * Controller managing the exclusive full-screen Vault security view and FIFO prompt queue inside `sidepanel.html`.
 */
export class VaultSidepanelPromptController {
  private pageRoot: HTMLElement | null
  private hostContainer: HTMLElement
  private queue: PendingVaultSidepanelPrompt[] = []
  private prompt: PendingVaultSidepanelPrompt | null = null
  private unlockTab: 'totp' | 'passphrase' = 'totp'
  private draftUsername = ''
  private draftValue = ''
  private draftPassphrase = ''
  private draftTotpCode = ''
  private draftSyncEnabled = true
  private submitting = false
  private errorText = ''
  private unsubLocale: (() => void) | undefined
  private storageListener: ((changes: Record<string, chrome.storage.StorageChange>, area: string) => void) | undefined
  private debugPromptListener: ((event: Event) => void) | undefined

  /**
   * Create a Side Panel Vault exclusive page controller attached to `hostContainer` (`[data-ref="vault-exclusive-page"]`).
   * @param hostContainer Exclusive Vault overlay container inside `.mm-sidepanel-page`
   */
  constructor(hostContainer: HTMLElement) {
    this.hostContainer = hostContainer
    this.pageRoot = hostContainer.closest<HTMLElement>('.mm-sidepanel-page')
    this.unsubLocale = subscribeLocale(() => {
      if (this.prompt) {
        this.render()
      }
    })
    if (typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
      this.storageListener = (changes, area) => {
        if (area === 'session' && changes[VAULT_PENDING_PROMPT_SESSION_KEY]) {
          const next = (changes[VAULT_PENDING_PROMPT_SESSION_KEY].newValue as PendingVaultSidepanelPrompt | undefined) ?? null
          this.syncSessionPrompt(next)
        }
      }
      chrome.storage.onChanged.addListener(this.storageListener)
    }
    this.debugPromptListener = (event: Event) => {
      const detail = (event as CustomEvent<PendingVaultSidepanelPrompt | PendingVaultSidepanelPrompt[] | null>).detail ?? null
      this.applyDebugPayload(detail)
    }
    window.addEventListener(VAULT_DEBUG_PROMPT_EVENT, this.debugPromptListener)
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
      this.syncSessionPrompt(res.vaultPendingPrompt ?? null)
    }
  }

  /**
   * Tear down listeners and restore the Agent view.
   * @returns Void
   */
  destroy(): void {
    this.unsubLocale?.()
    this.unsubLocale = undefined
    if (this.storageListener && typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
      chrome.storage.onChanged.removeListener(this.storageListener)
      this.storageListener = undefined
    }
    if (this.debugPromptListener) {
      window.removeEventListener(VAULT_DEBUG_PROMPT_EVENT, this.debugPromptListener)
      this.debugPromptListener = undefined
    }
    this.queue = []
    this.prompt = null
    this.syncPageVisibility(false)
    this.hostContainer.innerHTML = ''
  }

  private syncSessionPrompt(next: PendingVaultSidepanelPrompt | null): void {
    const debugItems = this.queue.filter((p) => p.requestId.startsWith('debug-'))
    if (!next) {
      this.queue = debugItems
      this.activateHeadPrompt()
      return
    }
    const existingNonDebug = this.queue.filter((p) => !p.requestId.startsWith('debug-'))
    const idx = existingNonDebug.findIndex((p) => p.requestId === next.requestId)
    if (idx >= 0) {
      existingNonDebug[idx] = next
    } else {
      existingNonDebug.push(next)
    }
    this.queue = [...existingNonDebug, ...debugItems]
    this.activateHeadPrompt()
  }

  private applyDebugPayload(payload: PendingVaultSidepanelPrompt | PendingVaultSidepanelPrompt[] | null): void {
    const realItems = this.queue.filter((p) => !p.requestId.startsWith('debug-'))
    if (!payload) {
      this.queue = realItems
      this.activateHeadPrompt()
      return
    }
    const items = Array.isArray(payload) ? payload : [payload]
    this.queue = [...realItems, ...items]
    this.activateHeadPrompt()
  }

  private popActivePrompt(): void {
    if (!this.prompt) return
    const removedId = this.prompt.requestId
    this.queue = this.queue.filter((p) => p.requestId !== removedId)
    this.activateHeadPrompt()
    if (this.queue.every((p) => !p.requestId.startsWith('debug-'))) {
      window.dispatchEvent(new CustomEvent(VAULT_DEBUG_PROMPT_EVENT, { detail: null }))
    }
  }

  private activateHeadPrompt(): void {
    const next = this.queue[0] ?? null
    if (!next) {
      this.prompt = null
      this.errorText = ''
      this.submitting = false
      this.syncPageVisibility(false)
      return
    }

    const isSameRendered =
      this.prompt &&
      JSON.stringify(this.prompt) === JSON.stringify(next) &&
      this.hostContainer.dataset.queueCount === String(this.queue.length) &&
      Boolean(this.hostContainer.querySelector('[data-ref="vault-sp-form"]'))
    if (isSameRendered) {
      this.syncPageVisibility(true)
      return
    }

    const isNewRequest = this.prompt?.requestId !== next.requestId
    this.prompt = next
    if (isNewRequest) {
      this.unlockTab = next.hasTotpQuickUnlock ? 'totp' : 'passphrase'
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
    this.syncPageVisibility(true)
  }

  private syncPageVisibility(active: boolean): void {
    this.pageRoot?.classList.toggle('is-vault-active', active)
    this.hostContainer.setAttribute('aria-hidden', active ? 'false' : 'true')
  }

  private render(): void {
    const prompt = this.prompt
    if (!prompt) {
      this.syncPageVisibility(false)
      return
    }

    this.hostContainer.dataset.queueCount = String(this.queue.length)

    const isCapture = prompt.kind === 'capture'
    const captureType: VaultSecretType = prompt.secretType ?? 'login'
    const captureTypeLabel = captureType === 'login' ? t('vault.typeLogin') : t('vault.typeSecret')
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
    const queueTotal = this.queue.length
    const submitLabel = isCapture ? t('vault.sidepanelSaveAndContinue') : t('vault.unlockAction')

    this.hostContainer.innerHTML = `
      <div class="flex h-11 shrink-0 items-center justify-between gap-2 border-0 border-b border-solid border-mm-border-light bg-mm-surface px-3 select-none">
        <div class="flex min-w-0 items-center gap-2">
          <span class="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-mm-accent/10 text-mm-accent">
            ${mmIcon(isCapture ? mmPopupIcons.vault : mmPopupIcons.lock, 'h-3.5 w-3.5')}
          </span>
          <span class="truncate text-xs font-semibold text-mm-ink">${escapeHtml(titleText)}</span>
        </div>
        <div class="flex shrink-0 items-center gap-1.5">
          ${queueTotal > 1 ? `<span class="rounded-full bg-mm-accent/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-mm-accent">1 / ${String(queueTotal)}</span>` : ''}
          <code class="rounded border border-solid border-mm-border-light bg-mm-canvas px-1.5 py-0.5 font-mono text-[10px] text-mm-secondary">${escapeHtml(prompt.host)}</code>
        </div>
      </div>

      <form data-ref="vault-sp-form" class="flex min-h-0 flex-1 flex-col">
        <div class="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3.5">
          <div class="rounded-xl border border-solid border-mm-border-light bg-mm-surface p-3.5 shadow-mm-sm">
            <p class="m-0 text-xs leading-relaxed text-mm-ink">${escapeHtml(descText)}</p>
            ${prompt.description ? `<p class="mt-1.5 mb-0 text-[11px] leading-relaxed text-mm-text-muted">${escapeHtml(prompt.description)}</p>` : ''}
            ${
              isCapture
                ? `<div class="mt-2.5 flex items-center gap-1.5">
                    <span class="text-[11px] text-mm-text-muted">${escapeHtml(t('vault.fieldType'))}</span>
                    <span class="rounded border border-solid border-mm-border-light bg-mm-canvas px-1.5 py-0.5 text-[10px] font-medium text-mm-ink">${escapeHtml(captureTypeLabel)}</span>
                  </div>`
                : ''
            }
          </div>

          ${
            prompt.needsUnlock
              ? `<div class="flex flex-col gap-3 rounded-xl border border-solid border-mm-border-light bg-mm-surface p-3.5 shadow-mm-sm">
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
                      ? `<div class="grid grid-cols-2 gap-1 rounded-lg border border-solid border-mm-border-light bg-mm-surface p-0.5">
                          <button
                            type="button"
                            data-sp-unlock-tab="totp"
                            class="cursor-pointer rounded-md border-0 px-2 py-1.5 font-sans text-xs font-medium transition-colors ${
                              activeTab === 'totp' ? 'bg-mm-canvas text-mm-ink shadow-mm-sm' : 'bg-transparent text-mm-text-muted hover:text-mm-ink'
                            }"
                          >${escapeHtml(t('vault.totpUnlockTab'))}</button>
                          <button
                            type="button"
                            data-sp-unlock-tab="passphrase"
                            class="cursor-pointer rounded-md border-0 px-2 py-1.5 font-sans text-xs font-medium transition-colors ${
                              activeTab === 'passphrase' ? 'bg-mm-canvas text-mm-ink shadow-mm-sm' : 'bg-transparent text-mm-text-muted hover:text-mm-ink'
                            }"
                          >${escapeHtml(t('vault.passphraseUnlockTab'))}</button>
                        </div>`
                      : ''
                  }
                  ${
                    activeTab === 'totp'
                      ? `<div class="flex flex-col gap-1.5">
                          <label for="vaultSidepanelTotpInput" class="text-xs font-medium text-mm-ink">${escapeHtml(t('vault.totpRowTitle'))}</label>
                          <mm-input class="w-full">
                            <input
                              id="vaultSidepanelTotpInput"
                              type="text"
                              class="mm-input-script-key"
                              data-field="totpCode"
                              inputmode="numeric"
                              value="${escapeHtml(this.draftTotpCode)}"
                              placeholder="${escapeHtml(t('vault.totpCodePlaceholder'))}"
                              autocomplete="one-time-code"
                              spellcheck="false"
                            />
                          </mm-input>
                        </div>`
                      : `<div class="flex flex-col gap-1.5">
                          <label for="vaultSidepanelPassphraseInput" class="text-xs font-medium text-mm-ink">${escapeHtml(t('vault.passphraseLabel'))}</label>
                          <mm-secret-input
                            class="w-full"
                            input-id="vaultSidepanelPassphraseInput"
                            data-field="passphrase"
                            aria-label="${escapeHtml(t('vault.passphraseLabel'))}"
                            placeholder="${escapeHtml(t('vault.passphrasePlaceholder'))}"
                          ></mm-secret-input>
                        </div>`
                  }
                </div>`
              : ''
          }

          ${
            isCapture
              ? `<div class="flex flex-col gap-3 rounded-xl border border-solid border-mm-border-light bg-mm-surface p-3.5 shadow-mm-sm">
                  ${
                    captureType === 'login'
                      ? `<div class="flex flex-col gap-1.5">
                          <label for="vaultSidepanelUsernameInput" class="text-xs font-medium text-mm-ink">${escapeHtml(t('vault.fieldUsername'))}</label>
                          <mm-input class="w-full">
                            <input
                              id="vaultSidepanelUsernameInput"
                              type="text"
                              data-field="username"
                              value="${escapeHtml(this.draftUsername)}"
                              placeholder="${escapeHtml(t('vault.fieldUsernamePlaceholder'))}"
                              autocomplete="off"
                            />
                          </mm-input>
                        </div>`
                      : ''
                  }

                  <div class="flex flex-col gap-1.5">
                    <label for="vaultSidepanelSecretValueInput" class="text-xs font-medium text-mm-ink">${escapeHtml(t('vault.fieldValue'))}</label>
                    <mm-secret-input
                      class="w-full"
                      input-id="vaultSidepanelSecretValueInput"
                      data-field="value"
                      aria-label="${escapeHtml(t('vault.fieldValue'))}"
                      placeholder="${escapeHtml(t('vault.fieldValuePlaceholder'))}"
                    ></mm-secret-input>
                  </div>

                  <div class="pt-0.5">
                    <mm-checkbox>
                      <label class="mm-checkbox">
                        <input type="checkbox" data-field="syncEnabled" ${this.draftSyncEnabled ? 'checked' : ''} />
                        <span>${escapeHtml(t('vault.fieldSyncEnabled'))}</span>
                      </label>
                    </mm-checkbox>
                  </div>
                </div>`
              : ''
          }

          ${
            this.errorText
              ? `<div class="rounded-lg border border-solid border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-500" role="alert">${escapeHtml(this.errorText)}</div>`
              : ''
          }
        </div>

        <div class="flex shrink-0 items-center justify-between gap-2 border-0 border-t border-solid border-mm-border-light bg-mm-surface px-4 py-3">
          <mm-button variant="secondary">
            <button type="button" data-action="cancel-prompt" ${this.submitting ? 'disabled' : ''}>
              <span>${escapeHtml(t('common.cancel'))}</span>
            </button>
          </mm-button>
          <mm-button variant="primary">
            <button type="submit" ${this.submitting ? 'disabled' : ''}>
              <span data-icon="${isCapture ? 'check' : 'unlock'}" class="mm-icon-slot" aria-hidden="true"></span>
              <span>${escapeHtml(submitLabel)}</span>
            </button>
          </mm-button>
        </div>
      </form>
    `

    hydrateMmIcons(this.hostContainer)

    // Restore in-progress secret input drafts across re-renders without exposing plaintext in DOM attributes.
    restoreSecretHostValue(this.hostContainer, '[data-field="passphrase"]', this.draftPassphrase)
    restoreSecretHostValue(this.hostContainer, '[data-field="value"]', this.draftValue)

    const syncFromDom = (): void => {
      if (this.hostContainer.querySelector('[data-field="passphrase"]')) {
        this.draftPassphrase = readSecretHostValue(this.hostContainer, '[data-field="passphrase"]')
      }
      if (this.hostContainer.querySelector('[data-field="value"]')) {
        this.draftValue = readSecretHostValue(this.hostContainer, '[data-field="value"]')
      }
      const totpEl = this.hostContainer.querySelector<HTMLInputElement>('[data-field="totpCode"]')
      const userEl = this.hostContainer.querySelector<HTMLInputElement>('[data-field="username"]')
      const syncEl = this.hostContainer.querySelector<HTMLInputElement>('[data-field="syncEnabled"]')
      if (totpEl) this.draftTotpCode = totpEl.value
      if (userEl) this.draftUsername = userEl.value
      if (syncEl) this.draftSyncEnabled = syncEl.checked
    }

    this.hostContainer.querySelectorAll<HTMLButtonElement>('[data-sp-unlock-tab]').forEach((btn) => {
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

    this.hostContainer.querySelector('[data-action="sp-webauthn-unlock"]')?.addEventListener('click', () => {
      syncFromDom()
      if (this.submitting) return
      if (this.prompt?.requestId.startsWith('debug-')) {
        showMmNotification('[DEBUG] WebAuthn unlock simulated.', 'info')
        this.popActivePrompt()
        return
      }
      this.submitting = true
      this.errorText = ''
      this.render()
      void unlockVaultWithWebAuthn()
        .then(() => {
          this.submitting = false
          if (this.prompt?.kind === 'unlock') {
            this.popActivePrompt()
          } else {
            void this.refresh()
          }
        })
        .catch((err: unknown) => {
          this.submitting = false
          this.errorText = err instanceof Error ? err.message : String(err)
          this.render()
        })
    })

    this.hostContainer.querySelector('[data-action="cancel-prompt"]')?.addEventListener('click', () => {
      const reqId = this.prompt?.requestId
      this.popActivePrompt()
      if (reqId?.startsWith('debug-')) {
        return
      }
      void sendShellMessage({
        type: 'VAULT_UNLOCK_CANCEL',
        details: reqId ? { requestId: reqId } : undefined,
      })
    })

    this.hostContainer.querySelector<HTMLFormElement>('[data-ref="vault-sp-form"]')?.addEventListener('submit', (e) => {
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

    if (prompt.requestId.startsWith('debug-')) {
      showMmNotification(`[DEBUG] Vault ${prompt.kind} preview submitted (${prompt.secretKey}).`, 'info')
      this.popActivePrompt()
      return
    }

    this.submitting = true
    this.errorText = ''
    this.render()

    const captureType: VaultSecretType = prompt.secretType ?? 'login'
    const res = await sendShellMessage({
      type: 'VAULT_RESOLVE_PROMPT',
      details: {
        requestId: prompt.requestId,
        ...(prompt.needsUnlock ? (activeTab === 'totp' ? { totpCode: this.draftTotpCode.trim() } : { passphrase: this.draftPassphrase }) : {}),
        ...(prompt.kind === 'capture'
          ? {
              type: captureType,
              username: captureType === 'login' ? this.draftUsername.trim() : undefined,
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
    this.popActivePrompt()
  }
}
