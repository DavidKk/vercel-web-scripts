/**
 * In-page Agent Pill custom element (<vws-agent-pill>) with PointerCapture drag,
 * dual-ghost animations, typewriter glide, downward-compressing quick card,
 * and model selection popover with Allow All toggle.
 * 1:1 Aligned with Yggdrasil GitAgentBar interaction model.
 */

import { AGENT_RESPONSE_SOURCE, type AgentPermissionPromptMessage } from '@shared/agent/agent-bridge'
import { runUnifiedAgentLoop } from '@shared/agent/agent-loop'
import { defaultAgentPermissionGate } from '@shared/agent/agent-permission'
import { AGENT_EXTENSION_TOOLS, AGENT_MAINTENANCE_PRINCIPLE, IN_PAGE_SANDBOX_TOOL, isBuiltinAgentToolName } from '@shared/agent/extension-tools'
import { getActiveModelProfile } from '@shared/agent/model-profiles'
import { streamOpenApiChat } from '@shared/agent/openapi-client'
import type { AgentChatMessage, AgentToolDefinition, ModelChannelStore } from '@shared/agent/types'
import { getStoredAgentPillEnabled, loadWebAgentPillEnabled, loadWebModelProfiles, subscribeWebAgentPillEnabled, subscribeWebModelProfiles } from '@shared/agent/web-storage-client'
import { setLocale, subscribeLocale, t } from '@shared/i18n'
import { buildSkillsSystemPrompt, matchSkillsForContext } from '@shared/skills/matcher'
import { BUILTIN_SKILLS } from '@shared/skills/presets'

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

const SVG_CLOSE = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>`
const SVG_SPARKLES = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m12 3-1.912 5.813a2 2 0 0 1-1.275 1.275L3 12l5.813 1.912a2 2 0 0 1 1.275 1.275L12 21l1.912-5.813a2 2 0 0 1 1.275-1.275L21 12l-5.813-1.912a2 2 0 0 1-1.275-1.275L12 3Z"/><path d="M5 3v4"/><path d="M19 17v4"/><path d="M3 5h4"/><path d="M17 19h4"/></svg>`
const SVG_SETTINGS = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>`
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
  private modelSettingsBtn: HTMLButtonElement | null = null
  private sendBtn: HTMLButtonElement | null = null
  private sendIcon: HTMLElement | null = null
  private sendSpinner: HTMLElement | null = null

  private vanishGhostEl: HTMLElement | null = null
  private reappearGhostEl: HTMLElement | null = null
  private quickCardEl: HTMLElement | null = null
  private quickCardSpinner: HTMLElement | null = null
  private quickCardCtrl: AgentQuickCardController | null = null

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
        this.triggerGlideAndTypewriter()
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
    })

    this.unsubscribeStore = subscribeWebModelProfiles((nextStore) => {
      this.store = nextStore
    })

    this.unsubscribeLocale = subscribeLocale(() => {
      this.updateLocalizedStrings()
    })
  }

  disconnectedCallback(): void {
    this.activeAbort?.abort()
    this.activeAbort = null
    this.clearAllTimers()
    this.unsubscribeStore?.()
    this.unsubscribePillEnabled?.()
    this.unsubscribeLocale?.()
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
    let effective: 'light' | 'dark' = 'dark'
    if (this.themePref === 'light') {
      effective = 'light'
    } else if (this.themePref === 'dark') {
      effective = 'dark'
    } else {
      const isDark = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)').matches : false
      effective = isDark ? 'dark' : 'light'
    }
    this.setAttribute('data-theme', effective)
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
          <span class="quick-card-status hidden"></span>
          <span class="quick-card-spinner hidden">${SVG_SPINNER}</span>
        </div>
        <div class="quick-card-controls">
          <button type="button" class="quick-card-ctrl-btn" data-action="minimize-card" title="${t('agent.quickCardMinimize')}">${SVG_MINUS}</button>
          <button type="button" class="quick-card-ctrl-btn" data-action="close-card" title="${t('agent.quickCardClose')}">${SVG_CLOSE}</button>
        </div>
      </div>
      <div class="quick-card-body">
        <div class="quick-card-approval hidden"></div>
        <div class="quick-card-tools hidden"></div>
        <div class="quick-card-stream-text"></div>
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
    this.quickCardSpinner = cardEl.querySelector('.quick-card-spinner')

    this.quickCardCtrl = new AgentQuickCardController(cardEl, {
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
        <input type="text" class="agent-prompt-input" placeholder="${t('agent.barPlaceholder')}" autocomplete="off" />

        <!-- Sparkles Button: Restore recent answer -->
        <button type="button" class="btn-restore-answer hidden" title="${t('agent.restoreQuickAnswer')}" aria-label="${t('agent.restoreQuickAnswer')}">
          ${SVG_SPARKLES}
        </button>

        <!-- Settings Button: Directly opens extension in-page agent configuration -->
        <button type="button" class="btn-model-settings" title="${t('agent.openAgentSettings')}" aria-label="${t('agent.openAgentSettings')}">
          ${SVG_SETTINGS}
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
    this.handleBtn = bar.querySelector('.agent-handle-btn')
    this.handleBadge = bar.querySelector('.agent-handle-badge')
    this.typewriterEl = bar.querySelector('.agent-typewriter-text')
    this.promptInput = bar.querySelector('.agent-prompt-input')
    this.restoreBtn = bar.querySelector('.btn-restore-answer')
    this.modelSettingsBtn = bar.querySelector('.btn-model-settings')
    this.sendBtn = bar.querySelector('.btn-send-prompt')
    this.sendIcon = bar.querySelector('.send-icon')
    this.sendSpinner = bar.querySelector('.send-spinner')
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
        if (this.lastAssistantMessage) {
          this.openBar()
          this.quickCardCtrl?.show()
        } else {
          this.openBar()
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
        if (this.lastAssistantMessage) {
          this.openBar()
          this.quickCardCtrl?.show()
        } else {
          this.openBar()
        }
      }
    })

    // Restore answer sparkles button in bar
    this.restoreBtn?.addEventListener('click', (e) => {
      e.stopPropagation()
      if (this.quickCardCtrl?.isVisible()) {
        this.quickCardCtrl.collapseCard('pill')
      } else {
        this.quickCardCtrl?.show()
      }
    })

    // Settings Button: Server pages navigate to Server settings; third-party pages open extension admin
    this.modelSettingsBtn?.addEventListener('click', (e) => {
      e.preventDefault()
      e.stopPropagation()
      this.openAgentSettings()
    })
    this.modelSettingsBtn?.addEventListener('contextmenu', (e) => {
      e.preventDefault()
      e.stopPropagation()
      this.openAgentSettings()
    })

    // Right-click anywhere on the pill bar opens settings directly
    this.bar.addEventListener('contextmenu', (e) => {
      e.preventDefault()
      e.stopPropagation()
      this.openAgentSettings()
    })

    // Form submit
    this.bar.addEventListener('submit', (e) => {
      e.preventDefault()
      void this.handleSubmitPrompt()
    })
  }

  private bindGlobalListeners(): void {
    // ⌘J / Ctrl+J global shortcut
    this.keydownListener = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && (e.key === 'j' || e.key === 'J')) {
        e.preventDefault()
        e.stopPropagation()
        this.toggleExpand()
      } else if (e.key === 'Escape') {
        if (this.quickCardCtrl?.isVisible()) {
          e.preventDefault()
          this.quickCardCtrl.collapseCard('close')
        } else if (this.isExpanded) {
          e.preventDefault()
          this.closeBar()
        }
      }
    }
    window.addEventListener('keydown', this.keydownListener)

    this.customOpenListener = () => {
      this.revealAndOpenBar()
    }
    window.addEventListener('vws:agent_open', this.customOpenListener)

    this.windowMessageListener = (event: MessageEvent) => {
      if (event.data?.type === 'MAGICKMONKEY_OPEN_AGENT_PILL') {
        this.revealAndOpenBar()
      } else if (event.data?.type === 'MAGICKMONKEY_LOCALE_CHANGED' && event.data.payload?.locale) {
        setLocale(event.data.payload.locale)
      } else if (event.data?.type === 'MAGICKMONKEY_PILL_CONFIG_CHANGED' && event.data.payload) {
        this.handleConfigChanged(event.data.payload)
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
      const path = e.composedPath()

      if (!this.isExpanded && !this.quickCardCtrl?.isVisible()) return
      if (this.isClosing || this.quickCardCtrl?.isCollapsing) return

      if (this.bar && !path.includes(this.bar) && this.quickCardEl && !path.includes(this.quickCardEl)) {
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

  /**
   * Collapse the input bar into mini pill mode with dual ghost reappear animation if remote.
   */
  closeBar(): void {
    if (this.isClosing || !this.bar) return
    this.clearAllTimers()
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
   * Reveal the bar if dormant and expand it into input mode.
   */
  revealAndOpenBar(): void {
    if (this.isDormant || this.bar?.classList.contains('is-dormant')) {
      this.isDormant = false
      this.bar?.classList.remove('is-dormant')
    }
    if (this.isExpanded) {
      this.promptInput?.focus()
      return
    }
    this.openBar()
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
    this.modelSettingsBtn?.setAttribute('title', t('agent.openAgentSettings'))
    this.modelSettingsBtn?.setAttribute('aria-label', t('agent.openAgentSettings'))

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
      if (this.lastAssistantMessage) {
        this.openBar()
        this.quickCardCtrl?.show()
      } else {
        this.openBar()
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
      } else if (hasMessage) {
        this.handleBadge.classList.remove('hidden', 'is-busy')
      } else {
        this.handleBadge.classList.add('hidden')
      }
    }

    if (this.restoreBtn) {
      if (hasMessage) {
        this.restoreBtn.classList.remove('hidden')
      } else {
        this.restoreBtn.classList.add('hidden')
      }
    }

    if (this.quickCardSpinner) {
      if (isBusy) {
        this.quickCardSpinner.classList.remove('hidden')
      } else {
        this.quickCardSpinner.classList.add('hidden')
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

  private async handleSubmitPrompt(): Promise<void> {
    const prompt = this.promptInput?.value.trim()
    if (!prompt || this.isProcessing) return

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

    this.quickCardCtrl?.reset()
    this.quickCardCtrl?.show()
    this.quickCardCtrl?.setStatus('Connecting…')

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
      this.quickCardCtrl?.setStatus(`Detected ${pageTools.length} WebMCP tool${pageTools.length === 1 ? '' : 's'}`)
    }

    const allTools: AgentToolDefinition[] = [...AGENT_EXTENSION_TOOLS, IN_PAGE_SANDBOX_TOOL, ...webMcpDefs]
    const pageUrl = typeof window !== 'undefined' ? window.location.href : ''
    const pageContext = `Current page: ${pageUrl}`
    const webMcpContext =
      pageTools.length > 0
        ? `Detected WebMCP tools on this page (${pageTools.length}): ${pageTools
            .slice(0, 32)
            .map((t) => `${t.name} [${t.provider === 'native' ? 'site-native' : t.name.startsWith('vws.page.') ? 'page-helper' : 'script'}]`)
            .join(', ')}. Prefer site-native WebMCP and script tools over generic vws.page.* helpers.`
        : 'No WebMCP tools were detected on this page right now.'

    // Match Skills from extension cache (zero network); fall back to builtin Skills standalone
    let skillsContext = ''
    try {
      const skillMatchRes = await callAgentTool(
        'ext_skills_match',
        {
          url: pageUrl,
          userText: prompt,
          toolNames: pageTools.map((t) => t.name),
          mode: 'compact',
          maxMatched: 3,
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
      })
      skillsContext = buildSkillsSystemPrompt(fallbackMatched, 'compact')
    }

    const turnMessages: AgentChatMessage[] = [
      { role: 'system', content: [SYSTEM_PROMPT, pageContext, webMcpContext, skillsContext].filter(Boolean).join('\n\n') },
      ...this.conversationHistory.slice(-12),
      { role: 'user', content: prompt },
    ]

    let accumulated = ''
    let useDirectFallback = false

    try {
      await runUnifiedAgentLoop({
        messages: turnMessages,
        tools: allTools,
        signal: abortController.signal,
        generateTurn: async ({ messages, tools, onDelta, signal }) => {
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
                return { ok: false, error: `User denied WebMCP tool: ${webMcpMeta.name}` }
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
              this.quickCardCtrl?.setStatus(event.text)
              break
            case 'delta':
              accumulated = event.fullText
              this.lastAssistantMessage = accumulated
              this.quickCardCtrl?.updateStream(accumulated)
              break
            case 'tool_start':
              this.quickCardCtrl?.upsertToolBadge(event.id, event.name, 'running')
              break
            case 'tool_end':
              this.quickCardCtrl?.upsertToolBadge(event.id, event.name, event.ok ? 'ok' : 'error')
              break
            case 'error':
              accumulated = accumulated ? `${accumulated}\n\n[${event.message}]` : `[请求出错]: ${event.message}`
              this.lastAssistantMessage = accumulated
              this.quickCardCtrl?.updateStream(accumulated)
              break
            case 'done':
              this.conversationHistory = event.messages.filter((m) => m.role !== 'system').slice(-16)
              this.quickCardCtrl?.setStatus('')
              break
          }
        },
      })
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) {
        const errorMsg = err instanceof Error ? err.message : String(err)
        accumulated = `[请求出错]: ${errorMsg}`
        this.lastAssistantMessage = accumulated
        this.quickCardCtrl?.updateStream(accumulated)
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
