/**
 * In-page Agent Pill custom element (<vws-agent-pill>) with PointerCapture drag,
 * dual-ghost animations, typewriter glide, downward-compressing quick card,
 * and model selection popover with Allow All toggle.
 * 1:1 Aligned with Yggdrasil GitAgentBar interaction model.
 */

import { AGENT_RESPONSE_SOURCE, type AgentPermissionPromptMessage } from '@shared/agent/agent-bridge'
import { runUnifiedAgentLoop } from '@shared/agent/agent-loop'
import { defaultAgentPermissionGate } from '@shared/agent/agent-permission'
import { BROWSER_AI_MODEL_ID, BROWSER_AI_MODEL_NAME, generateBrowserAiTurn } from '@shared/agent/browser-ai-client'
import { generateBrowserLocalTurn } from '@shared/agent/browser-local-client'
import { AGENT_EXTENSION_TOOLS, AGENT_MAINTENANCE_PRINCIPLE, IN_PAGE_SANDBOX_TOOL, isBuiltinAgentToolName } from '@shared/agent/extension-tools'
import { LOCAL_BROWSER_MODELS } from '@shared/agent/local-models'
import { isModelAllowed } from '@shared/agent/model-filter'
import { getActiveModelProfile, parseModelProfiles, setActiveModelProfile, upsertModelProfile } from '@shared/agent/model-profiles'
import { streamOpenApiChat } from '@shared/agent/openapi-client'
import { getModelPreset } from '@shared/agent/presets'
import { buildProfileModelSelectOptions, QMP_SLIDERS_ICON_SVG, QuickModelPopoverController } from '@shared/agent/quick-model-popover'
import { appendSharedAgentMessage, readSharedAgentSessions, subscribeSharedAgentSessions } from '@shared/agent/shared-sessions'
import { COMPACT_SYSTEM_PROMPT_BODY } from '@shared/agent/system-prompt'
import { lookupToolCatalogEntry } from '@shared/agent/tool-catalog'
import { formatCompactToolSignature } from '@shared/agent/tool-code-parser'
import { selectActiveToolsAsync } from '@shared/agent/tool-pruning'
import type { AgentChatMessage, AgentToolDefinition, ModelChannelStore } from '@shared/agent/types'
import {
  appendExtensionAgentTurn,
  type ExtensionActiveSessionSnapshot,
  fetchExtensionActiveAgentSession,
  fetchExtensionActiveChannelModels,
  getStoredAgentPillEnabled,
  getStoredInjectedDrawerEnabled,
  loadWebAgentPillEnabled,
  loadWebInjectedDrawerEnabled,
  loadWebModelProfiles,
  saveWebModelProfiles,
  subscribeExtensionAgentSession,
  subscribeWebAgentPillEnabled,
  subscribeWebInjectedDrawerEnabled,
  subscribeWebModelProfiles,
  tryOpenExtensionAgentSidePanel,
} from '@shared/agent/web-storage-client'
import { currentLocale, setLocale, subscribeLocale, t } from '@shared/i18n'
import { recordAgentTrace } from '@shared/logging/agentTraceStore'
import { recordLocalLog } from '@shared/logging/localLogStore'
import type { AgentTraceToolExecution } from '@shared/logging/types'
import { buildSkillsSystemPrompt, filterManualSkills, matchSkillsForContext } from '@shared/skills/matcher'
import { BUILTIN_SKILLS } from '@shared/skills/presets'
import type { SkillDescriptor } from '@shared/skills/types'

import { GME_setInnerHTML } from '../../helpers/safe-inner-html'
import { type CommandPaletteCommand, filterCommandPaletteCommands, subscribeCommandPaletteCommands } from '../command-palette/index'
import { isCommandPaletteBackquoteKey, isKeyboardEventInEditableTarget } from '../command-palette/shortcut-keys'
import { wrapUiStyles } from '../shared/wrap-ui-styles'
import {
  ackPermissionPrompt,
  callAgentTool,
  executeDirectPageWebMcpTool,
  executePageWebMcpToolViaBridge,
  type ListedPageWebMcpTool,
  listPageWebMcpToolsViaBridge,
  sendPermissionDecision,
  streamAgentTurnViaBridge,
} from './agent-bridge-client'
import { openInjectedAgentDrawer } from './agent-drawer-element'
import pillStyles from './agent-pill.css?raw'
import { computeSafePosition, getDefaultBottomCenterPosition, loadPillPosition, PILL_WIDTH, type PillPosition, savePillPosition, shouldSnapToBottomCenter } from './agent-pill-drag'
import { AgentQuickCardController } from './agent-quick-card'
import { KIKI_IDLE_SPRITE_DATA_URL, KIKI_WORKING_SPRITE_DATA_URL } from './kiki-sprites'

const SYSTEM_PROMPT = [
  'You are Kiki, Magky’s in-page AI browser assistant operating directly inside the user’s active web page.',
  AGENT_MAINTENANCE_PRINCIPLE,
  'When sharing quick executable JavaScript snippets for one-click execution or saving, format them inside a ```javascript code block.',
  'Always reply concisely in the user’s language after calling tools.',
].join('\n\n')

const FULL_LABEL = 'Kiki'
const ALLOW_ALL_STORAGE_KEY = 'vws.agent.allow-all.v1'
const PILL_THEME_STORAGE_KEY = 'vws.agent.pill.theme'
const SERVER_SELECTED_MODEL_KEY = 'magickmonkey.agent.selectedModel'
const SERVER_MODEL_CHANGED_EVENT = 'mm:workspace-agent-model-changed'
const BACKTICK_DOUBLE_MS = 500

interface ServerModelCatalogItem {
  channelId: string
  channelName: string
  provider: string
  id: string
  name: string
  isDefault?: boolean
}

const SERVER_LOCAL_FALLBACK_MODELS: ServerModelCatalogItem[] = [
  {
    channelId: 'browser-ai',
    channelName: 'Browser AI',
    provider: 'browser-ai',
    id: BROWSER_AI_MODEL_ID,
    name: BROWSER_AI_MODEL_NAME,
    isDefault: false,
  },
  ...LOCAL_BROWSER_MODELS.map((m) => ({
    channelId: 'browser-local',
    channelName: 'Web Local',
    provider: 'browser-local',
    id: m.id,
    name: m.name,
    isDefault: false,
  })),
]

function escapeCommandHtml(raw: string): string {
  return raw.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
}

type MenuMode = 'none' | 'command' | 'slash'

interface CachedSkillItem {
  id: string
  name: string
  description: string
  sourceType?: string
  allowManual?: boolean
  allowAgentSelect?: boolean
  autoRun?: 'off' | 'ask' | 'silent'
  enabled?: boolean
  keywords?: string[]
}

type UnifiedMenuEntry = { kind: 'skill'; skill: CachedSkillItem } | { kind: 'command'; cmd: CommandPaletteCommand }

function describeAgentPhase(toolName: string, isZh: boolean): string {
  const n = toolName.toLowerCase()
  if (/(goto|navigate|open_admin|open_tab)/.test(n)) {
    return isZh ? '正在跳转…' : 'Navigating…'
  }
  if (/(list|get|read|search|find|match|status|info|snippet|tools)/.test(n)) {
    return isZh ? '正在查看…' : 'Viewing…'
  }
  if (/(upsert|write|edit|patch|replace|save|create|delete|revoke|execute|run|toggle|set_|update)/.test(n)) {
    return isZh ? '正在编写…' : 'Writing…'
  }
  return isZh ? '正在处理…' : 'Working…'
}

function makeShortTelemetryId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function' ? crypto.randomUUID().replace(/-/g, '').slice(0, 10) : Math.random().toString(16).slice(2, 12)
  return `${prefix}_${rand}`
}

function describeThinkingStatus(rawStatus: string, isZh: boolean): string {
  const lower = rawStatus.toLowerCase()
  if (lower.includes('connect')) return isZh ? '正在连接…' : 'Connecting…'
  if (lower.includes('think') || lower.includes('round')) return isZh ? '正在思考…' : 'Thinking…'
  const runningMatch = /^running\s+([^\s…]+)[….]*$/i.exec(rawStatus.trim())
  if (runningMatch?.[1]) return describeAgentPhase(runningMatch[1], isZh)
  if (/\bdone$/i.test(rawStatus.trim())) return isZh ? '已完成' : 'Done'
  if (/\bfailed$/i.test(rawStatus.trim())) return isZh ? '执行失败' : 'Failed'
  if (lower.includes('written answer') || lower.includes('summariz')) return isZh ? '正在整理回复…' : 'Summarizing…'
  if (lower.includes('finish')) return isZh ? '正在整理回复…' : 'Finishing…'
  if (lower.includes('stop')) return isZh ? '已停止' : 'Stopped'
  return rawStatus
}

function parseCommandModeInput(value: string): { active: boolean; mode: MenuMode; query: string } {
  const trimmedStart = value.replace(/^\s+/, '')
  if (trimmedStart.startsWith('>')) {
    return { active: true, mode: 'command', query: trimmedStart.slice(1) }
  }
  if (trimmedStart.startsWith('/')) {
    return { active: true, mode: 'slash', query: trimmedStart.slice(1) }
  }
  return { active: false, mode: 'none', query: '' }
}

const SVG_CLOSE = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>`
const SVG_SPARKLES = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m12 3-1.912 5.813a2 2 0 0 1-1.275 1.275L3 12l5.813 1.912a2 2 0 0 1 1.275 1.275L12 21l1.912-5.813a2 2 0 0 1 1.275-1.275L21 12l-5.813-1.912a2 2 0 0 1-1.275-1.275L12 3Z"/><path d="M5 3v4"/><path d="M19 17v4"/><path d="M3 5h4"/><path d="M17 19h4"/></svg>`
const SVG_SIDEBAR = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="18" x="3" y="3" rx="2"/><path d="M15 3v18"/></svg>`
const SVG_SEND = `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12 7-7 7 7"/><path d="M12 19V5"/></svg>`
const SVG_MINUS = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/></svg>`
const SVG_SPINNER = `<svg class="agent-spinner" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="12" r="10" stroke="currentColor" stroke-opacity="0.25" fill="none"/><path d="M12 2a10 10 0 0 1 10 10" stroke="currentColor" stroke-linecap="round" fill="none"/></svg>`

/**
 * Custom element for in-page floating Agent Pill.
 */
export class VwsAgentPillElement extends HTMLElement {
  private bar: HTMLFormElement | null = null
  private handleBtn: HTMLButtonElement | null = null
  private handleBadge: HTMLElement | null = null
  private typewriterEl: HTMLElement | null = null
  private promptInput: HTMLInputElement | null = null
  private restoreBtn: HTMLButtonElement | null = null
  private modelPopoverBtn: HTMLButtonElement | null = null
  private openSidebarBtn: HTMLButtonElement | null = null
  private modelPopoverCtrl: QuickModelPopoverController | null = null
  private quickCardSidebarBtn: HTMLButtonElement | null = null
  private sendBtn: HTMLButtonElement | null = null
  private sendIcon: HTMLElement | null = null
  private sendSpinner: HTMLElement | null = null

  private remoteModelsByProfileId = new Map<string, Array<{ id: string; name: string }>>()
  private loadingPopoverModels = false
  private serverModels: ServerModelCatalogItem[] = [...SERVER_LOCAL_FALLBACK_MODELS]
  private serverModelsLoaded = false
  private serverSelectedChannelId = ''
  private serverSelectedModelId = ''
  private serverModelEventListener: ((e: Event) => void) | undefined

  private vanishGhostEl: HTMLElement | null = null
  private reappearGhostEl: HTMLElement | null = null
  private quickCardEl: HTMLElement | null = null
  private quickCardCtrl: AgentQuickCardController | null = null
  private commandMenuEl: HTMLElement | null = null
  private commandListEl: HTMLUListElement | null = null
  private commandHintEl: HTMLElement | null = null
  private commandItems: UnifiedMenuEntry[] = []
  private commandSelectedIndex = 0
  private isCommandMenuOpen = false
  private activeMenuMode: MenuMode = 'none'
  private skillChipEl: HTMLElement | null = null
  private selectedSkill: CachedSkillItem | null = null
  private cachedSkills: CachedSkillItem[] = []
  private skillsLoadedAt = 0
  private skillsFetchInFlight: Promise<void> | null = null
  private autoRunBannerEl: HTMLElement | null = null
  private pendingAutoRunSkill: CachedSkillItem | null = null
  private checkedAutoRunUrl = ''
  private lastBacktickTime = 0
  private unsubscribeCommands: (() => void) | undefined
  private unsubscribeSharedSessions: (() => void) | undefined
  private unsubscribeExtensionSessions: (() => void) | undefined

  private store: ModelChannelStore | null = null
  private position: PillPosition | null = null
  private isPillEnabled = true
  private isDormant = false
  private isExpanded = false
  private isClosing = false
  private isSnapping = false
  private isProcessing = false
  private isAllowAll = false
  private contentVisible = false
  private lastAssistantMessage: string | null = null
  private conversationHistory: AgentChatMessage[] = []
  private activeAbort: AbortController | null = null
  private extensionBridgeKnown = false
  private pillSessionId = ''

  private dragStartInfo: {
    pointerId: number
    startX: number
    startY: number
    clientX: number
    clientY: number
  } | null = null
  private hasMoved = false
  private wasDragging = false

  private typewriterTimer: ReturnType<typeof setTimeout> | null = null
  private openTimer: ReturnType<typeof setTimeout> | null = null
  private closeTimer: ReturnType<typeof setTimeout> | null = null
  private snapTimer: ReturnType<typeof setTimeout> | null = null
  private initTimer: ReturnType<typeof setTimeout> | null = null

  private unsubscribeStore: (() => void) | undefined
  private unsubscribePillEnabled: (() => void) | undefined
  private unsubscribeLocale: (() => void) | undefined
  private keydownListener: ((e: KeyboardEvent) => void) | undefined
  private customOpenListener: ((e: Event) => void) | undefined
  private customDrawerOpenListener: ((e: Event) => void) | undefined
  private injectedDrawerEnabled = false
  private unsubscribeInjectedDrawer: (() => void) | null = null
  private windowMessageListener: ((e: MessageEvent) => void) | undefined
  private pointerDownListener: ((e: PointerEvent) => void) | undefined
  private resizeListener: (() => void) | undefined
  private fullscreenListener: (() => void) | undefined
  private themePref: 'auto' | 'light' | 'dark' = 'auto'
  private mediaQueryList: MediaQueryList | undefined
  private mediaQueryListener: (() => void) | undefined
  private storageThemeListener: ((e: StorageEvent) => void) | undefined

  connectedCallback(): void {
    if (this.shadowRoot) return

    const shadow = this.attachShadow({ mode: 'open' })
    const styleEl = document.createElement('style')
    styleEl.textContent = wrapUiStyles(pillStyles)
    shadow.appendChild(styleEl)

    this.initAllowAllState()
    this.initTheme()
    this.renderDom(shadow)
    this.initPosition()
    this.bindEvents()
    this.bindGlobalListeners()
    this.syncFullscreenVisibility()

    this.isPillEnabled = getStoredAgentPillEnabled()
    if (!this.isPillEnabled) {
      this.isDormant = true
      this.bar?.classList.add('is-dormant')
    } else {
      // Glide icon and start typewriter effect on initial mount (350ms delay)
      this.initTimer = setTimeout(() => {
        if (this.isPillEnabled && !this.isDormant) {
          this.triggerGlideAndTypewriter()
          void this.checkAutoRunSkillsForPage()
        }
      }, 350)
    }

    const isServerOwned = document.documentElement?.dataset?.magkyServerAgent === '1' || Boolean(document.querySelector('meta[name="magky-server-agent"]'))
    if (!isServerOwned) {
      void loadWebAgentPillEnabled().then((enabled) => {
        if (enabled !== this.isPillEnabled) {
          this.isPillEnabled = enabled
          if (!enabled) {
            if (!this.isExpanded && !this.quickCardCtrl?.isVisible()) {
              this.isDormant = true
              this.bar?.classList.add('is-dormant')
            }
          } else {
            this.isDormant = false
            this.bar?.classList.remove('is-dormant')
            if (!this.isExpanded && !this.isClosing) {
              this.triggerGlideAndTypewriter()
            }
          }
        }
      })
    }

    this.unsubscribePillEnabled = subscribeWebAgentPillEnabled((enabled) => {
      this.isPillEnabled = enabled
      if (!enabled) {
        if (!this.isExpanded && !this.quickCardCtrl?.isVisible()) {
          this.isDormant = true
          this.bar?.classList.add('is-dormant')
        }
      } else {
        this.isDormant = false
        this.bar?.classList.remove('is-dormant')
        if (!this.isExpanded && !this.isClosing) {
          this.triggerGlideAndTypewriter()
        }
      }
    })

    void loadWebModelProfiles().then((store) => {
      this.store = store
      this.modelPopoverCtrl?.update()
    })

    this.unsubscribeStore = subscribeWebModelProfiles((nextStore) => {
      this.store = nextStore
      this.modelPopoverCtrl?.update()
      if (this.modelPopoverCtrl?.openState) {
        const active = getActiveModelProfile(nextStore)
        if (active.config.provider !== 'browser-ai' && active.config.provider !== 'browser-local') {
          void fetchExtensionActiveChannelModels(4000).then((remote) => {
            if (remote && remote.length > 0) {
              this.remoteModelsByProfileId.set(active.id, remote)
              this.modelPopoverCtrl?.update()
            }
          })
        }
      }
    })

    this.unsubscribeLocale = subscribeLocale(() => {
      this.updateLocalizedStrings()
      this.modelPopoverCtrl?.update()
      if (this.isCommandMenuOpen) {
        this.renderCommandMenu()
      }
    })

    this.unsubscribeCommands = subscribeCommandPaletteCommands(() => {
      if (this.isCommandMenuOpen) {
        this.renderCommandMenu()
      }
    })

    if (this.isServerAgentOwned()) {
      this.hydrateServerModelSelection()
      this.serverModelEventListener = (e: Event) => {
        const detail = (e as CustomEvent<{ channelId?: string; modelId?: string }>).detail
        if (detail?.channelId && detail?.modelId) {
          this.serverSelectedChannelId = detail.channelId
          this.serverSelectedModelId = detail.modelId
          this.modelPopoverCtrl?.update()
        }
      }
      window.addEventListener(SERVER_MODEL_CHANGED_EVENT, this.serverModelEventListener)
      this.syncFromSharedSession()
      this.unsubscribeSharedSessions = subscribeSharedAgentSessions(() => {
        this.syncFromSharedSession()
      })
    } else {
      void fetchExtensionActiveAgentSession().then((snap) => {
        if (snap) this.applyExtensionSessionSnapshot(snap)
      })
      this.unsubscribeExtensionSessions = subscribeExtensionAgentSession((snap) => {
        this.applyExtensionSessionSnapshot(snap)
      })
    }
  }

  private applyExtensionSessionSnapshot(snap: ExtensionActiveSessionSnapshot): void {
    if (this.isProcessing) return
    if (snap.sessionId) {
      this.pillSessionId = snap.sessionId
    }
    this.conversationHistory = snap.messages.slice(-16).map((m) => ({
      role: m.kind,
      content: m.text,
    }))
    const lastAssistant = [...snap.messages].reverse().find((m) => m.kind === 'assistant' && m.text.trim())
    this.lastAssistantMessage = lastAssistant ? lastAssistant.text : null
    if (!this.lastAssistantMessage) {
      this.quickCardCtrl?.reset()
    }
    this.updateAssistantState(Boolean(this.lastAssistantMessage), this.isProcessing)
  }

  private syncFromSharedSession(): void {
    const snapshot = readSharedAgentSessions()
    if (!snapshot) return
    const active = snapshot.sessions.find((s) => s.sessionId === snapshot.activeSessionId) ?? snapshot.sessions[0]
    if (!active) return
    this.pillSessionId = active.sessionId
    this.conversationHistory = active.messages
      .filter((m) => m.role === 'user' || m.role === 'assistant')
      .slice(-16)
      .map((m) => ({ role: m.role as 'user' | 'assistant', content: m.content }))
    const lastAssistant = [...active.messages].reverse().find((m) => m.role === 'assistant' && m.content.trim())
    if (lastAssistant) {
      this.lastAssistantMessage = lastAssistant.content
      this.updateAssistantState(true, this.isProcessing)
    }
  }

  disconnectedCallback(): void {
    this.activeAbort?.abort()
    this.activeAbort = null
    this.modelPopoverCtrl?.destroy()
    this.modelPopoverCtrl = null
    this.clearAllTimers()
    this.unsubscribeStore?.()
    this.unsubscribePillEnabled?.()
    this.unsubscribeLocale?.()
    this.unsubscribeCommands?.()
    this.unsubscribeSharedSessions?.()
    this.unsubscribeExtensionSessions?.()
    if (this.serverModelEventListener) {
      window.removeEventListener(SERVER_MODEL_CHANGED_EVENT, this.serverModelEventListener)
      this.serverModelEventListener = undefined
    }
    if (this.mediaQueryList && this.mediaQueryListener) {
      this.mediaQueryList.removeEventListener?.('change', this.mediaQueryListener)
    }
    if (this.storageThemeListener) {
      window.removeEventListener('storage', this.storageThemeListener)
    }
    if (this.keydownListener) {
      window.removeEventListener('keydown', this.keydownListener)
    }
    if (this.customOpenListener) {
      window.removeEventListener('vws:agent_open', this.customOpenListener)
    }
    if (this.customDrawerOpenListener) {
      window.removeEventListener('vws:agent_drawer_open', this.customDrawerOpenListener)
      this.customDrawerOpenListener = undefined
    }
    this.unsubscribeInjectedDrawer?.()
    this.unsubscribeInjectedDrawer = null
    if (this.windowMessageListener) {
      window.removeEventListener('message', this.windowMessageListener)
    }
    if (this.pointerDownListener) {
      document.removeEventListener('pointerdown', this.pointerDownListener)
    }
    if (this.resizeListener) {
      window.removeEventListener('resize', this.resizeListener)
    }
    if (this.fullscreenListener) {
      document.removeEventListener('fullscreenchange', this.fullscreenListener)
      document.removeEventListener('webkitfullscreenchange', this.fullscreenListener)
    }
  }

  private clearAllTimers(): void {
    if (this.initTimer) clearTimeout(this.initTimer)
    if (this.typewriterTimer) clearTimeout(this.typewriterTimer)
    if (this.openTimer) clearTimeout(this.openTimer)
    if (this.closeTimer) clearTimeout(this.closeTimer)
    if (this.snapTimer) clearTimeout(this.snapTimer)
  }

  private initAllowAllState(): void {
    try {
      this.isAllowAll = window.localStorage.getItem(ALLOW_ALL_STORAGE_KEY) === 'true'
    } catch {
      this.isAllowAll = false
    }
    defaultAgentPermissionGate.setAllowAll(this.isAllowAll)
  }

  private initTheme(): void {
    try {
      const stored = window.localStorage.getItem(PILL_THEME_STORAGE_KEY)
      if (stored === 'light' || stored === 'dark' || stored === 'auto') {
        this.themePref = stored
      }
    } catch {
      this.themePref = 'auto'
    }

    this.applyTheme()

    if (typeof window !== 'undefined' && window.matchMedia) {
      try {
        this.mediaQueryList = window.matchMedia('(prefers-color-scheme: dark)')
        this.mediaQueryListener = () => {
          if (this.themePref === 'auto') {
            this.applyTheme()
          }
        }
        this.mediaQueryList.addEventListener?.('change', this.mediaQueryListener)
      } catch {
        // matchMedia unsupported
      }
    }

    this.storageThemeListener = (e: StorageEvent) => {
      if (e.key === PILL_THEME_STORAGE_KEY && e.newValue) {
        if (e.newValue === 'light' || e.newValue === 'dark' || e.newValue === 'auto') {
          this.themePref = e.newValue
          this.applyTheme()
        }
      }
    }
    window.addEventListener('storage', this.storageThemeListener)
  }

  private applyTheme(): void {
    const effective: 'light' | 'dark' =
      this.themePref === 'light'
        ? 'light'
        : this.themePref === 'dark'
          ? 'dark'
          : typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches
            ? 'dark'
            : 'light'
    this.setAttribute('data-theme', effective)
    this.modelPopoverCtrl?.update()
  }

  private handleConfigChanged(payload: unknown): void {
    if (!payload || typeof payload !== 'object') return
    const data = payload as { enabled?: boolean; theme?: 'auto' | 'light' | 'dark' }

    if (typeof data.enabled === 'boolean') {
      this.isPillEnabled = data.enabled
      if (!this.isPillEnabled) {
        this.quickCardCtrl?.hide()
        this.isExpanded = false
        this.isClosing = false
        this.bar?.classList.remove('is-expanded', 'is-closing', 'content-visible')
        this.resetTypewriterState()
        this.isDormant = true
        this.bar?.classList.add('is-dormant')
      } else {
        this.isDormant = false
        this.bar?.classList.remove('is-dormant')
        if (!this.isExpanded && !this.isClosing) {
          this.triggerGlideAndTypewriter()
        }
      }
    }

    if (data.theme && (data.theme === 'light' || data.theme === 'dark' || data.theme === 'auto')) {
      this.themePref = data.theme
      try {
        window.localStorage.setItem(PILL_THEME_STORAGE_KEY, data.theme)
      } catch {
        // Ignore quota
      }
      this.applyTheme()
    }
  }

  private renderDom(shadow: ShadowRoot): void {
    // 1. Ghost Vanish Pill (for dual-ghost animation during remote open)
    const vanishGhost = document.createElement('div')
    vanishGhost.className = 'agent-ghost-pill vanish hidden'
    vanishGhost.innerHTML = `<div class="ghost-icon"><img class="kiki-pill-img" src="${KIKI_IDLE_SPRITE_DATA_URL}" alt="" draggable="false" aria-hidden="true" /></div>`
    shadow.appendChild(vanishGhost)
    this.vanishGhostEl = vanishGhost

    // 2. Ghost Reappear Pill (for dual-ghost animation during remote close)
    const reappearGhost = document.createElement('div')
    reappearGhost.className = 'agent-ghost-pill reappear hidden'
    reappearGhost.innerHTML = `<div class="ghost-icon"><img class="kiki-pill-img" src="${KIKI_IDLE_SPRITE_DATA_URL}" alt="" draggable="false" aria-hidden="true" /></div>`
    shadow.appendChild(reappearGhost)
    this.reappearGhostEl = reappearGhost

    // 3. Quick Answer Card
    const cardEl = document.createElement('div')
    cardEl.className = 'agent-quick-card hidden'
    cardEl.setAttribute('role', 'dialog')
    cardEl.setAttribute('aria-label', t('agent.quickCardTitle'))
    cardEl.innerHTML = `
      <div class="quick-card-head">
        <div class="quick-card-title">
          ${SVG_SPARKLES}
          <span>${t('agent.quickCardTitle')}</span>
        </div>
        <div class="quick-card-controls">
          <button type="button" class="quick-card-ctrl-btn" data-action="open-sidebar" title="${currentLocale() === 'zh' ? '打开侧栏' : 'Open sidebar'}" aria-label="${currentLocale() === 'zh' ? '打开侧栏' : 'Open sidebar'}">${SVG_SIDEBAR}</button>
          <button type="button" class="quick-card-ctrl-btn" data-action="minimize-card" title="${t('agent.quickCardMinimize')}">${SVG_MINUS}</button>
          <button type="button" class="quick-card-ctrl-btn" data-action="close-card" title="${t('agent.quickCardClose')}">${SVG_CLOSE}</button>
        </div>
      </div>
      <div class="quick-card-body">
        <div class="quick-card-approval hidden"></div>
        <div class="quick-card-tools hidden"></div>
        <div class="quick-card-stream-text"></div>
        <div class="quick-card-status hidden" role="status" aria-live="polite">
          <span class="quick-card-spinner">${SVG_SPINNER}</span>
          <span class="quick-card-status-text"></span>
        </div>
        <button type="button" class="quick-card-open-sidebar hidden" data-action="open-full-sidebar">
          ${SVG_SIDEBAR}
          <span>${currentLocale() === 'zh' ? '在侧栏查看全部' : 'Open full reply in sidebar'}</span>
        </button>
        <div class="live-code-box hidden">
          <div class="live-code-head">
            <span>${t('agent.liveCodeTitle')}</span>
          </div>
          <pre class="live-code-content"></pre>
          <div class="live-code-actions">
            <button type="button" class="btn-code-action btn-code-run" data-action="run-code">${t('agent.runOnPage')}</button>
            <button type="button" class="btn-code-action btn-code-undo" data-action="undo-code">${t('agent.undoModifications')}</button>
            <button type="button" class="btn-code-action btn-code-save" data-action="save-code">${t('agent.saveAsScript')}</button>
          </div>
        </div>
      </div>
    `
    shadow.appendChild(cardEl)
    this.quickCardEl = cardEl

    this.quickCardCtrl = new AgentQuickCardController(cardEl, {
      onOpenSidebar: () => {
        this.openSidebar()
      },
      onClose: () => {
        this.closeBar()
      },
      onMinimize: () => {
        // Collapses card downward into pill, keeps input bar open
        if (!this.isExpanded) {
          this.openBar()
        }
      },
      onSaveScript: (code) => {
        void this.handleSaveScript(code)
      },
      onVisibilityChange: (visible) => {
        this.bar?.classList.toggle('is-card-open', visible)
      },
    })

    // 4. Main Pill Bar (Fixed single-level element 1:1 with Yggdrasil form)
    const bar = document.createElement('form')
    bar.className = 'agent-pill-bar'
    bar.innerHTML = `
      <!-- Left Kiki Sprite: Drag handle when collapsed; Close button when expanded -->
      <button type="button" class="agent-handle-btn centered" aria-label="${t('agent.barAria')}" title="${t('agent.barDragHint')}">
        <span class="agent-handle-badge hidden"></span>
        <span class="agent-handle-icon"><img class="kiki-pill-img" src="${KIKI_IDLE_SPRITE_DATA_URL}" alt="" draggable="false" aria-hidden="true" /></span>
      </button>

      <!-- Collapsed Typewriter Label -->
      <span class="agent-typewriter-text"></span>

      <!-- Expanded Content Row -->
      <div class="agent-expanded-content">
        <span class="agent-skill-chip hidden" data-ref="skill-chip"></span>
        <input type="text" class="agent-prompt-input" placeholder="${t('agent.barPlaceholder')}" autocomplete="off" />

        <!-- Sparkles Button: Restore recent answer -->
        <button type="button" class="btn-restore-answer hidden" title="${t('agent.restoreQuickAnswer')}" aria-label="${t('agent.restoreQuickAnswer')}">
          ${SVG_SPARKLES}
        </button>

        <!-- Models & Platform Popover Button (YGGIT Sliders) -->
        <button type="button" class="btn-model-popover" title="${t('agent.quickSwitchModel')}" aria-label="${t('agent.quickSwitchModel')}" aria-haspopup="dialog" aria-expanded="false">
          ${QMP_SLIDERS_ICON_SVG}
        </button>

        <!-- Sidebar Toggle Button -->
        <button type="button" class="btn-open-sidebar" title="${t('popup.agentSidePanel')}" aria-label="${t('popup.agentSidePanel')}">
          ${SVG_SIDEBAR}
        </button>

        <!-- Send Button -->
        <button type="submit" class="btn-send-prompt" aria-label="${t('agent.send')}">
          <span class="send-icon">${SVG_SEND}</span>
          <span class="send-spinner hidden">${SVG_SPINNER}</span>
        </button>
      </div>
    `
    shadow.appendChild(bar)
    this.bar = bar

    // 5. Unified Command / Skill Menu (floats directly above the expanded pill bar on `>` or `/`)
    const commandMenu = document.createElement('div')
    commandMenu.className = 'agent-command-menu hidden'
    commandMenu.setAttribute('role', 'listbox')
    commandMenu.innerHTML = `
      <ul class="agent-command-list"></ul>
      <div class="agent-command-footer"></div>
    `
    shadow.appendChild(commandMenu)
    this.commandMenuEl = commandMenu
    this.commandListEl = commandMenu.querySelector('.agent-command-list')
    this.commandHintEl = commandMenu.querySelector('.agent-command-footer')
    this.commandListEl?.addEventListener('click', (event) => {
      const target = (event.target as HTMLElement | null)?.closest<HTMLElement>('.agent-command-item')
      if (!target) return
      const idx = Number(target.dataset.index)
      if (Number.isInteger(idx) && idx >= 0 && idx < this.commandItems.length) {
        this.executeCommandAt(idx)
      }
    })

    // 6. Auto-run suggestion banner (shown only for Skills configured with `autoRun: 'ask'`)
    const autoRunBanner = document.createElement('div')
    autoRunBanner.className = 'agent-autorun-banner hidden'
    autoRunBanner.innerHTML = `
      <span class="agent-autorun-text"></span>
      <div class="agent-autorun-actions">
        <button type="button" class="agent-autorun-run"></button>
        <button type="button" class="agent-autorun-dismiss"></button>
      </div>
    `
    shadow.appendChild(autoRunBanner)
    this.autoRunBannerEl = autoRunBanner
    autoRunBanner.querySelector('.agent-autorun-run')?.addEventListener('click', () => {
      const skill = this.pendingAutoRunSkill
      this.hideAutoRunBanner()
      if (skill) {
        this.runWithSkill(skill)
      }
    })
    autoRunBanner.querySelector('.agent-autorun-dismiss')?.addEventListener('click', () => {
      this.hideAutoRunBanner()
    })

    this.handleBtn = bar.querySelector('.agent-handle-btn')
    this.handleBadge = bar.querySelector('.agent-handle-badge')
    this.typewriterEl = bar.querySelector('.agent-typewriter-text')
    this.skillChipEl = bar.querySelector('.agent-skill-chip')
    this.promptInput = bar.querySelector('.agent-prompt-input')
    this.restoreBtn = bar.querySelector('.btn-restore-answer')
    this.modelPopoverBtn = bar.querySelector('.btn-model-popover')
    this.openSidebarBtn = bar.querySelector('.btn-open-sidebar')
    this.quickCardSidebarBtn = cardEl.querySelector('[data-action="open-sidebar"]')
    this.sendBtn = bar.querySelector('.btn-send-prompt')
    this.sendIcon = bar.querySelector('.send-icon')
    this.sendSpinner = bar.querySelector('.send-spinner')

    if (this.modelPopoverBtn) {
      this.modelPopoverCtrl = new QuickModelPopoverController({
        mountRoot: shadow,
        triggerEl: this.modelPopoverBtn,
        side: 'top',
        onBeforeOpen: async () => {
          await this.refreshPopoverModels()
        },
        getState: () => this.buildModelPopoverState(),
        onSelectChannel: async (channelId) => {
          await this.handleSelectPopoverChannel(channelId)
        },
        onSelectModel: async (modelId) => {
          await this.handleSelectPopoverModel(modelId)
        },
        onOpenSettings: () => {
          this.openModelSettings()
        },
      })
    }
  }

  private hydrateServerModelSelection(): void {
    try {
      const raw = window.localStorage.getItem(SERVER_SELECTED_MODEL_KEY)
      if (raw) {
        const parsed = JSON.parse(raw) as { channelId?: unknown; modelId?: unknown }
        if (typeof parsed.channelId === 'string' && typeof parsed.modelId === 'string' && parsed.modelId.trim()) {
          this.serverSelectedChannelId = parsed.channelId
          this.serverSelectedModelId = parsed.modelId.trim()
        }
      }
    } catch {
      // Ignore storage errors
    }
  }

  private persistServerModelSelection(channelId: string, modelId: string): void {
    this.serverSelectedChannelId = channelId
    this.serverSelectedModelId = modelId
    try {
      window.localStorage.setItem(SERVER_SELECTED_MODEL_KEY, JSON.stringify({ channelId, modelId }))
    } catch {
      // Ignore storage errors
    }
    window.dispatchEvent(new CustomEvent(SERVER_MODEL_CHANGED_EVENT, { detail: { channelId, modelId } }))
  }

  private async ensureServerModelsLoaded(force = false): Promise<void> {
    if (this.serverModelsLoaded && !force) return
    this.loadingPopoverModels = true
    this.modelPopoverCtrl?.update()
    try {
      const res = await fetch('/api/ai/models', { method: 'GET', credentials: 'include', cache: 'no-store' })
      if (res.ok) {
        const json = (await res.json().catch(() => null)) as { data?: { models?: ServerModelCatalogItem[] } } | null
        const remote = Array.isArray(json?.data?.models) ? json!.data!.models : []
        this.serverModels = [...remote, ...SERVER_LOCAL_FALLBACK_MODELS]
        this.serverModelsLoaded = true
        const valid =
          this.serverSelectedChannelId &&
          this.serverSelectedModelId &&
          this.serverModels.some((m) => m.channelId === this.serverSelectedChannelId && m.id === this.serverSelectedModelId)
        if (!valid) {
          const def = remote.find((m) => m.isDefault) ?? remote[0] ?? SERVER_LOCAL_FALLBACK_MODELS[0]
          if (def) {
            this.serverSelectedChannelId = def.channelId
            this.serverSelectedModelId = def.id
          }
        }
      }
    } catch {
      // Keep local fallback models
    } finally {
      this.loadingPopoverModels = false
      this.modelPopoverCtrl?.update()
    }
  }

  private async refreshPopoverModels(): Promise<void> {
    if (this.isServerAgentOwned()) {
      this.hydrateServerModelSelection()
      await this.ensureServerModelsLoaded(false)
      return
    }
    this.store = await loadWebModelProfiles().catch(() => this.store ?? parseModelProfiles(null))
    this.modelPopoverCtrl?.update()
    const active = getActiveModelProfile(this.store)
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

  private buildModelPopoverState() {
    const themeAttr = this.getAttribute('data-theme') === 'light' ? ('light' as const) : ('dark' as const)
    if (this.isServerAgentOwned()) {
      const channelMap = new Map<string, string>()
      for (const item of this.serverModels) {
        if (!channelMap.has(item.channelId)) {
          channelMap.set(item.channelId, item.channelName || item.channelId)
        }
      }
      const channels = Array.from(channelMap.entries()).map(([value, label]) => ({ value, label }))
      const activeChannelId = this.serverSelectedChannelId && channelMap.has(this.serverSelectedChannelId) ? this.serverSelectedChannelId : (channels[0]?.value ?? 'browser-ai')
      const modelsForChannel = this.serverModels.filter((m) => m.channelId === activeChannelId).map((m) => ({ value: m.id, label: m.name || m.id }))
      const activeModelId =
        this.serverSelectedModelId && modelsForChannel.some((m) => m.value === this.serverSelectedModelId) ? this.serverSelectedModelId : (modelsForChannel[0]?.value ?? '')
      return {
        channels,
        selectedChannelId: activeChannelId,
        models: modelsForChannel,
        selectedModelId: activeModelId,
        loadingModels: this.loadingPopoverModels,
        theme: themeAttr,
      }
    }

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
      theme: themeAttr,
    }
  }

  private async handleSelectPopoverChannel(channelId: string): Promise<void> {
    if (this.isServerAgentOwned()) {
      const targetModels = this.serverModels.filter((m) => m.channelId === channelId)
      const nextModel = (targetModels.find((m) => m.isDefault) ?? targetModels[0])?.id ?? ''
      if (nextModel) {
        this.persistServerModelSelection(channelId, nextModel)
      }
      return
    }
    const store = this.store ?? (await loadWebModelProfiles().catch(() => parseModelProfiles(null)))
    if (store.activeProfileId === channelId) return
    const nextStore = setActiveModelProfile(store, channelId)
    this.store = nextStore
    await saveWebModelProfiles(nextStore)
    await this.refreshPopoverModels()
  }

  private async handleSelectPopoverModel(modelId: string): Promise<void> {
    if (!modelId) return
    if (this.isServerAgentOwned()) {
      const ch = this.serverSelectedChannelId || this.serverModels[0]?.channelId || 'browser-ai'
      this.persistServerModelSelection(ch, modelId)
      return
    }
    const store = this.store ?? (await loadWebModelProfiles().catch(() => parseModelProfiles(null)))
    const active = getActiveModelProfile(store)
    if (active.config.model === modelId) return
    const nextStore = upsertModelProfile(store, {
      ...active,
      config: {
        ...active.config,
        model: modelId,
      },
    })
    this.store = nextStore
    await saveWebModelProfiles(nextStore)
  }

  private initPosition(): void {
    const saved = loadPillPosition()
    if (saved) {
      this.position = saved
      this.applyPosition(saved)
    } else {
      this.position = null
      this.applyPosition(null)
    }
  }

  private applyPosition(pos: PillPosition | null): void {
    if (!this.bar) return
    if (pos && !this.isExpanded && !this.quickCardCtrl?.isVisible() && !this.isClosing) {
      this.bar.style.left = `${pos.x}px`
      this.bar.style.top = `${pos.y}px`
      this.bar.style.bottom = 'auto'
      this.bar.style.transform = 'none'
    } else {
      this.bar.style.left = '50%'
      this.bar.style.bottom = '20px'
      this.bar.style.top = 'auto'
      this.bar.style.transform = 'translateX(-50%)'
    }
  }

  private triggerGlideAndTypewriter(): void {
    if (this.isExpanded || this.isClosing) return
    if (this.handleBtn) {
      this.handleBtn.classList.remove('centered')
      this.handleBtn.classList.add('slid')
    }

    if (this.typewriterTimer) clearTimeout(this.typewriterTimer)
    if (this.typewriterEl) {
      this.typewriterEl.textContent = ''
      this.typewriterEl.classList.remove('visible')
    }

    let idx = 0
    const step = () => {
      if (this.isExpanded || this.isClosing || !this.typewriterEl) return
      idx += 1
      this.typewriterEl.textContent = FULL_LABEL.slice(0, idx)
      this.typewriterEl.classList.add('visible')
      if (idx < FULL_LABEL.length) {
        this.typewriterTimer = setTimeout(step, 40)
      }
    }
    this.typewriterTimer = setTimeout(step, 140)
  }

  private resetTypewriterState(): void {
    if (this.typewriterTimer) clearTimeout(this.typewriterTimer)
    if (this.typewriterEl) {
      this.typewriterEl.textContent = ''
      this.typewriterEl.classList.remove('visible')
    }
    if (this.handleBtn) {
      this.handleBtn.classList.remove('slid')
      this.handleBtn.classList.add('centered')
    }
  }

  private snapToDefaultCenter(): void {
    if (!this.position || this.isSnapping || this.isExpanded || this.isClosing || !this.bar) return
    const defaultPos = getDefaultBottomCenterPosition()
    this.isSnapping = true
    this.bar.classList.add('is-snapping')
    this.bar.style.left = `${defaultPos.x}px`
    this.bar.style.top = `${defaultPos.y}px`
    this.bar.style.bottom = 'auto'
    this.bar.style.transform = 'none'

    if (this.snapTimer) clearTimeout(this.snapTimer)
    this.snapTimer = setTimeout(() => {
      this.position = null
      this.isSnapping = false
      this.bar?.classList.remove('is-snapping')
      this.applyPosition(null)
      savePillPosition(null)
    }, 350)
  }

  private bindEvents(): void {
    if (!this.bar || !this.handleBtn) return

    // PointerCapture drag on Robot Handle (threshold > 4px distinguishes drag vs click)
    this.handleBtn.addEventListener('pointerdown', (e) => {
      if (this.isExpanded || this.quickCardCtrl?.isVisible() || this.isSnapping || this.isClosing) return
      if (e.button !== 0) return

      const rect = this.bar!.getBoundingClientRect()
      this.dragStartInfo = {
        pointerId: e.pointerId,
        startX: rect.left,
        startY: rect.top,
        clientX: e.clientX,
        clientY: e.clientY,
      }
      this.hasMoved = false
      this.wasDragging = false

      try {
        this.handleBtn?.setPointerCapture(e.pointerId)
      } catch {
        // Ignore
      }
    })

    this.handleBtn.addEventListener('pointermove', (e) => {
      if (!this.dragStartInfo || !this.bar) return
      const dx = e.clientX - this.dragStartInfo.clientX
      const dy = e.clientY - this.dragStartInfo.clientY

      if (!this.hasMoved && Math.hypot(dx, dy) > 4) {
        this.hasMoved = true
        this.wasDragging = true
        this.bar.classList.add('is-dragging')
      }

      if (this.hasMoved) {
        const nextPos = computeSafePosition(e.clientX, e.clientY, {
          x: e.clientX - (this.dragStartInfo.startX + dx),
          y: e.clientY - (this.dragStartInfo.startY + dy),
        })
        this.position = nextPos
        this.applyPosition(nextPos)
      }
    })

    const onPointerEnd = (e: PointerEvent): void => {
      if (!this.dragStartInfo || !this.bar) return
      const moved = this.hasMoved
      this.dragStartInfo = null
      this.hasMoved = false
      this.bar.classList.remove('is-dragging')

      try {
        this.handleBtn?.releasePointerCapture(e.pointerId)
      } catch {
        // Ignore
      }

      if (moved) {
        setTimeout(() => {
          this.wasDragging = false
        }, 100)

        const rect = this.bar.getBoundingClientRect()
        const currentPos: PillPosition = { x: rect.left, y: rect.top }

        if (shouldSnapToBottomCenter(currentPos)) {
          this.snapToDefaultCenter()
        } else {
          this.position = currentPos
          savePillPosition(currentPos)
        }
      }
    }

    this.handleBtn.addEventListener('pointerup', onPointerEnd)
    this.handleBtn.addEventListener('pointercancel', onPointerEnd)

    // Handle click:
    // When expanded: acts as Close button
    // When collapsed: if has previous answer, opens Quick Card + bar; else opens bar
    this.handleBtn.addEventListener('click', (e) => {
      e.stopPropagation()
      if (this.wasDragging || this.isClosing || this.isSnapping) return

      if (this.isExpanded || this.quickCardCtrl?.isVisible()) {
        if (this.quickCardCtrl?.isVisible()) {
          this.quickCardCtrl.collapseCard('close')
        } else {
          this.closeBar()
        }
      } else {
        this.openBar()
        if (this.isProcessing && this.quickCardCtrl?.hasContent()) {
          this.quickCardCtrl.show()
        }
      }
    })

    // Double-click handle to reset to bottom-center immediately
    this.handleBtn.addEventListener('dblclick', (e) => {
      e.stopPropagation()
      if (this.isExpanded || this.isClosing || this.isSnapping) return
      this.snapToDefaultCenter()
    })

    // Click bar when collapsed expands it
    this.bar.addEventListener('click', () => {
      if (this.wasDragging || this.isClosing || this.isSnapping) return
      if (!this.isExpanded) {
        this.openBar()
        if (this.isProcessing && this.quickCardCtrl?.hasContent()) {
          this.quickCardCtrl.show()
        }
      }
    })

    // Restore answer sparkles button in bar
    this.restoreBtn?.addEventListener('click', (e) => {
      e.stopPropagation()
      if (this.quickCardCtrl?.isVisible()) {
        this.quickCardCtrl.collapseCard('pill')
        return
      }
      if (!this.quickCardCtrl) return
      if (!this.quickCardCtrl.hasContent() && this.lastAssistantMessage?.trim()) {
        this.quickCardCtrl.updateStream(this.lastAssistantMessage)
      }
      if (this.isProcessing || this.quickCardCtrl.hasContent()) {
        this.quickCardCtrl.show()
      }
    })

    this.quickCardSidebarBtn?.addEventListener('click', (e) => {
      e.stopPropagation()
      this.openSidebar()
    })

    // Sliders Button: Opens YGGIT-aligned "Models & Platform" quick popover
    this.modelPopoverBtn?.addEventListener('click', (e) => {
      e.preventDefault()
      e.stopPropagation()
      this.closeCommandMenu()
      this.modelPopoverCtrl?.toggle()
    })
    this.modelPopoverBtn?.addEventListener('contextmenu', (e) => {
      e.preventDefault()
      e.stopPropagation()
      this.modelPopoverCtrl?.close()
      this.openModelSettings()
    })

    // Sidebar Toggle Button on the right side of the pill bar
    this.openSidebarBtn?.addEventListener('click', (e) => {
      e.preventDefault()
      e.stopPropagation()
      this.modelPopoverCtrl?.close()
      this.openSidebar()
    })

    // Right-click anywhere on the pill bar opens settings directly
    this.bar.addEventListener('contextmenu', (e) => {
      e.preventDefault()
      e.stopPropagation()
      this.openAgentSettings()
    })

    // Form submit (runs selected command in command mode; otherwise sends prompt to Kiki)
    this.bar.addEventListener('submit', (e) => {
      e.preventDefault()
      if (this.isCommandMenuOpen && this.commandItems[this.commandSelectedIndex]) {
        this.executeCommandAt(this.commandSelectedIndex)
        return
      }
      void this.handleSubmitPrompt()
    })

    // Sync unified command menu as user types leading `>` or `/`
    this.promptInput?.addEventListener('input', () => {
      this.syncCommandMenuFromInput()
    })

    // Arrow / Enter / Escape / Backspace navigation while inside the pill input
    this.promptInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Backspace' && !this.promptInput?.value && this.selectedSkill) {
        this.setSelectedSkill(null)
        return
      }
      if (!this.isCommandMenuOpen) return
      if (e.key === 'ArrowDown') {
        e.preventDefault()
        if (this.commandItems.length > 0) {
          this.commandSelectedIndex = (this.commandSelectedIndex + 1) % this.commandItems.length
          this.renderCommandMenu()
        }
      } else if (e.key === 'ArrowUp') {
        e.preventDefault()
        if (this.commandItems.length > 0) {
          this.commandSelectedIndex = (this.commandSelectedIndex - 1 + this.commandItems.length) % this.commandItems.length
          this.renderCommandMenu()
        }
      } else if (e.key === 'Enter') {
        e.preventDefault()
        if (this.commandItems[this.commandSelectedIndex]) {
          this.executeCommandAt(this.commandSelectedIndex)
        }
      } else if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        this.closeCommandMenu()
        if (this.promptInput) {
          this.promptInput.value = ''
        }
        this.closeBar()
      }
    })
  }

  private bindGlobalListeners(): void {
    // ⌘J / Ctrl+J (chat), ⌘⇧P / Ctrl+Shift+P or double-tap backtick (command mode)
    this.keydownListener = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && (e.key === 'j' || e.key === 'J')) {
        e.preventDefault()
        e.stopPropagation()
        this.toggleExpand()
      } else if ((e.metaKey || e.ctrlKey) && e.shiftKey && (e.key === 'p' || e.key === 'P')) {
        e.preventDefault()
        e.stopPropagation()
        this.revealAndOpenBar({ mode: 'command' })
      } else if (isCommandPaletteBackquoteKey(e) && !e.metaKey && !e.ctrlKey && !e.altKey && !isKeyboardEventInEditableTarget(e)) {
        const now = Date.now()
        if (now - this.lastBacktickTime <= BACKTICK_DOUBLE_MS) {
          this.lastBacktickTime = 0
          e.preventDefault()
          e.stopPropagation()
          this.revealAndOpenBar({ mode: 'command' })
        } else {
          this.lastBacktickTime = now
        }
      } else if (e.key === 'Escape') {
        if (this.modelPopoverCtrl?.openState) {
          e.preventDefault()
          this.modelPopoverCtrl.close()
        } else if (this.isCommandMenuOpen) {
          e.preventDefault()
          this.closeCommandMenu()
          if (this.promptInput) this.promptInput.value = ''
          this.closeBar()
        } else if (this.quickCardCtrl?.isVisible()) {
          e.preventDefault()
          this.quickCardCtrl.collapseCard('close')
        } else if (this.isExpanded) {
          e.preventDefault()
          this.closeBar()
        }
      }
    }
    window.addEventListener('keydown', this.keydownListener)

    this.customOpenListener = (event: Event) => {
      const detail = (event as CustomEvent<{ mode?: 'chat' | 'command' } | undefined>).detail
      this.revealAndOpenBar(detail?.mode === 'command' ? { mode: 'command' } : undefined)
    }
    window.addEventListener('vws:agent_open', this.customOpenListener)

    this.customDrawerOpenListener = () => {
      this.quickCardCtrl?.hide()
      this.closeBar()
      openInjectedAgentDrawer('open')
    }
    window.addEventListener('vws:agent_drawer_open', this.customDrawerOpenListener)

    this.injectedDrawerEnabled = getStoredInjectedDrawerEnabled()
    void loadWebInjectedDrawerEnabled().then((enabled) => {
      this.injectedDrawerEnabled = enabled
    })
    this.unsubscribeInjectedDrawer = subscribeWebInjectedDrawerEnabled((enabled) => {
      this.injectedDrawerEnabled = enabled
    })

    this.windowMessageListener = (event: MessageEvent) => {
      if (event.data?.type === 'MAGICKMONKEY_OPEN_AGENT_PILL') {
        this.revealAndOpenBar()
      } else if (event.data?.type === 'MAGICKMONKEY_OPEN_AGENT_DRAWER') {
        this.quickCardCtrl?.hide()
        this.closeBar()
        openInjectedAgentDrawer('open')
      } else if (event.data?.type === 'MAGICKMONKEY_LOCALE_CHANGED' && event.data.payload?.locale) {
        setLocale(event.data.payload.locale)
      } else if (event.data?.type === 'MAGICKMONKEY_PILL_CONFIG_CHANGED' && event.data.payload) {
        this.handleConfigChanged(event.data.payload)
      } else if (event.data?.type === 'MAGICKMONKEY_SIDEPANEL_STATE' && !this.isServerAgentOwned()) {
        const sidePanelOpen = Boolean(event.data.payload?.open)
        if (sidePanelOpen) {
          this.modelPopoverCtrl?.close()
          this.quickCardCtrl?.hide()
          this.closeBar()
          this.style.display = 'none'
        } else {
          this.style.display = ''
          void loadWebModelProfiles().then((store) => {
            this.store = store
            this.modelPopoverCtrl?.update()
          })
          void fetchExtensionActiveAgentSession().then((snap) => {
            if (snap) this.applyExtensionSessionSnapshot(snap)
          })
        }
      } else if (
        event.data?.source === AGENT_RESPONSE_SOURCE &&
        event.data?.type === 'AGENT_PERMISSION_PROMPT' &&
        typeof event.data?.requestId === 'string' &&
        this.quickCardCtrl
      ) {
        const promptMsg = event.data as AgentPermissionPromptMessage
        ackPermissionPrompt(promptMsg.requestId)
        void this.quickCardCtrl.showApprovalPrompt(promptMsg.payload.tool, promptMsg.payload.params).then((approved) => {
          sendPermissionDecision(promptMsg.requestId, approved)
        })
      }
    }
    window.addEventListener('message', this.windowMessageListener)

    try {
      if (typeof chrome !== 'undefined' && chrome.runtime?.onMessage) {
        chrome.runtime.onMessage.addListener((message) => {
          if (message?.type === 'MAGICKMONKEY_LOCALE_CHANGED' && message.payload?.locale) {
            setLocale(message.payload.locale)
          } else if (message?.type === 'MAGICKMONKEY_PILL_CONFIG_CHANGED' && message.payload) {
            this.handleConfigChanged(message.payload)
          }
        })
      }
    } catch {
      // Ignore
    }

    // Click outside to collapse if empty
    this.pointerDownListener = (e: PointerEvent) => {
      if (this.modelPopoverCtrl?.containsEvent(e)) return
      const path = e.composedPath()

      if (!this.isExpanded && !this.quickCardCtrl?.isVisible()) return
      if (this.isClosing || this.quickCardCtrl?.isCollapsing) return

      if (this.bar && !path.includes(this.bar) && (!this.quickCardEl || !path.includes(this.quickCardEl)) && (!this.commandMenuEl || !path.includes(this.commandMenuEl))) {
        const inputVal = this.promptInput?.value.trim()
        if (!inputVal && !this.isProcessing) {
          if (this.quickCardCtrl?.isVisible()) {
            this.quickCardCtrl.collapseCard('close')
          } else {
            this.closeBar()
          }
        }
      }
    }
    document.addEventListener('pointerdown', this.pointerDownListener)

    // Window resize clamping
    this.resizeListener = () => {
      if (!this.position || this.isExpanded) return
      const margin = 12
      const maxX = Math.max(margin, window.innerWidth - PILL_WIDTH - margin)
      const maxY = Math.max(margin, window.innerHeight - 40 - margin)
      if (this.position.x > maxX || this.position.y > maxY) {
        this.position = {
          x: Math.max(margin, Math.min(maxX, this.position.x)),
          y: Math.max(margin, Math.min(maxY, this.position.y)),
        }
        this.applyPosition(this.position)
      }
    }
    window.addEventListener('resize', this.resizeListener)

    // Auto-hide Agent pill & card while document is in fullscreen
    this.fullscreenListener = () => {
      this.syncFullscreenVisibility()
    }
    document.addEventListener('fullscreenchange', this.fullscreenListener)
    document.addEventListener('webkitfullscreenchange', this.fullscreenListener)
  }

  private syncFullscreenVisibility(): void {
    const doc = document as Document & { webkitFullscreenElement?: Element | null }
    const isFullscreen = Boolean(doc.fullscreenElement || doc.webkitFullscreenElement)
    this.classList.toggle('is-fullscreen-hidden', isFullscreen)
  }

  /**
   * Expand the pill into input bar mode with dual ghost animation if remote.
   */
  openBar(): void {
    if (this.isExpanded || this.isClosing || this.isSnapping || !this.bar) return
    this.clearAllTimers()
    if (this.typewriterTimer) clearTimeout(this.typewriterTimer)
    if (this.typewriterEl) {
      this.typewriterEl.textContent = ''
      this.typewriterEl.classList.remove('visible')
    }
    this.handleBtn?.classList.remove('centered')
    this.handleBtn?.classList.add('slid')

    // Dual ghost vanish-expand animation if currently at a remote position
    if (this.position && this.vanishGhostEl) {
      this.vanishGhostEl.style.setProperty('--ghost-x', `${this.position.x}px`)
      this.vanishGhostEl.style.top = `${this.position.y}px`
      this.vanishGhostEl.classList.remove('hidden')

      this.bar.style.left = '50%'
      this.bar.style.bottom = '20px'
      this.bar.style.top = 'auto'
      this.bar.style.transform = 'translateX(-50%)'
      this.bar.classList.add('expand-anim')

      setTimeout(() => {
        this.vanishGhostEl?.classList.add('hidden')
        this.bar?.classList.remove('expand-anim')
      }, 400)
    } else {
      this.bar.style.left = '50%'
      this.bar.style.bottom = '20px'
      this.bar.style.top = 'auto'
      this.bar.style.transform = 'translateX(-50%)'
    }

    this.isExpanded = true
    this.bar.classList.add('is-expanded')
    this.handleBtn?.setAttribute('aria-expanded', 'true')
    this.handleBtn?.setAttribute('aria-label', t('agent.barClose'))
    this.handleBtn?.setAttribute('title', t('agent.barClose'))

    this.openTimer = setTimeout(() => {
      this.contentVisible = true
      this.bar?.classList.add('content-visible')
      this.promptInput?.focus()
    }, 400)
  }

  private ensureSkillsLoaded(force = false): void {
    const stale = Date.now() - this.skillsLoadedAt > 30_000
    if ((!force && this.skillsLoadedAt > 0 && !stale) || this.skillsFetchInFlight) return
    this.skillsFetchInFlight = callAgentTool('ext_skills_list', {}, false, 800)
      .then((res) => {
        if (res.ok && res.result && typeof res.result === 'object') {
          const rawSkills = (res.result as { skills?: unknown }).skills
          if (Array.isArray(rawSkills)) {
            this.cachedSkills = rawSkills
              .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
              .map((item) => ({
                id: String(item.id ?? item.name ?? ''),
                name: String(item.name ?? item.id ?? ''),
                description: typeof item.description === 'string' ? item.description : '',
                sourceType: typeof item.sourceType === 'string' ? item.sourceType : undefined,
                allowManual: item.allowManual !== false,
                allowAgentSelect: item.allowAgentSelect !== false,
                autoRun: (item.autoRun === 'ask' || item.autoRun === 'silent' ? item.autoRun : 'off') as 'off' | 'ask' | 'silent',
                enabled: item.enabled !== false,
                keywords:
                  item.triggers && typeof item.triggers === 'object' && Array.isArray((item.triggers as { keywords?: unknown }).keywords)
                    ? ((item.triggers as { keywords: unknown[] }).keywords.filter((k) => typeof k === 'string') as string[])
                    : undefined,
              }))
              .filter((s) => s.id && s.name)
            this.skillsLoadedAt = Date.now()
            if (this.isCommandMenuOpen && this.activeMenuMode === 'slash') {
              this.syncCommandMenuFromInput()
            }
          }
        }
      })
      .catch(() => {
        // Fallback to BUILTIN_SKILLS
      })
      .finally(() => {
        this.skillsFetchInFlight = null
      })
  }

  private getManualSkillItems(query: string): CachedSkillItem[] {
    if (this.cachedSkills.length > 0) {
      const q = query.trim().toLowerCase()
      return this.cachedSkills
        .filter((s) => {
          if (s.enabled === false) return false
          if (s.allowManual === false) return false
          if (!q) return true
          return s.name.toLowerCase().includes(q) || s.description.toLowerCase().includes(q) || (s.keywords ?? []).some((kw) => kw.toLowerCase().includes(q))
        })
        .sort((a, b) => a.name.localeCompare(b.name))
    }
    return filterManualSkills([...BUILTIN_SKILLS], query).map((s) => ({
      id: s.id,
      name: s.name,
      description: s.description,
      sourceType: s.source.type,
      allowManual: s.triggers?.allowManual !== false,
      allowAgentSelect: s.triggers?.allowAgentSelect !== false,
      autoRun: s.triggers?.autoRun === 'ask' || s.triggers?.autoRun === 'silent' ? s.triggers.autoRun : 'off',
      enabled: s.enabled,
    }))
  }

  private setSelectedSkill(skill: CachedSkillItem | null): void {
    this.selectedSkill = skill
    if (!this.skillChipEl) return
    if (!skill) {
      this.skillChipEl.classList.add('hidden')
      this.skillChipEl.textContent = ''
      return
    }
    this.skillChipEl.classList.remove('hidden')
    GME_setInnerHTML(
      this.skillChipEl,
      `<span class="agent-skill-chip-label">${escapeCommandHtml(skill.name)}</span><button type="button" class="agent-skill-chip-remove" aria-label="Remove skill">×</button>`
    )
    this.skillChipEl.querySelector('.agent-skill-chip-remove')?.addEventListener('click', (e) => {
      e.preventDefault()
      e.stopPropagation()
      this.setSelectedSkill(null)
      this.promptInput?.focus()
    })
  }

  private showAutoRunBanner(skill: CachedSkillItem): void {
    if (!this.autoRunBannerEl) return
    this.pendingAutoRunSkill = skill
    const isZh = currentLocale() === 'zh'
    const textEl = this.autoRunBannerEl.querySelector('.agent-autorun-text')
    const runBtn = this.autoRunBannerEl.querySelector('.agent-autorun-run')
    const dismissBtn = this.autoRunBannerEl.querySelector('.agent-autorun-dismiss')
    if (textEl) {
      textEl.textContent = isZh ? `检测到匹配场景，是否运行技能「${skill.name}」？` : `Matched skill "${skill.name}". Run it now?`
    }
    if (runBtn) runBtn.textContent = isZh ? '运行' : 'Run'
    if (dismissBtn) dismissBtn.textContent = isZh ? '忽略' : 'Dismiss'
    this.autoRunBannerEl.classList.remove('hidden')
  }

  private hideAutoRunBanner(): void {
    this.pendingAutoRunSkill = null
    this.autoRunBannerEl?.classList.add('hidden')
  }

  private runWithSkill(skill: CachedSkillItem): void {
    if (this.isProcessing) return
    this.setSelectedSkill(skill)
    this.revealAndOpenBar()
    void this.handleSubmitPrompt({ explicitSkill: skill })
  }

  private async checkAutoRunSkillsForPage(): Promise<void> {
    if (typeof window === 'undefined' || this.isProcessing) return
    const pageUrl = window.location.href
    if (!pageUrl || this.checkedAutoRunUrl === pageUrl) return
    this.checkedAutoRunUrl = pageUrl

    let matchedAuto: CachedSkillItem | null = null
    try {
      const res = await callAgentTool(
        'ext_skills_match',
        {
          url: pageUrl,
          intent: 'auto',
          mode: 'compact',
          maxMatched: 3,
        },
        false,
        800
      )
      if (res.ok && res.result && typeof res.result === 'object') {
        const list = (res.result as { matched?: unknown }).matched
        if (Array.isArray(list) && list.length > 0) {
          const first = list[0] as Record<string, unknown>
          const autoRun = first.autoRun === 'silent' || first.autoRun === 'ask' ? first.autoRun : 'off'
          if (autoRun !== 'off' && first.name) {
            matchedAuto = {
              id: String(first.id ?? first.name),
              name: String(first.name),
              description: typeof first.description === 'string' ? first.description : '',
              sourceType: typeof first.sourceType === 'string' ? first.sourceType : undefined,
              autoRun,
            }
          }
        }
      }
    } catch {
      // Fallback below
    }

    if (!matchedAuto) {
      const localMatches = matchSkillsForContext([...BUILTIN_SKILLS], { url: pageUrl, intent: 'auto', maxMatched: 1 })
      if (localMatches.length > 0) {
        const s = localMatches[0].skill
        const autoRun = s.triggers?.autoRun === 'silent' || s.triggers?.autoRun === 'ask' ? s.triggers.autoRun : 'off'
        if (autoRun !== 'off') {
          matchedAuto = { id: s.id, name: s.name, description: s.description, sourceType: s.source.type, autoRun }
        }
      }
    }

    if (!matchedAuto) return
    if (matchedAuto.autoRun === 'silent') {
      this.runWithSkill(matchedAuto)
    } else if (matchedAuto.autoRun === 'ask') {
      this.showAutoRunBanner(matchedAuto)
    }
  }

  private syncCommandMenuFromInput(): void {
    const rawValue = this.promptInput?.value ?? ''
    const parsed = parseCommandModeInput(rawValue)
    if (!parsed.active) {
      this.closeCommandMenu()
      return
    }
    this.activeMenuMode = parsed.mode
    if (parsed.mode === 'slash') {
      this.ensureSkillsLoaded()
      const skillItems: UnifiedMenuEntry[] = this.getManualSkillItems(parsed.query).map((skill) => ({ kind: 'skill', skill }))
      const cmdItems: UnifiedMenuEntry[] = filterCommandPaletteCommands(parsed.query).map((cmd) => ({ kind: 'command', cmd }))
      this.commandItems = [...skillItems, ...cmdItems]
    } else {
      this.commandItems = filterCommandPaletteCommands(parsed.query).map((cmd) => ({ kind: 'command', cmd }))
    }
    if (this.commandSelectedIndex >= this.commandItems.length) {
      this.commandSelectedIndex = 0
    }
    this.isCommandMenuOpen = true
    this.renderCommandMenu()
  }

  private renderCommandMenu(): void {
    if (!this.commandMenuEl || !this.commandListEl) return
    this.commandMenuEl.classList.remove('hidden')

    const isZh = currentLocale() === 'zh'
    if (this.commandHintEl) {
      this.commandHintEl.textContent =
        this.activeMenuMode === 'slash'
          ? isZh
            ? '↑↓ 选择 · Enter 选择技能或执行命令 · Esc 关闭'
            : '↑↓ Navigate · Enter Pick Skill / Run · Esc Close'
          : isZh
            ? '↑↓ 选择 · Enter 执行命令 · Esc 关闭'
            : '↑↓ Navigate · Enter Run · Esc Close'
    }

    if (this.commandItems.length === 0) {
      GME_setInnerHTML(this.commandListEl, `<li class="agent-command-empty">${escapeCommandHtml(isZh ? '无匹配技能或命令' : 'No matching skills or commands')}</li>`)
      return
    }

    const html = this.commandItems
      .map((entry, idx) => {
        const selectedClass = idx === this.commandSelectedIndex ? ' is-selected' : ''
        if (entry.kind === 'skill') {
          const hintHtml = entry.skill.description ? `<div class="agent-command-hint">${escapeCommandHtml(entry.skill.description)}</div>` : ''
          const badge = this.activeMenuMode === 'slash' ? '<span class="agent-menu-badge is-skill">SKILL</span>' : ''
          return `
            <li class="agent-command-item${selectedClass}" role="option" aria-selected="${idx === this.commandSelectedIndex}" data-index="${idx}">
              <span class="agent-command-icon is-skill">✦</span>
              <div class="agent-command-content">
                <div class="agent-command-title">${escapeCommandHtml(entry.skill.name)}</div>
                ${hintHtml}
              </div>
              ${badge}
            </li>
          `
        }
        const cmd = entry.cmd
        const titleText = cmd.title ?? cmd.text ?? cmd.id
        const iconHtml = cmd.iconHtml ? cmd.iconHtml : escapeCommandHtml(cmd.icon ?? '⌘')
        const hintHtml = cmd.hint ? `<div class="agent-command-hint">${escapeCommandHtml(cmd.hint)}</div>` : ''
        const badge = this.activeMenuMode === 'slash' ? '<span class="agent-menu-badge is-cmd">CMD</span>' : ''
        return `
          <li class="agent-command-item${selectedClass}" role="option" aria-selected="${idx === this.commandSelectedIndex}" data-index="${idx}">
            <span class="agent-command-icon">${iconHtml}</span>
            <div class="agent-command-content">
              <div class="agent-command-title">${escapeCommandHtml(titleText)}</div>
              ${hintHtml}
            </div>
            ${badge}
          </li>
        `
      })
      .join('')
    GME_setInnerHTML(this.commandListEl, html)

    const selected = this.commandListEl.querySelector<HTMLElement>(`.agent-command-item[data-index="${this.commandSelectedIndex}"]`)
    if (selected && typeof selected.scrollIntoView === 'function') {
      selected.scrollIntoView({ block: 'nearest' })
    }
  }

  private closeCommandMenu(): void {
    this.isCommandMenuOpen = false
    this.activeMenuMode = 'none'
    this.commandItems = []
    this.commandSelectedIndex = 0
    this.commandMenuEl?.classList.add('hidden')
  }

  private executeCommandAt(index: number): void {
    const entry = this.commandItems[index]
    if (!entry) return
    if (entry.kind === 'skill') {
      this.closeCommandMenu()
      if (this.promptInput) {
        this.promptInput.value = ''
        this.promptInput.focus()
      }
      this.setSelectedSkill(entry.skill)
      return
    }
    const cmd = entry.cmd
    const parsed = parseCommandModeInput(this.promptInput?.value ?? '')
    const queryArg = parsed.active ? parsed.query.trim() : ''
    this.closeCommandMenu()
    if (this.promptInput) {
      this.promptInput.value = ''
    }
    this.closeBar()
    try {
      cmd.action(queryArg)
    } catch {
      // Keep pill resilient if a user script command throws
    }
  }

  /**
   * Collapse the input bar into mini pill mode with dual ghost reappear animation if remote.
   */
  closeBar(): void {
    if (this.isClosing || !this.bar) return
    this.clearAllTimers()
    this.modelPopoverCtrl?.close()
    this.closeCommandMenu()
    this.contentVisible = false
    this.bar.classList.remove('content-visible')
    this.resetTypewriterState()

    if (this.position && this.reappearGhostEl) {
      this.isClosing = true
      this.bar.classList.add('is-closing')

      this.reappearGhostEl.style.setProperty('--ghost-x', `${this.position.x}px`)
      this.reappearGhostEl.style.top = `${this.position.y}px`
      this.reappearGhostEl.classList.remove('hidden')

      this.closeTimer = setTimeout(() => {
        this.isClosing = false
        this.isExpanded = false
        this.bar?.classList.remove('is-closing', 'is-expanded')
        this.reappearGhostEl?.classList.add('hidden')
        this.handleBtn?.setAttribute('aria-expanded', 'false')
        this.handleBtn?.setAttribute('aria-label', t('agent.barAria'))
        this.handleBtn?.setAttribute('title', t('agent.barDragHint'))

        if (this.position) {
          this.applyPosition(this.position)
        }
        if (!this.isPillEnabled) {
          this.isDormant = true
          this.bar?.classList.add('is-dormant')
        } else {
          this.triggerGlideAndTypewriter()
        }
      }, 400)
    } else {
      this.isExpanded = false
      this.bar.classList.remove('is-expanded')
      this.handleBtn?.setAttribute('aria-expanded', 'false')
      this.handleBtn?.setAttribute('aria-label', t('agent.barAria'))
      this.handleBtn?.setAttribute('title', t('agent.barDragHint'))

      this.closeTimer = setTimeout(() => {
        if (!this.isPillEnabled) {
          this.isDormant = true
          this.bar?.classList.add('is-dormant')
        } else {
          this.triggerGlideAndTypewriter()
        }
      }, 300)
    }
  }

  /**
   * Reveal the bar if dormant and expand it into chat or command mode.
   */
  revealAndOpenBar(options?: { mode?: 'chat' | 'command' }): void {
    if (this.isDormant || this.bar?.classList.contains('is-dormant')) {
      this.isDormant = false
      this.bar?.classList.remove('is-dormant')
    }

    const enterCommandMode = () => {
      if (this.promptInput) {
        if (!parseCommandModeInput(this.promptInput.value).active) {
          this.promptInput.value = '> '
        }
        this.promptInput.focus()
        const len = this.promptInput.value.length
        this.promptInput.setSelectionRange?.(len, len)
      }
      this.commandSelectedIndex = 0
      this.syncCommandMenuFromInput()
    }

    if (this.isExpanded) {
      if (options?.mode === 'command') {
        enterCommandMode()
      } else {
        this.promptInput?.focus()
      }
      return
    }

    this.openBar()
    if (options?.mode === 'command') {
      if (this.promptInput) {
        this.promptInput.value = '> '
      }
      this.commandSelectedIndex = 0
      this.syncCommandMenuFromInput()
      // Focus once expand transition reveals the input
      setTimeout(() => {
        if (this.isExpanded && parseCommandModeInput(this.promptInput?.value ?? '').active) {
          this.promptInput?.focus()
          const len = this.promptInput?.value.length ?? 0
          this.promptInput?.setSelectionRange?.(len, len)
        }
      }, 420)
    }
  }

  private updateLocalizedStrings(): void {
    if (!this.bar) return
    if (!this.isExpanded) {
      this.handleBtn?.setAttribute('aria-label', t('agent.barAria'))
      this.handleBtn?.setAttribute('title', t('agent.barDragHint'))
    } else {
      this.handleBtn?.setAttribute('aria-label', t('agent.barClose'))
      this.handleBtn?.setAttribute('title', t('agent.barClose'))
    }
    this.promptInput?.setAttribute('placeholder', t('agent.barPlaceholder'))
    this.restoreBtn?.setAttribute('title', t('agent.restoreQuickAnswer'))
    this.restoreBtn?.setAttribute('aria-label', t('agent.restoreQuickAnswer'))
    this.modelPopoverBtn?.setAttribute('title', t('agent.quickSwitchModel'))
    this.modelPopoverBtn?.setAttribute('aria-label', t('agent.quickSwitchModel'))
    this.openSidebarBtn?.setAttribute('title', t('popup.agentSidePanel'))
    this.openSidebarBtn?.setAttribute('aria-label', t('popup.agentSidePanel'))
    const sidebarLabel = currentLocale() === 'zh' ? '打开侧栏' : 'Open sidebar'
    this.quickCardSidebarBtn?.setAttribute('title', sidebarLabel)
    this.quickCardSidebarBtn?.setAttribute('aria-label', sidebarLabel)
    const overflowSidebarSpan = this.quickCardEl?.querySelector<HTMLElement>('[data-action="open-full-sidebar"] span')
    if (overflowSidebarSpan) {
      overflowSidebarSpan.textContent = currentLocale() === 'zh' ? '在侧栏查看全部' : 'Open full reply in sidebar'
    }

    this.sendBtn?.setAttribute('aria-label', t('agent.send'))

    const quickTitle = this.quickCardEl?.querySelector('.quick-card-title span')
    if (quickTitle) quickTitle.textContent = t('agent.quickCardTitle')

    const minimizeBtn = this.quickCardEl?.querySelector<HTMLButtonElement>('.quick-card-minimize')
    if (minimizeBtn) {
      minimizeBtn.title = t('agent.quickCardMinimize')
      minimizeBtn.setAttribute('aria-label', t('agent.quickCardMinimize'))
    }

    const closeBtn = this.quickCardEl?.querySelector<HTMLButtonElement>('.quick-card-close')
    if (closeBtn) {
      closeBtn.title = t('agent.quickCardClose')
      closeBtn.setAttribute('aria-label', t('agent.quickCardClose'))
    }

    const liveCodeHeader = this.quickCardEl?.querySelector('.live-code-header span')
    if (liveCodeHeader) liveCodeHeader.textContent = t('agent.liveCodeTitle')

    const runBtn = this.quickCardEl?.querySelector<HTMLButtonElement>('[data-action="run-code"]')
    if (runBtn) runBtn.textContent = t('agent.runOnPage')

    const undoBtn = this.quickCardEl?.querySelector<HTMLButtonElement>('[data-action="undo-code"]')
    if (undoBtn) undoBtn.textContent = t('agent.undoModifications')

    const saveBtn = this.quickCardEl?.querySelector<HTMLButtonElement>('[data-action="save-script"]')
    if (saveBtn) saveBtn.textContent = t('agent.saveAsScript')
  }

  /**
   * Toggle between expanded and collapsed states.
   */
  toggleExpand(): void {
    if (this.isDormant || this.bar?.classList.contains('is-dormant')) {
      this.revealAndOpenBar()
      return
    }
    if (this.quickCardCtrl?.isVisible()) {
      this.quickCardCtrl.collapseCard('close')
    } else if (this.isExpanded) {
      this.closeBar()
    } else {
      this.openBar()
      if (this.isProcessing && this.quickCardCtrl?.hasContent()) {
        this.quickCardCtrl.show()
      }
    }
  }

  private updateAssistantState(hasMessage: boolean, isBusy: boolean): void {
    this.bar?.classList.toggle('is-working', isBusy)
    const handleImg = this.handleBtn?.querySelector('.kiki-pill-img') as HTMLImageElement | null
    if (handleImg) {
      const nextSrc = isBusy ? KIKI_WORKING_SPRITE_DATA_URL : KIKI_IDLE_SPRITE_DATA_URL
      if (handleImg.getAttribute('src') !== nextSrc) {
        handleImg.setAttribute('src', nextSrc)
      }
    }
    if (this.handleBadge) {
      if (isBusy) {
        this.handleBadge.classList.remove('hidden')
        this.handleBadge.classList.add('is-busy')
      } else {
        this.handleBadge.classList.add('hidden')
        this.handleBadge.classList.remove('is-busy')
      }
    }

    if (this.restoreBtn) {
      if (hasMessage) {
        this.restoreBtn.classList.remove('hidden')
      } else {
        this.restoreBtn.classList.add('hidden')
      }
    }

    if (this.sendBtn && this.sendIcon && this.sendSpinner) {
      if (isBusy) {
        this.sendIcon.classList.add('hidden')
        this.sendSpinner.classList.remove('hidden')
        this.sendBtn.disabled = true
      } else {
        this.sendIcon.classList.remove('hidden')
        this.sendSpinner.classList.add('hidden')
        this.sendBtn.disabled = false
      }
    }
  }

  private async handleSubmitPrompt(options?: { explicitSkill?: CachedSkillItem }): Promise<void> {
    const explicitSkill = options?.explicitSkill ?? this.selectedSkill
    const rawPrompt = this.promptInput?.value.trim() ?? ''
    const isZh = currentLocale() === 'zh'
    const prompt = rawPrompt || (explicitSkill ? (isZh ? `在当前页面执行技能「${explicitSkill.name}」。` : `Run skill "${explicitSkill.name}" on the current page.`) : '')
    if (!prompt || this.isProcessing) return

    this.hideAutoRunBanner()
    this.setSelectedSkill(null)
    this.isProcessing = true
    this.activeAbort?.abort()
    const abortController = new AbortController()
    this.activeAbort = abortController
    this.updateAssistantState(true, true)

    if (this.promptInput) {
      this.promptInput.value = ''
    }

    const allowAllForRun = this.isAllowAll
    defaultAgentPermissionGate.setAllowAll(allowAllForRun)

    const runId = makeShortTelemetryId('run')
    const traceId = makeShortTelemetryId('tr')
    const turnStartedAt = Date.now()
    if (this.isServerAgentOwned()) {
      this.syncFromSharedSession()
    }
    const sessionId = this.pillSessionId || (this.pillSessionId = makeShortTelemetryId('sess'))
    if (this.isServerAgentOwned()) {
      appendSharedAgentMessage({
        id: `u-${turnStartedAt}`,
        role: 'user',
        content: prompt,
        sessionId,
        runId,
        traceId,
        createdAt: turnStartedAt,
      })
    }
    const logDomain = this.isServerAgentOwned() ? 'service' : 'extension'
    const traceSource = this.isServerAgentOwned() ? 'service-pill' : 'extension-pill'
    const traceToolExecutions: AgentTraceToolExecution[] = []
    const traceToolStarts = new Map<string, number>()
    let traceError: string | undefined
    recordLocalLog({
      domain: logDomain,
      level: 'info',
      module: 'agent-pill',
      message: `Run started: ${prompt.slice(0, 80)}`,
      sessionId,
      runId,
      traceId,
      meta: { url: typeof window !== 'undefined' ? window.location.pathname : '' },
    })
    this.quickCardCtrl?.reset()
    this.quickCardCtrl?.show()
    this.quickCardCtrl?.setStatus(isZh ? '正在连接…' : 'Connecting…')

    // Discover current page WebMCP tools (bridge + direct in-page fallback, prioritized)
    const pageTools = await listPageWebMcpToolsViaBridge().catch(() => [])
    if (pageTools.some((t) => t.source === 'bridge')) {
      this.extensionBridgeKnown = true
    }

    const webMcpMetaMap = new Map<string, ListedPageWebMcpTool>()
    const webMcpDefs: AgentToolDefinition[] = pageTools.slice(0, 32).map((tool) => {
      const llmName = tool.name.replace(/\./g, '__')
      webMcpMetaMap.set(llmName, tool)
      return {
        type: 'function',
        function: {
          name: llmName,
          description: tool.description ?? tool.name,
          parameters: tool.inputSchema ?? { type: 'object', properties: {} },
        },
      }
    })

    if (pageTools.length > 0) {
      this.quickCardCtrl?.setStatus(isZh ? '正在查看…' : 'Viewing…')
    }

    const allTools: AgentToolDefinition[] = [...AGENT_EXTENSION_TOOLS, IN_PAGE_SANDBOX_TOOL, ...webMcpDefs]
    const pageUrl = typeof window !== 'undefined' ? window.location.href : ''
    const pageContext = `Current page: ${pageUrl}`
    const webMcpContext =
      pageTools.length > 0
        ? `Detected WebMCP tools on this page (${pageTools.length}): ${pageTools
            .slice(0, 32)
            .map((t) => `${t.name.replace(/\./g, '__')} [${t.provider === 'native' ? 'site-native' : t.name.startsWith('vws.page.') ? 'page-helper' : 'script'}]`)
            .join(', ')}. Prefer site-native WebMCP and script tools over generic vws__page__* helpers.`
        : 'No WebMCP tools were detected on this page right now.'

    // Match Skills from extension cache (full injection when explicitly picked via `/` or autoRun; compact passive hints otherwise)
    let skillsContext = ''
    if (explicitSkill) {
      try {
        const skillRes = await callAgentTool('ext_skills_get', { id: explicitSkill.id }, false, 800)
        if (skillRes.ok && skillRes.result && typeof skillRes.result === 'object') {
          skillsContext = buildSkillsSystemPrompt([{ skill: skillRes.result as SkillDescriptor, score: 100, reasons: ['explicit'] }], 'full')
        }
      } catch {
        // Fallback below
      }
      if (!skillsContext) {
        const builtin = BUILTIN_SKILLS.find((s) => s.id === explicitSkill.id || s.name === explicitSkill.name)
        if (builtin) {
          skillsContext = buildSkillsSystemPrompt([{ skill: builtin, score: 100, reasons: ['explicit'] }], 'full')
        } else {
          skillsContext = `Explicitly selected Skill: **${explicitSkill.name}**${explicitSkill.description ? ` — ${explicitSkill.description}` : ''}`
        }
      }
    } else {
      try {
        const skillMatchRes = await callAgentTool(
          'ext_skills_match',
          {
            url: pageUrl,
            userText: prompt,
            toolNames: pageTools.map((t) => t.name),
            mode: 'compact',
            maxMatched: 3,
            intent: 'agent',
          },
          false,
          800
        )
        if (skillMatchRes.ok && skillMatchRes.result && typeof skillMatchRes.result === 'object') {
          const maybePrompt = (skillMatchRes.result as { prompt?: unknown }).prompt
          if (typeof maybePrompt === 'string' && maybePrompt.trim()) {
            skillsContext = maybePrompt.trim()
          }
        }
      } catch {
        // Fallback below
      }
      if (!skillsContext) {
        const fallbackMatched = matchSkillsForContext([...BUILTIN_SKILLS], {
          url: pageUrl,
          userText: prompt,
          toolNames: pageTools.map((t) => t.name),
          maxMatched: 2,
          intent: 'agent',
        })
        skillsContext = buildSkillsSystemPrompt(fallbackMatched, 'compact')
      }
    }

    const turnMessages: AgentChatMessage[] = [
      { role: 'system', content: [SYSTEM_PROMPT, pageContext, webMcpContext, skillsContext].filter(Boolean).join('\n\n') },
      ...this.conversationHistory.slice(-12),
      { role: 'user', content: prompt },
    ]

    let accumulated = ''
    let useDirectFallback = false
    const isServerPage = this.isServerAgentOwned()
    if (isServerPage) {
      this.hydrateServerModelSelection()
      await this.ensureServerModelsLoaded(false)
    } else {
      try {
        this.store = await loadWebModelProfiles()
      } catch {
        // Keep existing store if present
      }
    }
    const activeProvider = isServerPage
      ? this.serverSelectedChannelId === 'browser-ai' || this.serverSelectedChannelId === 'browser-local'
        ? this.serverSelectedChannelId
        : 'server'
      : this.store
        ? getActiveModelProfile(this.store).config.provider
        : null
    const activeModel = isServerPage ? this.serverSelectedModelId || undefined : this.store ? getActiveModelProfile(this.store).config.model : undefined
    let onDeviceProvider: 'browser-ai' | 'browser-local' | null = activeProvider === 'browser-ai' || activeProvider === 'browser-local' ? activeProvider : null
    let onDeviceModel: string | undefined = activeModel
    let cachedCompactContext: { tools: AgentToolDefinition[]; systemContent: string } | null = null

    const prepareCompactOnDeviceTurn = async (messages: AgentChatMessage[]) => {
      if (!cachedCompactContext) {
        const l1Defs = allTools.filter((tool) => {
          const meta = lookupToolCatalogEntry(tool.function.name)
          return !meta || meta.tier === 'L1'
        })
        const selection = await selectActiveToolsAsync({
          query: prompt,
          availableTools: l1Defs,
          isCompactModel: true,
        })
        const capBlock = selection.tools.map((tool) => `- [tool] ${formatCompactToolSignature(tool)}: ${(tool.function.description || '').slice(0, 90)}`).join('\n')
        const systemContent = [COMPACT_SYSTEM_PROMPT_BODY, pageContext, capBlock ? `## Available Tools\n${capBlock}` : '', skillsContext ? skillsContext.slice(0, 600) : '']
          .filter(Boolean)
          .join('\n\n')
        cachedCompactContext = { tools: selection.tools, systemContent }
      }
      const rest = messages.filter((m) => m.role !== 'system')
      return {
        messages: [{ role: 'system' as const, content: cachedCompactContext.systemContent }, ...rest],
        tools: cachedCompactContext.tools,
      }
    }

    const runOnDeviceTurn = async (
      provider: 'browser-ai' | 'browser-local',
      model: string | undefined,
      messages: AgentChatMessage[],
      onDelta: (delta: string) => void,
      signal?: AbortSignal
    ) => {
      const compact = await prepareCompactOnDeviceTurn(messages)
      return provider === 'browser-ai'
        ? generateBrowserAiTurn({ messages: compact.messages, tools: compact.tools, onDelta, signal })
        : generateBrowserLocalTurn({ modelId: model ?? activeModel, messages: compact.messages, tools: compact.tools, onDelta, signal })
    }

    try {
      await runUnifiedAgentLoop({
        messages: turnMessages,
        tools: allTools,
        signal: abortController.signal,
        generateTurn: async ({ messages, tools, onDelta, signal }) => {
          if (onDeviceProvider) {
            return runOnDeviceTurn(onDeviceProvider, onDeviceModel, messages, onDelta, signal)
          }
          if (isServerPage) {
            const resp = await fetch('/api/ai/chat', {
              method: 'POST',
              credentials: 'include',
              headers: { 'Content-Type': 'application/json' },
              signal,
              body: JSON.stringify({
                messages: messages.filter((m) => m.role !== 'system'),
                tools,
                channelId: this.serverSelectedChannelId || undefined,
                model: this.serverSelectedModelId || undefined,
                pathname: typeof window !== 'undefined' ? window.location.pathname : '/',
                sessionId,
                runId,
                traceId,
              }),
            })
            const json = (await resp.json().catch(() => null)) as {
              code?: number
              message?: string
              data?: { reply?: string; toolCalls?: Array<{ id: string; type: 'function'; function: { name: string; arguments: string } }> }
            } | null
            if (!resp.ok || (json?.code && json.code !== 0)) {
              throw new Error(json?.message || `Server AI chat failed (${resp.status})`)
            }
            const replyText = json?.data?.reply ?? ''
            if (replyText) onDelta(replyText)
            return { text: replyText, toolCalls: json?.data?.toolCalls ?? [] }
          }
          if (!useDirectFallback) {
            const bridged = await streamAgentTurnViaBridge({
              messages,
              tools,
              onDelta,
              signal,
              connectTimeoutMs: this.extensionBridgeKnown ? 45_000 : 1_200,
            })
            if (bridged.available) {
              this.extensionBridgeKnown = true
              if ('onDeviceRequired' in bridged) {
                onDeviceProvider = bridged.onDeviceRequired.provider
                onDeviceModel = bridged.onDeviceRequired.model ?? activeModel
                return runOnDeviceTurn(onDeviceProvider, onDeviceModel, messages, onDelta, signal)
              }
              return bridged.response
            }
            useDirectFallback = true
          }

          // Standalone fallback (no extension bridge present)
          try {
            this.store = await loadWebModelProfiles()
          } catch {
            // Keep existing store if present
          }
          if (!this.store) {
            throw new Error('Extension bridge unavailable and no standalone model configuration found.')
          }
          const activeProfile = getActiveModelProfile(this.store)
          const needsKey = activeProfile.config.provider !== 'ollama'
          if (needsKey && !activeProfile.config.apiKey?.trim()) {
            throw new Error('当前激活的模型渠道未配置 API Key，请点击设置前往扩展管理页配置并保存。')
          }
          return streamOpenApiChat({
            config: activeProfile.config,
            messages,
            tools,
            onDelta,
            signal,
          })
        },
        executeTool: async (call, args) => {
          const llmName = call.function.name
          const webMcpMeta = webMcpMetaMap.get(llmName)
          if (webMcpMeta) {
            // Confirm write WebMCP tools via inline Quick Card banner unless Allow All is active
            if (!allowAllForRun && webMcpMeta.readOnlyHint !== true && this.quickCardCtrl) {
              const approved = await this.quickCardCtrl.showApprovalPrompt(webMcpMeta.name, args)
              if (!approved) {
                return {
                  ok: false,
                  error: `User denied WebMCP tool: ${webMcpMeta.name}. Do NOT retry or invoke other destructive tools in this turn; report honestly to the user.`,
                }
              }
            }
            if (webMcpMeta.source === 'direct') {
              return executeDirectPageWebMcpTool(webMcpMeta.name, args)
            }
            const bridged = await executePageWebMcpToolViaBridge(webMcpMeta.name, args)
            if (bridged.ok) {
              return bridged
            }
            // Fall back to direct in-page call if bridge execution fails due to missing proxy
            return executeDirectPageWebMcpTool(webMcpMeta.name, args)
          }
          if (isBuiltinAgentToolName(llmName)) {
            return callAgentTool(llmName, args, allowAllForRun)
          }
          return { ok: false, error: `Unknown tool: ${llmName}` }
        },
        onEvent: (event) => {
          switch (event.type) {
            case 'status':
              this.quickCardCtrl?.setStatus(describeThinkingStatus(event.text, isZh))
              break
            case 'delta':
              accumulated = event.fullText
              this.lastAssistantMessage = accumulated
              if (accumulated.trim()) {
                this.quickCardCtrl?.setStatus('')
              }
              this.quickCardCtrl?.updateStream(accumulated)
              break
            case 'tool_start':
              this.quickCardCtrl?.setStatus(describeAgentPhase(event.name, isZh))
              traceToolStarts.set(event.name, Date.now())
              recordLocalLog({
                domain: logDomain,
                level: 'debug',
                module: 'agent-pill-tool',
                message: `Tool start: ${event.name}`,
                sessionId,
                runId,
                traceId,
                meta: { tool: event.name },
              })
              break
            case 'tool_end': {
              const toolStart = traceToolStarts.get(event.name) ?? Date.now()
              traceToolStarts.delete(event.name)
              traceToolExecutions.push({
                name: event.name,
                ok: Boolean(event.ok),
                durationMs: Math.max(0, Date.now() - toolStart),
              })
              recordLocalLog({
                domain: logDomain,
                level: event.ok ? 'ok' : 'error',
                module: 'agent-pill-tool',
                message: `Tool ${event.ok ? 'ok' : 'failed'}: ${event.name}`,
                sessionId,
                runId,
                traceId,
                meta: { tool: event.name, ok: event.ok },
              })
              break
            }
            case 'error':
              traceError = event.message
              recordLocalLog({
                domain: logDomain,
                level: 'error',
                module: 'agent-pill',
                message: event.message,
                sessionId,
                runId,
                traceId,
              })
              accumulated = accumulated ? `${accumulated}\n\n[${event.message}]` : `[请求出错]: ${event.message}`
              this.lastAssistantMessage = accumulated
              this.quickCardCtrl?.setStatus('')
              this.quickCardCtrl?.updateStream(accumulated)
              break
            case 'done': {
              this.conversationHistory = event.messages.filter((m) => m.role !== 'system').slice(-16)
              const runDurationMs = Math.max(0, Date.now() - turnStartedAt)
              recordLocalLog({
                domain: logDomain,
                level: 'ok',
                module: 'agent-pill',
                message: 'Run completed',
                sessionId,
                runId,
                traceId,
                durationMs: runDurationMs,
              })
              recordAgentTrace({
                domain: logDomain,
                source: traceSource,
                status: traceError ? 'error' : 'success',
                durationMs: runDurationMs,
                sessionId,
                runId,
                traceId,
                pathname: typeof window !== 'undefined' ? window.location.pathname : '',
                userPrompt: prompt,
                matchedSkills: [],
                toolNames: [...new Set(traceToolExecutions.map((t) => t.name))],
                toolExecutions: traceToolExecutions,
                visibleContent: accumulated || undefined,
                ...(traceError ? { error: traceError } : {}),
              })
              if (this.isServerAgentOwned() && accumulated.trim()) {
                appendSharedAgentMessage({
                  id: `a-${Date.now()}`,
                  role: 'assistant',
                  content: accumulated,
                  sessionId,
                  runId,
                  traceId,
                  durationMs: runDurationMs,
                  createdAt: Date.now(),
                })
              } else if (!this.isServerAgentOwned() && accumulated.trim()) {
                void appendExtensionAgentTurn(prompt, accumulated)
              }
              this.quickCardCtrl?.setStatus('')
              break
            }
          }
        },
      })
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) {
        const errorMsg = err instanceof Error ? err.message : String(err)
        accumulated = `[请求出错]: ${errorMsg}`
        this.lastAssistantMessage = accumulated
        this.quickCardCtrl?.updateStream(accumulated)
        if (this.isServerAgentOwned()) {
          appendSharedAgentMessage({
            id: `e-${Date.now()}`,
            role: 'error',
            content: errorMsg,
            sessionId,
            runId,
            traceId,
            durationMs: Math.max(0, Date.now() - turnStartedAt),
            createdAt: Date.now(),
          })
        } else {
          void appendExtensionAgentTurn(prompt, accumulated)
        }
      }
      this.quickCardCtrl?.setStatus('')
    } finally {
      this.isProcessing = false
      if (this.activeAbort === abortController) {
        this.activeAbort = null
      }
      this.updateAssistantState(Boolean(this.lastAssistantMessage), false)
      // Always reset single-run Allow All after turn completion/failure
      this.isAllowAll = false
      defaultAgentPermissionGate.resetRunState()
    }
  }

  private isServerAgentOwned(): boolean {
    if (typeof document === 'undefined') return false
    return document.documentElement?.dataset?.magkyServerAgent === '1' || Boolean(document.querySelector('meta[name="magky-server-agent"]'))
  }

  /**
   * Open the Kiki sidebar:
   * - On Magky Server pages, opens the right-hand workspace drawer via `mm_agent_drawer`.
   * - When the debug setting "Use In-Page Drawer (Debug)" is enabled (`true`), opens the
   *   injected Shadow DOM `<vws-agent-drawer>` so `/browser` Agents can inspect and debug Kiki.
   * - By default (`false`), opens Chrome's native Side Panel (`GME_openAgentSidePanel` on admin pages
   *   or `tryOpenExtensionAgentSidePanel()` on web pages).
   */
  openSidebar(): void {
    this.quickCardCtrl?.hide()
    this.closeBar()
    if (this.isServerAgentOwned()) {
      void executeDirectPageWebMcpTool('mm_agent_drawer', { action: 'open' })
      return
    }
    if (this.injectedDrawerEnabled || getStoredInjectedDrawerEnabled()) {
      openInjectedAgentDrawer('open')
      return
    }
    const openNative = (globalThis as Record<string, unknown>).GME_openAgentSidePanel
    if (typeof openNative === 'function') {
      void (openNative as () => Promise<void>)().catch(() => {
        openInjectedAgentDrawer('open')
      })
      return
    }
    void tryOpenExtensionAgentSidePanel().then((ok) => {
      if (!ok) {
        openInjectedAgentDrawer('open')
      }
    })
  }

  /**
   * Open Agent settings:
   * - On Magky Server pages (`data-magky-server-agent="1"`), navigate to the Server settings page.
   * - On third-party pages, open the Chrome extension admin page.
   */
  openAgentSettings(): void {
    if (this.isServerAgentOwned()) {
      const event = new CustomEvent('vws:open_server_settings', { cancelable: true })
      const notPrevented = window.dispatchEvent(event)
      if (notPrevented) {
        window.location.href = '/settings/models'
      }
      return
    }
    this.openExtensionAdmin('admin.html#agents/inpage')
  }

  /**
   * Open Model Channels configuration (invoked from the gear icon inside the Models & Platform popover).
   */
  openModelSettings(): void {
    if (this.isServerAgentOwned()) {
      this.openAgentSettings()
      return
    }
    this.openExtensionAdmin('admin.html#agents/models')
  }

  /**
   * Open or focus a tab in the Magky Chrome extension admin page.
   * Dispatches via multiple isolated-world safe channels to ensure the extension background creates the tab.
   * @param page Target admin page path and hash (e.g. 'admin.html#agents/inpage')
   */
  openExtensionAdmin(page = 'admin.html#agents/inpage'): void {
    // 1. Synchronous CustomEvent to isolated content script bridge (both window and document)
    if (typeof window !== 'undefined') {
      try {
        window.dispatchEvent(new CustomEvent('vws:open_admin_page', { detail: { page } }))
      } catch {
        // Ignore
      }
      try {
        document.dispatchEvent(new CustomEvent('vws:open_admin_page', { detail: { page } }))
      } catch {
        // Ignore
      }
      // 2. window.postMessage directly to extension bridge listeners
      try {
        window.postMessage(
          {
            source: 'MAGICKMONKEY_PAGE_AGENT',
            type: 'MAGICKMONKEY_OPEN_ADMIN',
            payload: { page },
          },
          '*'
        )
      } catch {
        // Ignore
      }
    }

    // 3. Agent Tool Bridge
    void callAgentTool('ext_open_admin', { page }).catch(() => undefined)

    // 4. In case runtime is in extension context
    if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
      try {
        void chrome.runtime.sendMessage({ type: 'OPEN_ADMIN_PAGE', page }).catch(() => undefined)
      } catch {
        // Ignore
      }
    }
  }

  private async handleSaveScript(code: string): Promise<void> {
    const fileName = `agent-script-${Date.now().toString().slice(-4)}.user.js`
    const userscriptTemplate = `// ==UserScript==\n// @name         Agent Script\n// @match        *://*/*\n// @version      0.1.0\n// ==/UserScript==\n\n${code}\n`

    const res = await callAgentTool('ext_scripts_upsert', {
      file: fileName,
      content: userscriptTemplate,
    })

    const saveBtn = this.shadowRoot?.querySelector<HTMLButtonElement>('[data-action="save-code"]')
    if (saveBtn) {
      saveBtn.textContent = res.ok ? '✓ 已保存' : '✕ 保存失败'
      setTimeout(() => {
        saveBtn.textContent = '💾 保存为脚本'
      }, 2500)
    }
  }
}

/**
 * Register <vws-agent-pill> custom element.
 */
export function defineVwsAgentPill(): void {
  if (typeof customElements !== 'undefined' && !customElements.get('vws-agent-pill')) {
    customElements.define('vws-agent-pill', VwsAgentPillElement)
  }
}
