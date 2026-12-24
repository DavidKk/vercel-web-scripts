/**
 * Injected dock-right Kiki Agent drawer (<vws-agent-drawer>).
 * Shares its UI shell, Markdown renderer, Thinking card, empty state, and CSS design tokens
 * with Chrome's native Side Panel via `@shared/agent/sidebar-view`, running inside Shadow DOM
 * so automated `/browser` Agents can inspect and debug Kiki when the debug setting is enabled.
 */

import { runUnifiedAgentLoop } from '@shared/agent/agent-loop'
import { BROWSER_AI_MODEL_ID, BROWSER_AI_MODEL_NAME, generateBrowserAiTurn } from '@shared/agent/browser-ai-client'
import { generateBrowserLocalTurn } from '@shared/agent/browser-local-client'
import { AGENT_EXTENSION_TOOLS, AGENT_MAINTENANCE_PRINCIPLE, isBuiltinAgentToolName } from '@shared/agent/extension-tools'
import { LOCAL_BROWSER_MODELS } from '@shared/agent/local-models'
import { isModelAllowed } from '@shared/agent/model-filter'
import { getActiveModelProfile, parseModelProfiles, setActiveModelProfile, upsertModelProfile } from '@shared/agent/model-profiles'
import { streamOpenApiChat } from '@shared/agent/openapi-client'
import { getModelPreset } from '@shared/agent/presets'
import { buildProfileModelSelectOptions, QuickModelPopoverController } from '@shared/agent/quick-model-popover'
import { appendSharedAgentMessage, readSharedAgentSessions, type SharedAgentSession, subscribeSharedAgentSessions } from '@shared/agent/shared-sessions'
import {
  type AgentThinkingOutcome,
  buildInjectedDrawerShellHtml,
  createSidebarMessageElement,
  createSidebarThinkingCard,
  finalizeSidebarThinkingCard,
  mountUpgradeCountdownBanner,
  updateSidebarThinkingCard,
  type UpgradeBannerHandle,
} from '@shared/agent/sidebar-view'
import sidebarStyles from '@shared/agent/sidebar-view/sidebar.css?raw'
import { COMPACT_SYSTEM_PROMPT_BODY, resolveEffectivePromptMode } from '@shared/agent/system-prompt'
import { shouldSuggestModelUpgrade, type TaskComplexityLevel } from '@shared/agent/task-complexity'
import { lookupToolCatalogEntry } from '@shared/agent/tool-catalog'
import { formatCompactToolSignature } from '@shared/agent/tool-code-parser'
import { executeMagkyDiscoverTools, MAGKY_DISCOVER_TOOL_DEFINITION, MAGKY_DISCOVER_TOOL_NAME } from '@shared/agent/tool-discovery'
import { selectActiveToolsAsync } from '@shared/agent/tool-pruning'
import type { AgentChatMessage, AgentToolDefinition, ModelChannelStore } from '@shared/agent/types'
import { fetchExtensionActiveChannelModels, loadWebModelProfiles, saveWebModelProfiles, subscribeWebModelProfiles } from '@shared/agent/web-storage-client'
import { t } from '@shared/i18n'
import { recordAgentTrace } from '@shared/logging/agentTraceStore'
import type { AgentTraceToolExecution } from '@shared/logging/types'

import { applyShadowStyles, GME_setInnerHTML } from '../../helpers/safe-inner-html'
import {
  callAgentTool,
  executeDirectPageWebMcpTool,
  executePageWebMcpToolViaBridge,
  type ListedPageWebMcpTool,
  listPageWebMcpToolsViaBridge,
  streamAgentTurnViaBridge,
} from './agent-bridge-client'
import { KIKI_IDLE_SPRITE_DATA_URL, KIKI_WORKING_SPRITE_DATA_URL } from './kiki-sprites'

const DRAWER_TAG = 'vws-agent-drawer'
const WIDTH_KEY = 'magickmonkey.injectedDrawerWidth'
const BROWSER_AI_OPTION_ID = 'browser-ai::gemini-nano'

interface DrawerMessage {
  id: string
  role: 'user' | 'assistant' | 'error'
  content: string
}

interface ModelOption {
  value: string
  label: string
  provider: string
  model: string
  channelId?: string
  serverBacked?: boolean
}

function readDrawerWidth(): number {
  try {
    const raw = Number(window.localStorage.getItem(WIDTH_KEY))
    if (Number.isFinite(raw) && raw >= 320 && raw <= 680) return raw
  } catch {
    // ignore
  }
  return 390
}

function saveDrawerWidth(width: number): void {
  try {
    window.localStorage.setItem(WIDTH_KEY, String(Math.round(width)))
  } catch {
    // ignore
  }
}

function detectTheme(): 'light' | 'dark' {
  if (typeof document === 'undefined') return 'light'
  const attr = document.documentElement.dataset.theme
  if (attr === 'dark' || attr === 'light') return attr
  if (document.documentElement.classList.contains('dark')) return 'dark'
  return window.matchMedia?.('(prefers-color-scheme: dark)')?.matches ? 'dark' : 'light'
}

function resolveQuickPromptText(promptKey: string): string {
  if (promptKey === 'sidepanel.quickAnalyzePrompt') return t('sidepanel.quickAnalyzePrompt')
  if (promptKey === 'sidepanel.quickToolsPrompt') return t('sidepanel.quickToolsPrompt')
  if (promptKey === 'sidepanel.quickRulesPrompt') return t('sidepanel.quickRulesPrompt')
  return promptKey
}

export class VwsAgentDrawerElement extends HTMLElement {
  private shadow: ShadowRoot
  private drawerEl: HTMLElement | null = null
  private chatStageEl: HTMLElement | null = null
  private chatLogEl: HTMLElement | null = null
  private emptyAvatarEl: HTMLImageElement | null = null
  private inputEl: HTMLTextAreaElement | null = null
  private statusEl: HTMLElement | null = null
  private sendBtnEl: HTMLButtonElement | null = null
  private stopBtnEl: HTMLButtonElement | null = null
  private sessionPickerEl: HTMLElement | null = null
  private sessionTriggerEl: HTMLButtonElement | null = null
  private sessionMenuEl: HTMLElement | null = null
  private modelPickerEl: HTMLElement | null = null
  private modelTriggerEl: HTMLButtonElement | null = null
  private modelLabelEl: HTMLElement | null = null
  private modelMenuEl: HTMLElement | null = null
  private modelPopoverTriggerEl: HTMLButtonElement | null = null
  private modelPopoverCtrl: QuickModelPopoverController | null = null
  private remoteModelsByProfileId = new Map<string, Array<{ id: string; name: string }>>()
  private loadingPopoverModels = false

  private isOpen = false
  private isRunning = false
  private abortController: AbortController | null = null
  private store: ModelChannelStore | null = null
  private options: ModelOption[] = []
  private serverModels: ModelOption[] = []
  private selectedValue = BROWSER_AI_OPTION_ID
  private userSelectedModel = false
  private sessionId = `drawer_${Date.now()}`
  private sessions: SharedAgentSession[] = []
  private messages: DrawerMessage[] = []
  private unsubscribeSessions: (() => void) | null = null
  private unsubscribeModels: (() => void) | null = null
  private themeObserver: MutationObserver | null = null
  private outsideClickListener: ((event: MouseEvent) => void) | null = null
  private thinkingCardEl: HTMLElement | null = null
  private thinkingStartedAt = 0
  private suppressSessionSyncUntil = 0
  private activeUpgradeBanner: UpgradeBannerHandle | null = null
  private savedHtmlMarginRight: string | null = null
  private savedHtmlTransition: string | null = null

  constructor() {
    super()
    this.shadow = this.attachShadow({ mode: 'open' })
  }

  connectedCallback(): void {
    this.renderShell()
    this.syncTheme()
    this.bindEvents()
    this.hydrateSessions()
    void this.loadModels()
    this.syncComposerSendState()

    this.themeObserver = new MutationObserver(() => this.syncTheme())
    this.themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class'] })

    this.unsubscribeSessions = subscribeSharedAgentSessions((snapshot) => {
      if (!snapshot) return
      this.sessions = snapshot.sessions
      this.renderSessionMenu()
      const active = snapshot.sessions.find((s) => s.sessionId === this.sessionId)
      if (!active || this.isRunning || Date.now() < this.suppressSessionSyncUntil) return
      if (active.messages.length === this.messages.length && active.messages.every((m, i) => m.id === this.messages[i]?.id && m.content === this.messages[i]?.content)) {
        return
      }
      this.messages = active.messages.map((m) => ({ id: m.id, role: m.role, content: m.content }))
      this.renderMessages()
    })

    this.unsubscribeModels = subscribeWebModelProfiles((store) => {
      this.store = store
      this.rebuildModelOptions()
    })

    this.outsideClickListener = (event: MouseEvent) => {
      const path = event.composedPath()
      if (this.sessionPickerEl && !path.includes(this.sessionPickerEl)) {
        this.setSessionMenuOpen(false)
      }
      if (this.modelPickerEl && !path.includes(this.modelPickerEl)) {
        this.setModelMenuOpen(false)
      }
    }
    this.shadow.addEventListener('click', this.outsideClickListener as EventListener)
  }

  disconnectedCallback(): void {
    this.modelPopoverCtrl?.destroy()
    this.modelPopoverCtrl = null
    this.activeUpgradeBanner?.cancel()
    this.activeUpgradeBanner = null
    this.restoreHostLayoutPush()
    this.abortController?.abort()
    this.unsubscribeSessions?.()
    this.unsubscribeModels?.()
    this.themeObserver?.disconnect()
    if (this.outsideClickListener) {
      this.shadow.removeEventListener('click', this.outsideClickListener as EventListener)
      this.outsideClickListener = null
    }
  }

  private applyHostLayoutPush(width: number, immediate = false): void {
    if (typeof document === 'undefined' || !document.documentElement) return
    const root = document.documentElement
    if (this.savedHtmlMarginRight === null) {
      this.savedHtmlMarginRight = root.style.marginRight
      this.savedHtmlTransition = root.style.transition
    }
    root.style.transition = immediate ? 'none' : 'margin-right 0.2s cubic-bezier(0.22, 1, 0.36, 1)'
    root.style.marginRight = `${Math.round(width)}px`
  }

  private restoreHostLayoutPush(): void {
    if (typeof document === 'undefined' || !document.documentElement) return
    if (this.savedHtmlMarginRight === null) return
    const root = document.documentElement
    root.style.transition = 'margin-right 0.2s cubic-bezier(0.22, 1, 0.36, 1)'
    root.style.marginRight = this.savedHtmlMarginRight
    const savedTransition = this.savedHtmlTransition ?? ''
    setTimeout(() => {
      if (!this.isOpen) {
        root.style.transition = savedTransition
      }
    }, 220)
    this.savedHtmlMarginRight = null
    this.savedHtmlTransition = null
  }

  open(): void {
    this.isOpen = true
    this.hidden = false
    this.syncTheme()
    const width = readDrawerWidth()
    if (this.drawerEl) {
      this.drawerEl.style.width = `${width}px`
      requestAnimationFrame(() => this.drawerEl?.classList.add('is-open'))
    }
    this.applyHostLayoutPush(width)
    this.notifyPillVisibility(true)
    setTimeout(() => this.inputEl?.focus(), 60)
  }

  close(): void {
    this.isOpen = false
    this.modelPopoverCtrl?.close()
    this.setSessionMenuOpen(false)
    this.setModelMenuOpen(false)
    this.drawerEl?.classList.remove('is-open')
    this.restoreHostLayoutPush()
    setTimeout(() => {
      if (!this.isOpen) this.hidden = true
    }, 180)
    this.notifyPillVisibility(false)
  }

  toggle(): void {
    if (this.isOpen) this.close()
    else this.open()
  }

  getIsOpen(): boolean {
    return this.isOpen
  }

  /**
   * Debug preview helper for inspecting the upgrade countdown banner styles inside the drawer.
   */
  previewUpgradeBanner(level: TaskComplexityLevel = 'complex', countdownSeconds = 10): void {
    this.open()
    if (!this.chatLogEl) return
    if (this.chatStageEl) {
      this.chatStageEl.dataset.empty = 'false'
    }
    this.activeUpgradeBanner?.cancel()
    const target = this.serverModels[0]?.label || this.options.find((o) => o.provider !== 'browser-ai' && o.provider !== 'browser-local')?.label || 'DeepSeek · deepseek-chat'
    const banner = mountUpgradeCountdownBanner(this.chatLogEl, {
      targetLabel: target,
      level,
      countdownSeconds,
    })
    this.activeUpgradeBanner = banner
    this.chatLogEl.scrollTop = this.chatLogEl.scrollHeight
    void banner.promise.then(() => {
      if (this.activeUpgradeBanner === banner) {
        this.activeUpgradeBanner = null
      }
      if (this.messages.length === 0 && this.chatStageEl && !this.isRunning && this.chatLogEl && this.chatLogEl.children.length === 0) {
        this.chatStageEl.dataset.empty = 'true'
      }
    })
  }

  clearUpgradeBannerPreview(): void {
    this.activeUpgradeBanner?.cancel()
    this.activeUpgradeBanner = null
    if (this.messages.length === 0 && this.chatStageEl && !this.isRunning) {
      this.chatStageEl.dataset.empty = 'true'
    }
  }

  /**
   * Instant zero-LLM UI debug presets for inspecting every sidebar state without invoking an Agent.
   */
  applyUiDebugPreset(preset: DrawerUiDebugPreset): void {
    this.open()
    this.activeUpgradeBanner?.cancel()
    this.activeUpgradeBanner = null
    this.thinkingCardEl = null

    if (preset === 'clear' || preset === 'empty') {
      this.messages = []
      this.renderMessages()
      return
    }
    if (preset === 'upgrade-multi') {
      this.previewUpgradeBanner('multi_step', 10)
      return
    }
    if (preset === 'upgrade-complex') {
      this.previewUpgradeBanner('complex', 10)
      return
    }
    if (preset === 'thinking-running') {
      this.messages = [{ id: 'dbg_u1', role: 'user', content: '检查当前页面的标签页和可用工具' }]
      this.renderMessages()
      this.startThinkingCard()
      this.pushThinkingLine('Listing open tabs…')
      this.pushThinkingLine('Discovering WebMCP tools (38)…')
      return
    }
    if (preset === 'thinking-done') {
      this.messages = [{ id: 'dbg_u1', role: 'user', content: '把页面切到深色主题' }]
      this.renderMessages()
      const card = createSidebarThinkingCard()
      updateSidebarThinkingCard(card, 'Running app_set_theme…')
      updateSidebarThinkingCard(card, 'app_set_theme done')
      finalizeSidebarThinkingCard(card, 'done', Date.now() - 4200, Date.now())
      this.chatLogEl?.appendChild(card)
      this.appendMessageNode({ id: 'dbg_a1', role: 'assistant', content: '好的，已切换到深色主题。' })
      return
    }
    if (preset === 'thinking-error') {
      this.messages = [{ id: 'dbg_u1', role: 'user', content: '调用未配置的云端模型' }]
      this.renderMessages()
      const card = createSidebarThinkingCard()
      updateSidebarThinkingCard(card, 'Connecting to model…')
      updateSidebarThinkingCard(card, '401 Unauthorized: API key missing')
      finalizeSidebarThinkingCard(card, 'error', Date.now() - 1300, Date.now())
      this.chatLogEl?.appendChild(card)
      this.appendMessageNode({ id: 'dbg_e1', role: 'error', content: '模型鉴权失败，请检查模型渠道配置。' })
      return
    }
    if (preset === 'markdown-sample') {
      this.messages = [
        { id: 'dbg_u1', role: 'user', content: '总结一下当前页面支持的能力' },
        {
          id: 'dbg_a1',
          role: 'assistant',
          content: [
            '### 当前可用能力',
            '',
            '- **DOM 操作**：查找节点、读取文本、关闭弹窗',
            '- **标签页管理**：列出 / 切换 / 新建标签页',
            '',
            '```js',
            "GME_info('WebScript ok!')",
            '```',
            '',
            '| 工具 | 优先级 | 说明 |',
            '| --- | --- | --- |',
            '| `dom_find` | P0 | 按选择器查找元素 |',
            '| `tabs_manage` | P1 | 管理浏览器标签页 |',
          ].join('\n'),
        },
      ]
      this.renderMessages()
    }
  }

  private notifyPillVisibility(drawerOpen: boolean): void {
    window.dispatchEvent(new CustomEvent('vws:drawer_state', { detail: { open: drawerOpen } }))
    const pill = document.querySelector('vws-agent-pill') as HTMLElement | null
    if (pill) {
      pill.style.display = drawerOpen ? 'none' : ''
    }
  }

  private syncTheme(): void {
    this.setAttribute('data-theme', detectTheme())
    this.modelPopoverCtrl?.update()
  }

  private renderShell(): void {
    applyShadowStyles(this.shadow, sidebarStyles)
    GME_setInnerHTML(this.shadow, buildInjectedDrawerShellHtml(KIKI_IDLE_SPRITE_DATA_URL))
    this.drawerEl = this.shadow.querySelector('.drawer')
    this.chatStageEl = this.shadow.querySelector('[data-ref="chat-stage"]')
    this.chatLogEl = this.shadow.querySelector('[data-ref="chat-log"]')
    this.emptyAvatarEl = this.shadow.querySelector('.mm-sidepanel-empty-avatar')
    this.inputEl = this.shadow.querySelector('[data-ref="chat-input"]')
    this.statusEl = this.shadow.querySelector('[data-ref="chat-status"]')
    this.sendBtnEl = this.shadow.querySelector('[data-action="send-chat"]')
    this.stopBtnEl = this.shadow.querySelector('[data-action="stop-chat"]')
    this.sessionPickerEl = this.shadow.querySelector('[data-ref="session-picker"]')
    this.sessionTriggerEl = this.shadow.querySelector('[data-ref="session-trigger"]')
    this.sessionMenuEl = this.shadow.querySelector('[data-ref="session-menu"]')
    this.modelPickerEl = this.shadow.querySelector('[data-ref="model-picker"]')
    this.modelTriggerEl = this.shadow.querySelector('[data-ref="model-trigger"]')
    this.modelLabelEl = this.shadow.querySelector('[data-ref="model-label"]')
    this.modelMenuEl = this.shadow.querySelector('[data-ref="model-menu"]')
    this.modelPopoverTriggerEl = this.shadow.querySelector('[data-ref="model-popover-trigger"]')
    if (this.modelPopoverTriggerEl) {
      this.modelPopoverCtrl = new QuickModelPopoverController({
        mountRoot: this.shadow,
        triggerEl: this.modelPopoverTriggerEl,
        side: 'bottom',
        onOpenChange: (open) => {
          if (open) this.setSessionMenuOpen(false)
        },
        onBeforeOpen: async () => {
          await this.refreshActiveProfileRemoteModels()
        },
        getState: () => this.buildQuickPopoverState(),
        onSelectChannel: async (channelId) => {
          await this.handleSelectQuickChannel(channelId)
        },
        onSelectModel: async (modelId) => {
          await this.handleSelectQuickModel(modelId)
        },
        onOpenSettings: () => this.openSettings(),
      })
    }
    this.hidden = true
  }

  private setSessionMenuOpen(open: boolean): void {
    if (!this.sessionPickerEl || !this.sessionTriggerEl || !this.sessionMenuEl) return
    if (open) {
      this.sessionPickerEl.setAttribute('open', '')
      this.sessionTriggerEl.setAttribute('aria-expanded', 'true')
      this.sessionMenuEl.hidden = false
      this.setModelMenuOpen(false)
    } else {
      this.sessionPickerEl.removeAttribute('open')
      this.sessionTriggerEl.setAttribute('aria-expanded', 'false')
      this.sessionMenuEl.hidden = true
    }
  }

  private setModelMenuOpen(open: boolean): void {
    if (!this.modelPickerEl || !this.modelTriggerEl || !this.modelMenuEl) return
    if (open) {
      this.modelPickerEl.setAttribute('open', '')
      this.modelTriggerEl.setAttribute('aria-expanded', 'true')
      this.modelMenuEl.hidden = false
      this.setSessionMenuOpen(false)
    } else {
      this.modelPickerEl.removeAttribute('open')
      this.modelTriggerEl.setAttribute('aria-expanded', 'false')
      this.modelMenuEl.hidden = true
    }
  }

  private syncComposerSendState(): void {
    if (!this.sendBtnEl) return
    const hasText = Boolean(this.inputEl?.value.trim())
    this.sendBtnEl.disabled = this.isRunning || !hasText
  }

  private openSettings(): void {
    const page = 'admin.html#agents/models'
    window.dispatchEvent(new CustomEvent('vws:open_admin_page', { detail: { page } }))
    window.postMessage({ source: 'MAGICKMONKEY_PAGE_AGENT', type: 'MAGICKMONKEY_OPEN_ADMIN', payload: { page } }, '*')
    if (window.location.protocol === 'chrome-extension:') {
      window.location.hash = '#agents/models'
    }
  }

  private bindEvents(): void {
    this.shadow.querySelector('[data-action="close"]')?.addEventListener('click', () => this.close())
    this.shadow.querySelector('[data-action="new-session"]')?.addEventListener('click', () => {
      if (this.isRunning) return
      this.sessionId = `drawer_${Date.now()}`
      this.messages = []
      this.setSessionMenuOpen(false)
      this.renderMessages()
      this.inputEl?.focus()
    })
    this.shadow.querySelector('[data-action="open-settings"]')?.addEventListener('click', () => this.openSettings())
    this.modelPopoverTriggerEl?.addEventListener('click', (e) => {
      e.stopPropagation()
      this.modelPopoverCtrl?.toggle()
    })
    this.shadow.querySelector('[data-action="native-panel"]')?.addEventListener('click', () => {
      const openFn = (globalThis as Record<string, unknown>).GME_openAgentSidePanel
      if (typeof openFn === 'function') {
        this.close()
        void (openFn as () => Promise<void>)().catch(() => undefined)
      }
    })

    this.sessionTriggerEl?.addEventListener('click', (e) => {
      e.stopPropagation()
      this.setSessionMenuOpen(this.sessionMenuEl?.hidden ?? true)
    })

    this.modelTriggerEl?.addEventListener('click', (e) => {
      e.stopPropagation()
      this.setModelMenuOpen(this.modelMenuEl?.hidden ?? true)
    })

    this.shadow.querySelectorAll<HTMLButtonElement>('[data-action="quick-prompt"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (this.isRunning || !this.inputEl) return
        const key = btn.dataset.promptKey ?? ''
        this.inputEl.value = resolveQuickPromptText(key)
        this.syncComposerSendState()
        void this.sendCurrent()
      })
    })

    this.sendBtnEl?.addEventListener('click', () => {
      if (!this.isRunning) void this.sendCurrent()
    })
    this.stopBtnEl?.addEventListener('click', () => {
      this.activeUpgradeBanner?.cancel()
      this.abortController?.abort()
    })

    this.inputEl?.addEventListener('input', () => {
      this.syncComposerSendState()
    })
    this.inputEl?.addEventListener('keydown', (e: KeyboardEvent) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault()
        if (!this.isRunning) void this.sendCurrent()
      }
    })

    const handle = this.shadow.querySelector('[data-ref="resize"]') as HTMLElement | null
    if (handle && this.drawerEl) {
      let dragging = false
      let startX = 0
      let startW = 390
      handle.addEventListener('pointerdown', (e: PointerEvent) => {
        dragging = true
        startX = e.clientX
        startW = this.drawerEl?.getBoundingClientRect().width || 390
        handle.setPointerCapture(e.pointerId)
      })
      handle.addEventListener('pointermove', (e: PointerEvent) => {
        if (!dragging || !this.drawerEl) return
        const next = Math.min(680, Math.max(320, startW + (startX - e.clientX)))
        this.drawerEl.style.width = `${next}px`
        this.applyHostLayoutPush(next, true)
      })
      const end = (e: PointerEvent) => {
        if (!dragging) return
        dragging = false
        if (handle.hasPointerCapture(e.pointerId)) handle.releasePointerCapture(e.pointerId)
        if (this.drawerEl) {
          const finalW = this.drawerEl.getBoundingClientRect().width
          saveDrawerWidth(finalW)
          this.applyHostLayoutPush(finalW)
        }
      }
      handle.addEventListener('pointerup', end)
      handle.addEventListener('pointercancel', end)
    }
  }

  private hydrateSessions(): void {
    const snap = readSharedAgentSessions()
    if (snap && snap.sessions.length > 0) {
      this.sessions = snap.sessions
      const target = snap.sessions.find((s) => s.sessionId === snap.activeSessionId) ?? snap.sessions[0]
      this.sessionId = target.sessionId
      this.messages = target.messages.map((m) => ({ id: m.id, role: m.role, content: m.content }))
    }
    this.renderSessionMenu()
    this.renderMessages()
  }

  private renderSessionMenu(): void {
    if (!this.sessionMenuEl) return
    this.sessionMenuEl.replaceChildren()
    if (this.sessions.length === 0) {
      const empty = document.createElement('div')
      empty.className = 'mm-sidepanel-session-empty'
      empty.textContent = t('sidepanel.noChats')
      this.sessionMenuEl.appendChild(empty)
      return
    }
    for (const s of this.sessions) {
      const item = document.createElement('div')
      item.className = 'mm-sidepanel-session-item'
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = 'mm-sidepanel-session-option'
      btn.setAttribute('aria-current', s.sessionId === this.sessionId ? 'true' : 'false')
      const label = document.createElement('span')
      label.className = 'mm-sidepanel-session-option-label'
      label.textContent = s.title || s.messages[0]?.content?.slice(0, 42) || t('sidepanel.newChat')
      btn.appendChild(label)
      btn.addEventListener('click', () => {
        if (this.isRunning) return
        this.sessionId = s.sessionId
        this.messages = s.messages.map((m) => ({ id: m.id, role: m.role, content: m.content }))
        this.setSessionMenuOpen(false)
        this.renderSessionMenu()
        this.renderMessages()
      })
      item.appendChild(btn)
      this.sessionMenuEl.appendChild(item)
    }
  }

  private async loadModels(): Promise<void> {
    try {
      this.store = await loadWebModelProfiles()
    } catch {
      this.store = null
    }
    if (typeof document !== 'undefined' && document.documentElement?.dataset?.magkyServerAgent === '1') {
      try {
        const res = await fetch('/api/ai/models', { credentials: 'include' })
        if (res.ok) {
          const json = (await res.json()) as {
            code?: number
            data?: { models?: Array<{ channelId: string; channelName: string; provider: string; id: string; name: string; isDefault?: boolean }> }
          }
          const list = json?.data?.models ?? []
          this.serverModels = list.slice(0, 12).map((m) => ({
            value: `server::${m.channelId}::${m.id}`,
            label: `${m.channelName} · ${m.name || m.id}`,
            provider: m.provider || 'magpie',
            model: m.id,
            channelId: m.channelId,
            serverBacked: true,
          }))
        }
      } catch {
        this.serverModels = []
      }
    }
    this.rebuildModelOptions()
  }

  private rebuildModelOptions(): void {
    const opts: ModelOption[] = [
      { value: BROWSER_AI_OPTION_ID, label: BROWSER_AI_MODEL_NAME, provider: 'browser-ai', model: BROWSER_AI_MODEL_ID },
      ...LOCAL_BROWSER_MODELS.map((m) => ({
        value: `browser-local::${m.id}`,
        label: `${m.name} (Local)`,
        provider: 'browser-local',
        model: m.id,
      })),
    ]
    if (this.store?.profiles?.length) {
      for (const p of this.store.profiles) {
        if (p.config.provider === 'browser-ai' || p.config.provider === 'browser-local') continue
        opts.push({
          value: `profile::${p.id}`,
          label: `${p.name} · ${p.config.model || p.config.provider}`,
          provider: p.config.provider,
          model: p.config.model || '',
          channelId: p.id,
        })
      }
      if (!this.userSelectedModel) {
        const active = getActiveModelProfile(this.store)
        if (active.config.provider === 'browser-ai') {
          this.selectedValue = BROWSER_AI_OPTION_ID
        } else if (active.config.provider === 'browser-local') {
          this.selectedValue = `browser-local::${active.config.model || LOCAL_BROWSER_MODELS[0].id}`
        } else {
          this.selectedValue = `profile::${active.id}`
        }
      }
    }
    for (const sm of this.serverModels) {
      if (!opts.some((o) => o.value === sm.value)) {
        opts.push(sm)
      }
    }
    this.options = opts
    if (!opts.some((o) => o.value === this.selectedValue)) {
      this.selectedValue = opts[0].value
    }
    this.renderModelMenu()
    this.modelPopoverCtrl?.update()
  }

  private async refreshActiveProfileRemoteModels(): Promise<void> {
    const store = await loadWebModelProfiles().catch(() => this.store ?? parseModelProfiles(null))
    this.store = store
    this.modelPopoverCtrl?.update()
    const active = getActiveModelProfile(store)
    if (active.config.provider === 'browser-ai' || active.config.provider === 'browser-local') {
      return
    }
    this.loadingPopoverModels = true
    this.modelPopoverCtrl?.update()
    try {
      const remote = await fetchExtensionActiveChannelModels(4000)
      if (remote && remote.length > 0) {
        this.remoteModelsByProfileId.set(active.id, remote)
      }
    } finally {
      this.loadingPopoverModels = false
      this.modelPopoverCtrl?.update()
    }
  }

  private buildQuickPopoverState() {
    const theme = this.getAttribute('data-theme') === 'dark' ? ('dark' as const) : ('light' as const)
    const store = this.store ?? parseModelProfiles(null)
    const active = getActiveModelProfile(store)
    const channels = store.profiles.map((p) => ({
      value: p.id,
      label: p.name || getModelPreset(p.config.provider).name || p.config.provider,
    }))
    const presetModels =
      active.config.provider === 'browser-ai'
        ? [{ id: BROWSER_AI_MODEL_ID, name: BROWSER_AI_MODEL_NAME }]
        : active.config.provider === 'browser-local'
          ? LOCAL_BROWSER_MODELS
          : getModelPreset(active.config.provider).models
    const remoteModels = this.remoteModelsByProfileId.get(active.id)
    const models = buildProfileModelSelectOptions(active.config.provider, active.config.model, presetModels, remoteModels, (m) => isModelAllowed(m, active.filter))
    return {
      channels,
      selectedChannelId: active.id,
      models,
      selectedModelId: active.config.model || models[0]?.value || '',
      loadingModels: this.loadingPopoverModels,
      theme,
    }
  }

  private async handleSelectQuickChannel(channelId: string): Promise<void> {
    const store = this.store ?? (await loadWebModelProfiles().catch(() => parseModelProfiles(null)))
    if (store.activeProfileId === channelId) return
    const nextStore = setActiveModelProfile(store, channelId)
    this.store = nextStore
    this.userSelectedModel = false
    this.rebuildModelOptions()
    await saveWebModelProfiles(nextStore)
    await this.refreshActiveProfileRemoteModels()
  }

  private async handleSelectQuickModel(modelId: string): Promise<void> {
    if (!modelId) return
    const store = this.store ?? (await loadWebModelProfiles().catch(() => parseModelProfiles(null)))
    const active = getActiveModelProfile(store)
    const nextStore = upsertModelProfile(store, {
      ...active,
      config: {
        ...active.config,
        model: modelId,
      },
    })
    this.store = nextStore
    this.userSelectedModel = false
    this.rebuildModelOptions()
    await saveWebModelProfiles(nextStore)
  }

  private renderModelMenu(): void {
    const selected = this.options.find((o) => o.value === this.selectedValue) ?? this.options[0]
    if (this.modelLabelEl && selected) {
      this.modelLabelEl.textContent = selected.label
    }
    if (!this.modelMenuEl) return
    this.modelMenuEl.replaceChildren()
    for (const opt of this.options) {
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = 'mm-sidepanel-model-option'
      btn.setAttribute('role', 'option')
      btn.setAttribute('aria-selected', String(opt.value === this.selectedValue))
      btn.textContent = opt.label
      btn.addEventListener('click', () => {
        this.selectedValue = opt.value
        this.userSelectedModel = true
        this.renderModelMenu()
        this.setModelMenuOpen(false)
      })
      this.modelMenuEl.appendChild(btn)
    }
  }

  private renderMessages(): void {
    if (!this.chatLogEl) return
    this.chatLogEl.replaceChildren()
    const isEmpty = this.messages.length === 0
    if (this.chatStageEl) {
      this.chatStageEl.dataset.empty = isEmpty ? 'true' : 'false'
    }
    if (isEmpty) return
    for (const msg of this.messages) {
      this.appendMessageNode(msg)
    }
    this.chatLogEl.scrollTop = this.chatLogEl.scrollHeight
  }

  private appendMessageNode(msg: DrawerMessage): void {
    if (!this.chatLogEl) return
    if (this.chatStageEl) {
      this.chatStageEl.dataset.empty = 'false'
    }
    const el = createSidebarMessageElement(msg.role, msg.content, (text) => {
      void navigator.clipboard?.writeText(text).catch(() => undefined)
    })
    el.dataset.messageId = msg.id
    this.chatLogEl.appendChild(el)
    this.chatLogEl.scrollTop = this.chatLogEl.scrollHeight
  }

  private startThinkingCard(): void {
    if (!this.chatLogEl) return
    if (this.chatStageEl) {
      this.chatStageEl.dataset.empty = 'false'
    }
    this.thinkingStartedAt = Date.now()
    this.thinkingCardEl = createSidebarThinkingCard()
    this.chatLogEl.appendChild(this.thinkingCardEl)
    this.chatLogEl.scrollTop = this.chatLogEl.scrollHeight
  }

  private pushThinkingLine(line: string): void {
    if (!line || !this.thinkingCardEl) return
    updateSidebarThinkingCard(this.thinkingCardEl, line)
    if (this.chatLogEl) {
      this.chatLogEl.scrollTop = this.chatLogEl.scrollHeight
    }
  }

  private finishThinking(outcome: AgentThinkingOutcome): void {
    if (this.thinkingCardEl) {
      finalizeSidebarThinkingCard(this.thinkingCardEl, outcome, this.thinkingStartedAt, Date.now())
      this.thinkingCardEl = null
    }
  }

  private setRunning(running: boolean): void {
    this.isRunning = running
    if (this.sendBtnEl) {
      this.sendBtnEl.hidden = running
    }
    if (this.stopBtnEl) {
      this.stopBtnEl.hidden = !running
    }
    if (this.emptyAvatarEl) {
      this.emptyAvatarEl.src = running ? KIKI_WORKING_SPRITE_DATA_URL : KIKI_IDLE_SPRITE_DATA_URL
    }
    if (this.inputEl) {
      this.inputEl.setAttribute('aria-busy', running ? 'true' : 'false')
    }
    if (this.statusEl) {
      this.statusEl.textContent = running ? 'Thinking…' : ''
    }
    this.syncComposerSendState()
  }

  private async sendCurrent(): Promise<void> {
    const text = this.inputEl?.value.trim() ?? ''
    if (!text || this.isRunning) return
    if (this.inputEl) this.inputEl.value = ''

    const userMsg: DrawerMessage = { id: `u_${Date.now()}`, role: 'user', content: text }
    this.messages.push(userMsg)
    this.appendMessageNode(userMsg)
    appendSharedAgentMessage({
      id: userMsg.id,
      sessionId: this.sessionId,
      role: 'user',
      content: userMsg.content,
      createdAt: Date.now(),
    })

    let selected = this.options.find((o) => o.value === this.selectedValue) ?? this.options[0]
    const upgradeCandidates = this.options.map((opt) => {
      const prof = opt.channelId ? this.store?.profiles.find((p) => p.id === opt.channelId) : undefined
      const hasCredentials =
        Boolean(opt.serverBacked) || opt.provider === 'browser-ai' || opt.provider === 'browser-local' || opt.provider === 'ollama' || Boolean(prof?.config.apiKey?.trim())
      return { ...opt, hasCredentials }
    })
    const suggestion = shouldSuggestModelUpgrade({
      prompt: text,
      currentProvider: selected?.provider,
      candidates: upgradeCandidates,
    })
    if (suggestion && this.chatLogEl) {
      this.activeUpgradeBanner?.cancel()
      const banner = mountUpgradeCountdownBanner(this.chatLogEl, {
        targetLabel: suggestion.targetModel.label,
        level: suggestion.assessment.level,
        countdownSeconds: 10,
      })
      this.activeUpgradeBanner = banner
      this.chatLogEl.scrollTop = this.chatLogEl.scrollHeight
      const decision = await banner.promise
      this.activeUpgradeBanner = null
      if (decision === 'cancelled') {
        return
      }
      if (decision === 'switch') {
        this.selectedValue = suggestion.targetModel.value
        this.renderModelMenu()
        selected = this.options.find((o) => o.value === this.selectedValue) ?? selected
      }
    }

    const isBrowserAi = selected?.provider === 'browser-ai'
    const isBrowserLocal = selected?.provider === 'browser-local'
    const isCompact = isBrowserAi || isBrowserLocal
    const startedAt = Date.now()
    const runId = `run_${Date.now().toString(36)}`
    const traceId = `tr_${Date.now().toString(36)}`
    const toolExecutions: AgentTraceToolExecution[] = []

    this.abortController = new AbortController()
    this.setRunning(true)
    this.startThinkingCard()

    let finalReply = ''
    let outcome: AgentThinkingOutcome = 'done'

    try {
      const webMcpListed: ListedPageWebMcpTool[] = await listPageWebMcpToolsViaBridge().catch(() => [])
      const webMcpMeta = new Map(webMcpListed.map((tool) => [tool.name, tool]))
      const pageDefs: AgentToolDefinition[] = webMcpListed.map((tool) => ({
        type: 'function',
        function: {
          name: tool.name,
          description: tool.description || tool.name,
          parameters: tool.inputSchema ?? { type: 'object', properties: {} },
        },
      }))
      const allDefs: AgentToolDefinition[] = [...AGENT_EXTENSION_TOOLS, ...pageDefs, MAGKY_DISCOVER_TOOL_DEFINITION]
      const effectiveDefs = isCompact
        ? allDefs.filter((tool) => {
            const meta = lookupToolCatalogEntry(tool.function.name)
            return !meta || meta.tier === 'L1'
          })
        : allDefs
      const defByName = new Map(effectiveDefs.map((tool) => [tool.function.name, tool]))
      const discovered = new Set<string>()
      const selection = await selectActiveToolsAsync({
        query: text,
        availableTools: effectiveDefs,
        isCompactModel: isCompact,
        discoveredToolNames: discovered,
      })
      const activeList = selection.tools
      const capBlock = activeList
        .map((tool) => `- [tool] ${isCompact ? formatCompactToolSignature(tool) : tool.function.name}: ${(tool.function.description || '').slice(0, isCompact ? 90 : 140)}`)
        .join('\n')

      const promptMode = resolveEffectivePromptMode({ isSmallModel: isCompact })
      const sysPrompt = [
        promptMode === 'compact' ? COMPACT_SYSTEM_PROMPT_BODY : `You are Kiki, Magky's in-page AI assistant.\n\n${AGENT_MAINTENANCE_PRINCIPLE}`,
        `Current URL: ${window.location.href}`,
        capBlock ? `## Available Tools\n${capBlock}` : '',
      ]
        .filter(Boolean)
        .join('\n\n')

      const history: AgentChatMessage[] = [
        { role: 'system', content: sysPrompt },
        ...this.messages
          .filter((m): m is DrawerMessage & { role: 'user' | 'assistant' } => m.role === 'user' || m.role === 'assistant')
          .slice(-10)
          .map((m) => ({ role: m.role, content: m.content })),
      ]

      const getTools = () => {
        const out = [...activeList]
        const present = new Set(out.map((tool) => tool.function.name))
        for (const name of discovered) {
          if (present.has(name)) continue
          const d = defByName.get(name)
          if (d) {
            out.push(d)
            present.add(name)
          }
        }
        return out
      }

      await runUnifiedAgentLoop({
        messages: history,
        tools: activeList,
        getTools,
        signal: this.abortController.signal,
        generateTurn: async (turnInput) => {
          if (isBrowserAi) {
            return generateBrowserAiTurn({ messages: turnInput.messages, tools: turnInput.tools, onDelta: turnInput.onDelta, signal: turnInput.signal })
          }
          if (isBrowserLocal) {
            return generateBrowserLocalTurn({
              modelId: selected?.model,
              messages: turnInput.messages,
              tools: turnInput.tools,
              onDelta: turnInput.onDelta,
              signal: turnInput.signal,
            })
          }
          if (selected?.serverBacked) {
            const resp = await fetch('/api/ai/chat', {
              method: 'POST',
              credentials: 'include',
              headers: { 'Content-Type': 'application/json' },
              signal: turnInput.signal,
              body: JSON.stringify({
                messages: turnInput.messages.filter((m) => m.role !== 'system'),
                tools: turnInput.tools,
                channelId: selected.channelId,
                model: selected.model,
                pathname: window.location.pathname,
                sessionId: this.sessionId,
                runId,
                traceId,
              }),
            })
            const json = (await resp.json()) as {
              code?: number
              message?: string
              data?: { reply?: string; toolCalls?: Array<{ id: string; type: 'function'; function: { name: string; arguments: string } }> }
            }
            if (!resp.ok || (json.code && json.code !== 0)) {
              throw new Error(json.message || `Server AI chat failed (${resp.status})`)
            }
            const replyText = json.data?.reply ?? ''
            if (replyText && turnInput.onDelta) turnInput.onDelta(replyText)
            return { text: replyText, toolCalls: json.data?.toolCalls ?? [] }
          }
          if (this.store && selected?.channelId) {
            const prof = this.store.profiles.find((p) => p.id === selected.channelId)
            if (prof && (prof.config.provider === 'ollama' || prof.config.apiKey?.trim())) {
              return streamOpenApiChat({ config: prof.config, messages: turnInput.messages, tools: turnInput.tools, onDelta: turnInput.onDelta, signal: turnInput.signal })
            }
          }
          const bridged = await streamAgentTurnViaBridge({ messages: turnInput.messages, tools: turnInput.tools, onDelta: turnInput.onDelta, signal: turnInput.signal })
          if (bridged.available) {
            if ('onDeviceRequired' in bridged) {
              return bridged.onDeviceRequired.provider === 'browser-ai'
                ? generateBrowserAiTurn({ messages: turnInput.messages, tools: turnInput.tools, onDelta: turnInput.onDelta, signal: turnInput.signal })
                : generateBrowserLocalTurn({
                    modelId: bridged.onDeviceRequired.model ?? selected?.model,
                    messages: turnInput.messages,
                    tools: turnInput.tools,
                    onDelta: turnInput.onDelta,
                    signal: turnInput.signal,
                  })
            }
            return bridged.response
          }
          throw new Error('No active model channel configured. Switch to Browser AI (Gemini Nano) or configure a cloud model.')
        },
        executeTool: async (call, args) => {
          const name = call.function.name
          const t0 = Date.now()
          if (name === MAGKY_DISCOVER_TOOL_NAME) {
            const res = executeMagkyDiscoverTools(args, effectiveDefs)
            if (res.ok) {
              for (const n of res.discoveredToolNames) discovered.add(n)
              toolExecutions.push({ name, args, ok: true, durationMs: Date.now() - t0 })
              return { ok: true, result: res }
            }
            toolExecutions.push({ name, args, ok: false, durationMs: Date.now() - t0 })
            return { ok: false, error: res.error }
          }
          const meta = webMcpMeta.get(name)
          if (meta) {
            const res =
              meta.source === 'direct'
                ? await executeDirectPageWebMcpTool(meta.name, args)
                : await executePageWebMcpToolViaBridge(meta.name, args).catch(() => executeDirectPageWebMcpTool(meta.name, args))
            const ok = !(res && typeof res === 'object' && 'ok' in res && (res as { ok?: unknown }).ok === false)
            toolExecutions.push({ name, args, ok, outputPreview: JSON.stringify(res).slice(0, 300), durationMs: Date.now() - t0 })
            return ok ? { ok: true, result: res } : { ok: false, error: JSON.stringify(res).slice(0, 200), result: res }
          }
          if (isBuiltinAgentToolName(name)) {
            if (name === 'app_set_theme' && webMcpMeta.has('mm_ui_set_theme') && typeof args.mode === 'string') {
              await executeDirectPageWebMcpTool('mm_ui_set_theme', { preference: args.mode }).catch(() => undefined)
            }
            const res = await callAgentTool(name, args, false)
            toolExecutions.push({ name, args, ok: res.ok, outputPreview: JSON.stringify(res).slice(0, 300), durationMs: Date.now() - t0 })
            return res
          }
          toolExecutions.push({ name, args, ok: false, durationMs: Date.now() - t0 })
          return { ok: false, error: `Unknown tool: ${name}` }
        },
        onEvent: (event) => {
          if (event.type === 'status') this.pushThinkingLine(event.text)
          else if (event.type === 'assistant' && event.text.trim()) finalReply = event.text.trim()
          else if (event.type === 'error' && !finalReply) {
            outcome = 'error'
            finalReply = event.message
          }
        },
      })
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        outcome = 'stopped'
        finalReply = finalReply || 'Stopped.'
      } else {
        outcome = 'error'
        finalReply = err instanceof Error ? err.message : String(err)
      }
    } finally {
      this.finishThinking(outcome)
      this.setRunning(false)
      this.abortController = null
    }

    const assistantMsg: DrawerMessage = {
      id: `a_${Date.now()}`,
      role: outcome === 'error' ? 'error' : 'assistant',
      content: finalReply || '(Empty response)',
    }
    this.messages.push(assistantMsg)
    this.appendMessageNode(assistantMsg)
    this.suppressSessionSyncUntil = Date.now() + 800
    appendSharedAgentMessage({
      id: assistantMsg.id,
      sessionId: this.sessionId,
      role: assistantMsg.role,
      content: assistantMsg.content,
      model: selected?.model,
      runId,
      traceId,
      durationMs: Math.max(0, Date.now() - startedAt),
      createdAt: Date.now(),
    })

    recordAgentTrace({
      domain: window.location.protocol === 'chrome-extension:' ? 'extension' : 'service',
      source: window.location.protocol === 'chrome-extension:' ? 'extension-sidepanel' : 'extension-pill',
      status: outcome === 'error' ? 'error' : 'success',
      durationMs: Math.max(0, Date.now() - startedAt),
      sessionId: this.sessionId,
      runId,
      traceId,
      provider: selected?.provider ?? null,
      model: selected?.model ?? null,
      pathname: window.location.pathname,
      userPrompt: text,
      matchedSkills: [],
      toolNames: toolExecutions.map((tool) => tool.name),
      toolExecutions,
      visibleContent: assistantMsg.content,
    })
  }
}

export function defineVwsAgentDrawer(): void {
  if (typeof customElements !== 'undefined' && !customElements.get(DRAWER_TAG)) {
    customElements.define(DRAWER_TAG, VwsAgentDrawerElement)
  }
}

function isServerAgentOwnedDocument(): boolean {
  if (typeof document === 'undefined') return false
  return document.documentElement?.dataset?.magkyServerAgent === '1' || Boolean(document.querySelector('meta[name="magky-server-agent"]'))
}

/**
 * Mount (if needed) and open/toggle the injected dock-right Kiki drawer.
 * On Magky Server pages, delegates strictly to the native `WorkspaceAgentDrawer` so two sidebars never appear.
 */
export function openInjectedAgentDrawer(mode: 'open' | 'close' | 'toggle' = 'open'): void {
  if (typeof document === 'undefined') return
  if (isServerAgentOwnedDocument()) {
    void executeDirectPageWebMcpTool('mm_agent_drawer', { action: mode })
    return
  }
  defineVwsAgentDrawer()
  let el = document.querySelector(DRAWER_TAG) as VwsAgentDrawerElement | null
  if (!el) {
    el = document.createElement(DRAWER_TAG) as VwsAgentDrawerElement
    ;(document.body || document.documentElement).appendChild(el)
  }
  if (mode === 'open') el.open()
  else if (mode === 'close') el.close()
  else el.toggle()
}

export type DrawerUiDebugPreset = 'empty' | 'upgrade-multi' | 'upgrade-complex' | 'thinking-running' | 'thinking-done' | 'thinking-error' | 'markdown-sample' | 'clear'

/**
 * Debug helper to preview or clear the upgrade countdown banner inside the active sidebar.
 */
export function previewInjectedDrawerUpgradeBanner(level: TaskComplexityLevel | 'clear' = 'complex', countdownSeconds = 10): void {
  if (typeof document === 'undefined') return
  if (isServerAgentOwnedDocument()) {
    const preset: DrawerUiDebugPreset = level === 'clear' ? 'clear' : level === 'multi_step' ? 'upgrade-multi' : 'upgrade-complex'
    if (preset !== 'clear') {
      void executeDirectPageWebMcpTool('mm_agent_drawer', { action: 'open' })
    }
    window.dispatchEvent(new CustomEvent('mm:kiki_ui_debug', { detail: preset }))
    return
  }
  defineVwsAgentDrawer()
  let el = document.querySelector(DRAWER_TAG) as VwsAgentDrawerElement | null
  if (!el) {
    el = document.createElement(DRAWER_TAG) as VwsAgentDrawerElement
    ;(document.body || document.documentElement).appendChild(el)
  }
  if (level === 'clear') {
    el.clearUpgradeBannerPreview()
  } else {
    el.previewUpgradeBanner(level, countdownSeconds)
  }
}

/**
 * Debug helper to render any sidebar UI state immediately with zero Agent/LLM calls.
 */
export function debugInjectedDrawerUi(preset: DrawerUiDebugPreset): void {
  if (typeof document === 'undefined') return
  if (isServerAgentOwnedDocument()) {
    if (preset !== 'clear') {
      void executeDirectPageWebMcpTool('mm_agent_drawer', { action: 'open' })
    }
    window.dispatchEvent(new CustomEvent('mm:kiki_ui_debug', { detail: preset }))
    return
  }
  defineVwsAgentDrawer()
  let el = document.querySelector(DRAWER_TAG) as VwsAgentDrawerElement | null
  if (!el) {
    el = document.createElement(DRAWER_TAG) as VwsAgentDrawerElement
    ;(document.body || document.documentElement).appendChild(el)
  }
  el.applyUiDebugPreset(preset)
}
