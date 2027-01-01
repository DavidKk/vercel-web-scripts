/**
 * Floating Quick Answer Card controller with streaming output, tool status pills,
 * inline approval banner, and Live Code block controls.
 */

import { renderAgentMarkdownToHtml } from '@shared/agent/sidebar-view/sidebar-markdown'
import { mountUpgradeCountdownBanner, type UpgradeBannerDecision, type UpgradeBannerHandle } from '@shared/agent/sidebar-view/sidebar-upgrade-banner'
import type { TaskComplexityLevel } from '@shared/agent/task-complexity'
import { currentLocale, t } from '@shared/i18n'

import { GME_setInnerHTML } from '../../helpers/safe-inner-html'
import { ensureScrollIndicator, refreshScrollIndicator } from '../shared/scroll-indicator'
import { executeInPageSandbox, undoSandboxModifications } from './live-code-runner'

declare const __EXTENSION_IS_STORE_BUILD__: boolean | undefined
const IS_STORE_BUILD = typeof __EXTENSION_IS_STORE_BUILD__ === 'boolean' && __EXTENSION_IS_STORE_BUILD__ === true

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
  private statusTextEl: HTMLElement | null = null
  private progressWrapEl: HTMLElement | null = null
  private progressFillEl: HTMLElement | null = null
  private toolsEl: HTMLElement | null = null
  private approvalEl: HTMLElement | null = null
  private codeBox: HTMLElement
  private codePreview: HTMLElement
  private overflowSidebarBtn: HTMLButtonElement | null = null
  private bodyEl: HTMLElement | null = null
  private currentCode = ''
  private streamMarkdown = ''
  private options: QuickCardOptions
  private isCollapsingState = false
  private collapseTimer: ReturnType<typeof setTimeout> | null = null
  private pendingApprovalResolve: ((approved: boolean) => void) | null = null
  private activeUpgradeBanner: UpgradeBannerHandle | null = null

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
    this.statusTextEl = this.element.querySelector('.quick-card-status-text') as HTMLElement | null
    this.toolsEl = this.element.querySelector('.quick-card-tools') as HTMLElement | null
    this.approvalEl = this.element.querySelector('.quick-card-approval') as HTMLElement | null
    this.codeBox = this.element.querySelector('.live-code-box') || document.createElement('div')
    this.codePreview = this.element.querySelector('.live-code-content') || document.createElement('pre')
    this.overflowSidebarBtn = this.element.querySelector<HTMLButtonElement>('[data-action="open-full-sidebar"]')

    const bodyShell = this.element.querySelector<HTMLElement>('.quick-card-body-shell')
    if (bodyShell) {
      ensureScrollIndicator(bodyShell, { classPrefix: 'vws' })
    } else if (this.bodyEl) {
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
      this.activeUpgradeBanner?.cancel()
      this.activeUpgradeBanner = null
      this.resolvePendingApproval(false)
      this.collapseCard('close')
    })

    this.element.querySelector('[data-action="minimize-card"]')?.addEventListener('click', (e) => {
      e.stopPropagation()
      this.collapseCard('pill')
    })

    if (!IS_STORE_BUILD) {
      this.element.querySelector('[data-action="run-code"]')?.addEventListener('click', () => {
        void this.handleRunLiveCode()
      })

      this.element.querySelector('[data-action="undo-code"]')?.addEventListener('click', () => {
        this.handleUndoLiveCode()
      })
    }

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
    const statusTarget = this.statusTextEl ?? this.statusEl
    if (this.statusEl && !this.statusEl.classList.contains('hidden') && statusTarget?.textContent?.trim()) return true
    if (this.toolsEl && !this.toolsEl.classList.contains('hidden') && this.toolsEl.childElementCount > 0) return true
    if (this.approvalEl && !this.approvalEl.classList.contains('hidden') && this.approvalEl.childElementCount > 0) return true
    if (this.activeUpgradeBanner) return true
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
    this.activeUpgradeBanner?.cancel()
    this.activeUpgradeBanner = null
    this.streamMarkdown = ''
    this.streamContainer.replaceChildren()
    this.setProgress(null)
    this.setStatus('')
    this.clearTools()
    this.resolvePendingApproval(false)
    this.codeBox.classList.add('hidden')
    this.overflowSidebarBtn?.classList.add('hidden')
    this.currentCode = ''
  }

  /**
   * Update live thinking / phase status row inside the card content body.
   */
  setStatus(text: string): void {
    if (!this.statusEl) return
    const trimmed = text.trim()
    if (!trimmed) {
      this.setProgress(null)
    }
    if (this.statusTextEl) {
      this.statusTextEl.textContent = trimmed
    } else {
      this.statusEl.textContent = trimmed
    }
    const hasProgress = Boolean(this.progressWrapEl && !this.progressWrapEl.hidden)
    this.statusEl.classList.toggle('hidden', !trimmed && !hasProgress)
    if (this.bodyEl) {
      refreshScrollIndicator(this.bodyEl)
    }
  }

  /**
   * Render or hide a download / cold-start progress bar inside the Floating Pill Quick Card.
   * @param percent Progress percentage in `[0, 100]`, or `null` to hide
   * @param label Optional status label displayed above the progress bar
   */
  setProgress(percent: number | null, label?: string): void {
    if (!this.statusEl) return
    if (typeof percent !== 'number' || !Number.isFinite(percent)) {
      if (this.progressWrapEl) {
        this.progressWrapEl.hidden = true
      }
      const hasText = Boolean((this.statusTextEl ?? this.statusEl).textContent?.trim())
      if (!hasText) {
        this.statusEl.classList.add('hidden')
      }
      return
    }

    this.show()
    if (!this.progressWrapEl || !this.progressFillEl) {
      const wrap = document.createElement('div')
      wrap.className = 'quick-card-progress'
      wrap.dataset.role = 'quick-card-progress'
      wrap.setAttribute('role', 'progressbar')
      wrap.setAttribute('aria-valuemin', '0')
      wrap.setAttribute('aria-valuemax', '100')
      wrap.style.flex = '0 0 100%'
      wrap.style.width = '100%'
      wrap.style.marginTop = '6px'

      const track = document.createElement('div')
      track.style.height = '6px'
      track.style.width = '100%'
      track.style.overflow = 'hidden'
      track.style.borderRadius = '999px'
      track.style.background = 'rgba(148, 163, 184, 0.22)'

      const fill = document.createElement('div')
      fill.dataset.role = 'quick-card-progress-fill'
      fill.style.height = '100%'
      fill.style.width = '0%'
      fill.style.borderRadius = '999px'
      fill.style.background = 'linear-gradient(90deg, #38bdf8 0%, #3b82f6 52%, #6366f1 100%)'
      fill.style.transition = 'width 200ms ease-out'

      track.appendChild(fill)
      wrap.appendChild(track)
      this.statusEl.style.flexWrap = 'wrap'
      this.statusEl.appendChild(wrap)
      this.progressWrapEl = wrap
      this.progressFillEl = fill
    }

    const clamped = Math.max(0, Math.min(100, Math.round(percent)))
    if (label && this.statusTextEl) {
      this.statusTextEl.textContent = label
    }
    this.progressWrapEl.hidden = false
    this.progressWrapEl.setAttribute('aria-valuenow', String(clamped))
    this.progressFillEl.style.width = `${clamped}%`
    this.statusEl.classList.remove('hidden')
    if (this.bodyEl) {
      refreshScrollIndicator(this.bodyEl)
    }
  }

  /**
   * Clear tool invocation chips.
   */
  clearTools(): void {
    if (!this.toolsEl) return
    this.toolsEl.replaceChildren()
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
      chip.className = 'quick-card-tool-chip inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono text-mm-caption'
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
   * Show a 10-second non-blocking countdown banner recommending upgrade from a compact L1 model
   * to a higher-capability L2 model when the user's request retrieves L2-only tools.
   * @param targetLabel Display label of the recommended L2 model
   * @param level Complexity level (`complex` or `multi_step`)
   * @param countdownSeconds Countdown duration before auto-continuing on the current model
   * @returns User decision (`switch`, `continue`, or `cancelled`)
   */
  async showUpgradeCountdownBanner(targetLabel: string, level: TaskComplexityLevel = 'complex', countdownSeconds = 10): Promise<UpgradeBannerDecision> {
    this.show()
    const host = this.bodyEl ?? this.element
    this.activeUpgradeBanner?.cancel()
    const banner = mountUpgradeCountdownBanner(host, {
      targetLabel,
      level,
      countdownSeconds,
    })
    banner.element.classList.remove('mx-3', 'mt-2')
    banner.element.classList.add('mb-2')
    if (host.firstChild && host.firstChild !== banner.element) {
      host.insertBefore(banner.element, host.firstChild)
    }
    this.activeUpgradeBanner = banner
    if (this.bodyEl) {
      refreshScrollIndicator(this.bodyEl)
    }
    const decision = await banner.promise
    if (this.activeUpgradeBanner === banner) {
      this.activeUpgradeBanner = null
    }
    if (this.bodyEl) {
      refreshScrollIndicator(this.bodyEl)
    }
    return decision
  }

  /**
   * Render an inline natural-language approval banner inside the Quick Card (no raw JSON/code).
   * Resolves with true if user allows, false if denied or superseded.
   */
  showApprovalPrompt(tool: string, params: Record<string, unknown>): Promise<boolean> {
    this.show()
    if (!this.approvalEl) {
      return Promise.resolve(false)
    }

    this.resolvePendingApproval(false)

    const isZh = currentLocale() === 'zh'
    const promptCopy = formatHumanApprovalPrompt(tool, params, isZh)

    this.approvalEl.replaceChildren()
    this.approvalEl.classList.remove('hidden')

    const header = document.createElement('div')
    header.className = 'quick-card-approval-title text-[12.5px] font-semibold'
    header.textContent = promptCopy.title

    const desc = document.createElement('p')
    desc.className = 'quick-card-approval-desc m-0 text-mm-body leading-[1.5]'
    desc.textContent = promptCopy.description

    const actions = document.createElement('div')
    actions.className = 'quick-card-approval-actions mt-1 flex justify-end gap-2'

    const allowBtn = document.createElement('button')
    allowBtn.type = 'button'
    allowBtn.className = 'btn-approval-allow rounded-lg border-0 bg-mm-accent px-3.5 py-[5px] text-mm-ui font-medium text-white cursor-pointer'
    allowBtn.textContent = isZh ? '允许' : 'Allow'

    const denyBtn = document.createElement('button')
    denyBtn.type = 'button'
    denyBtn.className = 'btn-approval-deny rounded-lg border-0 px-3.5 py-[5px] text-mm-ui font-medium cursor-pointer'
    denyBtn.textContent = isZh ? '拒绝' : 'Deny'

    actions.append(denyBtn, allowBtn)
    this.approvalEl.append(header, desc)
    if (promptCopy.detail) {
      const detail = document.createElement('div')
      detail.className = 'quick-card-approval-detail rounded-lg px-2.5 py-1.5 text-[12.5px] leading-[1.45] break-all'
      detail.textContent = promptCopy.detail
      this.approvalEl.append(detail)
    }
    this.approvalEl.append(actions)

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
      this.approvalEl.replaceChildren()
    }
    const resolver = this.pendingApprovalResolve
    this.pendingApprovalResolve = null
    resolver?.(approved)
  }

  /**
   * Update streamed text output, render sanitized Markdown, and detect embedded executable JavaScript blocks.
   * @param fullText Cumulative response text from LLM stream
   */
  updateStream(fullText: string): void {
    this.streamMarkdown = fullText
    GME_setInnerHTML(this.streamContainer, renderAgentMarkdownToHtml(fullText))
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
    if (IS_STORE_BUILD || !this.currentCode) return

    const runBtn = this.element.querySelector<HTMLButtonElement>('[data-action="run-code"]')
    if (runBtn) runBtn.textContent = t('agent.running')

    const result = await executeInPageSandbox(this.currentCode)

    if (runBtn) {
      runBtn.textContent = result.ok ? t('agent.runCompleted') : t('agent.runFailed')
      setTimeout(() => {
        runBtn.textContent = t('agent.runOnPage')
      }, 2500)
    }

    let extra = ''
    if (result.logs.length > 0) {
      extra += `\n\n**[Logs]**\n\`\`\`\n${result.logs.join('\n')}\n\`\`\``
    }
    if (!result.ok && result.error) {
      extra += `\n\n**[Error]**: ${result.error}`
    }
    if (extra) {
      this.streamMarkdown += extra
      GME_setInnerHTML(this.streamContainer, renderAgentMarkdownToHtml(this.streamMarkdown))
    }

    if (this.bodyEl) {
      refreshScrollIndicator(this.bodyEl)
    }
  }

  private handleUndoLiveCode(): void {
    if (IS_STORE_BUILD) return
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

function readStringParam(params: Record<string, unknown>, ...keys: string[]): string {
  for (const key of keys) {
    const val = params[key]
    if (typeof val === 'string' && val.trim()) {
      return val.trim()
    }
  }
  return ''
}

function formatReadableValue(val: unknown, maxLen = 80): string {
  if (typeof val === 'string') return val.length > maxLen ? `${val.slice(0, maxLen)}…` : val
  if (typeof val === 'number' || typeof val === 'boolean') return String(val)
  return ''
}

function formatFriendlyToolLabel(tool: string, isZh: boolean): string {
  const lower = tool.toLowerCase()
  if (/(goto|navigate|open_admin)/.test(lower)) return isZh ? '跳转页面' : 'Navigate'
  if (/set_theme/.test(lower)) return isZh ? '切换主题' : 'Switch theme'
  if (/set_locale/.test(lower)) return isZh ? '切换语言' : 'Switch language'
  if (/popup_dismiss/.test(lower)) return isZh ? '关闭弹窗' : 'Close popup'
  if (/tabs_manage/.test(lower)) return isZh ? '管理标签页' : 'Manage tabs'
  if (/agent_drawer/.test(lower)) return isZh ? '开关侧栏' : 'Toggle sidebar'
  if (/click/.test(lower)) return isZh ? '点击页面元素' : 'Click element'
  if (/fill/.test(lower)) return isZh ? '填写表单内容' : 'Fill input'
  if (/form_select/.test(lower)) return isZh ? '选择下拉选项' : 'Select option'
  if (/keyboard_press/.test(lower)) return isZh ? '模拟按键' : 'Press key'
  if (/scroll/.test(lower)) return isZh ? '滚动页面' : 'Scroll page'
  if (/scripts_toggle/.test(lower)) return isZh ? '启停脚本' : 'Toggle script'
  if (/scripts_upsert/.test(lower)) return isZh ? '修改脚本' : 'Update script'
  if (/rules_upsert/.test(lower)) return isZh ? '配置 URL 规则' : 'Bind URL rule'
  if (/rules_delete/.test(lower)) return isZh ? '删除 URL 规则' : 'Delete URL rule'
  if (/skills_toggle/.test(lower)) return isZh ? '启停技能' : 'Toggle skill'
  if (/skills_upsert/.test(lower)) return isZh ? '修改技能' : 'Update skill'
  if (/config_update/.test(lower)) return isZh ? '更新配置' : 'Update settings'
  if (/delete/.test(lower)) return isZh ? '删除内容' : 'Delete item'
  return tool
    .replace(/^vws\.page\./, '')
    .replace(/^mm_/, '')
    .replace(/_/g, ' ')
}

function formatThemeLabel(value: string, isZh: boolean): string {
  if (value === 'dark') return isZh ? '深色模式' : 'Dark mode'
  if (value === 'light') return isZh ? '浅色模式' : 'Light mode'
  if (value === 'auto') return isZh ? '跟随系统' : 'System'
  return value
}

/**
 * Convert a tool approval call into natural, user-facing prose without exposing raw JSON or code.
 */
function formatHumanApprovalPrompt(tool: string, params: Record<string, unknown>, isZh: boolean): { title: string; description: string; detail?: string } {
  const lower = tool.toLowerCase()
  const title = isZh ? '需要你的确认' : 'Confirmation needed'

  // Navigation tools
  if (lower === 'mm_nav_goto' || lower === 'page_navigate' || lower === 'app_navigate' || lower === 'ext_open_admin') {
    const action = readStringParam(params, 'action')
    if (lower === 'page_navigate' && action === 'reload') {
      return { title, description: isZh ? '即将刷新当前页面，是否继续？' : 'About to reload the current page. Continue?' }
    }
    if (lower === 'page_navigate' && action === 'back') {
      return { title, description: isZh ? '即将返回上一页，是否继续？' : 'About to go back to the previous page. Continue?' }
    }
    if (lower === 'page_navigate' && action === 'forward') {
      return { title, description: isZh ? '即将前进到下一页，是否继续？' : 'About to go forward to the next page. Continue?' }
    }
    const target = readStringParam(params, 'path', 'url', 'view', 'page')
    if (target) {
      return {
        title,
        description: isZh ? '即将跳转到以下地址，是否允许？' : 'Allow navigating to this address?',
        detail: target,
      }
    }
    return { title, description: isZh ? '即将执行页面跳转，是否允许？' : 'Allow navigating to another page?' }
  }

  // Tab management
  if (lower === 'tabs_manage') {
    const action = readStringParam(params, 'action')
    const url = readStringParam(params, 'url')
    if (action === 'close') {
      return { title, description: isZh ? '即将关闭当前或指定标签页，是否允许？' : 'Allow closing the tab?' }
    }
    if (url) {
      return {
        title,
        description: isZh ? '即将在新标签页中打开以下地址，是否允许？' : 'Allow opening this address in a new tab?',
        detail: url,
      }
    }
  }

  // Theme & locale
  if (lower === 'mm_ui_set_theme' || lower === 'app_set_theme') {
    const mode = readStringParam(params, 'preference', 'mode', 'theme')
    const modeLabel = mode ? formatThemeLabel(mode, isZh) : ''
    return {
      title,
      description: isZh ? `即将切换界面主题${modeLabel ? `为「${modeLabel}」` : ''}，是否允许？` : `Allow switching the theme${modeLabel ? ` to ${modeLabel}` : ''}?`,
    }
  }
  if (lower === 'mm_ui_set_locale') {
    const pref = readStringParam(params, 'preference', 'locale')
    const label = pref === 'zh' ? '中文' : pref === 'en' ? 'English' : isZh ? '自动' : 'Auto'
    return {
      title,
      description: isZh ? `即将将界面语言切换为「${label}」，是否允许？` : `Allow switching the language to ${label}?`,
    }
  }

  // Popup dismiss
  if (lower.endsWith('popup_dismiss')) {
    const label = readStringParam(params, 'label')
    return {
      title,
      description: isZh ? `即将关闭当前页面弹窗${label ? `（「${label}」）` : ''}，是否允许？` : `Allow closing the visible popup${label ? ` ("${label}")` : ''}?`,
    }
  }

  // Sidebar drawer
  if (lower === 'mm_agent_drawer') {
    const action = readStringParam(params, 'action')
    const actZh = action === 'open' ? '打开' : action === 'close' ? '收起' : '切换'
    const actEn = action === 'open' ? 'open' : action === 'close' ? 'close' : 'toggle'
    return {
      title,
      description: isZh ? `即将${actZh}右侧 Kiki 侧栏，是否允许？` : `Allow Kiki to ${actEn} the sidebar drawer?`,
    }
  }

  // Click / fill / key / scripts / skills
  if (lower.endsWith('click')) {
    const target = readStringParam(params, 'label', 'text', 'selector')
    return {
      title,
      description: isZh ? '即将点击页面上的目标元素，是否允许？' : 'Allow clicking an element on this page?',
      ...(target ? { detail: target } : {}),
    }
  }
  if (lower.endsWith('fill')) {
    const target = readStringParam(params, 'label', 'selector')
    return {
      title,
      description: isZh ? '即将在页面输入框中填写内容，是否允许？' : 'Allow entering text into a field on this page?',
      ...(target ? { detail: target } : {}),
    }
  }
  if (lower.includes('scripts_toggle') || lower.includes('skills_toggle')) {
    const isScript = lower.includes('scripts_')
    const enabled = typeof params.enabled === 'boolean' ? params.enabled : undefined
    const name = readStringParam(params, 'name', 'file', 'scriptKey', 'id')
    const verbZh = enabled === true ? '启用' : enabled === false ? '停用' : '切换'
    const verbEn = enabled === true ? 'enable' : enabled === false ? 'disable' : 'toggle'
    return {
      title,
      description: isZh ? `即将${verbZh}${isScript ? '脚本' : '技能'}，是否允许？` : `Allow Kiki to ${verbEn} this ${isScript ? 'script' : 'skill'}?`,
      ...(name ? { detail: name } : {}),
    }
  }

  if (lower === 'ext_rules_upsert') {
    const wildcard = readStringParam(params, 'wildcard')
    const script = readStringParam(params, 'script')
    return {
      title,
      description: isZh ? '即将配置 URL 匹配规则以绑定脚本执行范围，是否允许？' : 'Allow binding a URL matching rule for this script?',
      ...(wildcard || script ? { detail: [wildcard, script].filter(Boolean).join(' → ') } : {}),
    }
  }
  if (lower === 'ext_rules_delete') {
    const detail = [readStringParam(params, 'wildcard'), readStringParam(params, 'script'), readStringParam(params, 'id')].filter(Boolean).join(' · ')
    return {
      title,
      description: isZh ? '即将删除 URL 匹配规则，是否允许？' : 'Allow deleting this URL matching rule?',
      ...(detail ? { detail } : {}),
    }
  }

  // Natural-language fallback (compact human lines, never JSON code)
  const friendly = formatFriendlyToolLabel(tool, isZh)
  const summaryParts = Object.entries(params)
    .map(([, val]) => formatReadableValue(val))
    .filter(Boolean)
    .slice(0, 2)
  return {
    title,
    description: isZh ? `即将执行「${friendly}」操作，是否允许？` : `Allow Kiki to perform "${friendly}"?`,
    ...(summaryParts.length > 0 ? { detail: summaryParts.join(' · ') } : {}),
  }
}
