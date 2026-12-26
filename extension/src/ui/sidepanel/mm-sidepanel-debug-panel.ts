/**
 * `<mm-sidepanel-debug-panel>` — Draggable floating Debug Ball inside `sidepanel.html`.
 *
 * Allows developers to trigger and preview every Vault secret configuration / unlock prompt
 * state (`capture` login/secret, `capture + unlock`, `unlock` with/without 2FA & WebAuthn)
 * directly inside the native Side Panel without modifying real Vault storage or background state.
 */

import { buildAdminPageUrl } from '@ext/ui/admin/mm-admin-hash'
import { mmIcon, mmPopupIcons } from '@ext/ui/mm-icons'
import type { PendingVaultSidepanelPrompt } from '@shared/vault/vault-types'

/** Custom DOM event dispatched inside `sidepanel.html` to preview a Vault prompt card without touching real session storage. */
export const VAULT_DEBUG_PROMPT_EVENT = 'mm-vault-debug-prompt'

const PANEL_RIGHT = 10
const DEFAULT_BOTTOM = 108
const TRIGGER_SIZE = 36

function buildDebugPrompt(preset: string): PendingVaultSidepanelPrompt | PendingVaultSidepanelPrompt[] | null {
  const base = {
    requestId: `debug-vault-${preset}-${Date.now()}`,
    tabId: -1,
    host: 'example.com',
    scriptFile: 'demo-login.ts',
    createdAt: Date.now(),
  }
  switch (preset) {
    case 'queue-demo':
      return [
        {
          ...base,
          requestId: `debug-vault-q1-${Date.now()}`,
          kind: 'unlock',
          secretKey: 'erp.session',
          needsUnlock: true,
          hasPasskeyUnlock: true,
          hasTotpQuickUnlock: true,
        },
        {
          ...base,
          requestId: `debug-vault-q2-${Date.now()}`,
          host: 'console.internal.local',
          scriptFile: 'sync-report.ts',
          kind: 'capture',
          secretKey: 'internal.api_token',
          needsUnlock: false,
          secretType: 'secret',
          label: 'Internal API Token',
          defaultSyncEnabled: false,
        },
      ]
    case 'capture-login':
      return {
        ...base,
        kind: 'capture',
        secretKey: 'demo.login',
        needsUnlock: false,
        secretType: 'login',
        label: 'Demo Portal Login',
        defaultSyncEnabled: true,
      }
    case 'capture-secret':
      return {
        ...base,
        kind: 'capture',
        secretKey: 'demo.api_token',
        needsUnlock: false,
        secretType: 'secret',
        label: 'Demo API Token',
        defaultSyncEnabled: false,
      }
    case 'capture-locked':
      return {
        ...base,
        kind: 'capture',
        secretKey: 'demo.login',
        needsUnlock: true,
        secretType: 'login',
        label: 'Demo Portal Login',
        defaultSyncEnabled: true,
        hasPasskeyUnlock: true,
        hasTotpQuickUnlock: true,
      }
    case 'unlock-multi':
      return {
        ...base,
        kind: 'unlock',
        secretKey: 'demo.api_token',
        needsUnlock: true,
        hasPasskeyUnlock: true,
        hasTotpQuickUnlock: true,
      }
    case 'unlock-pass':
      return {
        ...base,
        kind: 'unlock',
        secretKey: 'demo.api_token',
        needsUnlock: true,
        hasPasskeyUnlock: false,
        hasTotpQuickUnlock: false,
      }
    default:
      return null
  }
}

function openAdminRoute(subview?: 'settings'): void {
  const rel = buildAdminPageUrl({ tab: 'vault', ...(subview ? { subview } : {}) })
  const url = typeof chrome !== 'undefined' && chrome.runtime?.getURL ? chrome.runtime.getURL(rel) : rel
  if (typeof chrome !== 'undefined' && chrome.tabs?.create) {
    void chrome.tabs.create({ url })
    return
  }
  window.open(url, '_blank', 'noopener,noreferrer')
}

/**
 * Floating draggable Debug Ball custom element for `sidepanel.html`.
 */
export class MmSidepanelDebugPanel extends HTMLElement {
  private open = false
  private activeDebugActive = false
  private activePreset = ''
  private bottom = DEFAULT_BOTTOM
  private dragging = false
  private movedDuringDrag = false
  private dragStartY = 0
  private dragStartBottom = DEFAULT_BOTTOM

  private handleDocumentPointerDown = (e: PointerEvent): void => {
    if (!this.open) return
    const target = e.target as Node | null
    if (target && this.contains(target)) return
    this.open = false
    this.syncSheetVisibility()
  }

  private handlePromptEvent = (e: Event): void => {
    const detail = (e as CustomEvent<PendingVaultSidepanelPrompt | PendingVaultSidepanelPrompt[] | null>).detail
    this.activeDebugActive = Array.isArray(detail) ? detail.length > 0 : Boolean(detail)
    if (!this.activeDebugActive) {
      this.activePreset = ''
    }
    this.syncDot()
  }

  /**
   * Render the debug ball trigger and Vault prompt preview menu.
   * @returns Void
   */
  connectedCallback(): void {
    this.render()
    document.addEventListener('pointerdown', this.handleDocumentPointerDown, true)
    window.addEventListener(VAULT_DEBUG_PROMPT_EVENT, this.handlePromptEvent)
  }

  /**
   * Detach global listeners on disconnect.
   * @returns Void
   */
  disconnectedCallback(): void {
    document.removeEventListener('pointerdown', this.handleDocumentPointerDown, true)
    window.removeEventListener(VAULT_DEBUG_PROMPT_EVENT, this.handlePromptEvent)
  }

  private render(): void {
    this.innerHTML = `
      <div class="mm-debug-panel-root" data-ref="root">
        <div class="mm-debug-panel-sheet mm-sp-debug-sheet" data-ref="sheet" role="dialog" aria-label="Side Panel debug" hidden>
          <div class="mm-sp-debug-header">
            <div class="flex min-w-0 items-center gap-1.5">
              <span class="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-mm-accent/10 text-mm-accent">
                ${mmIcon(mmPopupIcons.vault, 'h-3 w-3')}
              </span>
              <span class="truncate text-[11px] font-semibold tracking-wide text-mm-ink">DEBUG · VAULT</span>
            </div>
            <span class="rounded-full border border-solid border-mm-border-light bg-mm-canvas px-1.5 py-0.5 font-mono text-[10px] font-medium text-mm-text-muted" data-ref="status-badge">IDLE</span>
          </div>

          <div class="mm-sp-debug-body">
            <div class="mm-sp-debug-group">
              <div class="mm-sp-debug-group-title">录入场景 (Capture)</div>
              <div class="grid grid-cols-2 gap-1.5">
                <button type="button" class="mm-sp-debug-card" data-debug-preset="capture-login">
                  <span class="mm-sp-debug-card-title">${mmIcon(mmPopupIcons.vault, 'h-3 w-3 shrink-0 text-mm-accent')}<span>账号密码</span></span>
                  <span class="mm-sp-debug-card-desc">Login · 固定含账号</span>
                </button>
                <button type="button" class="mm-sp-debug-card" data-debug-preset="capture-secret">
                  <span class="mm-sp-debug-card-title">${mmIcon(mmPopupIcons.vault, 'h-3 w-3 shrink-0 text-mm-accent')}<span>令牌 / 密钥</span></span>
                  <span class="mm-sp-debug-card-desc">Secret · 仅输入明文</span>
                </button>
              </div>
              <button type="button" class="mm-sp-debug-card" data-debug-preset="capture-locked">
                <span class="mm-sp-debug-card-title">${mmIcon(mmPopupIcons.lock, 'h-3 w-3 shrink-0 text-amber-500')}<span>锁定态录入 (Unlock + Capture)</span></span>
                <span class="mm-sp-debug-card-desc">同时触发解锁 + 录入账号密码</span>
              </button>
            </div>

            <div class="mm-sp-debug-group">
              <div class="mm-sp-debug-group-title">解锁与队列 (Unlock &amp; Queue)</div>
              <div class="grid grid-cols-2 gap-1.5">
                <button type="button" class="mm-sp-debug-card" data-debug-preset="unlock-multi">
                  <span class="mm-sp-debug-card-title">${mmIcon(mmPopupIcons.lock, 'h-3 w-3 shrink-0 text-mm-accent')}<span>多种解锁</span></span>
                  <span class="mm-sp-debug-card-desc">Passkey / 2FA / 口令</span>
                </button>
                <button type="button" class="mm-sp-debug-card" data-debug-preset="unlock-pass">
                  <span class="mm-sp-debug-card-title">${mmIcon(mmPopupIcons.lock, 'h-3 w-3 shrink-0 text-mm-secondary')}<span>仅主口令</span></span>
                  <span class="mm-sp-debug-card-desc">Passphrase Only</span>
                </button>
              </div>
              <button type="button" class="mm-sp-debug-card" data-debug-preset="queue-demo">
                <span class="mm-sp-debug-card-title">${mmIcon(mmPopupIcons.vault, 'h-3 w-3 shrink-0 text-mm-accent')}<span>FIFO 队列演示 (2 条)</span></span>
                <span class="mm-sp-debug-card-desc">先解锁 erp.session → 再录入 api_token</span>
              </button>
            </div>

            <div class="mm-sp-debug-group">
              <div class="mm-sp-debug-group-title">管理页快捷入口</div>
              <div class="grid grid-cols-2 gap-1.5">
                <button type="button" class="mm-sp-debug-shortcut" data-ref="open-vault">打开 #vault</button>
                <button type="button" class="mm-sp-debug-shortcut" data-ref="open-vault-settings">保险箱配置</button>
              </div>
            </div>
          </div>

          <div class="mm-sp-debug-footer">
            <button type="button" class="mm-debug-panel-reset !mt-0" data-ref="clear-prompt">清空当前预览</button>
          </div>
        </div>
        <button type="button" class="mm-debug-panel-trigger" data-ref="trigger" aria-label="Side Panel debug" aria-expanded="false">
          <svg class="mm-debug-panel-trigger-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M9 4h6l1 4 4 1v6l-4 1-1 4H9l-1-4-4-1V9l4-1 1-4Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>
            <path d="M12 9v6M9 12h6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
          </svg>
          <span class="mm-debug-panel-trigger-dot" data-ref="dot" aria-hidden="true" hidden></span>
        </button>
      </div>
    `

    const trigger = this.querySelector<HTMLButtonElement>('[data-ref="trigger"]')
    trigger?.addEventListener('click', () => {
      if (this.movedDuringDrag) {
        this.movedDuringDrag = false
        return
      }
      this.open = !this.open
      this.syncSheetVisibility()
    })

    trigger?.addEventListener('pointerdown', (e) => {
      this.dragging = true
      this.movedDuringDrag = false
      this.dragStartY = e.clientY
      this.dragStartBottom = this.bottom
      trigger.setPointerCapture(e.pointerId)
    })

    trigger?.addEventListener('pointermove', (e) => {
      if (!this.dragging) return
      const dy = e.clientY - this.dragStartY
      if (Math.abs(dy) > 3) {
        this.movedDuringDrag = true
      }
      this.bottom = Math.max(8, Math.min(window.innerHeight - TRIGGER_SIZE - 8, this.dragStartBottom - dy))
      this.updatePosition()
    })

    const stopDrag = (e: PointerEvent): void => {
      if (!this.dragging) return
      this.dragging = false
      if (trigger?.hasPointerCapture(e.pointerId)) {
        trigger.releasePointerCapture(e.pointerId)
      }
    }
    trigger?.addEventListener('pointerup', stopDrag)
    trigger?.addEventListener('pointercancel', stopDrag)

    this.querySelectorAll<HTMLButtonElement>('[data-debug-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const preset = btn.dataset.debugPreset ?? ''
        this.activePreset = preset
        const prompt = buildDebugPrompt(preset)
        window.dispatchEvent(new CustomEvent(VAULT_DEBUG_PROMPT_EVENT, { detail: prompt }))
        this.syncDot()
        this.open = false
        this.syncSheetVisibility()
      })
    })

    this.querySelector<HTMLButtonElement>('[data-ref="open-vault"]')?.addEventListener('click', () => {
      openAdminRoute()
      this.open = false
      this.syncSheetVisibility()
    })

    this.querySelector<HTMLButtonElement>('[data-ref="open-vault-settings"]')?.addEventListener('click', () => {
      openAdminRoute('settings')
      this.open = false
      this.syncSheetVisibility()
    })

    this.querySelector<HTMLButtonElement>('[data-ref="clear-prompt"]')?.addEventListener('click', () => {
      window.dispatchEvent(new CustomEvent(VAULT_DEBUG_PROMPT_EVENT, { detail: null }))
      this.open = false
      this.syncSheetVisibility()
    })

    this.updatePosition()
    this.syncSheetVisibility()
    this.syncDot()
  }

  private updatePosition(): void {
    this.style.right = `${PANEL_RIGHT}px`
    this.style.bottom = `${this.bottom}px`
  }

  private syncSheetVisibility(): void {
    const sheet = this.querySelector<HTMLElement>('[data-ref="sheet"]')
    const trigger = this.querySelector<HTMLButtonElement>('[data-ref="trigger"]')
    if (sheet) sheet.hidden = !this.open
    if (trigger) trigger.setAttribute('aria-expanded', String(this.open))
  }

  private syncDot(): void {
    const dot = this.querySelector<HTMLElement>('[data-ref="dot"]')
    if (dot) dot.hidden = !this.activeDebugActive
    const badge = this.querySelector<HTMLElement>('[data-ref="status-badge"]')
    if (badge) {
      badge.textContent = this.activeDebugActive ? 'ACTIVE' : 'IDLE'
      badge.className = this.activeDebugActive
        ? 'rounded-full border border-solid border-mm-accent/40 bg-mm-accent-soft px-1.5 py-0.5 font-mono text-[10px] font-semibold text-mm-accent'
        : 'rounded-full border border-solid border-mm-border-light bg-mm-canvas px-1.5 py-0.5 font-mono text-[10px] font-medium text-mm-text-muted'
    }
    this.querySelectorAll<HTMLButtonElement>('[data-debug-preset]').forEach((btn) => {
      btn.classList.toggle('is-active', this.activeDebugActive && btn.dataset.debugPreset === this.activePreset)
    })
  }
}

/**
 * Define and mount the singleton Side Panel floating debug ball on `sidepanel.html`.
 * @returns Void
 */
export function mountSidepanelDebugPanel(): void {
  if (!customElements.get('mm-sidepanel-debug-panel')) {
    customElements.define('mm-sidepanel-debug-panel', MmSidepanelDebugPanel)
  }
  if (!document.querySelector('mm-sidepanel-debug-panel')) {
    document.body.append(document.createElement('mm-sidepanel-debug-panel'))
  }
}
