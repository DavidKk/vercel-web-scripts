/**
 * Floating Quick Answer Card controller with streaming output, tool status pills,
 * inline approval banner, and Live Code block controls.
 */

import { t } from '@shared/i18n'

import { ensureScrollIndicator, refreshScrollIndicator } from '../shared/scroll-indicator'
import { executeInPageSandbox, undoSandboxModifications } from './live-code-runner'

export interface QuickCardOptions {
  onClose?: () => void
  onMinimize?: () => void
  onCollapse?: (mode: 'pill' | 'close') => void
  onOpenSidebar?: () => void
  onSaveScript?: (code: string) => void
  onVisibilityChange?: (visible: boolean) => void
}

/**
 * Controller for the in-page Agent Quick Answer Card.
 */
export class AgentQuickCardController {
  private element: HTMLElement
  private streamContainer: HTMLElement
  private statusEl: HTMLElement | null = null
  private toolsEl: HTMLElement | null = null
  private approvalEl: HTMLElement | null = null
  private codeBox: HTMLElement
  private codePreview: HTMLElement
  private overflowSidebarBtn: HTMLButtonElement | null = null
  private bodyEl: HTMLElement | null = null
  private currentCode = ''
  private options: QuickCardOptions
  private isCollapsingState = false
  private collapseTimer: ReturnType<typeof setTimeout> | null = null
  private pendingApprovalResolve: ((approved: boolean) => void) | null = null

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
    this.statusEl = this.element.querySelector('.quick-card-status') as HTMLElement | null
    this.toolsEl = this.element.querySelector('.quick-card-tools') as HTMLElement | null
    this.approvalEl = this.element.querySelector('.quick-card-approval') as HTMLElement | null
    this.codeBox = this.element.querySelector('.live-code-box') || document.createElement('div')
    this.codePreview = this.element.querySelector('.live-code-content') || document.createElement('pre')
    this.overflowSidebarBtn = this.element.querySelector<HTMLButtonElement>('[data-action="open-full-sidebar"]')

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
      this.resolvePendingApproval(false)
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

    this.overflowSidebarBtn?.addEventListener('click', (e) => {
      e.stopPropagation()
      this.options.onOpenSidebar?.()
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
   * Check whether the quick card currently has any visible text, status, tool chips, approval banner, or code preview.
   */
  hasContent(): boolean {
    if (this.streamContainer.textContent?.trim()) return true
    if (this.statusEl && !this.statusEl.classList.contains('hidden') && this.statusEl.textContent?.trim()) return true
    if (this.toolsEl && !this.toolsEl.classList.contains('hidden') && this.toolsEl.childElementCount > 0) return true
    if (this.approvalEl && !this.approvalEl.classList.contains('hidden') && this.approvalEl.childElementCount > 0) return true
    if (!this.codeBox.classList.contains('hidden') && this.currentCode.trim()) return true
    return false
  }

  /**
   * Check if quick card is currently open and visible.
   * @returns True if visible
   */
  isVisible(): boolean {
    return !this.element.classList.contains('hidden')
  }

  /**
   * Clear previous conversation text, tool badges, approval banner, and live code box.
   */
  reset(): void {
    this.streamContainer.textContent = ''
    this.setStatus('')
    this.clearTools()
    this.resolvePendingApproval(false)
    this.codeBox.classList.add('hidden')
    this.overflowSidebarBtn?.classList.add('hidden')
    this.currentCode = ''
  }

  /**
   * Update subtle live phase status text inside the card header.
   */
  setStatus(text: string): void {
    if (!this.statusEl) return
    const trimmed = text.trim()
    this.statusEl.textContent = trimmed
    this.statusEl.classList.toggle('hidden', !trimmed)
  }

  /**
   * Clear tool invocation chips.
   */
  clearTools(): void {
    if (!this.toolsEl) return
    this.toolsEl.innerHTML = ''
    this.toolsEl.classList.add('hidden')
  }

  /**
   * Add or update a tool execution chip inside the card.
   */
  upsertToolBadge(id: string, name: string, state: 'running' | 'ok' | 'error'): void {
    if (!this.toolsEl) return
    this.toolsEl.classList.remove('hidden')

    let chip = this.toolsEl.querySelector<HTMLElement>(`[data-tool-id="${id}"]`)
    if (!chip) {
      chip = document.createElement('span')
      chip.dataset.toolId = id
      chip.className = 'quick-card-tool-chip'
      this.toolsEl.appendChild(chip)
    }

    chip.dataset.state = state
    const glyph = state === 'running' ? '⋯' : state === 'ok' ? '✓' : '✕'
    chip.textContent = `${glyph} ${name}`

    if (this.bodyEl) {
      refreshScrollIndicator(this.bodyEl)
    }
  }

  /**
   * Render an inline approval banner inside the Quick Card (replacing window.confirm).
   * Resolves with true if user allows, false if denied or superseded.
   */
  showApprovalPrompt(tool: string, params: Record<string, unknown>): Promise<boolean> {
    this.show()
    if (!this.approvalEl) {
      return Promise.resolve(false)
    }

    this.resolvePendingApproval(false)

    const summary = JSON.stringify(params, null, 2)
    const truncated = summary.length > 360 ? `${summary.slice(0, 360)}…` : summary

    this.approvalEl.innerHTML = ''
    this.approvalEl.classList.remove('hidden')

    const header = document.createElement('div')
    header.className = 'quick-card-approval-title'
    header.textContent = `Approval required: ${tool}`

    const preview = document.createElement('pre')
    preview.className = 'quick-card-approval-params'
    preview.textContent = truncated

    const actions = document.createElement('div')
    actions.className = 'quick-card-approval-actions'

    const allowBtn = document.createElement('button')
    allowBtn.type = 'button'
    allowBtn.className = 'btn-approval-allow'
    allowBtn.textContent = 'Allow'

    const denyBtn = document.createElement('button')
    denyBtn.type = 'button'
    denyBtn.className = 'btn-approval-deny'
    denyBtn.textContent = 'Deny'

    actions.append(denyBtn, allowBtn)
    this.approvalEl.append(header, preview, actions)

    if (this.bodyEl) {
      refreshScrollIndicator(this.bodyEl)
    }

    return new Promise((resolve) => {
      this.pendingApprovalResolve = resolve
      allowBtn.addEventListener('click', (e) => {
        e.stopPropagation()
        this.resolvePendingApproval(true)
      })
      denyBtn.addEventListener('click', (e) => {
        e.stopPropagation()
        this.resolvePendingApproval(false)
      })
    })
  }

  private resolvePendingApproval(approved: boolean): void {
    if (this.approvalEl) {
      this.approvalEl.classList.add('hidden')
      this.approvalEl.innerHTML = ''
    }
    const resolver = this.pendingApprovalResolve
    this.pendingApprovalResolve = null
    resolver?.(approved)
  }

  /**
   * Update streamed text output and detect embedded executable JavaScript blocks.
   * @param fullText Cumulative response text from LLM stream
   */
  updateStream(fullText: string): void {
    this.streamContainer.textContent = fullText
    if (this.overflowSidebarBtn) {
      const isLong = fullText.length >= 220 || fullText.split('\n').length >= 6
      this.overflowSidebarBtn.classList.toggle('hidden', !isLong)
    }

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
