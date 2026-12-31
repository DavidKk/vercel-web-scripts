import { bindDebugPanelToAdminTab } from '../admin/mm-admin-debug-panel-visibility'
import { enhanceMmCheckboxLabel } from '../shared/mm-checkbox'
import { getServersDebugOverrides, isServersDebugActive, setServersDebugOverrides, subscribeServersDebug } from './servers-debug-state'

const TRIGGER_SIZE = 36
const PANEL_RIGHT = 10
const INITIAL_BOTTOM = 96

/**
 * Dev-only floating debug panel for the Admin Servers (`#servers`) page.
 * Allows simulating an empty server list (`Force empty (no data)`) so the empty-state
 * Official Demo onboarding card and Self-Host guide can be tested without deleting saved servers.
 * Stripped via `debug-panel-noop.ts` in non-dev and Chrome Web Store builds.
 */
export class MmServersDebugPanel extends HTMLElement {
  private bound = false
  private open = false
  private bottom = INITIAL_BOTTOM
  private dragging = false
  private dragStartY = 0
  private dragStartBottom = 0
  private unsubscribeDebug: (() => void) | undefined
  private unsubscribeVisibility: (() => void) | undefined

  private readonly handleDocumentPointerDown = (event: PointerEvent): void => {
    if (!this.open) {
      return
    }
    if (event.composedPath().includes(this)) {
      return
    }
    this.open = false
    this.syncSheetVisibility(this.querySelector<HTMLElement>('[data-ref="sheet"]'), this.querySelector<HTMLButtonElement>('[data-ref="trigger"]'))
  }

  connectedCallback(): void {
    if (this.bound) {
      return
    }
    this.bound = true
    this.render()
    document.addEventListener('pointerdown', this.handleDocumentPointerDown, true)
    this.unsubscribeDebug = subscribeServersDebug(() => this.syncControls())
    this.unsubscribeVisibility = bindDebugPanelToAdminTab(this, 'servers')
    this.syncControls()
  }

  disconnectedCallback(): void {
    document.removeEventListener('pointerdown', this.handleDocumentPointerDown, true)
    this.unsubscribeDebug?.()
    this.unsubscribeVisibility?.()
  }

  private render(): void {
    this.innerHTML = `
      <div class="mm-debug-panel-root" data-ref="root">
        <div class="mm-debug-panel-sheet" data-ref="sheet" role="dialog" aria-label="Servers debug" hidden>
          <div class="mm-debug-panel-title">DEBUG</div>
          <label class="mm-debug-panel-row mm-checkbox">
            <input type="checkbox" data-ref="force-empty" />
            <span class="mm-checkbox-label">Force empty (no data)</span>
          </label>
          <button type="button" class="mm-debug-panel-reset" data-ref="reset">Reset overrides</button>
        </div>
        <button type="button" class="mm-debug-panel-trigger" data-ref="trigger" aria-label="Debug panel" aria-expanded="false">
          <svg class="mm-debug-panel-trigger-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M9 4h6l1 4 4 1v6l-4 1-1 4H9l-1-4-4-1V9l4-1 1-4Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>
            <path d="M12 9v6M9 12h6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
          </svg>
          <span class="mm-debug-panel-trigger-dot" data-ref="dot" aria-hidden="true" hidden></span>
        </button>
      </div>
    `

    this.querySelectorAll<HTMLLabelElement>('label.mm-debug-panel-row.mm-checkbox').forEach((label) => {
      enhanceMmCheckboxLabel(label)
    })

    const trigger = this.querySelector<HTMLButtonElement>('[data-ref="trigger"]')
    const sheet = this.querySelector<HTMLElement>('[data-ref="sheet"]')

    trigger?.addEventListener('click', () => {
      this.open = !this.open
      this.syncSheetVisibility(sheet, trigger)
    })

    trigger?.addEventListener('pointerdown', (e) => {
      e.preventDefault()
      this.dragging = true
      this.dragStartY = e.clientY
      this.dragStartBottom = this.bottom
      trigger.setPointerCapture(e.pointerId)
    })

    trigger?.addEventListener('pointermove', (e) => {
      if (!this.dragging) {
        return
      }
      const dy = e.clientY - this.dragStartY
      this.bottom = Math.max(4, Math.min(window.innerHeight - TRIGGER_SIZE - 8, this.dragStartBottom - dy))
      this.updatePosition()
    })

    trigger?.addEventListener('pointerup', () => {
      this.dragging = false
    })
    trigger?.addEventListener('pointercancel', () => {
      this.dragging = false
    })

    this.querySelector('[data-ref="force-empty"]')?.addEventListener('change', (e) => {
      setServersDebugOverrides({ forceEmpty: (e.target as HTMLInputElement).checked })
    })

    this.querySelector('[data-ref="reset"]')?.addEventListener('click', () => {
      setServersDebugOverrides({ forceEmpty: false })
    })

    this.syncSheetVisibility(sheet, trigger)
    this.updatePosition()
  }

  private syncSheetVisibility(sheet: HTMLElement | null, trigger?: HTMLButtonElement | null): void {
    if (!sheet) {
      return
    }
    sheet.hidden = !this.open
    trigger?.setAttribute('aria-expanded', String(this.open))
  }

  private syncControls(): void {
    const { forceEmpty } = getServersDebugOverrides()
    const emptyEl = this.querySelector<HTMLInputElement>('[data-ref="force-empty"]')
    const dot = this.querySelector<HTMLElement>('[data-ref="dot"]')
    if (emptyEl) {
      emptyEl.checked = forceEmpty
    }
    if (dot) {
      dot.hidden = !isServersDebugActive()
    }
  }

  private updatePosition(): void {
    this.style.right = `${PANEL_RIGHT}px`
    this.style.bottom = `${this.bottom}px`
  }
}

/**
 * Mount the Servers floating debug panel in local dev builds.
 * @returns Nothing
 */
export function mountServersDebugPanel(): void {
  if (!customElements.get('mm-servers-debug-panel')) {
    customElements.define('mm-servers-debug-panel', MmServersDebugPanel)
  }
  if (!document.querySelector('mm-servers-debug-panel')) {
    document.body.append(document.createElement('mm-servers-debug-panel'))
  }
}
