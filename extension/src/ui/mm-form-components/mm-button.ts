import { setIconSlotKey, setIconSlotLoading } from '../mm-icons'
import { markReady } from './state'

export type MmButtonState = 'idle' | 'loading' | 'ok' | 'error'

const DEFAULT_FEEDBACK_DURATION_MS = 3000

export class MmButton extends HTMLElement {
  private feedbackTimer: ReturnType<typeof setTimeout> | undefined

  connectedCallback(): void {
    markReady(this, 'mm-button-component')
    this.querySelector('button')?.classList.add('mm-button-native')
  }

  disconnectedCallback(): void {
    this.clearFeedbackTimer()
  }

  private clearFeedbackTimer(): void {
    if (this.feedbackTimer) {
      clearTimeout(this.feedbackTimer)
      this.feedbackTimer = undefined
    }
  }

  /**
   * Transition button between `'idle'`, `'loading'`, `'ok'`, and `'error'`.
   * During `'loading'`, `'ok'`, and `'error'`, text is hidden, button width is preserved,
   * `disabled` is true, and a centered spinner or result icon is displayed.
   * Result states (`'ok'` / `'error'`) automatically revert to `'idle'` after `durationMs` (default 3000ms).
   */
  setState(state: MmButtonState, durationMs = DEFAULT_FEEDBACK_DURATION_MS): void {
    const btn = this.querySelector('button')
    if (!btn) {
      return
    }

    this.clearFeedbackTimer()

    if (state === 'idle') {
      this.removeAttribute('data-state')
      btn.querySelector('[data-mm-btn-spinner]')?.remove()
      btn.style.minWidth = ''
      btn.disabled = false
      return
    }

    if (!this.hasAttribute('data-state')) {
      const width = btn.getBoundingClientRect().width
      if (width > 0) {
        btn.style.minWidth = `${Math.ceil(width)}px`
      }
    }

    this.setAttribute('data-state', state)
    btn.disabled = true

    let statusSlot = btn.querySelector<HTMLElement>('[data-mm-btn-spinner]')
    if (!statusSlot) {
      statusSlot = document.createElement('span')
      statusSlot.setAttribute('data-mm-btn-spinner', '')
      statusSlot.className = 'mm-icon-slot mm-button-status-icon'
      statusSlot.setAttribute('aria-hidden', 'true')
      btn.appendChild(statusSlot)
    }

    if (state === 'loading') {
      statusSlot.classList.remove('is-ok', 'is-error')
      setIconSlotLoading(statusSlot, true)
      return
    }

    if (state === 'ok') {
      statusSlot.classList.remove('is-error')
      statusSlot.classList.add('is-ok')
      setIconSlotKey(statusSlot, 'check')
    } else {
      statusSlot.classList.remove('is-ok')
      statusSlot.classList.add('is-error')
      setIconSlotKey(statusSlot, 'close')
    }

    if (durationMs > 0) {
      this.feedbackTimer = setTimeout(() => {
        this.setState('idle')
      }, durationMs)
    }
  }
}
