import { t } from '@shared/i18n'
import { applyMagkyShadowStyles } from '@shared/styles/injected-styles'

/** Options configuring the custom Shadow DOM confirmation modal. */
export interface CustomConfirmOptions {
  /** Optional modal heading. */
  title?: string
  /** Body text (preserves line breaks via `whitespace-pre-line`). */
  message: string
  /** Primary action button text (defaults to localized `common.confirm`). */
  confirmLabel?: string
  /** Secondary cancel button text (defaults to localized `common.cancel`). */
  cancelLabel?: string
  /** Render the confirm button with destructive red styling. */
  danger?: boolean
}

const CONFIRM_HOST_ID = 'magky-confirm-host'

let activeResolver: ((confirmed: boolean) => void) | null = null

function resolveThemeIsDark(): boolean {
  if (typeof document !== 'undefined') {
    const attr = document.documentElement?.getAttribute('data-theme')
    if (attr === 'dark') return true
    if (attr === 'light') return false
    if (document.documentElement?.classList.contains('dark')) return true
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
 * @param options Confirmation modal title, message, labels, and danger variant
 * @returns Promise resolving to true when confirmed, false when cancelled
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
    host.setAttribute('data-theme', isDark ? 'dark' : 'light')

    const shadow = host.attachShadow({ mode: 'open' })
    applyMagkyShadowStyles(shadow)

    const backdrop = document.createElement('div')
    backdrop.className = 'backdrop fixed inset-0 flex items-center justify-center p-3 font-sans backdrop-blur-[2px] bg-[var(--mm-overlay)]'

    const panel = document.createElement('div')
    panel.className =
      'panel w-full max-w-[380px] max-h-[min(85vh,480px)] overflow-auto rounded-xl border border-solid border-mm-border bg-mm-surface text-mm-ink shadow-mm px-4 py-3.5'
    panel.setAttribute('role', 'alertdialog')
    panel.setAttribute('aria-modal', 'true')

    const titleText = options.title?.trim()
    if (titleText) {
      const titleEl = document.createElement('h3')
      titleEl.className = 'title m-0 mb-1.5 text-mm-body font-semibold leading-[1.4] text-mm-ink'
      titleEl.textContent = titleText
      panel.appendChild(titleEl)
    }

    const messageEl = document.createElement('p')
    messageEl.className = 'message m-0 mb-3.5 text-mm-ui leading-[1.55] text-mm-text-muted whitespace-pre-line break-words'
    messageEl.textContent = options.message

    const actions = document.createElement('div')
    actions.className = 'actions flex items-center justify-end gap-2'

    const baseBtnCls =
      'h-7 px-3 rounded-md border border-solid font-sans text-mm-ui font-medium leading-none cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2'

    const cancelBtn = document.createElement('button')
    cancelBtn.type = 'button'
    cancelBtn.className = `${baseBtnCls} border-mm-border bg-mm-surface text-mm-secondary hover:bg-mm-muted focus-visible:ring-mm-accent/45`
    cancelBtn.textContent = options.cancelLabel ?? t('common.cancel')

    const confirmBtn = document.createElement('button')
    confirmBtn.type = 'button'
    confirmBtn.className = options.danger
      ? `danger ${baseBtnCls} border-mm-danger bg-mm-danger text-white hover:opacity-90 focus-visible:ring-mm-danger/45`
      : `primary ${baseBtnCls} border-mm-accent bg-mm-accent text-white hover:bg-mm-accent-hover hover:border-mm-accent-hover focus-visible:ring-mm-accent/45`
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
    shadow.appendChild(backdrop)
    document.documentElement.appendChild(host)

    // Focus Cancel on destructive confirms so accidental Enter doesn't wipe data.
    if (options.danger) {
      cancelBtn.focus()
    } else {
      confirmBtn.focus()
    }
  })
}
