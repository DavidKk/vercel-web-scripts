import { t } from '@shared/i18n'

export interface CustomConfirmOptions {
  /** Optional modal heading. */
  title?: string
  /** Body text (preserves line breaks via `white-space: pre-line`). */
  message: string
  /** Primary action button text (defaults to localized `common.confirm`). */
  confirmLabel?: string
  /** Secondary cancel button text (defaults to localized `common.cancel`). */
  cancelLabel?: string
  /** Render the confirm button with destructive red styling. */
  danger?: boolean
}

const CONFIRM_HOST_ID = 'vws-custom-confirm-host'

let activeResolver: ((confirmed: boolean) => void) | null = null

function resolveThemeIsDark(): boolean {
  if (typeof document !== 'undefined') {
    const attr = document.documentElement?.getAttribute('data-theme')
    if (attr === 'dark') return true
    if (attr === 'light') return false
  }
  try {
    return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: dark)').matches
  } catch {
    return false
  }
}

function cleanupHost(): void {
  if (typeof document !== 'undefined') {
    document.getElementById(CONFIRM_HOST_ID)?.remove()
  }
}

/**
 * Show a custom Shadow DOM confirmation dialog (never uses native `window.confirm`).
 * Works consistently across extension admin, popup, sidepanel, and injected page contexts.
 */
export function showCustomConfirm(options: CustomConfirmOptions): Promise<boolean> {
  if (typeof document === 'undefined' || !document.documentElement) {
    return Promise.resolve(false)
  }

  // Cancel any previously open confirm modal cleanly so no promise leaks.
  if (activeResolver) {
    const prev = activeResolver
    activeResolver = null
    cleanupHost()
    prev(false)
  }

  return new Promise<boolean>((resolve) => {
    let settled = false
    const host = document.createElement('div')
    host.id = CONFIRM_HOST_ID
    host.style.position = 'fixed'
    host.style.inset = '0'
    host.style.zIndex = '2147483647'
    host.style.pointerEvents = 'auto'
    const isDark = resolveThemeIsDark()
    if (isDark) {
      host.setAttribute('data-theme', 'dark')
    }

    const shadow = host.attachShadow({ mode: 'open' })
    const style = document.createElement('style')
    style.textContent = `
      :host, * { box-sizing: border-box; font-family: system-ui, -apple-system, "Segoe UI", sans-serif; }
      .backdrop {
        position: fixed;
        inset: 0;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 12px;
        background: rgba(15, 23, 42, 0.45);
        backdrop-filter: blur(2px);
      }
      .panel {
        width: min(380px, 100%);
        max-height: min(85vh, 480px);
        overflow: auto;
        border-radius: 10px;
        border: 1px solid #e2e8f0;
        background: #ffffff;
        color: #0f172a;
        box-shadow: 0 18px 45px rgba(15, 23, 42, 0.24);
        padding: 14px 16px;
      }
      .title {
        margin: 0 0 6px;
        font-size: 13px;
        font-weight: 600;
        line-height: 1.4;
        color: #0f172a;
      }
      .message {
        margin: 0 0 14px;
        font-size: 12px;
        line-height: 1.55;
        color: #475569;
        white-space: pre-line;
        word-break: break-word;
      }
      .actions {
        display: flex;
        align-items: center;
        justify-content: flex-end;
        gap: 8px;
      }
      button {
        height: 28px;
        padding: 0 12px;
        border-radius: 6px;
        border: 1px solid #cbd5e1;
        background: #ffffff;
        color: #334155;
        font-size: 12px;
        font-weight: 500;
        line-height: 1;
        cursor: pointer;
        transition: background-color 140ms ease, border-color 140ms ease, color 140ms ease;
      }
      button:hover {
        background: #f1f5f9;
        border-color: #94a3b8;
      }
      button:focus-visible {
        outline: 2px solid rgba(37, 99, 235, 0.45);
        outline-offset: 1px;
      }
      button.primary {
        border-color: #2563eb;
        background: #2563eb;
        color: #ffffff;
      }
      button.primary:hover {
        border-color: #1d4ed8;
        background: #1d4ed8;
      }
      button.danger {
        border-color: #dc2626;
        background: #dc2626;
        color: #ffffff;
      }
      button.danger:hover {
        border-color: #b91c1c;
        background: #b91c1c;
      }
      :host([data-theme="dark"]) .backdrop {
        background: rgba(2, 6, 23, 0.65);
      }
      :host([data-theme="dark"]) .panel {
        border-color: #334155;
        background: #0f172a;
        color: #f8fafc;
        box-shadow: 0 18px 45px rgba(2, 6, 23, 0.55);
      }
      :host([data-theme="dark"]) .title {
        color: #f8fafc;
      }
      :host([data-theme="dark"]) .message {
        color: #cbd5e1;
      }
      :host([data-theme="dark"]) button {
        border-color: #475569;
        background: #1e293b;
        color: #e2e8f0;
      }
      :host([data-theme="dark"]) button:hover {
        background: #334155;
        border-color: #64748b;
      }
      :host([data-theme="dark"]) button.primary {
        border-color: #2563eb;
        background: #2563eb;
        color: #ffffff;
      }
      :host([data-theme="dark"]) button.danger {
        border-color: #dc2626;
        background: #dc2626;
        color: #ffffff;
      }
    `

    const backdrop = document.createElement('div')
    backdrop.className = 'backdrop'

    const panel = document.createElement('div')
    panel.className = 'panel'
    panel.setAttribute('role', 'alertdialog')
    panel.setAttribute('aria-modal', 'true')

    const titleText = options.title?.trim()
    if (titleText) {
      const titleEl = document.createElement('h3')
      titleEl.className = 'title'
      titleEl.textContent = titleText
      panel.appendChild(titleEl)
    }

    const messageEl = document.createElement('p')
    messageEl.className = 'message'
    messageEl.textContent = options.message

    const actions = document.createElement('div')
    actions.className = 'actions'

    const cancelBtn = document.createElement('button')
    cancelBtn.type = 'button'
    cancelBtn.textContent = options.cancelLabel ?? t('common.cancel')

    const confirmBtn = document.createElement('button')
    confirmBtn.type = 'button'
    confirmBtn.className = options.danger ? 'danger' : 'primary'
    confirmBtn.textContent = options.confirmLabel ?? t('common.confirm')

    const finish = (confirmed: boolean): void => {
      if (settled) return
      settled = true
      document.removeEventListener('keydown', onKeyDown, true)
      if (activeResolver === finish) {
        activeResolver = null
      }
      host.remove()
      resolve(confirmed)
    }

    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        finish(false)
      }
    }

    activeResolver = finish
    cancelBtn.addEventListener('click', () => finish(false))
    confirmBtn.addEventListener('click', () => finish(true))
    backdrop.addEventListener('click', (event) => {
      if (event.target === backdrop) {
        finish(false)
      }
    })
    document.addEventListener('keydown', onKeyDown, true)

    actions.append(cancelBtn, confirmBtn)
    panel.append(messageEl, actions)
    backdrop.appendChild(panel)
    shadow.append(style, backdrop)
    document.documentElement.appendChild(host)

    // Focus Cancel on destructive confirms so accidental Enter doesn't wipe data.
    if (options.danger) {
      cancelBtn.focus()
    } else {
      confirmBtn.focus()
    }
  })
}
