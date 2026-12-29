import {
  gmStorageKey,
  isShellEnabledForTab,
  removeShellDisabledTabId,
  SHELL_DISABLED_DOMAINS_STORAGE_KEY,
  SHELL_DISABLED_TAB_IDS_STORAGE_KEY,
  SHELL_MASTER_ENABLED_STORAGE_KEY,
} from '@ext/shared/extension-storage'
import type { ShellMessage, ShellResponse } from '@ext/shared/messages'
import { invalidateTabMatchCache, shouldInvalidateTabMatchCache } from '@ext/shared/tab-match-cache'
import { clearTabTriggerState, ensureTabTriggerHydrated } from '@ext/shared/tab-trigger-badge'
import { AGENT_LLM_STREAM_PORT } from '@shared/agent/agent-bridge'
import { AGENT_RUNTIME_SYNC_PORT } from '@shared/agent/runtime-sync'
import { detectBrowserLocale, isLocale, LOCALE_STORAGE_KEY, setLocale, t } from '@shared/i18n'
import { SHELL_INCOGNITO_LOG_COLLECTION_KEY, SHELL_LOG_OUTPUT_MODE_KEY, shouldLogToMemoryForMode } from '@shared/shell-log-output'

import { DEV_BUILD_STAMP } from '../dev-build-stamp'
import { installPassiveOtaListener } from '../runtime/passive-ota-listener'
import { DEBUG_LOG_PORT_NAME } from '../shared/debug-log-types'
import { extensionLogger } from '../shared/logger'
import { getCachedIncognitoLogCollection, getCachedShellLogOutputMode, refreshIncognitoLogCollectionCache, refreshShellLogOutputModeCache } from '../shared/shell-log-output-cache'
import { bindExtensionSyncStorageListener, pullAndMergeExtensionSettings } from '../shared/sync/extension-sync-client'
import { attachAgentRuntimeSyncPort } from './agent-runtime-engine'
import { handleShellMessage } from './background-message-handlers'
import { initBackgroundDefaults, initExtensionInstall, refreshAllBadges, updateBadgeForTab } from './background-status'
import { clearBadgeTimersForTab, scheduleInitializingIdleFallback } from './badge-controller'
import { initBadgeNavigationListeners } from './badge-navigation'
import { attachDebugLogPort, initDebugLogStore, setDebugLogCollectionGate, setIncognitoLogCollectionGate } from './debug-log-store'
import { restoreAdminPageAfterDevReload } from './dev-admin-restore'
import { initDevExtensionReload } from './dev-extension-reload'
import { initExtensionAuthTabListener } from './extension-auth-flow'
import { clearSessionPermissionsForTab } from './permission-manager'
import { ensureOllamaOriginBypassRules } from './webmcp/agent-llm-ollama-origin-bypass'
import { attachAgentLlmStreamPort } from './webmcp/agent-llm-stream'
import { registerWebMcpSidePanelCommandListener } from './webmcp/webmcp-side-panel'

void DEV_BUILD_STAMP

/** Eager hydrate on every service-worker start so early tab events see session counts. */
void ensureTabTriggerHydrated()
void ensureOllamaOriginBypassRules().catch((error) => {
  extensionLogger.warn('Ollama Origin bypass DNR install failed on SW start', error)
})

setDebugLogCollectionGate(() => shouldLogToMemoryForMode(getCachedShellLogOutputMode()))
setIncognitoLogCollectionGate(() => getCachedIncognitoLogCollection())

chrome.runtime.onConnect.addListener((port) => {
  if (port.name === AGENT_RUNTIME_SYNC_PORT) {
    attachAgentRuntimeSyncPort(port)
    return
  }
  if (port.name === AGENT_LLM_STREAM_PORT) {
    attachAgentLlmStreamPort(port)
    return
  }
  if (port.name !== DEBUG_LOG_PORT_NAME) {
    return
  }
  void initDebugLogStore().then(() => {
    attachDebugLogPort(port)
  })
})

function initAgentContextMenu(): void {
  try {
    if (chrome.contextMenus) {
      chrome.contextMenus.remove('vws-open-agent-pill', () => {
        void chrome.runtime.lastError
        chrome.contextMenus.create(
          {
            id: 'vws-open-agent-pill',
            title: t('agent.contextMenuOpen'),
            contexts: ['all'],
          },
          () => {
            void chrome.runtime.lastError
          }
        )
      })
    }
  } catch {
    // Ignore
  }
}

async function ensureContentBridgeInOpenTabs(): Promise<void> {
  if (!chrome.scripting?.executeScript || !chrome.tabs?.query) {
    return
  }
  try {
    const tabs = await chrome.tabs.query({ url: ['http://*/*', 'https://*/*'] })
    await Promise.all(
      tabs.map(async (tab) => {
        if (tab.id == null || tab.discarded || !(await isShellEnabledForTab(tab.id, tab.url))) {
          return
        }
        try {
          const pong = (await chrome.tabs.sendMessage(tab.id, { type: 'MAGICKMONKEY_BRIDGE_PING' })) as { ok?: boolean } | undefined
          if (pong?.ok) {
            return
          }
        } catch {
          // Content script missing or invalidated after extension reload — reinject below
        }
        try {
          await chrome.scripting.executeScript({
            target: { tabId: tab.id },
            files: ['content-bridge.js'],
          })
        } catch {
          // Ignore restricted tabs (e.g. Chrome Web Store, error pages)
        }
      })
    )
  } catch {
    // Ignore tab query errors during reload
  }
}

chrome.runtime.onInstalled.addListener(() => {
  void initExtensionInstall()
  initAgentContextMenu()
  void ensureContentBridgeInOpenTabs()
  void ensureOllamaOriginBypassRules().catch((error) => {
    extensionLogger.warn('Ollama Origin bypass DNR install failed onInstalled', error)
  })
})
chrome.runtime.onStartup.addListener(() => {
  void initDebugLogStore().then(() => initBackgroundDefaults())
  initAgentContextMenu()
  void ensureOllamaOriginBypassRules().catch((error) => {
    extensionLogger.warn('Ollama Origin bypass DNR install failed onStartup', error)
  })
  void pullAndMergeExtensionSettings().catch((error) => {
    extensionLogger.warn('Extension settings sync failed onStartup', error)
  })
})

if (chrome.contextMenus?.onClicked) {
  chrome.contextMenus.onClicked.addListener((info, tab) => {
    if (info.menuItemId === 'vws-open-agent-pill' && tab?.id) {
      const tabId = tab.id
      void isShellEnabledForTab(tabId).then((enabled) => {
        if (!enabled) return
        chrome.tabs.sendMessage(tabId, { type: 'MAGICKMONKEY_OPEN_AGENT_PILL' }).catch(() => undefined)
      })
    }
  })
}

chrome.tabs.onActivated.addListener(({ tabId }) => {
  void chrome.tabs.get(tabId).then((tab) => updateBadgeForTab(tabId, tab.url))
})

chrome.tabs.onUpdated.addListener((tabId, info, tab) => {
  if (info.url || info.status === 'complete') {
    void updateBadgeForTab(tabId, tab.url)
  }
})

initBadgeNavigationListeners((tabId, url, kind) => {
  // Only real document loads (TAB_PAGE_LOAD) arm the initializing→idle timer.
  // CSR commits / History API must not schedule a fall-through to gray idle.
  if (kind === 'document-load') {
    scheduleInitializingIdleFallback(tabId, updateBadgeForTab)
  }
  void updateBadgeForTab(tabId, url)
})

chrome.tabs.onRemoved.addListener((tabId) => {
  void clearTabTriggerState(tabId)
  clearBadgeTimersForTab(tabId)
  clearSessionPermissionsForTab(tabId)
  void removeShellDisabledTabId(tabId)
})

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local') {
    if (changes[LOCALE_STORAGE_KEY]) {
      const rawLocale = changes[LOCALE_STORAGE_KEY].newValue
      const effectiveLocale = isLocale(rawLocale) ? rawLocale : detectBrowserLocale()
      setLocale(effectiveLocale)
      initAgentContextMenu()
      void chrome.tabs.query({}).then((tabs) => {
        for (const tab of tabs) {
          if (tab.id) {
            chrome.tabs
              .sendMessage(tab.id, {
                type: 'MAGICKMONKEY_LOCALE_CHANGED',
                payload: { locale: effectiveLocale },
              })
              .catch(() => undefined)
          }
        }
      })
    }
    if (changes[SHELL_MASTER_ENABLED_STORAGE_KEY] || changes[SHELL_DISABLED_DOMAINS_STORAGE_KEY]) {
      void refreshAllBadges()
    }
    if (changes[gmStorageKey(SHELL_LOG_OUTPUT_MODE_KEY)]) {
      void refreshShellLogOutputModeCache()
    }
    if (changes[gmStorageKey(SHELL_INCOGNITO_LOG_COLLECTION_KEY)]) {
      void refreshIncognitoLogCollectionCache()
    }
    if (shouldInvalidateTabMatchCache(changes)) {
      void invalidateTabMatchCache()
    }
    return
  }
  if (area === 'session' && changes[SHELL_DISABLED_TAB_IDS_STORAGE_KEY]) {
    void refreshAllBadges()
  }
})

chrome.runtime.onMessage.addListener((message: ShellMessage, sender, sendResponse) => {
  if ((message as unknown as { type?: string })?.type === 'GET_SIDEPANEL_OPEN_STATE') {
    sendResponse({ ok: true, open: activeSidePanelPorts.size > 0 } as unknown as ShellResponse)
    return false
  }
  if (message?.type === 'OPEN_SIDE_PANEL') {
    const target =
      sender?.tab?.id != null ? { tabId: sender.tab.id } : sender?.tab?.windowId != null ? { windowId: sender.tab.windowId } : { windowId: chrome.windows.WINDOW_ID_CURRENT }
    chrome.sidePanel
      .open(target)
      .then(() => {
        sendResponse({ ok: true } satisfies ShellResponse)
      })
      .catch((err: unknown) => {
        sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) } satisfies ShellResponse)
      })
    return true
  }
  void (async (): Promise<void> => {
    try {
      const response = await handleShellMessage(message, sender)
      if (response !== undefined) {
        sendResponse(response satisfies ShellResponse)
      }
    } catch (e) {
      sendResponse({ ok: false, error: e instanceof Error ? e.message : String(e) } satisfies ShellResponse)
    }
  })()
  return true
})

initDevExtensionReload()
initExtensionAuthTabListener()
registerWebMcpSidePanelCommandListener()

// Track live Side Panel presence so `<magky-agent-pill>` hides while the sidebar is open (matching Server).
const SIDEPANEL_OPEN_SESSION_KEY = 'magickmonkey.sidePanelOpen'
const activeSidePanelPorts = new Set<chrome.runtime.Port>()

function broadcastSidePanelState(open: boolean): void {
  void chrome.storage.session?.set?.({ [SIDEPANEL_OPEN_SESSION_KEY]: open })
  void chrome.tabs?.query?.({ url: ['http://*/*', 'https://*/*'] }).then((tabs) => {
    for (const tab of tabs) {
      if (tab.id != null) {
        chrome.tabs.sendMessage(tab.id, { type: 'MAGICKMONKEY_SIDEPANEL_STATE', payload: { open } }).catch(() => undefined)
      }
    }
  })
}

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'magky-sidepanel-presence') return
  activeSidePanelPorts.add(port)
  broadcastSidePanelState(true)
  port.onDisconnect.addListener(() => {
    activeSidePanelPorts.delete(port)
    broadcastSidePanelState(activeSidePanelPorts.size > 0)
  })
})
void chrome.storage.session?.set?.({ [SIDEPANEL_OPEN_SESSION_KEY]: false })
void ensureContentBridgeInOpenTabs()

void restoreAdminPageAfterDevReload()
installPassiveOtaListener()
bindExtensionSyncStorageListener()
void pullAndMergeExtensionSettings().catch((error) => {
  extensionLogger.warn('Extension settings sync failed on SW start', error)
})
