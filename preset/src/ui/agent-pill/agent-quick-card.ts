/**
 * Floating Quick Answer Card controller with streaming output and Live Code block controls.
 */

import { t } from '@shared/i18n'

import { ensureScrollIndicator, refreshScrollIndicator } from '../shared/scroll-indicator'
import { executeInPageSandbox, undoSandboxModifications } from './live-code-runner'

export interface QuickCardOptions {
  onClose?: () => void
  onMinimize?: () => void
  onCollapse?: (mode: 'pill' | 'close') => void
  onSaveScript?: (code: string) => void
  onVisibilityChange?: (visible: boolean) => void
}

/**
 * Controller for the in-page Agent Quick Answer Card.
 */
export class AgentQuickCardController {
  private element: HTMLElement
  private streamContainer: HTMLElement
  private codeBox: HTMLElement
  private codePreview: HTMLElement
  private bodyEl: HTMLElement | null = null
  private currentCode = ''
  private options: QuickCardOptions
  private isCollapsingState = false
  private collapseTimer: ReturnType<typeof setTimeout> | null = null

  /**
   * Initialize Quick Card controller wrapping the host element.
   * @param cardElement Host quick card container element
   * @param options Callback options
   */
  constructor(cardElement: HTMLElement, options: QuickCardOptions = {}) {
    this.element = cardElement
    this.options = options

    this.bodyEl = this.element.querySelector('.quick-card-body') as HTMLElement | null
    this.streamContainer = this.element.querySelector('.quick-card-stream-text') || this.element
    this.codeBox = this.element.querySelector('.live-code-box') || document.createElement('div')
    this.codePreview = this.element.querySelector('.live-code-content') || document.createElement('pre')

    if (this.bodyEl) {
      ensureScrollIndicator(this.bodyEl, { classPrefix: 'vws' })
    }
    if (this.codePreview) {
      ensureScrollIndicator(this.codePreview, { classPrefix: 'vws' })
    }

    this.bindEvents()
  }

  private bindEvents(): void {
    this.element.querySelector('[data-action="close-card"]')?.addEventListener('click', (e) => {
      e.stopPropagation()
      this.collapseCard('close')
    })

    this.element.querySelector('[data-action="minimize-card"]')?.addEventListener('click', (e) => {
      e.stopPropagation()
      this.collapseCard('pill')
    })

    this.element.querySelector('[data-action="run-code"]')?.addEventListener('click', () => {
      void this.handleRunLiveCode()
    })

    this.element.querySelector('[data-action="undo-code"]')?.addEventListener('click', () => {
      this.handleUndoLiveCode()
    })

    this.element.querySelector('[data-action="save-code"]')?.addEventListener('click', () => {
      if (this.currentCode) {
        this.options.onSaveScript?.(this.currentCode)
      }
    })
  }

  /**
   * Collapse card downward into pill with smooth compression animation.
   * @param mode Target mode after collapse ('pill' or 'close')
   */
  collapseCard(mode: 'pill' | 'close'): void {
    if (this.isCollapsingState) return
    this.isCollapsingState = true
    this.element.classList.add('is-collapsing')

    if (this.collapseTimer) clearTimeout(this.collapseTimer)
    this.collapseTimer = setTimeout(() => {
      this.isCollapsingState = false
      this.element.classList.remove('is-collapsing')
      this.hide()
      this.options.onCollapse?.(mode)
      if (mode === 'close') {
        this.options.onClose?.()
      } else {
        this.options.onMinimize?.()
      }
    }, 280)
  }

  /**
   * Show the quick card.
   */
  show(): void {
    if (this.collapseTimer) clearTimeout(this.collapseTimer)
    this.isCollapsingState = false
    this.element.classList.remove('hidden', 'is-collapsing')
    this.options.onVisibilityChange?.(true)
  }

  /**
   * Hide the quick card immediately without animation.
   */
  hide(): void {
    if (this.collapseTimer) clearTimeout(this.collapseTimer)
    this.isCollapsingState = false
    this.element.classList.remove('is-collapsing')
    this.element.classList.add('hidden')
    this.options.onVisibilityChange?.(false)
  }

  /**
   * Whether card is currently in downward collapsing animation.
   * @returns True if collapsing
   */
  get isCollapsing(): boolean {
    return this.isCollapsingState
  }

  /**
   * Check if quick card is currently open and visible.
   * @returns True if visible
   */
  isVisible(): boolean {
    return !this.element.classList.contains('hidden')
  }

  /**
   * Clear previous conversation text and hide live code box.
   */
  reset(): void {
    this.streamContainer.textContent = ''
    this.codeBox.classList.add('hidden')
    this.currentCode = ''
  }

  /**
   * Update streamed text output and detect embedded executable JavaScript blocks.
   * @param fullText Cumulative response text from LLM stream
   */
  updateStream(fullText: string): void {
    this.streamContainer.textContent = fullText

    // Check for code blocks
    const codeMatch = /```(?:javascript|js)?\s*([\s\S]*?)```/i.exec(fullText)
    if (codeMatch && codeMatch[1]?.trim()) {
      this.currentCode = codeMatch[1].trim()
      this.codePreview.textContent = this.currentCode
      this.codeBox.classList.remove('hidden')
      refreshScrollIndicator(this.codePreview)
    }

    if (this.bodyEl) {
      refreshScrollIndicator(this.bodyEl)
    }
  }

  private async handleRunLiveCode(): Promise<void> {
    if (!this.currentCode) return

    const runBtn = this.element.querySelector<HTMLButtonElement>('[data-action="run-code"]')
    if (runBtn) runBtn.textContent = t('agent.running')

    const result = await executeInPageSandbox(this.currentCode)

    if (runBtn) {
      runBtn.textContent = result.ok ? t('agent.runCompleted') : t('agent.runFailed')
      setTimeout(() => {
        runBtn.textContent = t('agent.runOnPage')
      }, 2500)
    }

    if (result.logs.length > 0) {
      this.streamContainer.textContent += `\n\n[Logs]:\n${result.logs.join('\n')}`
    }
    if (!result.ok && result.error) {
      this.streamContainer.textContent += `\n\n[Error]: ${result.error}`
    }

    if (this.bodyEl) {
      refreshScrollIndicator(this.bodyEl)
    }
  }

  private handleUndoLiveCode(): void {
    const undoneCount = undoSandboxModifications()
    const undoBtn = this.element.querySelector<HTMLButtonElement>('[data-action="undo-code"]')
    if (undoBtn) {
      undoBtn.textContent = `${t('agent.undone')} (${undoneCount})`
      setTimeout(() => {
        undoBtn.textContent = t('agent.undoModifications')
      }, 2000)
    }

    if (this.bodyEl) {
      refreshScrollIndicator(this.bodyEl)
    }
  }
}
