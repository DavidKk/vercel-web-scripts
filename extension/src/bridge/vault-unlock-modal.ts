/**
 * Zero-Input Webpage Launcher Banner (`<div id="magky-vault-unlock-host">`) for Secret Vault Side Panel prompts.
 *
 * Security invariant:
 * - NEVER renders any `<input>` or password field inside a webpage DOM / Shadow DOM!
 * - All Master Passphrase and credential inputs live strictly inside the Chrome Native Side Panel
 *   (`chrome-extension://<id>/sidepanel.html`), immune to webpage visual spoofing and keystroke listeners.
 * - When the Side Panel is not yet open (and Chrome requires a user gesture to call `chrome.sidePanel.open`),
 *   this lightweight banner displays ONLY an `[Open Side Panel]` button and a `[Cancel]` button.
 */

import { t } from '@shared/i18n'
import { applyMagkyShadowStyles } from '@shared/styles/injected-styles'
import type { PendingVaultSidepanelPrompt } from '@shared/vault/vault-types'

import { VAULT_UNLOCK_MODAL_HIDE_MESSAGE_TYPE, VAULT_UNLOCK_MODAL_MESSAGE_TYPE } from '../shell/vault-manager'
import { getRuntimeId, isExtensionContextInvalidated } from './extension-context'

const VAULT_MODAL_HOST_ID = 'magky-vault-unlock-host'

let listenerInstalled = false
let activeRequestId: string | null = null

function syncHostTheme(host: HTMLElement): void {
  const docTheme = document.documentElement?.getAttribute('data-theme')
  if (docTheme === 'dark' || docTheme === 'light') {
    host.setAttribute('data-theme', docTheme)
  } else if (document.documentElement?.classList.contains('dark')) {
    host.setAttribute('data-theme', 'dark')
  }
}

function closeUnlockHost(): void {
  document.getElementById(VAULT_MODAL_HOST_ID)?.remove()
  activeRequestId = null
}

/**
 * Render a zero-input top-right launcher banner guiding the user to open the Chrome Native Side Panel
 * to unlock or fill the requested Vault credential safely.
 * @param payload Pending Vault prompt metadata (never contains or collects secret strings)
 * @returns Void
 */
export function showVaultUnlockModal(payload: Partial<PendingVaultSidepanelPrompt>): void {
  closeUnlockHost()
  activeRequestId = payload.requestId ?? null

  const host = document.createElement('div')
  host.id = VAULT_MODAL_HOST_ID
  host.style.position = 'fixed'
  host.style.top = '16px'
  host.style.right = '16px'
  host.style.zIndex = '2147483647'
  host.style.pointerEvents = 'auto'
  syncHostTheme(host)
  document.documentElement.appendChild(host)

  const shadow = host.attachShadow({ mode: 'open' })
  applyMagkyShadowStyles(shadow)

  const card = document.createElement('div')
  card.className = 'w-[340px] rounded-xl border border-solid border-mm-border bg-mm-surface p-3.5 font-sans text-mm-ink shadow-2xl'
  card.setAttribute('role', 'alertdialog')

  const title = document.createElement('div')
  title.className = 'text-xs font-semibold text-mm-ink'
  title.textContent = t('vault.openSidepanelBannerTitle')

  const desc = document.createElement('p')
  desc.className = 'mt-1.5 mb-0 text-xs leading-relaxed text-mm-text-muted'
  const isCapture = payload.kind === 'capture'
  desc.textContent = isCapture
    ? t('vault.openSidepanelCaptureDesc', {
        script: payload.scriptFile || 'userscript',
        key: payload.secretKey || 'secret',
        host: payload.host || window.location.hostname,
      })
    : t('vault.openSidepanelUnlockDesc', {
        script: payload.scriptFile || 'userscript',
        key: payload.secretKey || 'secret',
      })

  const actions = document.createElement('div')
  actions.className = 'mt-3 flex items-center justify-end gap-2'

  const cancelBtn = document.createElement('button')
  cancelBtn.type = 'button'
  cancelBtn.className =
    'cursor-pointer rounded-lg border border-solid border-mm-border bg-mm-surface px-2.5 py-1.5 font-sans text-xs font-medium text-mm-ink transition-colors hover:bg-mm-hover'
  cancelBtn.textContent = t('common.cancel')

  const openBtn = document.createElement('button')
  openBtn.type = 'button'
  openBtn.className =
    'cursor-pointer rounded-lg border border-solid border-mm-accent bg-mm-accent px-3 py-1.5 font-sans text-xs font-medium text-white transition-opacity hover:opacity-90'
  openBtn.textContent = t('vault.openSidepanelAction')

  cancelBtn.addEventListener('click', () => {
    const reqId = activeRequestId
    closeUnlockHost()
    if (getRuntimeId()) {
      void chrome.runtime
        .sendMessage({
          type: 'VAULT_UNLOCK_CANCEL',
          details: reqId ? { requestId: reqId } : undefined,
        })
        .catch((err) => {
          isExtensionContextInvalidated(err)
        })
    }
  })

  openBtn.addEventListener('click', () => {
    closeUnlockHost()
    if (getRuntimeId()) {
      void chrome.runtime.sendMessage({ type: 'OPEN_SIDE_PANEL' }).catch((err) => {
        isExtensionContextInvalidated(err)
      })
    }
  })

  actions.append(cancelBtn, openBtn)
  card.append(title, desc, actions)
  shadow.append(card)
}

/**
 * Install the Isolated Content Script listener for Background Vault Side Panel launcher triggers.
 * Suppresses the banner automatically whenever the Chrome Native Side Panel is already open.
 * @returns Void
 */
export function installVaultUnlockModalListener(): void {
  if (listenerInstalled || !getRuntimeId()) {
    return
  }
  listenerInstalled = true

  chrome.runtime.onMessage.addListener((message: { type?: string; payload?: Partial<PendingVaultSidepanelPrompt> & { open?: boolean } }) => {
    if (message?.type === VAULT_UNLOCK_MODAL_HIDE_MESSAGE_TYPE) {
      closeUnlockHost()
      return false
    }
    if (message?.type === 'MAGICKMONKEY_SIDEPANEL_STATE' && message.payload?.open) {
      closeUnlockHost()
      return false
    }
    if (message?.type === VAULT_UNLOCK_MODAL_MESSAGE_TYPE) {
      const payload = message.payload ?? {}
      void chrome.runtime
        .sendMessage({ type: 'GET_SIDEPANEL_OPEN_STATE' })
        .then((res: { open?: boolean } | undefined) => {
          if (res?.open) {
            return
          }
          showVaultUnlockModal(payload)
        })
        .catch(() => {
          showVaultUnlockModal(payload)
        })
    }
    return false
  })
}
