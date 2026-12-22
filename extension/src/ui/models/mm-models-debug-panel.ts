import { bindDebugPanelToAdminTab } from '../admin/mm-admin-debug-panel-visibility'
import {
  type BrowserAiDebugOverride,
  type BrowserLocalDebugOverride,
  getModelsDebugOverrides,
  isModelsDebugActive,
  resetModelsDebugOverrides,
  setModelsDebugOverrides,
  subscribeModelsDebug,
} from './models-debug-state'

const TRIGGER_SIZE = 36
const PANEL_RIGHT = 10
const INITIAL_BOTTOM = 96

const BROWSER_AI_OPTIONS: Array<{ value: BrowserAiDebugOverride; label: string }> = [
  { value: 'real', label: 'Real runtime' },
  { value: 'downloadable', label: 'Downloadable' },
  { value: 'downloading', label: 'Downloading (%)' },
  { value: 'preparing', label: 'Preparing' },
  { value: 'available', label: 'Ready (available)' },
  { value: 'unavailable', label: 'Unavailable' },
  { value: 'unsupported', label: 'Unsupported' },
]

const BROWSER_LOCAL_OPTIONS: Array<{ value: BrowserLocalDebugOverride; label: string }> = [
  { value: 'real', label: 'Real cache' },
  { value: 'idle', label: 'Not downloaded' },
  { value: 'downloading', label: 'Downloading (%)' },
  { value: 'preparing', label: 'Preparing' },
  { value: 'ready', label: 'Ready in cache' },
  { value: 'failed', label: 'Failed' },
]

/**
 * Dev-only floating debug panel for `#agents/models` to preview Browser AI & Browser-Local download states.
 */
export class MmModelsDebugPanel extends HTMLElement {
  private bound = false
  private open = false
  private bottom = INITIAL_BOTTOM
  private dragging = false
  private dragStartY = 0
  private dragStartBottom = 0
  private simTimer: number | undefined
  private unsubscribeDebug: (() => void) | undefined
  private unsubscribeVisibility: (() => void) | undefined

  private readonly handleDocumentPointerDown = (event: PointerEvent): void => {
    if (!this.open) return
    if (event.composedPath().includes(this)) return
    this.open = false
    this.syncSheetVisibility()
  }

  connectedCallback(): void {
    if (this.bound) return
    this.bound = true
    this.render()
    document.addEventListener('pointerdown', this.handleDocumentPointerDown, true)
    this.unsubscribeDebug = subscribeModelsDebug(() => this.syncControls())
    this.unsubscribeVisibility = bindDebugPanelToAdminTab(this, 'models')
    this.syncControls()
  }

  disconnectedCallback(): void {
    this.stopSimulation()
    document.removeEventListener('pointerdown', this.handleDocumentPointerDown, true)
    this.unsubscribeDebug?.()
    this.unsubscribeVisibility?.()
  }

  private render(): void {
    const aiOpts = BROWSER_AI_OPTIONS.map((o) => `<option value="${o.value}">${o.label}</option>`).join('')
    const localOpts = BROWSER_LOCAL_OPTIONS.map((o) => `<option value="${o.value}">${o.label}</option>`).join('')

    this.innerHTML = `
      <div class="mm-debug-panel-root" data-ref="root">
        <div class="mm-debug-panel-sheet mm-debug-panel-sheet-wide" data-ref="sheet" role="dialog" aria-label="Models debug" hidden>
          <div class="mm-debug-panel-title">DEBUG · MODEL DOWNLOAD</div>
          <div class="mm-debug-panel-section-label">Browser AI (Gemini Nano)</div>
          <select class="mm-debug-panel-input" data-ref="browser-ai-status" aria-label="Browser AI status override">${aiOpts}</select>
          <div class="mm-debug-panel-section-label">Browser Local (WebGPU / WASM)</div>
          <select class="mm-debug-panel-input" data-ref="browser-local-status" aria-label="Browser Local status override">${localOpts}</select>
          <div class="mm-debug-panel-section-label">Progress: <span data-ref="percent-label">42%</span></div>
          <input type="range" min="0" max="100" step="1" value="42" class="w-full accent-mm-accent" data-ref="download-percent" aria-label="Download progress percent" />
          <button type="button" class="mm-debug-panel-action mm-debug-panel-action-primary" data-ref="simulate-flow">Simulate download flow</button>
          <div class="mm-debug-panel-section-label">UI Debug (No Agent)</div>
          <div class="grid grid-cols-2 gap-1.5">
            <button type="button" class="mm-debug-panel-action" data-ref="ui-dbg-empty">Empty</button>
            <button type="button" class="mm-debug-panel-action" data-ref="ui-dbg-markdown">Markdown</button>
            <button type="button" class="mm-debug-panel-action" data-ref="ui-dbg-upgrade-multi">Upgrade: Multi</button>
            <button type="button" class="mm-debug-panel-action" data-ref="ui-dbg-upgrade-complex">Upgrade: Complex</button>
            <button type="button" class="mm-debug-panel-action" data-ref="ui-dbg-think-run">Think: Running</button>
            <button type="button" class="mm-debug-panel-action" data-ref="ui-dbg-think-done">Think: Done</button>
            <button type="button" class="mm-debug-panel-action" data-ref="ui-dbg-think-error">Think: Error</button>
            <button type="button" class="mm-debug-panel-action" data-ref="ui-dbg-clear">Clear UI</button>
          </div>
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

    const trigger = this.querySelector<HTMLButtonElement>('[data-ref="trigger"]')
    trigger?.addEventListener('click', () => {
      this.open = !this.open
      this.syncSheetVisibility()
    })

    trigger?.addEventListener('pointerdown', (e) => {
      e.preventDefault()
      this.dragging = true
      this.dragStartY = e.clientY
      this.dragStartBottom = this.bottom
      trigger.setPointerCapture(e.pointerId)
    })

    trigger?.addEventListener('pointermove', (e) => {
      if (!this.dragging) return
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

    const aiSelect = this.querySelector<HTMLSelectElement>('[data-ref="browser-ai-status"]')
    aiSelect?.addEventListener('change', () => {
      this.stopSimulation()
      setModelsDebugOverrides({ browserAiStatus: aiSelect.value as BrowserAiDebugOverride })
    })

    const localSelect = this.querySelector<HTMLSelectElement>('[data-ref="browser-local-status"]')
    localSelect?.addEventListener('change', () => {
      this.stopSimulation()
      setModelsDebugOverrides({ browserLocalStatus: localSelect.value as BrowserLocalDebugOverride })
    })

    const percentInput = this.querySelector<HTMLInputElement>('[data-ref="download-percent"]')
    percentInput?.addEventListener('input', () => {
      this.stopSimulation()
      setModelsDebugOverrides({ downloadPercent: Number(percentInput.value) })
    })

    this.querySelector<HTMLButtonElement>('[data-ref="simulate-flow"]')?.addEventListener('click', () => {
      this.runSimulatedFlow()
    })

    const runUiDebug = (preset: string) => {
      const fn = (globalThis as Record<string, unknown>).GME_debugDrawerUi
      if (typeof fn === 'function') {
        ;(fn as (p: string) => void)(preset)
      }
    }
    this.querySelector<HTMLButtonElement>('[data-ref="ui-dbg-empty"]')?.addEventListener('click', () => runUiDebug('empty'))
    this.querySelector<HTMLButtonElement>('[data-ref="ui-dbg-markdown"]')?.addEventListener('click', () => runUiDebug('markdown-sample'))
    this.querySelector<HTMLButtonElement>('[data-ref="ui-dbg-upgrade-multi"]')?.addEventListener('click', () => runUiDebug('upgrade-multi'))
    this.querySelector<HTMLButtonElement>('[data-ref="ui-dbg-upgrade-complex"]')?.addEventListener('click', () => runUiDebug('upgrade-complex'))
    this.querySelector<HTMLButtonElement>('[data-ref="ui-dbg-think-run"]')?.addEventListener('click', () => runUiDebug('thinking-running'))
    this.querySelector<HTMLButtonElement>('[data-ref="ui-dbg-think-done"]')?.addEventListener('click', () => runUiDebug('thinking-done'))
    this.querySelector<HTMLButtonElement>('[data-ref="ui-dbg-think-error"]')?.addEventListener('click', () => runUiDebug('thinking-error'))
    this.querySelector<HTMLButtonElement>('[data-ref="ui-dbg-clear"]')?.addEventListener('click', () => runUiDebug('clear'))

    this.querySelector<HTMLButtonElement>('[data-ref="reset"]')?.addEventListener('click', () => {
      this.stopSimulation()
      resetModelsDebugOverrides()
    })

    this.updatePosition()
    this.syncSheetVisibility()
  }

  private runSimulatedFlow(): void {
    this.stopSimulation()
    let percent = 0
    setModelsDebugOverrides({
      browserAiStatus: 'downloading',
      browserLocalStatus: 'downloading',
      downloadPercent: percent,
    })
    this.simTimer = window.setInterval(() => {
      percent += 20
      if (percent <= 100) {
        setModelsDebugOverrides({
          browserAiStatus: 'downloading',
          browserLocalStatus: 'downloading',
          downloadPercent: percent,
        })
        return
      }
      if (percent === 120) {
        setModelsDebugOverrides({
          browserAiStatus: 'preparing',
          browserLocalStatus: 'preparing',
          downloadPercent: 100,
        })
        return
      }
      this.stopSimulation()
      setModelsDebugOverrides({
        browserAiStatus: 'available',
        browserLocalStatus: 'ready',
        downloadPercent: 100,
      })
    }, 500)
  }

  private stopSimulation(): void {
    if (this.simTimer !== undefined) {
      window.clearInterval(this.simTimer)
      this.simTimer = undefined
    }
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

  private syncControls(): void {
    const state = getModelsDebugOverrides()
    const aiSelect = this.querySelector<HTMLSelectElement>('[data-ref="browser-ai-status"]')
    const localSelect = this.querySelector<HTMLSelectElement>('[data-ref="browser-local-status"]')
    const percentInput = this.querySelector<HTMLInputElement>('[data-ref="download-percent"]')
    const percentLabel = this.querySelector<HTMLElement>('[data-ref="percent-label"]')
    const dot = this.querySelector<HTMLElement>('[data-ref="dot"]')

    if (aiSelect) aiSelect.value = state.browserAiStatus
    if (localSelect) localSelect.value = state.browserLocalStatus
    if (percentInput) percentInput.value = String(state.downloadPercent)
    if (percentLabel) percentLabel.textContent = `${state.downloadPercent}%`
    if (dot) dot.hidden = !isModelsDebugActive()
  }
}

/**
 * Define and mount the singleton `#agents/models` debug panel on admin.html.
 */
export function mountModelsDebugPanel(): void {
  if (!customElements.get('mm-models-debug-panel')) {
    customElements.define('mm-models-debug-panel', MmModelsDebugPanel)
  }
  const existing = document.querySelector('mm-models-debug-panel')
  if (!existing) {
    document.body.append(document.createElement('mm-models-debug-panel'))
  }
}
