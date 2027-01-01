import { sendShellMessage } from '@ext/shared/messages'
import { hasStoredExtensionModelProfiles, loadExtensionModelProfilesStore, saveExtensionModelProfilesStore } from '@ext/shared/model-profiles-vault'
import { isValidApiBaseUrl, normalizeApiBaseUrl } from '@ext/shell/webmcp/agent-llm-api-root'
import { agentLlmProviderNeedsApiKey, getAgentLlmProviderMeta } from '@ext/shell/webmcp/agent-llm-providers'
import { type AgentLlmModelInfo } from '@ext/shell/webmcp/agent-types'
import { isOperableWebMcpTabUrl } from '@ext/shell/webmcp/webmcp-support'
import type { WebMcpListedTool } from '@ext/shell/webmcp/webmcp-types'
import { hydrateIconSlot, hydrateMmIcons, setIconSlotKey, setIconSlotLoading } from '@ext/ui/mm-icons'
import { showMmNotification } from '@ext/ui/mm-notification'
import { updateMmTooltip } from '@ext/ui/shared/mm-tooltip'
import { buildAgentWakeDisplayTitle, buildAgentWakeExecutionPrompt, PENDING_WAKE_STORAGE_KEY, type PendingAgentWakeRecord } from '@shared/agent/agent-wake'
import { BROWSER_AI_MODEL_ID, BROWSER_AI_MODEL_NAME } from '@shared/agent/browser-ai-client'
import { LOCAL_BROWSER_MODELS } from '@shared/agent/local-models'
import { isModelAllowed } from '@shared/agent/model-filter'
import { getActiveModelProfile, MODEL_PROFILES_STORAGE_KEY, parseModelProfiles, setActiveModelProfile, upsertModelProfile } from '@shared/agent/model-profiles'
import { getModelPreset } from '@shared/agent/presets'
import { buildProfileModelSelectOptions, QuickModelPopoverController } from '@shared/agent/quick-model-popover'
import type { ActiveAgentRunSnapshot, AgentPendingApprovalSnapshot, AgentRuntimeServerEvent } from '@shared/agent/runtime-sync'
import { type AgentRuntimeClientState, AgentRuntimeSyncClient, hasExtensionRuntimeSync } from '@shared/agent/runtime-sync-client'
import { mountSidebarWakeBanner, mountUpgradeCountdownBanner, SidebarSlashMenuController, type UpgradeBannerHandle, type WakeBannerHandle } from '@shared/agent/sidebar-view'
import { hasProfileCredentials, suggestUpgradeByToolTierBoundary } from '@shared/agent/task-complexity'
import type { ModelChannelStore } from '@shared/agent/types'
import { formatAbsoluteTime24h, formatRelativeTime } from '@shared/format-relative-time'
import { autoLocalize, currentLocale, LOCALE_STORAGE_KEY, readStoredLocale, t } from '@shared/i18n'
import { maskSensitiveTokens } from '@shared/security/secret-rules'
import { currentThemePreference, setTheme, subscribeTheme, themeIconSvg, type ThemePreference } from '@shared/theme'
import { ensureMenuScrollIndicator as ensureMenuScrollIndicatorShared } from '@shared/ui/scroll-indicator'

import { type AgentUiMessage, runAgentLoop } from './agent-loop'
import { renderAgentMarkdownToHtml } from './agent-markdown'
import { bindMmScrollIndicatorByRef, createMmScrollIndicatorShell, refreshScrollIndicator } from './agent-scroll'
import {
  type AgentChatSession,
  type AgentChatSessionStore,
  createEmptySession,
  loadAgentSessionStore,
  saveAgentSessionStore,
  VWS_AGENT_CHAT_SESSIONS_KEY,
} from './agent-session-storage'
import { loadAgentLlmConfig, loadAgentPrefs, updateActiveModelId } from './agent-storage'
import { createThinkingCardElement, finalizeThinkingCard, updateThinkingCard } from './agent-thinking-card'
import { filterToolsForAgent } from './agent-tools'
import { VaultSidepanelPromptController } from './vault-prompt-card'

/**
 * Pretty-print JSON tool summaries for readable wrapping in the tool card body.
 * @param summary Raw tool result summary
 * @returns Display text (pretty JSON when parseable)
 */
function formatToolSummaryForDisplay(summary: string): string {
  const text = String(summary ?? '')
  const trimmed = text.trim()
  if (!trimmed || (trimmed[0] !== '{' && trimmed[0] !== '[')) {
    return text
  }
  try {
    return JSON.stringify(JSON.parse(trimmed), null, 2)
  } catch {
    return text
  }
}

/**
 * Side panel controller — Agent chat for the active browser tab.
 */
export class MmSidepanelApp extends HTMLElement {
  private bound = false
  private activeTabId: number | null = null
  private activeTabUrl = ''
  private chatAbort: AbortController | null = null
  private chatMessageCount = 0
  private sessionStore: AgentChatSessionStore | null = null
  /** In-memory empty draft until the first message creates a persisted session. */
  private draftSession: AgentChatSession | null = null
  private modelsLoading = false
  private preferredModelId = ''
  private modelOptions: AgentLlmModelInfo[] = []
  private modelsLoaded = false
  private profileStore: ModelChannelStore = parseModelProfiles(null)
  private modelPopoverCtrl: QuickModelPopoverController | null = null
  /** Last models.list / refresh failure for tooltip + notification. */
  private modelsError = ''
  /** Shared in-flight models refresh so clicks wait instead of no-op. */
  private modelsRefreshPromise: Promise<void> | null = null
  /** Bumped on each list attempt so stale in-flight runs cannot clobber newer UI state. */
  private modelsRefreshGeneration = 0
  private thinkingCard: HTMLElement | null = null
  private thinkingStartedAt = 0
  private runtimeClient: AgentRuntimeSyncClient | null = null
  private activeRunSnapshot: ActiveAgentRunSnapshot | null = null
  private renderedThinkingRunId = ''
  private renderedThinkingStepIds = new Set<string>()
  private streamingMessageEl: HTMLElement | null = null
  private approvalBannerEl: HTMLElement | null = null
  private activeApprovalId = ''
  private activeUpgradeBanner: UpgradeBannerHandle | null = null
  private activeWakeBanner: WakeBannerHandle | null = null
  private vaultPromptCtrl: VaultSidepanelPromptController | null = null
  private handledWakeIds = new Set<string>()
  private slashMenuCtrl: SidebarSlashMenuController | null = null
  private chatScrollRefresh: (() => void) | null = null
  private storageListener: ((changes: Record<string, chrome.storage.StorageChange>, area: string) => void) | undefined
  private presencePort: chrome.runtime.Port | null = null
  /** Polls WebMCP listTools so late script registration is visible in the empty state. */
  private webMcpToolsWatchTimer: ReturnType<typeof setInterval> | null = null
  /** Bumped on each status probe so stale in-flight results cannot clobber newer UI. */
  private webMcpToolsStatusGeneration = 0
  private lastWebMcpToolsReady = false
  private unsubscribeAutoLocalize: (() => void) | undefined
  private unsubscribeTheme: (() => void) | undefined

  private onTabActivated = (): void => {
    void this.refreshActiveTab().then(() => {
      void this.refreshWebMcpToolsStatus()
      void this.syncPendingAgentWake()
      void this.vaultPromptCtrl?.refresh(this.activeTabId)
    })
  }

  private onTabUpdated = (tabId: number, changeInfo: chrome.tabs.OnUpdatedInfo): void => {
    if (tabId !== this.activeTabId) {
      return
    }
    if (changeInfo.status === 'complete' || changeInfo.url) {
      void this.refreshActiveTab().then(() => {
        void this.refreshWebMcpToolsStatus()
        void this.syncPendingAgentWake()
      })
    }
  }

  private onDocumentVisibilityChange = (): void => {
    if (document.visibilityState === 'hidden') {
      return
    }
    void this.refreshWebMcpToolsStatus()
  }

  private onHistoryStateUpdated = (details: chrome.webNavigation.WebNavigationTransitionCallbackDetails): void => {
    if (details.tabId !== this.activeTabId || details.frameId !== 0) {
      return
    }
    // CSR soft navigations often register WebMCP tools after pushState.
    this.lastWebMcpToolsReady = false
    void this.refreshActiveTab().then(() => this.refreshWebMcpToolsStatus())
  }

  connectedCallback(): void {
    if (this.bound) {
      return
    }
    this.bound = true
    hydrateMmIcons(this)
    this.unsubscribeAutoLocalize = autoLocalize(this)
    this.unsubscribeTheme = subscribeTheme(() => {
      this.updateThemeButton()
    })
    this.updateThemeButton()
    this.bindEvents()
    this.bindPanelScrollIndicators()
    this.syncComposerSendState()
    const vaultExclusivePage = document.querySelector<HTMLElement>('[data-ref="vault-exclusive-page"]')
    if (vaultExclusivePage) {
      this.vaultPromptCtrl = new VaultSidepanelPromptController(vaultExclusivePage)
      void this.vaultPromptCtrl.refresh(this.activeTabId)
    }
    chrome.tabs.onActivated.addListener(this.onTabActivated)
    chrome.tabs.onUpdated.addListener(this.onTabUpdated)
    chrome.webNavigation.onHistoryStateUpdated.addListener(this.onHistoryStateUpdated)
    document.addEventListener('visibilitychange', this.onDocumentVisibilityChange)
    if (typeof chrome !== 'undefined' && chrome?.storage?.onChanged) {
      this.storageListener = (changes, area) => {
        if (area === 'local' && changes[MODEL_PROFILES_STORAGE_KEY]) {
          void this.syncFromModelChannels()
        }
        if (area === 'local' && changes[VWS_AGENT_CHAT_SESSIONS_KEY] && !this.isAgentBusy() && !hasExtensionRuntimeSync()) {
          void loadAgentSessionStore().then((nextStore) => {
            this.sessionStore = nextStore
            if (nextStore.activeSessionId) {
              this.draftSession = null
            }
            this.renderSessionMenu()
            this.renderChatLog()
          })
        }
        if (area === 'local' && changes[PENDING_WAKE_STORAGE_KEY]) {
          void this.syncPendingAgentWake()
        }
      }
      chrome.storage.onChanged.addListener(this.storageListener)
    }
    try {
      this.presencePort = chrome.runtime.connect({ name: 'magky-sidepanel-presence' })
    } catch {
      this.presencePort = null
    }
    if (hasExtensionRuntimeSync()) {
      this.runtimeClient = new AgentRuntimeSyncClient()
      this.runtimeClient.subscribe((event, state) => {
        void this.handleRuntimeSyncEvent(event, state)
      })
    }
    void this.bootstrap().then(() => this.syncPendingAgentWake())
  }

  private bindPanelScrollIndicators(): void {
    this.chatScrollRefresh = bindMmScrollIndicatorByRef(this, 'chat-log')
  }

  private scrollChatLogToBottom(): void {
    const log = this.querySelector('[data-ref="chat-log"]') as HTMLElement | null
    if (!log) {
      return
    }
    log.scrollTop = log.scrollHeight
    this.chatScrollRefresh?.()
    refreshScrollIndicator(log)
  }

  disconnectedCallback(): void {
    this.modelPopoverCtrl?.destroy()
    this.modelPopoverCtrl = null
    this.unsubscribeAutoLocalize?.()
    this.unsubscribeAutoLocalize = undefined
    this.unsubscribeTheme?.()
    this.unsubscribeTheme = undefined
    this.activeUpgradeBanner?.cancel()
    this.activeUpgradeBanner = null
    this.activeWakeBanner?.cancel()
    this.activeWakeBanner = null
    this.vaultPromptCtrl?.destroy()
    this.vaultPromptCtrl = null
    // Disconnect runtime subscriber port WITHOUT aborting background runs on panel close.
    if (this.runtimeClient) {
      this.runtimeClient.destroy()
      this.runtimeClient = null
    } else {
      this.chatAbort?.abort()
    }
    chrome.tabs.onActivated.removeListener(this.onTabActivated)
    chrome.tabs.onUpdated.removeListener(this.onTabUpdated)
    chrome.webNavigation.onHistoryStateUpdated.removeListener(this.onHistoryStateUpdated)
    document.removeEventListener('visibilitychange', this.onDocumentVisibilityChange)
    if (this.storageListener && typeof chrome !== 'undefined' && chrome?.storage?.onChanged) {
      chrome.storage.onChanged.removeListener(this.storageListener)
      this.storageListener = undefined
    }
    if (this.presencePort) {
      try {
        this.presencePort.disconnect()
      } catch {
        // ignore
      }
      this.presencePort = null
    }
    if (this.webMcpToolsWatchTimer) {
      clearInterval(this.webMcpToolsWatchTimer)
      this.webMcpToolsWatchTimer = null
    }
  }

  private updateThemeButton(): void {
    const btn = this.querySelector<HTMLButtonElement>('[data-action="toggle-theme"]')
    if (!btn) return
    const pref = currentThemePreference()
    const iconSpan = btn.querySelector<HTMLElement>('[data-ref="theme-icon"]')
    if (iconSpan) {
      iconSpan.innerHTML = themeIconSvg(pref)
    }
    const label = pref === 'auto' ? t('theme.auto') : pref === 'dark' ? t('theme.dark') : t('theme.light')
    btn.title = `${t('theme.switch')} (${label})`
    btn.setAttribute('aria-label', `${t('theme.switch')} (${label})`)
  }

  private bindEvents(): void {
    this.querySelector('[data-action="toggle-theme"]')?.addEventListener('click', () => {
      const currentPref = currentThemePreference()
      const nextPref: ThemePreference = currentPref === 'light' ? 'dark' : currentPref === 'dark' ? 'auto' : 'light'
      setTheme(nextPref)
    })
    this.querySelector('[data-action="send-chat"]')?.addEventListener('click', () => {
      void this.sendChat()
    })
    this.querySelector('[data-action="stop-chat"]')?.addEventListener('click', () => {
      this.activeUpgradeBanner?.cancel()
      if (this.runtimeClient && hasExtensionRuntimeSync()) {
        this.runtimeClient.sendCommand({ type: 'stop_run' })
      } else {
        this.chatAbort?.abort()
      }
    })
    this.querySelector('[data-action="new-session"]')?.addEventListener('click', () => {
      void this.newSession()
    })
    this.querySelector('[data-action="open-settings"]')?.addEventListener('click', () => {
      this.openModelChannelsAdmin()
    })
    const channelTrigger = this.querySelector<HTMLElement>('[data-ref="channel-trigger"]')
    if (channelTrigger) {
      this.modelPopoverCtrl = new QuickModelPopoverController({
        mountRoot: document.body,
        triggerEl: channelTrigger,
        side: 'bottom',
        onOpenChange: (open) => {
          const picker = this.querySelector('[data-ref="channel-picker"]')
          if (open) {
            this.hideSessionMenu()
            this.hideModelMenu()
            picker?.setAttribute('open', '')
          } else {
            picker?.removeAttribute('open')
          }
        },
        onBeforeOpen: async () => {
          await this.reloadProfileStore()
          if (!this.modelsLoaded && !this.modelsLoading) {
            void this.refreshGeminiModels({ force: true })
          }
        },
        getState: () => {
          const active = getActiveModelProfile(this.profileStore)
          const channels = this.profileStore.profiles.map((p) => ({
            value: p.id,
            label: p.name || getModelPreset(p.config.provider).name || p.config.provider,
          }))
          const presetModels =
            active.config.provider === 'browser-ai'
              ? [{ id: BROWSER_AI_MODEL_ID, name: BROWSER_AI_MODEL_NAME }]
              : active.config.provider === 'browser-local'
                ? LOCAL_BROWSER_MODELS
                : getModelPreset(active.config.provider).models
          const remoteModels = this.modelsLoaded && this.modelOptions.length > 0 ? this.modelOptions.map((m) => ({ id: m.id, name: m.displayName || m.id })) : undefined
          const currentModel = this.preferredModelId || active.config.model
          const models = buildProfileModelSelectOptions(active.config.provider, currentModel, presetModels, remoteModels, (m) => isModelAllowed(m, active.filter))
          return {
            channels,
            selectedChannelId: active.id,
            models,
            selectedModelId: currentModel || models[0]?.value || '',
            loadingModels: this.modelsLoading,
          }
        },
        onSelectChannel: async (channelId) => {
          const store = (await hasStoredExtensionModelProfiles()) ? await loadExtensionModelProfilesStore() : this.profileStore
          if (store.activeProfileId === channelId) return
          const nextStore = setActiveModelProfile(store, channelId)
          this.profileStore = nextStore
          await saveExtensionModelProfilesStore(nextStore)
          await this.syncFromModelChannels()
        },
        onSelectModel: async (modelId) => {
          await this.selectModel(modelId)
          const active = getActiveModelProfile(this.profileStore)
          const nextStore = upsertModelProfile(this.profileStore, {
            ...active,
            config: {
              ...active.config,
              model: modelId,
            },
          })
          this.profileStore = nextStore
          await saveExtensionModelProfilesStore(nextStore)
        },
        onOpenSettings: () => {
          this.openModelChannelsAdmin()
        },
      })
      channelTrigger.addEventListener('click', (event) => {
        event.stopPropagation()
        this.modelPopoverCtrl?.toggle()
      })
    }
    this.querySelector('[data-ref="model-trigger"]')?.addEventListener('click', (event) => {
      event.stopPropagation()
      void this.onModelTriggerClick()
    })
    this.querySelector('[data-ref="model-menu"]')?.addEventListener('click', (event) => {
      event.stopPropagation()
      const option = (event.target as HTMLElement).closest<HTMLElement>('[data-model-id]')
      if (!option) {
        return
      }
      const modelId = option.getAttribute('data-model-id')
      if (modelId) {
        void this.selectModel(modelId)
      }
    })
    document.addEventListener('click', (event) => {
      const target = event.target as Node | null
      const sessionPicker = this.querySelector('[data-ref="session-picker"]')
      const channelPicker = this.querySelector('[data-ref="channel-picker"]')
      const modelPicker = this.querySelector('[data-ref="model-picker"]')
      if (!sessionPicker?.contains(target)) {
        this.hideSessionMenu()
      }
      if (!channelPicker?.contains(target)) {
        this.hideChannelMenu()
      }
      if (!modelPicker?.contains(target)) {
        this.hideModelMenu()
      }
    })

    this.querySelector('[data-ref="session-trigger"]')?.addEventListener('click', (event) => {
      event.stopPropagation()
      this.toggleSessionMenu()
    })
    this.querySelector('[data-ref="session-menu"]')?.addEventListener('click', (event) => {
      event.stopPropagation()
      const target = event.target as HTMLElement
      if (target.closest('[data-action="new-session"]')) {
        void this.newSession()
        return
      }
      const deleteBtn = target.closest<HTMLElement>('[data-action="delete-session"]')
      if (deleteBtn) {
        const sessionId = deleteBtn.getAttribute('data-session-id')
        if (sessionId) {
          void this.deleteSession(sessionId)
        }
        return
      }
      const option = target.closest<HTMLElement>('[data-session-id][data-action="switch-session"]')
      if (option) {
        const sessionId = option.getAttribute('data-session-id')
        if (sessionId) {
          void this.switchSession(sessionId)
        }
      }
    })

    const chatInputEl = this.querySelector<HTMLTextAreaElement>('[data-ref="chat-input"]')
    const composerShellEl = this.querySelector<HTMLElement>('.mm-sidepanel-composer-shell')
    if (composerShellEl && chatInputEl) {
      this.slashMenuCtrl = new SidebarSlashMenuController({
        container: composerShellEl,
        input: chatInputEl,
        loadSkills: async () => {
          const res = await sendShellMessage({ type: 'AGENT_SKILLS_LIST' })
          if (!res.ok || !('data' in res) || !res.data || typeof res.data !== 'object') return []
          const rows = (res.data as { skills?: unknown }).skills
          if (!Array.isArray(rows)) return []
          return rows
            .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
            .map((item) => ({
              id: String(item.id ?? item.name ?? ''),
              name: String(item.name ?? item.id ?? ''),
              description: typeof item.description === 'string' ? item.description : '',
              sourceType: typeof item.sourceType === 'string' ? item.sourceType : undefined,
              allowManual: item.allowManual !== false,
              enabled: item.enabled !== false,
            }))
            .filter((s) => s.id && s.name)
        },
        onInputChanged: () => this.syncComposerSendState(),
        onSubmitSkill: (skill) => {
          if (!this.isAgentBusy() && chatInputEl) {
            chatInputEl.value = `/${skill.name}`
            this.syncComposerSendState()
            void this.sendChat()
          }
        },
      })
    }

    this.querySelector('[data-ref="chat-input"]')?.addEventListener('keydown', (event) => {
      if (event instanceof KeyboardEvent && event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault()
        void this.sendChat()
      }
    })
    this.querySelector('[data-ref="chat-input"]')?.addEventListener('input', () => {
      this.syncComposerSendState()
    })
    this.querySelectorAll<HTMLButtonElement>('[data-action="quick-prompt"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.promptKey as Parameters<typeof t>[0] | undefined
        if (!key) return
        const input = this.querySelector<HTMLTextAreaElement>('[data-ref="chat-input"]')
        if (!input) return
        input.value = t(key)
        this.syncComposerSendState()
        input.focus()
      })
    })
  }

  private syncComposerSendState(): void {
    const input = this.querySelector('[data-ref="chat-input"]') as HTMLTextAreaElement | null
    const send = this.querySelector('[data-action="send-chat"]') as HTMLButtonElement | null
    if (!send) {
      return
    }
    const running = send.classList.contains('hidden')
    const tabOk = this.isAgentCompatibleTab()
    const modelOk = Boolean(this.preferredModelId.trim())
    send.disabled = running || !tabOk || !input?.value.trim() || !modelOk
    if (!tabOk) {
      const reason = this.describeUnsupportedTab()
      send.removeAttribute('title')
      updateMmTooltip(send, reason, 'top')
    } else if (!this.preferredModelId.trim()) {
      send.removeAttribute('title')
      updateMmTooltip(send, t('sidepanel.selectModelToast'), 'top')
    } else {
      send.removeAttribute('title')
      updateMmTooltip(send, t('sidepanel.send'), 'top')
    }
  }

  private isAgentCompatibleTab(): boolean {
    const url = this.activeTabUrl
    return url.startsWith('http://') || url.startsWith('https://') || url.startsWith('chrome-extension://')
  }

  private describeUnsupportedTab(): string {
    const url = this.activeTabUrl
    if (!url) {
      return 'No active page. Open an http(s) or Magky admin tab first.'
    }
    if (url.startsWith('chrome://') || url.startsWith('edge://') || url.startsWith('about:') || url.startsWith('devtools:')) {
      return 'Current tab is a browser system page. Switch to an http(s) or Magky admin tab.'
    }
    if (url.startsWith('file:')) {
      return 'Local file tabs are not supported. Open an http(s) or Magky admin tab.'
    }
    return 'Agent only works on http(s) or Magky admin pages.'
  }

  private syncComposerTabGate(): void {
    const tabOk = this.isAgentCompatibleTab()
    const input = this.querySelector('[data-ref="chat-input"]') as HTMLTextAreaElement | null
    const modelTrigger = this.querySelector('[data-ref="model-trigger"]') as HTMLButtonElement | null
    if (input && input.getAttribute('aria-busy') !== 'true') {
      input.placeholder = tabOk ? t('sidepanel.messagePlaceholder') : this.describeUnsupportedTab()
    }
    if (modelTrigger) {
      // Do not gate on modelsLoading — a disabled button swallows further Refresh clicks.
      modelTrigger.disabled = !tabOk
      if (!tabOk) {
        updateMmTooltip(modelTrigger, this.describeUnsupportedTab(), 'top')
      }
    }
    if (!tabOk) {
      this.hideModelMenu()
    }
    this.syncComposerSendState()
  }

  private async reloadProfileStore(): Promise<void> {
    if (await hasStoredExtensionModelProfiles()) {
      this.profileStore = await loadExtensionModelProfilesStore()
    } else {
      this.profileStore = parseModelProfiles(null)
    }
    this.modelPopoverCtrl?.update()
  }

  private async bootstrap(): Promise<void> {
    const storedLoc = readStoredLocale()
    if (storedLoc && typeof chrome !== 'undefined' && chrome.storage?.local) {
      void chrome.storage.local.set({ [LOCALE_STORAGE_KEY]: storedLoc }).catch(() => undefined)
    }
    this.sessionStore = await loadAgentSessionStore()
    await this.reloadProfileStore()
    const llm = await loadAgentLlmConfig()
    this.preferredModelId = llm.model
    this.syncModelLabel()
    await this.refreshActiveTab()
    this.renderSessionMenu()
    this.renderChatLog()
    void this.refreshGeminiModelsIfConfigured()
    this.startWebMcpToolsWatch()
  }

  private async syncFromModelChannels(): Promise<void> {
    await this.reloadProfileStore()
    const llm = await loadAgentLlmConfig()
    this.preferredModelId = llm.model
    this.modelsLoaded = false
    this.syncModelLabel()
    this.modelPopoverCtrl?.update()
    await this.refreshGeminiModelsIfConfigured()
  }

  private openModelChannelsAdmin(): void {
    this.modelPopoverCtrl?.close()
    this.hideModelMenu()
    this.hideSessionMenu()
    void sendShellMessage({ type: 'OPEN_ADMIN_PAGE', page: 'admin.html#agents/models' })
  }

  /**
   * Periodically re-list WebMCP tools while the side panel is open.
   * Scripts often register after the panel opens; without a watch the empty state stays stale.
   * Slow down once tools are ready to limit MAIN-world ensure/list traffic on CSR pages.
   */
  private startWebMcpToolsWatch(): void {
    void this.refreshWebMcpToolsStatus()
    if (this.webMcpToolsWatchTimer) {
      return
    }
    this.webMcpToolsWatchTimer = setInterval(() => {
      if (document.visibilityState !== 'visible' || this.isAgentBusy()) {
        return
      }
      void this.refreshWebMcpToolsStatus()
    }, 5_000)
  }

  /**
   * Probe the active tab for WebMCP tools and update the empty-state status line.
   */
  private async refreshWebMcpToolsStatus(): Promise<void> {
    const generation = ++this.webMcpToolsStatusGeneration
    const tabId = this.activeTabId
    const tabUrl = this.activeTabUrl

    if (tabId == null || !isOperableWebMcpTabUrl(tabUrl)) {
      if (generation !== this.webMcpToolsStatusGeneration) {
        return
      }
      this.setWebMcpToolsStatus('', false)
      return
    }

    const response = await sendShellMessage({ type: 'WEBMCP_LIST_TOOLS', tabId })
    if (generation !== this.webMcpToolsStatusGeneration || tabId !== this.activeTabId) {
      return
    }

    if (!response.ok) {
      this.setWebMcpToolsStatus(`WebMCP: ${response.error || 'failed to list tools'}`, false)
      return
    }
    if (!('webmcp' in response) || !response.webmcp) {
      this.setWebMcpToolsStatus('WebMCP: failed to list tools', false)
      return
    }
    if (!response.webmcp.ok || !response.webmcp.data) {
      this.setWebMcpToolsStatus(`WebMCP: ${response.webmcp.message ?? 'unavailable on this tab'}`, false)
      return
    }

    const payload = response.webmcp.data as { tools?: WebMcpListedTool[] }
    const prefs = await loadAgentPrefs()
    if (generation !== this.webMcpToolsStatusGeneration || tabId !== this.activeTabId) {
      return
    }

    const tools = filterToolsForAgent(payload.tools ?? [], prefs)
    if (tools.length === 0) {
      this.setWebMcpToolsStatus('WebMCP: 0 tools — register page/script tools, then send a message', false)
      return
    }
    const preview = tools
      .slice(0, 3)
      .map((tool) => tool.name)
      .join(', ')
    const more = tools.length > 3 ? ` +${tools.length - 3}` : ''
    const hostHint = (() => {
      try {
        return tabUrl ? ` · ${new URL(tabUrl).hostname}` : ''
      } catch {
        return ''
      }
    })()
    this.setWebMcpToolsStatus(`WebMCP: ${tools.length} tool${tools.length === 1 ? '' : 's'} ready (${preview}${more})${hostHint}`, true)
  }

  /**
   * Update the empty-state WebMCP tools line silently (without popping startup toast notifications).
   * @param text Status text
   * @param ready Whether tools are available
   */
  private setWebMcpToolsStatus(text: string, ready: boolean): void {
    const el = this.querySelector('[data-ref="webmcp-tools-status"]') as HTMLElement | null
    if (el) {
      el.textContent = text
      el.dataset.ready = ready ? 'true' : 'false'
    }
    this.lastWebMcpToolsReady = ready
  }

  /**
   * Auto-list models only when credentials are already present.
   * Missing API key / proxy URL must not toast or force-open Settings on startup.
   * Ollama is local and does not require an API key.
   */
  private async refreshGeminiModelsIfConfigured(): Promise<void> {
    if (await hasStoredExtensionModelProfiles()) {
      const store = await loadExtensionModelProfilesStore()
      const active = getActiveModelProfile(store)
      if (active.config.provider === 'browser-ai' || active.config.provider === 'browser-local') {
        await this.refreshGeminiModels()
        return
      }
    }
    const llm = await loadAgentLlmConfig()
    if (!agentLlmProviderNeedsApiKey(llm.provider)) {
      await this.refreshGeminiModels()
      return
    }
    if (llm.proxyEnabled) {
      if (!isValidApiBaseUrl(normalizeApiBaseUrl(llm.baseUrl))) {
        return
      }
    } else if (!llm.apiKey.trim()) {
      return
    }
    await this.refreshGeminiModels()
  }

  private getActiveSession(): AgentChatSession | null {
    if (!this.sessionStore) {
      return null
    }
    if (this.sessionStore.activeSessionId) {
      const found = this.sessionStore.sessions.find((session) => session.id === this.sessionStore?.activeSessionId)
      if (found) {
        return found
      }
    }
    if (!this.draftSession) {
      this.draftSession = createEmptySession()
    }
    return this.draftSession
  }

  /** Promote a draft with content into the persisted session list. */
  private commitDraftIfNeeded(): void {
    if (!this.sessionStore || !this.draftSession || this.draftSession.messages.length === 0) {
      return
    }
    const draft = this.draftSession
    if (!this.sessionStore.sessions.some((session) => session.id === draft.id)) {
      this.sessionStore.sessions.unshift(draft)
    }
    this.sessionStore.activeSessionId = draft.id
    this.draftSession = null
  }

  private async persistSessionStore(): Promise<void> {
    if (!this.sessionStore) {
      return
    }
    this.commitDraftIfNeeded()
    await saveAgentSessionStore(this.sessionStore)
    this.renderSessionMenu()
  }

  private hideSessionMenu(): void {
    const picker = this.querySelector('[data-ref="session-picker"]') as HTMLElement | null
    const menu = this.querySelector('[data-ref="session-menu"]') as HTMLElement | null
    const trigger = this.querySelector('[data-ref="session-trigger"]') as HTMLButtonElement | null
    if (!picker || !menu || !trigger) {
      return
    }
    picker.removeAttribute('open')
    menu.hidden = true
    trigger.setAttribute('aria-expanded', 'false')
  }

  private toggleSessionMenu(): void {
    const picker = this.querySelector('[data-ref="session-picker"]') as HTMLElement | null
    const menu = this.querySelector('[data-ref="session-menu"]') as HTMLElement | null
    const trigger = this.querySelector('[data-ref="session-trigger"]') as HTMLButtonElement | null
    if (!picker || !menu || !trigger) {
      return
    }
    const open = menu.hidden
    this.hideModelMenu()
    this.hideChannelMenu()
    if (open) {
      this.renderSessionMenu()
      picker.setAttribute('open', '')
      menu.hidden = false
      trigger.setAttribute('aria-expanded', 'true')
    } else {
      this.hideSessionMenu()
    }
  }

  private hideChannelMenu(): void {
    this.modelPopoverCtrl?.close()
    const picker = this.querySelector('[data-ref="channel-picker"]') as HTMLElement | null
    const menu = this.querySelector('[data-ref="channel-menu"]') as HTMLElement | null
    const trigger = this.querySelector('[data-ref="channel-trigger"]') as HTMLButtonElement | null
    picker?.removeAttribute('open')
    if (menu) menu.hidden = true
    trigger?.setAttribute('aria-expanded', 'false')
  }

  private async toggleChannelMenu(): Promise<void> {
    const picker = this.querySelector('[data-ref="channel-picker"]') as HTMLElement | null
    const menu = this.querySelector('[data-ref="channel-menu"]') as HTMLElement | null
    const trigger = this.querySelector('[data-ref="channel-trigger"]') as HTMLButtonElement | null
    if (!picker || !menu || !trigger) {
      return
    }
    const willOpen = menu.hidden
    this.hideSessionMenu()
    this.hideModelMenu()
    if (!willOpen) {
      this.hideChannelMenu()
      return
    }
    await this.renderChannelMenu()
    picker.setAttribute('open', '')
    menu.hidden = false
    trigger.setAttribute('aria-expanded', 'true')
  }

  private async renderChannelMenu(): Promise<void> {
    const menu = this.querySelector('[data-ref="channel-menu"]') as HTMLElement | null
    if (!menu) {
      return
    }
    menu.replaceChildren()

    const head = document.createElement('div')
    head.className = 'mm-sidepanel-session-menu-head'
    const title = document.createElement('span')
    title.className = 'text-mm-caption font-medium text-mm-text-muted'
    title.textContent = t('sidepanel.selectModel')
    head.append(title)
    menu.append(head)

    const hasProfiles = await hasStoredExtensionModelProfiles()
    const store = hasProfiles ? await loadExtensionModelProfilesStore() : null
    const listWrap = document.createElement('div')
    listWrap.className = 'py-1'

    if (!store || store.profiles.length === 0) {
      const empty = document.createElement('div')
      empty.className = 'mm-sidepanel-session-empty'
      empty.textContent = t('agents.modelsNav')
      listWrap.append(empty)
    } else {
      const active = getActiveModelProfile(store)
      for (const profile of store.profiles) {
        const isActive = profile.id === active.id
        const option = document.createElement('button')
        option.type = 'button'
        option.className = 'mm-sidepanel-channel-option'
        option.setAttribute('role', 'menuitemradio')
        option.setAttribute('aria-checked', String(isActive))

        const copy = document.createElement('span')
        copy.className = 'mm-sidepanel-channel-copy'
        const nameEl = document.createElement('span')
        nameEl.className = 'truncate text-mm-ui font-medium'
        nameEl.textContent = profile.name || profile.config.provider
        const subEl = document.createElement('span')
        subEl.className = 'truncate text-mm-caption text-mm-text-muted'
        subEl.textContent = profile.config.model?.trim() || profile.config.provider
        copy.append(nameEl, subEl)

        option.append(copy)
        if (isActive) {
          const check = document.createElement('span')
          check.className = 'mm-icon-slot mm-sidepanel-channel-check'
          check.setAttribute('data-icon', 'check')
          check.setAttribute('aria-hidden', 'true')
          option.append(check)
          hydrateIconSlot(check)
        }

        option.addEventListener('click', (event) => {
          event.stopPropagation()
          void (async () => {
            if (!isActive) {
              const nextStore = setActiveModelProfile(store, profile.id)
              await saveExtensionModelProfilesStore(nextStore)
              await this.syncFromModelChannels()
            }
            this.hideChannelMenu()
          })()
        })
        listWrap.append(option)
      }
    }

    menu.append(listWrap)

    const footer = document.createElement('button')
    footer.type = 'button'
    footer.className = 'mm-sidepanel-channel-footer'
    const footerIcon = document.createElement('span')
    footerIcon.className = 'mm-icon-slot'
    footerIcon.setAttribute('data-icon', 'settings')
    footerIcon.setAttribute('aria-hidden', 'true')
    const footerLabel = document.createElement('span')
    footerLabel.textContent = t('agents.modelsNav')
    footer.append(footerIcon, footerLabel)
    hydrateIconSlot(footerIcon)
    footer.addEventListener('click', (event) => {
      event.stopPropagation()
      this.hideChannelMenu()
      this.openModelChannelsAdmin()
    })
    menu.append(footer)

    ensureMenuScrollIndicatorShared(listWrap, { classPrefix: 'mm', scrollerClassName: 'mm-sidepanel-session-menu-scroll' })
  }

  private renderSessionMenu(): void {
    const labelEl = this.querySelector('[data-ref="session-label"]') as HTMLElement | null
    const menu = this.querySelector('[data-ref="session-menu"]') as HTMLElement | null
    if (!labelEl || !menu || !this.sessionStore) {
      return
    }

    const active = this.getActiveSession()
    labelEl.textContent = active?.messages.length ? active.title : 'New chat'

    menu.replaceChildren()

    // Popover header matching server KikiSessionPopover (active session id copy + new chat button)
    const menuHead = document.createElement('div')
    menuHead.className = 'mm-sidepanel-session-menu-head'

    const idBtn = document.createElement('button')
    idBtn.type = 'button'
    idBtn.className = 'mm-sidepanel-session-id-btn'
    const copyTip = t('common.copy') === '复制' ? '点击复制 Session ID' : 'Click to copy Session ID'
    const copiedTip = t('common.copy') === '复制' ? '已复制 Session ID' : 'Session ID copied'
    idBtn.setAttribute('data-mm-tooltip', copyTip)
    idBtn.setAttribute('data-mm-tooltip-placement', 'top')
    idBtn.setAttribute('aria-label', copyTip)
    const idIcon = document.createElement('span')
    idIcon.className = 'mm-icon-slot'
    idIcon.setAttribute('data-icon', 'copy')
    const idText = document.createElement('span')
    idText.className = 'truncate font-mono'
    idText.textContent = active?.id || '—'
    idBtn.append(idIcon, idText)
    hydrateIconSlot(idIcon)
    idBtn.addEventListener('click', (e) => {
      e.stopPropagation()
      if (!active?.id) return
      void navigator.clipboard
        ?.writeText(active.id)
        .then(() => {
          setIconSlotKey(idIcon, 'check')
          idIcon.style.color = 'var(--mm-success-text)'
          idBtn.setAttribute('data-mm-tooltip', copiedTip)
          showMmNotification(copiedTip, 'success')
          window.setTimeout(() => {
            setIconSlotKey(idIcon, 'copy')
            idIcon.style.color = ''
            idBtn.setAttribute('data-mm-tooltip', copyTip)
          }, 1600)
        })
        .catch(() => showMmNotification(t('sidepanel.copyFailedToast'), 'error'))
    })

    const newBtn = document.createElement('button')
    newBtn.type = 'button'
    newBtn.className = 'mm-sidepanel-session-new-btn'
    newBtn.dataset.action = 'new-session'
    newBtn.setAttribute('data-mm-tooltip', t('sidepanel.newChat'))
    newBtn.setAttribute('data-mm-tooltip-placement', 'top')
    newBtn.setAttribute('aria-label', t('sidepanel.newChat'))
    const newIcon = document.createElement('span')
    newIcon.className = 'mm-icon-slot'
    newIcon.setAttribute('data-icon', 'plus')
    newBtn.append(newIcon)
    hydrateIconSlot(newIcon)

    menuHead.append(idBtn, newBtn)
    menu.append(menuHead)

    const sessions = this.sessionStore.sessions
    if (!sessions.length) {
      const empty = document.createElement('div')
      empty.className = 'mm-sidepanel-session-empty'
      empty.dataset.ref = 'session-empty'
      empty.textContent = t('sidepanel.noChats')
      menu.append(empty)
      return
    }

    const activeId = this.sessionStore.activeSessionId
    for (const session of sessions) {
      const row = document.createElement('div')
      row.className = 'mm-sidepanel-session-item'
      row.setAttribute('role', 'none')

      const option = document.createElement('button')
      option.type = 'button'
      option.className = 'mm-sidepanel-session-option'
      option.dataset.action = 'switch-session'
      option.dataset.sessionId = session.id
      option.setAttribute('role', 'menuitem')
      if (session.id === activeId) {
        option.setAttribute('aria-current', 'true')
      }

      const title = document.createElement('span')
      title.className = 'mm-sidepanel-session-option-label'
      title.textContent = session.title
      option.append(title)

      const deleteBtn = document.createElement('button')
      deleteBtn.type = 'button'
      deleteBtn.className = 'mm-sidepanel-session-delete'
      deleteBtn.dataset.action = 'delete-session'
      deleteBtn.dataset.sessionId = session.id
      deleteBtn.title = 'Delete chat'
      deleteBtn.setAttribute('aria-label', `Delete ${session.title}`)
      const deleteIcon = document.createElement('span')
      deleteIcon.className = 'mm-icon-slot'
      deleteIcon.setAttribute('data-icon', 'delete')
      deleteBtn.append(deleteIcon)
      hydrateIconSlot(deleteIcon)

      row.append(option, deleteBtn)
      menu.append(row)
    }

    ensureMenuScrollIndicatorShared(menu, { classPrefix: 'mm', scrollerClassName: 'mm-sidepanel-session-menu-scroll' })
  }

  private async newSession(): Promise<void> {
    if (!this.sessionStore) {
      return
    }

    this.hideSessionMenu()

    if (this.runtimeClient && hasExtensionRuntimeSync()) {
      this.draftSession = createEmptySession()
      this.sessionStore.activeSessionId = null
      this.runtimeClient.sendCommand({ type: 'new_session' })
      this.renderSessionMenu()
      this.renderChatLog()
      this.setChatStatus('')
      this.querySelector<HTMLTextAreaElement>('[data-ref="chat-input"]')?.focus()
      return
    }

    this.stopInFlightChatTurn('stopped')

    const active = this.getActiveSession()
    if (!this.sessionStore.activeSessionId && active && active.messages.length === 0) {
      this.renderChatLog()
      this.setChatStatus('')
      this.querySelector<HTMLTextAreaElement>('[data-ref="chat-input"]')?.focus()
      return
    }

    this.sessionStore.activeSessionId = null
    this.draftSession = createEmptySession()
    await this.persistSessionStore()
    this.renderChatLog()
    this.setChatStatus('')
    this.querySelector<HTMLTextAreaElement>('[data-ref="chat-input"]')?.focus()
  }

  private async switchSession(sessionId: string): Promise<void> {
    if (!this.sessionStore || sessionId === this.sessionStore.activeSessionId) {
      this.hideSessionMenu()
      return
    }

    if (this.runtimeClient && hasExtensionRuntimeSync()) {
      this.hideSessionMenu()
      this.draftSession = null
      this.runtimeClient.sendCommand({ type: 'switch_session', sessionId })
      return
    }

    this.stopInFlightChatTurn('stopped')
    this.draftSession = null
    this.sessionStore.activeSessionId = sessionId
    await this.persistSessionStore()
    this.hideSessionMenu()
    this.renderChatLog()
    this.setChatStatus('')
  }

  private async deleteSession(sessionId: string): Promise<void> {
    if (!this.sessionStore) {
      return
    }

    if (this.runtimeClient && hasExtensionRuntimeSync()) {
      this.runtimeClient.sendCommand({ type: 'delete_session', sessionId })
      return
    }

    this.stopInFlightChatTurn('stopped')
    this.sessionStore.sessions = this.sessionStore.sessions.filter((session) => session.id !== sessionId)
    if (this.sessionStore.activeSessionId === sessionId) {
      this.sessionStore.activeSessionId = null
      this.draftSession = createEmptySession()
    }
    await this.persistSessionStore()
    this.renderChatLog()
    this.setChatStatus('')
  }

  /**
   * Abort an in-flight agent turn and drop its ephemeral Thinking card before remounting chat.
   * @param outcome Thinking card finalize outcome
   */
  private stopInFlightChatTurn(outcome: 'stopped' | 'error' = 'stopped'): void {
    this.chatAbort?.abort()
    this.chatAbort = null
    this.finishThinkingCard(outcome)
    this.setChatRunning(false)
  }

  private shortModelLabel(modelId: string): string {
    const known = this.modelOptions.find((model) => model.id === modelId)
    const raw = known?.displayName || modelId || 'Select model'
    return raw.replace(/^(Gemini|Claude|GPT)\s+/i, '').trim() || modelId || 'Select model'
  }

  private syncModelLabel(): void {
    const label = this.querySelector('[data-ref="model-label"]')
    const trigger = this.querySelector('[data-ref="model-trigger"]') as HTMLButtonElement | null
    const status = this.querySelector('[data-ref="model-status"]') as HTMLElement | null
    const chevron = this.querySelector('[data-ref="model-chevron"]') as HTMLElement | null
    const picker = this.querySelector('[data-ref="model-picker"]')
    const tabOk = this.isAgentCompatibleTab()

    const setStatusVisible = (visible: boolean) => {
      if (!status) {
        return
      }
      status.hidden = !visible
      if (visible) {
        setIconSlotKey(status, 'alertCircle')
        status.removeAttribute('aria-hidden')
        // Tooltip is on the trigger; status is pointer-events-none so clicks reach Refresh.
        status.removeAttribute('data-mm-tooltip')
        status.removeAttribute('data-mm-tooltip-wide')
        status.removeAttribute('data-mm-tooltip-placement')
        status.removeAttribute('title')
        status.removeAttribute('aria-label')
      } else {
        status.setAttribute('aria-hidden', 'true')
        status.removeAttribute('aria-label')
        status.removeAttribute('data-mm-tooltip')
        status.removeAttribute('data-mm-tooltip-wide')
        status.removeAttribute('data-mm-tooltip-placement')
        status.removeAttribute('title')
      }
    }

    if (trigger) {
      trigger.disabled = !tabOk
    }

    if (this.modelsLoading) {
      if (label) {
        label.textContent = 'Loading…'
      }
      if (trigger) {
        trigger.removeAttribute('title')
        trigger.removeAttribute('data-mm-tooltip')
        trigger.removeAttribute('data-mm-tooltip-wide')
        trigger.setAttribute('aria-label', 'Loading models')
        trigger.setAttribute('aria-busy', 'true')
        trigger.setAttribute('aria-haspopup', 'listbox')
      }
      setStatusVisible(false)
      if (chevron) {
        chevron.hidden = false
        setIconSlotLoading(chevron, true)
      }
      picker?.setAttribute('data-mode', 'loading')
      this.syncComposerSendState()
      return
    }

    if (trigger) {
      trigger.removeAttribute('aria-busy')
    }

    if (chevron) {
      setIconSlotLoading(chevron, false)
    }

    if (!this.modelsLoaded) {
      const hasPreferred = Boolean(this.preferredModelId.trim())
      if (label) {
        // Keep showing the saved model after extension reload; Refresh remains available via click.
        label.textContent = hasPreferred ? this.shortModelLabel(this.preferredModelId) : 'Refresh'
      }
      if (trigger) {
        const tip = this.modelsError
          ? this.formatUserFacingError(this.modelsError)
          : hasPreferred
            ? `Saved model: ${this.preferredModelId}. Click to refresh the model list.`
            : 'Could not load models. Click Refresh to retry.'
        trigger.removeAttribute('title')
        updateMmTooltip(trigger, tip, 'top')
        trigger.setAttribute('data-mm-tooltip-wide', '')
        trigger.setAttribute('aria-label', hasPreferred ? `Saved model ${this.preferredModelId}. Refresh models` : 'Refresh models')
        trigger.setAttribute('aria-haspopup', 'false')
      }
      setStatusVisible(true)
      if (chevron) {
        chevron.hidden = true
      }
      picker?.setAttribute('data-mode', 'refresh')
      this.hideModelMenu()
      this.syncComposerSendState()
      return
    }

    picker?.removeAttribute('data-mode')
    setStatusVisible(false)
    if (chevron) {
      chevron.hidden = false
      setIconSlotKey(chevron, 'chevronDown')
    }
    if (label) {
      label.textContent = this.preferredModelId ? this.shortModelLabel(this.preferredModelId) : 'Select model'
    }
    if (trigger) {
      const tip = this.preferredModelId ? `Model: ${this.preferredModelId}` : 'Select model'
      trigger.disabled = !this.isAgentCompatibleTab()
      trigger.removeAttribute('title')
      trigger.removeAttribute('data-mm-tooltip')
      trigger.setAttribute('aria-label', tip)
      trigger.setAttribute('aria-haspopup', 'listbox')
    }
    this.syncComposerSendState()
  }

  private hideModelMenu(): void {
    const picker = this.querySelector('[data-ref="model-picker"]')
    const menu = this.querySelector('[data-ref="model-menu"]') as HTMLElement | null
    const trigger = this.querySelector('[data-ref="model-trigger"]') as HTMLButtonElement | null
    picker?.removeAttribute('open')
    if (menu) {
      menu.hidden = true
    }
    trigger?.setAttribute('aria-expanded', 'false')
  }

  /**
   * Model trigger click: Refresh mode re-lists models; otherwise toggles the picker menu.
   */
  private async onModelTriggerClick(): Promise<void> {
    const trigger = this.querySelector('[data-ref="model-trigger"]') as HTMLButtonElement | null
    if (!trigger) {
      return
    }

    // Failed / empty list → always force a visible re-request.
    if (!this.modelsLoaded) {
      // Keep Refresh clickable even if tab gate briefly disabled the control.
      trigger.disabled = false
      void this.refreshGeminiModels({ force: true })
      return
    }

    if (trigger.disabled) {
      return
    }
    await this.toggleModelMenu()
  }

  private async toggleModelMenu(): Promise<void> {
    const picker = this.querySelector('[data-ref="model-picker"]')
    const menu = this.querySelector('[data-ref="model-menu"]') as HTMLElement | null
    const trigger = this.querySelector('[data-ref="model-trigger"]') as HTMLButtonElement | null
    if (!picker || !menu || !trigger || trigger.disabled || !this.modelsLoaded) {
      return
    }

    const willOpen = menu.hidden
    if (!willOpen) {
      this.hideModelMenu()
      return
    }

    this.hideSessionMenu()
    this.hideChannelMenu()
    this.renderModelMenu()
    picker.setAttribute('open', '')
    menu.hidden = false
    trigger.setAttribute('aria-expanded', 'true')
  }

  private renderModelMenu(): void {
    const menu = this.querySelector('[data-ref="model-menu"]') as HTMLElement | null
    if (!menu) {
      return
    }

    menu.replaceChildren()

    if (!this.modelOptions.length) {
      const empty = document.createElement('div')
      empty.className = 'mm-sidepanel-model-empty'
      empty.dataset.ref = 'model-empty'
      empty.textContent = this.modelsLoading ? 'Loading models…' : 'No models available. Tap Refresh.'
      menu.append(empty)
      return
    }

    for (const model of this.modelOptions) {
      const option = document.createElement('button')
      option.type = 'button'
      option.className = 'mm-sidepanel-model-option'
      option.dataset.modelId = model.id
      option.setAttribute('role', 'option')
      option.setAttribute('aria-selected', String(model.id === this.preferredModelId))
      option.title = model.id
      option.textContent = model.displayName || model.id
      menu.append(option)
    }

    ensureMenuScrollIndicatorShared(menu, { classPrefix: 'mm', scrollerClassName: 'mm-sidepanel-model-menu-scroll' })
  }

  private async selectModel(modelId: string): Promise<void> {
    this.hideModelMenu()
    if (!modelId || modelId === this.preferredModelId) {
      return
    }

    this.preferredModelId = modelId
    this.syncModelLabel()
    this.renderModelMenu()

    await updateActiveModelId(modelId)
  }

  private async refreshGeminiModels(options?: { force?: boolean }): Promise<void> {
    // Non-force callers share one in-flight request.
    if (this.modelsRefreshPromise && !options?.force) {
      await this.modelsRefreshPromise
      return
    }

    // Force (Refresh click) always starts a new attempt immediately — do not wait on a stuck prior request.
    const run = this.runRefreshGeminiModels()
    const tracked = run.finally(() => {
      if (this.modelsRefreshPromise === tracked) {
        this.modelsRefreshPromise = null
      }
    })
    this.modelsRefreshPromise = tracked
    await tracked
  }

  private async runRefreshGeminiModels(): Promise<void> {
    const generation = ++this.modelsRefreshGeneration
    // Show Loading immediately so Refresh clicks always produce visible feedback.
    this.modelsLoading = true
    this.syncModelLabel()
    this.modelPopoverCtrl?.update()
    try {
      if (await hasStoredExtensionModelProfiles()) {
        const store = await loadExtensionModelProfilesStore()
        const active = getActiveModelProfile(store)
        if (active.config.provider === 'browser-ai') {
          if (generation !== this.modelsRefreshGeneration) {
            return
          }
          this.modelOptions = [{ id: BROWSER_AI_MODEL_ID, displayName: BROWSER_AI_MODEL_NAME }]
          this.modelsLoaded = true
          this.modelsError = ''
          return
        }
        if (active.config.provider === 'browser-local') {
          if (generation !== this.modelsRefreshGeneration) {
            return
          }
          this.modelOptions = LOCAL_BROWSER_MODELS.map((m) => ({ id: m.id, displayName: m.name }))
          this.modelsLoaded = this.modelOptions.length > 0
          this.modelsError = ''
          return
        }
      }
      const llm = await loadAgentLlmConfig()
      if (generation !== this.modelsRefreshGeneration) {
        return
      }
      const { provider, proxyEnabled, baseUrl, proxyHeaders } = llm
      const apiKey = llm.apiKey.trim()
      if (proxyEnabled) {
        const normalized = normalizeApiBaseUrl(baseUrl)
        if (!isValidApiBaseUrl(normalized)) {
          this.modelOptions = []
          this.modelsLoaded = false
          this.modelsError = 'Configure a valid Base URL in Admin → Model Channels.'
          showMmNotification(this.modelsError, 'warn')
          return
        }
      } else if (agentLlmProviderNeedsApiKey(provider) && !apiKey) {
        this.modelOptions = []
        this.modelsLoaded = false
        this.modelsError = 'Configure an API key in Admin → Model Channels.'
        showMmNotification(this.modelsError, 'warn')
        return
      }
      const response = await sendShellMessage({
        type: 'AGENT_LLM_LIST_MODELS',
        apiKey,
        proxyEnabled: provider === 'ollama' ? true : proxyEnabled,
        baseUrl: provider === 'ollama' && !normalizeApiBaseUrl(baseUrl) ? getAgentLlmProviderMeta('ollama').defaultBaseUrl : baseUrl,
        proxyHeaders,
        provider,
      })
      if (generation !== this.modelsRefreshGeneration) {
        return
      }
      if (!response.ok || !('agentLlmModels' in response) || !response.agentLlmModels) {
        throw new Error(!response.ok ? response.error : 'Failed to load models.')
      }

      this.modelOptions = response.agentLlmModels
      this.modelsLoaded = this.modelOptions.length > 0
      this.modelsError = this.modelsLoaded ? '' : 'No models returned. Tap Refresh to retry.'

      // Keep the saved/custom model across reloads (e.g. Magpie/gateway routing IDs not returned by primary /models).
      const preferred = this.preferredModelId.trim()
      const activeProf = getActiveModelProfile(this.profileStore)
      if (preferred && !this.modelOptions.some((model) => model.id === preferred)) {
        if (isModelAllowed(preferred, activeProf?.filter)) {
          this.modelOptions = [{ id: preferred, displayName: preferred }, ...this.modelOptions]
          this.modelsLoaded = true
          this.modelsError = ''
        } else if (this.modelsLoaded) {
          showMmNotification(t('sidepanel.modelNotInListToast', { model: preferred }), 'warn')
        }
      }
      if (!this.modelsLoaded) {
        showMmNotification(this.formatUserFacingError(this.modelsError), 'warn')
      }
    } catch (error) {
      if (generation !== this.modelsRefreshGeneration) {
        return
      }
      const raw = error instanceof Error ? error.message : String(error)
      this.modelOptions = []
      this.modelsLoaded = false
      this.modelsError = raw
      showMmNotification(this.formatUserFacingError(raw), 'error')
    } finally {
      if (generation === this.modelsRefreshGeneration) {
        this.modelsLoading = false
        this.syncModelLabel()
        this.modelPopoverCtrl?.update()
        const menu = this.querySelector('[data-ref="model-menu"]') as HTMLElement | null
        if (menu && !menu.hidden) {
          this.renderModelMenu()
        }
      }
    }
  }

  private async refreshActiveTab(): Promise<void> {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true })
    if (!tab?.id) {
      this.activeTabId = null
      this.activeTabUrl = ''
      this.syncComposerTabGate()
      return
    }

    this.activeTabId = tab.id
    this.activeTabUrl = tab.url ?? ''
    this.syncComposerTabGate()
  }

  private renderChatLog(): void {
    const log = this.querySelector('[data-ref="chat-log"]')
    if (!log) {
      return
    }

    const session = this.getActiveSession()
    const messages = session?.messages ?? []
    for (const message of messages) {
      if (!message.createdAt) {
        message.createdAt = session?.updatedAt ?? Date.now()
      }
    }

    log.replaceChildren()
    this.thinkingCard = null
    this.thinkingStartedAt = 0
    this.renderedThinkingRunId = ''
    this.renderedThinkingStepIds.clear()
    this.streamingMessageEl = null
    const visibleMessages = messages.filter((message) => message.kind !== 'tool')
    this.chatMessageCount = visibleMessages.length
    for (const message of visibleMessages) {
      log.appendChild(this.createMessageElement(message))
    }

    this.syncLiveActiveRunDom()
    this.syncChatEmptyState()
    this.scrollChatLogToBottom()
  }

  private syncChatEmptyState(): void {
    const stage = this.querySelector('[data-ref="chat-stage"]') as HTMLElement | null
    const empty = this.querySelector('[data-ref="chat-empty"]') as HTMLElement | null
    if (!stage) {
      return
    }
    const hasThinking = Boolean(this.thinkingCard?.isConnected)
    const isEmpty = this.chatMessageCount === 0 && !hasThinking
    stage.dataset.empty = isEmpty ? 'true' : 'false'
    if (empty && isEmpty) {
      hydrateMmIcons(empty)
    }
  }

  /**
   * Ensure an ephemeral Thinking card is in the chat log and sync empty state.
   * @returns Thinking card root
   */
  private ensureThinkingCard(): HTMLElement {
    const log = this.querySelector('[data-ref="chat-log"]')
    if (this.thinkingCard?.isConnected) {
      return this.thinkingCard
    }
    const card = createThinkingCardElement()
    this.thinkingCard = card
    this.thinkingStartedAt = Date.now()
    if (log) {
      log.appendChild(card)
      this.scrollChatLogToBottom()
    }
    this.syncChatEmptyState()
    return card
  }

  /**
   * Update the live Thinking card from an agent status event.
   * @param text Short phase label
   * @param detail Optional longer description for the log body
   */
  private applyThinkingStatus(text: string, detail?: string, progress?: number | null): void {
    const card = this.ensureThinkingCard()
    updateThinkingCard(card, text, detail, progress)
    this.setChatStatus('')
    this.scrollChatLogToBottom()
  }

  /**
   * Collapse and label the Thinking card when the turn ends.
   * @param outcome Completion outcome
   */
  private finishThinkingCard(outcome: 'done' | 'stopped' | 'error'): void {
    if (!this.thinkingCard?.isConnected) {
      this.thinkingCard = null
      return
    }
    finalizeThinkingCard(this.thinkingCard, outcome, this.thinkingStartedAt || Date.now(), Date.now())
    this.thinkingCard = null
    this.thinkingStartedAt = 0
  }

  private appendChatMessage(message: AgentUiMessage): void {
    const log = this.querySelector('[data-ref="chat-log"]')
    const session = this.getActiveSession()
    if (!log || !session) {
      return
    }

    session.messages.push(message)
    session.updatedAt = Date.now()
    if (message.kind === 'user' && session.title === 'New chat') {
      session.title = message.text.length > 48 ? `${message.text.slice(0, 48)}…` : message.text
    }
    void this.persistSessionStore()

    if (message.kind === 'tool') {
      return
    }
    this.chatMessageCount += 1
    this.syncChatEmptyState()
    log.appendChild(this.createMessageElement(message))
    this.scrollChatLogToBottom()
  }

  private createMessageElement(message: AgentUiMessage): HTMLElement {
    const el = document.createElement('div')
    el.dataset.messageId = message.id

    if (message.kind === 'tool') {
      el.className = 'mm-sidepanel-message mm-sidepanel-message--tool'
      el.append(this.buildToolCallCard(message))
      return el
    }

    const isUser = message.kind === 'user'
    el.className = isUser ? 'mm-sidepanel-message mm-sidepanel-message--user' : 'mm-sidepanel-message mm-sidepanel-message--assistant'

    const body = document.createElement('div')
    body.dataset.role = 'message-body'
    if (isUser) {
      body.className = 'mm-sidepanel-bubble mm-sidepanel-bubble--user'
      body.textContent = message.text
    } else {
      body.className = 'mm-sidepanel-markdown'
      body.innerHTML = renderAgentMarkdownToHtml(message.text)
    }

    const meta = document.createElement('div')
    meta.className = 'mm-sidepanel-message-meta'

    const time = document.createElement('time')
    time.className = 'mm-sidepanel-message-time'
    time.dateTime = new Date(message.createdAt || Date.now()).toISOString()
    time.textContent = formatRelativeTime(message.createdAt)
    time.title = formatAbsoluteTime24h(message.createdAt)

    meta.append(time)

    if (isUser) {
      const editBtn = document.createElement('button')
      editBtn.type = 'button'
      editBtn.className = 'mm-sidepanel-message-action'
      editBtn.dataset.action = 'edit-message'
      editBtn.setAttribute('aria-label', 'Edit')
      editBtn.setAttribute('data-mm-tooltip', 'Edit')
      editBtn.setAttribute('data-mm-tooltip-placement', 'top')
      const editIcon = document.createElement('span')
      editIcon.className = 'mm-icon-slot'
      editIcon.setAttribute('data-icon', 'editor')
      editIcon.setAttribute('aria-hidden', 'true')
      editBtn.append(editIcon)
      hydrateIconSlot(editIcon)
      editBtn.addEventListener('click', () => this.beginEditMessage(message.id))

      const copyBtn = document.createElement('button')
      copyBtn.type = 'button'
      copyBtn.className = 'mm-sidepanel-message-action'
      copyBtn.dataset.action = 'copy-message'
      copyBtn.setAttribute('aria-label', 'Copy')
      copyBtn.setAttribute('data-mm-tooltip', 'Copy')
      copyBtn.setAttribute('data-mm-tooltip-placement', 'top')
      const copyIcon = document.createElement('span')
      copyIcon.className = 'mm-icon-slot'
      copyIcon.setAttribute('data-icon', 'copy')
      copyIcon.setAttribute('aria-hidden', 'true')
      copyBtn.append(copyIcon)
      hydrateIconSlot(copyIcon)
      copyBtn.addEventListener('click', () => {
        void this.copyMessageText(message.id)
      })

      meta.append(editBtn, copyBtn)
    } else {
      const copyBtn = document.createElement('button')
      copyBtn.type = 'button'
      copyBtn.className = 'mm-sidepanel-message-action'
      copyBtn.setAttribute('aria-label', 'Copy')
      copyBtn.setAttribute('data-mm-tooltip', 'Copy')
      copyBtn.setAttribute('data-mm-tooltip-placement', 'top')
      const copyIcon = document.createElement('span')
      copyIcon.className = 'mm-icon-slot'
      copyIcon.setAttribute('data-icon', 'copy')
      copyIcon.setAttribute('aria-hidden', 'true')
      copyBtn.append(copyIcon)
      hydrateIconSlot(copyIcon)
      copyBtn.addEventListener('click', () => {
        void this.copyMessageText(message.id)
      })
      meta.append(copyBtn)
    }

    el.append(body, meta)
    return el
  }

  private findMessageElement(messageId: string): HTMLElement | null {
    return this.querySelector(`[data-message-id="${CSS.escape(messageId)}"]`) as HTMLElement | null
  }

  private async copyMessageText(messageId: string): Promise<void> {
    const session = this.getActiveSession()
    const message = session?.messages.find((item) => item.id === messageId)
    const text = message && 'text' in message ? message.text : ''
    if (!text) {
      return
    }
    try {
      await navigator.clipboard.writeText(text)
      showMmNotification(t('sidepanel.copiedToast'), 'success')
    } catch {
      showMmNotification(t('sidepanel.copyFailedToast'), 'error')
    }
  }

  private beginEditMessage(messageId: string): void {
    if (this.isAgentBusy()) {
      showMmNotification(t('sidepanel.stopReplyBeforeEditToast'), 'warn')
      return
    }

    const session = this.getActiveSession()
    const message = session?.messages.find((item) => item.id === messageId)
    if (!message || message.kind !== 'user') {
      return
    }

    const root = this.findMessageElement(messageId)
    const body = root?.querySelector('[data-role="message-body"]') as HTMLElement | null
    const editBtn = root?.querySelector('[data-action="edit-message"]') as HTMLButtonElement | null
    if (!root || !body) {
      return
    }

    body.contentEditable = 'true'
    body.focus()
    const selection = window.getSelection()
    const range = document.createRange()
    range.selectNodeContents(body)
    range.collapse(false)
    selection?.removeAllRanges()
    selection?.addRange(range)

    if (editBtn) {
      editBtn.disabled = true
    }

    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault()
        body.textContent = message.text
        cleanup()
        return
      }
      if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault()
        const next = (body.textContent ?? '').trim()
        cleanup()
        if (!next) {
          body.textContent = message.text
          showMmNotification(t('sidepanel.messageEmptyToast'), 'warn')
          return
        }
        void this.resendEditedMessage(messageId, next)
      }
    }

    const cleanup = (): void => {
      body.contentEditable = 'false'
      body.removeEventListener('keydown', onKeyDown)
      if (editBtn) {
        editBtn.disabled = false
      }
    }

    body.addEventListener('keydown', onKeyDown)
  }

  private async resendEditedMessage(messageId: string, text: string): Promise<void> {
    const session = this.getActiveSession()
    if (!session) {
      return
    }

    const index = session.messages.findIndex((item) => item.id === messageId && item.kind === 'user')
    if (index < 0) {
      return
    }

    const userMessage = session.messages[index]
    if (userMessage.kind !== 'user') {
      return
    }

    userMessage.text = text
    userMessage.createdAt = Date.now()
    session.messages = session.messages.slice(0, index + 1)
    session.updatedAt = Date.now()
    if (session.title === 'New chat' || index === 0) {
      session.title = text.length > 48 ? `${text.slice(0, 48)}…` : text
    }
    await this.persistSessionStore()
    this.renderChatLog()
    await this.runChatTurn(text, { skipUserMessageEvent: true })
  }

  private buildToolCallCard(message: Extract<AgentUiMessage, { kind: 'tool' }>): HTMLElement {
    const card = document.createElement('div')
    card.className = 'mm-sidepanel-tool-call'
    if (!message.ok) {
      card.classList.add('mm-sidepanel-tool-call--error')
    }

    const toggle = document.createElement('button')
    toggle.type = 'button'
    toggle.className = 'mm-sidepanel-tool-call-toggle'
    toggle.setAttribute('aria-expanded', 'false')

    const icon = document.createElement('span')
    icon.className = 'mm-sidepanel-tool-call-icon'
    icon.setAttribute('data-icon', 'tool')
    icon.setAttribute('aria-hidden', 'true')
    hydrateIconSlot(icon)

    const name = document.createElement('span')
    name.className = 'mm-sidepanel-tool-call-name'
    name.textContent = message.name

    const status = document.createElement('span')
    status.className = `mm-sidepanel-tool-call-status ${message.ok ? 'mm-sidepanel-tool-call-status--ok' : 'mm-sidepanel-tool-call-status--error'}`
    status.textContent = message.ok ? 'ok' : 'error'

    toggle.append(icon, name, status)

    const { shell, scroller, refresh } = createMmScrollIndicatorShell('mm-sidepanel-tool-call-body', 'pre')
    shell.classList.add('mm-sidepanel-tool-call-body-shell')
    shell.hidden = true
    scroller.textContent = formatToolSummaryForDisplay(message.summary)

    toggle.addEventListener('click', () => {
      const expanded = shell.hidden
      shell.hidden = !expanded
      toggle.setAttribute('aria-expanded', expanded ? 'true' : 'false')
      if (expanded) {
        refresh()
      }
    })

    card.append(toggle, shell)
    return card
  }

  private setChatStatus(text: string): void {
    const status = this.querySelector('[data-ref="chat-status"]')
    if (status) {
      status.textContent = text
    }
  }

  private formatUserFacingError(raw: string): string {
    const text = String(raw || '')
      .replace(/\s+/g, ' ')
      .trim()
    const fromJson = (() => {
      const jsonStart = text.indexOf('{')
      if (jsonStart < 0) {
        return ''
      }
      try {
        const parsed = JSON.parse(text.slice(jsonStart)) as { error?: { message?: string }; message?: string }
        return String(parsed.error?.message ?? parsed.message ?? '').trim()
      } catch {
        return ''
      }
    })()
    const message = fromJson || text
    const looksLocalOllama = /11434|\bollama\b|127\.0\.0\.1|localhost|192\.168\.|10\.\d/i.test(text)

    if (/Failed to fetch|NetworkError|LOAD_FAILED/i.test(message) && looksLocalOllama) {
      return 'Cannot reach Ollama. Start `ollama serve` and confirm Base URL (e.g. http://127.0.0.1:11434/v1).'
    }
    if (/Origin-strip DNR failed/i.test(text)) {
      return 'Could not install Origin bypass for Ollama. Reload Magky, or start Ollama with ' + 'OLLAMA_ORIGINS=chrome-extension://* then retry.'
    }
    if (looksLocalOllama && /401|403/i.test(text)) {
      return 'Ollama blocked this extension request (Origin → 403). Reload Magky; ' + 'or start Ollama with OLLAMA_ORIGINS=chrome-extension://* then retry.'
    }
    if (/User location is not supported|FAILED_PRECONDITION/i.test(message)) {
      return 'Gemini is not available in your region. Enable API proxy or switch provider in Settings.'
    }
    if (/429/.test(message)) {
      return 'Rate limit reached (429). Please wait and try again.'
    }
    if (/401|403|API[_ ]?key|PERMISSION_DENIED/i.test(message)) {
      return 'API key is invalid or unauthorized. Check Settings (provider, key, and Base URL).'
    }
    if (/Failed to list WebMCP|WebMCP/i.test(message)) {
      return message.length > 160 ? `${message.slice(0, 157)}…` : message
    }
    return message.length > 160 ? `${message.slice(0, 157)}…` : message || 'Something went wrong.'
  }

  private reportError(raw: string): void {
    this.setChatStatus('')
    showMmNotification(this.formatUserFacingError(raw), 'error')
  }

  private setChatRunning(running: boolean): void {
    this.querySelector('[data-action="stop-chat"]')?.classList.toggle('hidden', !running)
    this.querySelector('[data-action="send-chat"]')?.classList.toggle('hidden', running)
    const send = this.querySelector('[data-action="send-chat"]') as HTMLButtonElement | null
    if (send) {
      send.disabled = running
    }
    const input = this.querySelector('[data-ref="chat-input"]') as HTMLTextAreaElement | null
    if (input) {
      // Keep the composer editable while a turn is running (matches YGGIT & Server drawer)
      // so the user can draft the next prompt while waiting for the current reply.
      input.setAttribute('aria-busy', running ? 'true' : 'false')
    }
    if (!running) {
      this.syncComposerSendState()
    }
  }

  /** Clear composer draft only after the user message was accepted into the chat. */
  private clearComposerInput(): void {
    const input = this.querySelector('[data-ref="chat-input"]') as HTMLTextAreaElement | null
    if (!input) {
      return
    }
    input.value = ''
    this.syncComposerSendState()
  }

  private async syncPendingAgentWake(): Promise<void> {
    if (typeof chrome === 'undefined' || !chrome?.storage?.local) return
    const data = await chrome.storage.local.get(PENDING_WAKE_STORAGE_KEY).catch(() => ({}))
    const wake = (data as Record<string, unknown>)[PENDING_WAKE_STORAGE_KEY] as PendingAgentWakeRecord | undefined
    if (!wake || typeof wake.wakeId !== 'string' || !wake.wakeId) {
      this.activeWakeBanner?.cancel()
      this.activeWakeBanner = null
      return
    }
    if (this.handledWakeIds.has(wake.wakeId) || Date.now() - (wake.createdAt || 0) > 90_000) {
      return
    }

    let tabHost = ''
    try {
      tabHost = this.activeTabUrl ? new URL(this.activeTabUrl).hostname.toLowerCase() : ''
    } catch {
      tabHost = ''
    }
    if (!tabHost || (wake.host && wake.host.toLowerCase() !== tabHost)) {
      this.activeWakeBanner?.cancel()
      this.activeWakeBanner = null
      return
    }

    if (this.activeWakeBanner?.wakeId === wake.wakeId) {
      return
    }
    this.activeWakeBanner?.cancel()
    this.activeWakeBanner = null
    this.vaultPromptCtrl?.destroy()
    this.vaultPromptCtrl = null

    if (wake.mode === 'silent' && !this.isAgentBusy()) {
      this.handledWakeIds.add(wake.wakeId)
      await chrome.storage.local.remove(PENDING_WAKE_STORAGE_KEY).catch(() => undefined)
      const displayTitle = buildAgentWakeDisplayTitle(wake, currentLocale() === 'zh', this.activeTabUrl)
      const executionPrompt = buildAgentWakeExecutionPrompt(wake, this.activeTabUrl)
      const preferLargeModel = wake.intentMode !== 'always_agent' || wake.requestedTier === 'large' || wake.actualTier === 'large'
      void this.runChatTurn(displayTitle, {
        executionPrompt,
        explicitSkillId: wake.skill,
        preferLargeModel,
      })
      return
    }

    const chatMain = this.querySelector('[data-ref="chat-main"]') as HTMLElement | null
    const composer = this.querySelector('.mm-sidepanel-composer') as HTMLElement | null
    if (!chatMain) return

    const banner = mountSidebarWakeBanner(chatMain, wake, composer)
    this.activeWakeBanner = banner
    const decision = await banner.promise
    if (this.activeWakeBanner === banner) {
      this.activeWakeBanner = null
    }
    if (decision === 'cancelled') return

    this.handledWakeIds.add(wake.wakeId)
    await chrome.storage.local.remove(PENDING_WAKE_STORAGE_KEY).catch(() => undefined)
    if (decision === 'accept' && !this.isAgentBusy()) {
      const displayTitle = buildAgentWakeDisplayTitle(wake, currentLocale() === 'zh', this.activeTabUrl)
      const executionPrompt = buildAgentWakeExecutionPrompt(wake, this.activeTabUrl)
      const preferLargeModel = wake.intentMode !== 'always_agent' || wake.requestedTier === 'large' || wake.actualTier === 'large'
      void this.runChatTurn(displayTitle, {
        executionPrompt,
        explicitSkillId: wake.skill,
        preferLargeModel,
      })
    }
  }

  private async sendChat(): Promise<void> {
    const input = this.querySelector('[data-ref="chat-input"]') as HTMLTextAreaElement | null
    const text = input?.value.trim() ?? ''
    if (!text || this.isAgentBusy()) {
      return
    }
    this.slashMenuCtrl?.close()
    // Keep draft until the turn is accepted (user bubble shown / waiting for reply).
    await this.runChatTurn(text)
  }

  private isAgentBusy(): boolean {
    return Boolean(this.activeRunSnapshot || this.chatAbort)
  }

  private async handleRuntimeSyncEvent(event: AgentRuntimeServerEvent, state: AgentRuntimeClientState): Promise<void> {
    if (event.type === 'state_sync') {
      this.activeRunSnapshot = state.activeRun
      const fullStore = await loadAgentSessionStore()
      this.sessionStore = {
        activeSessionId: state.activeSessionId,
        sessions: fullStore.sessions,
      }
      if (state.activeSessionId) {
        this.draftSession = null
      } else if (!this.draftSession) {
        this.draftSession = createEmptySession()
      }
      this.setChatRunning(Boolean(state.activeRun))
      this.renderSessionMenu()
      this.renderChatLog()
      return
    }

    if (event.type === 'run_updated') {
      this.activeRunSnapshot = event.activeRun
      this.setChatRunning(true)
      this.syncLiveActiveRunDom()
      return
    }

    if (event.type === 'run_finished') {
      this.clearStreamingMessageElement()
      this.clearApprovalBannerElement()
      this.finishThinkingCard(event.outcome)
      this.activeRunSnapshot = null
      this.renderedThinkingRunId = ''
      this.renderedThinkingStepIds.clear()
      this.setChatRunning(false)
      if (event.outcome === 'error' && event.error) {
        this.reportError(event.error)
      }
      void this.refreshWebMcpToolsStatus()
    }
  }

  private syncLiveActiveRunDom(): void {
    const run = this.activeRunSnapshot
    const activeSessionId = this.sessionStore?.activeSessionId ?? null
    if (!run || !activeSessionId || run.sessionId !== activeSessionId) {
      this.clearStreamingMessageElement()
      this.clearApprovalBannerElement()
      return
    }

    const log = this.querySelector('[data-ref="chat-log"]') as HTMLElement | null
    if (!log) {
      return
    }

    if (this.renderedThinkingRunId && this.renderedThinkingRunId !== run.runId) {
      this.thinkingCard?.remove()
      this.thinkingCard = null
      this.renderedThinkingStepIds.clear()
    }
    this.renderedThinkingRunId = run.runId

    const card = this.ensureThinkingCard()
    this.thinkingStartedAt = run.startedAt
    if (run.thinkingSteps.length === 0 && run.phaseLabel) {
      const syntheticId = `phase:${run.phaseLabel}`
      if (!this.renderedThinkingStepIds.has(syntheticId)) {
        this.renderedThinkingStepIds.add(syntheticId)
        updateThinkingCard(card, run.phaseLabel)
      }
    } else {
      for (const step of run.thinkingSteps) {
        if (!this.renderedThinkingStepIds.has(step.id)) {
          this.renderedThinkingStepIds.add(step.id)
          updateThinkingCard(card, step.label, step.detail)
        }
      }
    }

    const streamText = run.streamingAssistantText.trim()
    if (streamText) {
      if (!this.streamingMessageEl || !this.streamingMessageEl.isConnected) {
        const el = document.createElement('div')
        el.className = 'mm-sidepanel-message mm-sidepanel-message--assistant'
        el.dataset.role = 'streaming-assistant'
        const body = document.createElement('div')
        body.dataset.role = 'message-body'
        body.className = 'mm-sidepanel-markdown'
        el.append(body)
        this.streamingMessageEl = el
        log.appendChild(el)
      }
      const body = this.streamingMessageEl.querySelector<HTMLElement>('[data-role="message-body"]')
      if (body) {
        body.innerHTML = renderAgentMarkdownToHtml(run.streamingAssistantText)
      }
      this.syncChatEmptyState()
      this.scrollChatLogToBottom()
    } else {
      this.clearStreamingMessageElement()
    }

    this.syncApprovalBanner(run.pendingApproval)
  }

  private clearStreamingMessageElement(): void {
    if (this.streamingMessageEl) {
      this.streamingMessageEl.remove()
      this.streamingMessageEl = null
    }
  }

  private clearApprovalBannerElement(): void {
    if (this.approvalBannerEl) {
      this.approvalBannerEl.remove()
      this.approvalBannerEl = null
    }
    this.activeApprovalId = ''
  }

  private syncApprovalBanner(pending: AgentPendingApprovalSnapshot | null): void {
    if (!pending) {
      this.clearApprovalBannerElement()
      return
    }
    if (this.activeApprovalId === pending.approvalId && this.approvalBannerEl?.isConnected) {
      return
    }
    this.clearApprovalBannerElement()
    const chatMain = this.querySelector('[data-ref="chat-main"]') as HTMLElement | null
    const composer = this.querySelector('.mm-sidepanel-composer') as HTMLElement | null
    if (!chatMain) {
      return
    }

    this.activeApprovalId = pending.approvalId
    const wrap = document.createElement('div')
    wrap.className = 'mx-3 mb-2 rounded-xl border border-solid border-mm-border bg-mm-surface p-3 shadow-sm'
    wrap.dataset.ref = 'tool-approval-banner'

    const title = document.createElement('div')
    title.className = 'text-xs font-semibold text-mm-text'
    title.textContent = `${t('common.confirm')}: ${pending.tool}`

    const pre = document.createElement('pre')
    pre.className = 'mt-1.5 max-h-28 overflow-auto rounded-lg bg-mm-bg p-2 font-mono text-[11px] text-mm-text-muted'
    pre.textContent = maskSensitiveTokens(JSON.stringify(pending.params ?? {}, null, 2))

    const actions = document.createElement('div')
    actions.className = 'mt-2 flex items-center justify-end gap-2'

    const cancelBtn = document.createElement('button')
    cancelBtn.type = 'button'
    cancelBtn.className = 'rounded-lg border border-solid border-mm-border bg-mm-bg px-2.5 py-1 text-xs font-medium text-mm-text hover:bg-mm-surface-hover'
    cancelBtn.textContent = t('common.cancel')
    cancelBtn.addEventListener('click', () => {
      this.runtimeClient?.sendCommand({
        type: 'resolve_approval',
        approvalId: pending.approvalId,
        approved: false,
      })
    })

    const confirmBtn = document.createElement('button')
    confirmBtn.type = 'button'
    confirmBtn.className = 'rounded-lg bg-mm-accent px-2.5 py-1 text-xs font-medium text-white hover:opacity-90'
    confirmBtn.textContent = t('common.confirm')
    confirmBtn.addEventListener('click', () => {
      this.runtimeClient?.sendCommand({
        type: 'resolve_approval',
        approvalId: pending.approvalId,
        approved: true,
      })
    })

    actions.append(cancelBtn, confirmBtn)
    wrap.append(title, pre, actions)
    if (composer) {
      chatMain.insertBefore(wrap, composer)
    } else {
      chatMain.appendChild(wrap)
    }
    this.approvalBannerEl = wrap
  }

  private async runChatTurn(
    text: string,
    options?: { skipUserMessageEvent?: boolean; executionPrompt?: string; explicitSkillId?: string; preferLargeModel?: boolean }
  ): Promise<void> {
    await this.refreshActiveTab()
    // Tool list for the LLM is refreshed inside runAgentLoop (once per user ask).
    // Skip a second WEBMCP_LIST_TOOLS here to avoid duplicate MAIN-world ensure/list.

    if (this.activeTabId == null) {
      showMmNotification(t('sidepanel.noActiveTabToast'), 'warn')
      this.syncComposerTabGate()
      return
    }

    if (!this.isAgentCompatibleTab()) {
      const message = this.describeUnsupportedTab()
      showMmNotification(message, 'warn')
      this.syncComposerTabGate()
      return
    }

    let profilesStore = (await hasStoredExtensionModelProfiles()) ? await loadExtensionModelProfilesStore() : null
    let activeProfile = profilesStore ? getActiveModelProfile(profilesStore) : null
    if (profilesStore && activeProfile) {
      const suggestion = suggestUpgradeByToolTierBoundary({
        prompt: text,
        currentProvider: activeProfile.config.provider,
        candidates: profilesStore.profiles.map((p) => ({
          id: p.id,
          provider: p.config.provider,
          model: p.config.model,
          label: `${p.name} · ${p.config.model || p.config.provider}`,
          hasCredentials: hasProfileCredentials(p.config),
        })),
      })
      const composer = this.querySelector('.mm-sidepanel-composer') as HTMLElement | null
      const chatMain = this.querySelector('[data-ref="chat-main"]') as HTMLElement | null
      if (suggestion && chatMain) {
        this.activeUpgradeBanner?.cancel()
        const banner = mountUpgradeCountdownBanner(chatMain, {
          targetLabel: suggestion.targetModel.label,
          level: suggestion.assessment.level,
          countdownSeconds: 10,
        })
        if (composer) {
          chatMain.insertBefore(banner.element, composer)
        }
        this.activeUpgradeBanner = banner
        const decision = await banner.promise
        this.activeUpgradeBanner = null
        if (decision === 'cancelled') {
          return
        }
        if (decision === 'switch') {
          profilesStore = setActiveModelProfile(profilesStore, suggestion.targetModel.id)
          await saveExtensionModelProfilesStore(profilesStore)
          activeProfile = getActiveModelProfile(profilesStore)
          await this.syncFromModelChannels()
        }
      }
    }

    const llm = await loadAgentLlmConfig()
    if (this.preferredModelId.trim() && this.preferredModelId.trim() !== llm.model.trim()) {
      await updateActiveModelId(this.preferredModelId.trim())
    }

    const effective = await loadAgentLlmConfig()
    const isBrowserAi = activeProfile?.config.provider === 'browser-ai'
    const isBrowserLocal = activeProfile?.config.provider === 'browser-local'
    if (isBrowserAi || isBrowserLocal) {
      // Browser AI (Gemini Nano) & browser-local ONNX run directly in the sidepanel — no URL/API key needed.
    } else if (effective.provider === 'ollama') {
      const normalized = normalizeApiBaseUrl(effective.baseUrl) || getAgentLlmProviderMeta('ollama').defaultBaseUrl
      if (!isValidApiBaseUrl(normalized)) {
        showMmNotification(t('sidepanel.configOllamaBaseUrlToast'), 'warn')
        this.openModelChannelsAdmin()
        return
      }
    } else if (effective.proxyEnabled) {
      const normalized = normalizeApiBaseUrl(effective.baseUrl)
      if (!isValidApiBaseUrl(normalized)) {
        showMmNotification(t('sidepanel.configProxyBaseUrlToast'), 'warn')
        this.openModelChannelsAdmin()
        return
      }
    } else if (agentLlmProviderNeedsApiKey(effective.provider) && !effective.apiKey.trim()) {
      showMmNotification(t('sidepanel.configApiKeyToast'), 'warn')
      this.openModelChannelsAdmin()
      return
    }
    if (!this.preferredModelId.trim() && !effective.model.trim()) {
      showMmNotification(t('sidepanel.selectModelToast'), 'warn')
      return
    }

    if (this.runtimeClient && hasExtensionRuntimeSync()) {
      if (!options?.skipUserMessageEvent) {
        this.clearComposerInput()
      }
      this.setChatRunning(true)
      this.runtimeClient.sendCommand({
        type: 'start_run',
        displayText: text,
        ...(options?.executionPrompt ? { executionPrompt: options.executionPrompt } : {}),
        ...(options?.explicitSkillId ? { explicitSkillId: options.explicitSkillId } : {}),
        ...(options?.preferLargeModel ? { preferLargeModel: true } : {}),
        tabId: this.activeTabId,
        tabUrl: this.activeTabUrl,
        sessionId: this.sessionStore?.activeSessionId ?? null,
        source: 'extension-sidepanel',
      })
      return
    }

    this.chatAbort?.abort()
    this.chatAbort = new AbortController()
    this.setChatRunning(true)

    let composerCleared = Boolean(options?.skipUserMessageEvent)
    let thinkingOutcome: 'done' | 'stopped' | 'error' = 'done'
    try {
      await runAgentLoop({
        tabId: this.activeTabId,
        tabUrl: this.activeTabUrl,
        userText: text,
        skipUserMessageEvent: options?.skipUserMessageEvent,
        signal: this.chatAbort.signal,
        onEvent: (event) => {
          if (event.type === 'message') {
            this.appendChatMessage(event.message)
            if (event.message.kind === 'user' && !composerCleared) {
              composerCleared = true
              this.clearComposerInput()
            }
          } else if (event.type === 'status') {
            this.applyThinkingStatus(event.text, event.detail, event.progress)
          } else if (event.type === 'error') {
            thinkingOutcome = 'error'
            this.reportError(event.message)
          } else if (event.type === 'done') {
            this.setChatStatus('')
          }
        },
      })
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        thinkingOutcome = 'stopped'
        this.setChatStatus('Stopped.')
      } else {
        thinkingOutcome = 'error'
        const message = error instanceof Error ? error.message : String(error)
        this.reportError(message)
      }
    } finally {
      this.finishThinkingCard(thinkingOutcome)
      this.setChatRunning(false)
      this.chatAbort = null
      void this.refreshWebMcpToolsStatus()
    }
  }
}
