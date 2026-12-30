/**
 * Isolated content script entry: storage/XHR bridge + inject page-world launcher.
 */

import type { PendingAgentWakeRecord } from '@shared/agent/agent-wake'
import { generateBrowserAiTurn, getBrowserAiAvailability } from '@shared/agent/browser-ai-client'
import { generateBrowserLocalTurn } from '@shared/agent/browser-local-client'
import { MODEL_PROFILES_STORAGE_KEY } from '@shared/agent/model-profiles'
import type { AgentChatMessage, AgentToolDefinition } from '@shared/agent/types'
import { LOCALE_STORAGE_KEY } from '@shared/i18n'

import { executeInPageSandbox } from '../../../preset/src/ui/agent-pill/live-code-runner'
import { isCloudflareChallengeRtTkUrl } from '../shared/extension-storage/shell-master-switch-pure'
import type { ShellResponse } from '../shared/messages'
import { stripSecretsFromModelProfilesJson } from '../shared/model-profiles-vault'
import { installBridgeListeners, uninstallBridgeListeners } from './bridge-listeners'
import { LAUNCHER_SCRIPT_PREFIX } from './constants'
import { getRuntimeId, isExtensionContextInvalidated, requestOpenAdminPage } from './extension-context'
import { installUniversalInPageAgentHost, teardownUniversalInPageAgentHost } from './inpage-agent-host'
import { bootstrapPageBridge, notifyTabPageLoad } from './page-bootstrap'
import { executeIsolatedPageTool, listIsolatedPageTools } from './page-tools-isolated'
import { installPermissionAllowSyncListener } from './permission-allow-sync'
import { installPermissionModalListener } from './permission-modal'
import { installVaultUnlockModalListener } from './vault-unlock-modal'
import { extractActiveExtSessionSnapshot, resolveEffectiveBridgeLocale } from './web-install-bridge'

declare const __EXTENSION_IS_STORE_BUILD__: boolean | undefined
const IS_STORE_BUILD = typeof __EXTENSION_IS_STORE_BUILD__ === 'boolean' && __EXTENSION_IS_STORE_BUILD__ === true

const EXT_CHAT_SESSIONS_KEY = 'vws_agent_chat_sessions'
const PENDING_WAKE_STORAGE_KEY = 'vws_pending_agent_wake'

const pageUrl = typeof location !== 'undefined' ? location.href : ''

/**
 * Cloudflare `__cf_chl_rt_tk` must be handled before any bridge / PRESET work.
 * Manual “This tab only” works because the tab is already disabled before load; we
 * mirror that by bailing out synchronously here (session write alone is too late / async).
 */
if (isCloudflareChallengeRtTkUrl(pageUrl)) {
  if (getRuntimeId()) {
    try {
      void chrome.runtime
        .sendMessage({
          type: 'SYNC_CLOUDFLARE_CHALLENGE_SHELL_DISABLE',
          details: { url: pageUrl },
        })
        .catch((error) => {
          isExtensionContextInvalidated(error)
        })
    } catch (error) {
      isExtensionContextInvalidated(error)
    }
  }
}

async function isShellEnabledBeforeBridgeInit(url: string): Promise<boolean> {
  if (!getRuntimeId()) return false
  if (url.startsWith('http://') || url.startsWith('https://')) {
    try {
      await chrome.runtime.sendMessage({
        type: 'SYNC_CLOUDFLARE_CHALLENGE_SHELL_DISABLE',
        details: { url },
      })
    } catch (error) {
      isExtensionContextInvalidated(error)
    }
  }
  try {
    const res = (await chrome.runtime.sendMessage({ type: 'GET_SHELL_ENABLED_FOR_SENDER', url })) as ShellResponse
    return Boolean(res?.ok && 'shellEnabled' in res && res.shellEnabled === true)
  } catch (error) {
    isExtensionContextInvalidated(error)
    return false
  }
}

function initializeEnabledContentBridge(): void {
  if (!getRuntimeId()) return
  let bridgeShellActive = true
  installBridgeListeners()
  installPermissionModalListener()
  installPermissionAllowSyncListener()
  installVaultUnlockModalListener()
  const handleOpenAdmin = (event: Event): void => {
    if (!bridgeShellActive || !getRuntimeId()) {
      window.removeEventListener('vws:open_admin_page', handleOpenAdmin as EventListener)
      document.removeEventListener('vws:open_admin_page', handleOpenAdmin as EventListener)
      return
    }
    const customEv = event as CustomEvent<{ page?: string }>
    const page = customEv.detail?.page || 'admin.html#agents/inpage'
    requestOpenAdminPage(page)
  }
  window.addEventListener('vws:open_admin_page', handleOpenAdmin as EventListener)
  document.addEventListener('vws:open_admin_page', handleOpenAdmin as EventListener)
  try {
    chrome.runtime.onMessage.addListener((message: { type?: string; payload?: unknown }, _sender, sendResponse) => {
      if (message?.type === 'MAGICKMONKEY_SHELL_ENABLED_CHANGED') {
        const enabled = (message.payload as { enabled?: unknown } | undefined)?.enabled
        if (enabled === false) {
          bridgeShellActive = false
          teardownUniversalInPageAgentHost()
          uninstallBridgeListeners()
          window.removeEventListener('vws:open_admin_page', handleOpenAdmin as EventListener)
          document.removeEventListener('vws:open_admin_page', handleOpenAdmin as EventListener)
        }
        return false
      }
      if (!bridgeShellActive) {
        return false
      }
      if (message?.type === 'MAGICKMONKEY_BRIDGE_PING') {
        sendResponse({ ok: true })
        return false
      }
      if (message?.type === 'MAGICKMONKEY_ON_DEVICE_SMALL_MODEL_PROBE') {
        void getBrowserAiAvailability()
          .then((info) => sendResponse({ available: info.status === 'available' }))
          .catch(() => sendResponse({ available: false }))
        return true
      }
      if (message?.type === 'MAGICKMONKEY_ON_DEVICE_SMALL_MODEL_RUN') {
        const payload = (message.payload ?? {}) as {
          provider?: 'browser-ai' | 'browser-local'
          model?: string
          systemPrompt?: string
          userPrompt?: string
        }
        const messages = [
          { role: 'system' as const, content: String(payload.systemPrompt ?? '') },
          { role: 'user' as const, content: String(payload.userPrompt ?? '') },
        ]
        const runner = payload.provider === 'browser-local' && payload.model ? generateBrowserLocalTurn({ modelId: payload.model, messages }) : generateBrowserAiTurn({ messages })
        void runner.then((res) => sendResponse({ ok: true, text: res.text })).catch((err) => sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) }))
        return true
      }
      if (message?.type === 'MAGICKMONKEY_LIST_ISOLATED_PAGE_TOOLS') {
        sendResponse({ ok: true, tools: listIsolatedPageTools() })
        return false
      }
      if (message?.type === 'MAGICKMONKEY_EXEC_ISOLATED_PAGE_TOOL') {
        const payload = (message.payload ?? {}) as { name?: string; args?: Record<string, unknown> }
        void executeIsolatedPageTool(String(payload.name ?? ''), payload.args && typeof payload.args === 'object' ? payload.args : {}).then((res) => sendResponse(res))
        return true
      }
      if (!IS_STORE_BUILD && message?.type === 'MAGICKMONKEY_RUN_PAGE_SANDBOX') {
        const payload = (message.payload ?? {}) as { code?: string }
        void executeInPageSandbox(String(payload.code ?? ''))
          .then((res) => sendResponse(res))
          .catch((err) => sendResponse({ ok: false, logs: [], error: err instanceof Error ? err.message : String(err) }))
        return true
      }
      if (message?.type === 'MAGICKMONKEY_ON_DEVICE_AGENT_TURN') {
        const payload = (message.payload ?? {}) as {
          provider?: 'browser-ai' | 'browser-local'
          model?: string
          messages?: AgentChatMessage[]
          tools?: AgentToolDefinition[]
        }
        const messages = Array.isArray(payload.messages) ? payload.messages : []
        const tools = Array.isArray(payload.tools) ? payload.tools : undefined
        const runner =
          payload.provider === 'browser-local' && payload.model ? generateBrowserLocalTurn({ modelId: payload.model, messages, tools }) : generateBrowserAiTurn({ messages, tools })
        void runner.then((response) => sendResponse({ ok: true, response })).catch((err) => sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) }))
        return true
      }
      const isServerOwned = document.documentElement?.dataset?.magkyServerAgent === '1' || Boolean(document.querySelector('meta[name="magky-server-agent"]'))
      if (isServerOwned && (message?.type === 'MAGICKMONKEY_OPEN_AGENT_PILL' || message?.type === 'MAGICKMONKEY_PILL_CONFIG_CHANGED')) {
        return false
      }
      if (message?.type === 'MAGICKMONKEY_OPEN_AGENT_PILL') {
        window.dispatchEvent(new CustomEvent('vws:agent_open'))
        window.postMessage({ source: 'MAGICKMONKEY_EXTENSION', type: 'MAGICKMONKEY_OPEN_AGENT_PILL' }, '*')
      } else if (message?.type === 'MAGICKMONKEY_OPEN_AGENT_DRAWER') {
        window.dispatchEvent(new CustomEvent('vws:agent_drawer_open'))
        window.postMessage({ source: 'MAGICKMONKEY_EXTENSION', type: 'MAGICKMONKEY_OPEN_AGENT_DRAWER' }, '*')
      } else if (message?.type === 'MAGICKMONKEY_PILL_CONFIG_CHANGED') {
        window.postMessage(
          {
            source: 'MAGICKMONKEY_EXTENSION',
            type: 'MAGICKMONKEY_PILL_CONFIG_CHANGED',
            payload: message.payload,
          },
          '*'
        )
      } else if (message?.type === 'MAGICKMONKEY_LOCALE_CHANGED' && !isServerOwned) {
        window.postMessage(
          {
            source: 'MAGICKMONKEY_EXTENSION',
            type: 'MAGICKMONKEY_LOCALE_CHANGED',
            payload: message.payload,
          },
          '*'
        )
      } else if (message?.type === 'MAGICKMONKEY_SIDEPANEL_STATE' && !isServerOwned) {
        window.postMessage(
          {
            source: 'MAGICKMONKEY_EXTENSION',
            type: 'MAGICKMONKEY_SIDEPANEL_STATE',
            payload: message.payload,
          },
          '*'
        )
      } else if (message?.type === 'MAGICKMONKEY_AGENT_WAKE' && !isServerOwned) {
        window.dispatchEvent(new CustomEvent('vws:agent_wake', { detail: message.payload }))
        window.postMessage(
          {
            source: 'MAGICKMONKEY_EXTENSION',
            type: 'MAGICKMONKEY_AGENT_WAKE',
            payload: message.payload,
          },
          '*'
        )
      }
      return false
    })
  } catch (error) {
    isExtensionContextInvalidated(error)
  }

  try {
    void chrome.storage.local.get([MODEL_PROFILES_STORAGE_KEY, LOCALE_STORAGE_KEY, EXT_CHAT_SESSIONS_KEY]).then((data) => {
      const isServerOwned = document.documentElement?.dataset?.magkyServerAgent === '1' || Boolean(document.querySelector('meta[name="magky-server-agent"]'))
      const sanitizedProfiles = stripSecretsFromModelProfilesJson(data?.[MODEL_PROFILES_STORAGE_KEY] as string | undefined)
      if (sanitizedProfiles) {
        window.postMessage(
          {
            source: 'MAGICKMONKEY_EXTENSION',
            type: 'MAGICKMONKEY_MODEL_PROFILES_CHANGED',
            payload: { raw: sanitizedProfiles },
          },
          '*'
        )
      }
      if (!isServerOwned) {
        const effectiveLocale = resolveEffectiveBridgeLocale(data?.[LOCALE_STORAGE_KEY])
        window.postMessage(
          {
            source: 'MAGICKMONKEY_EXTENSION',
            type: 'MAGICKMONKEY_LOCALE_CHANGED',
            payload: { locale: effectiveLocale },
          },
          '*'
        )
        const sessionSnap = extractActiveExtSessionSnapshot(data?.[EXT_CHAT_SESSIONS_KEY])
        window.postMessage(
          {
            source: 'MAGICKMONKEY_EXTENSION',
            type: 'MAGICKMONKEY_AGENT_SESSIONS_CHANGED',
            payload: sessionSnap,
          },
          '*'
        )
      }
    })
    void chrome.runtime
      .sendMessage({ type: 'GET_SIDEPANEL_OPEN_STATE' })
      .then((res: { ok?: boolean; open?: boolean } | undefined) => {
        const isServerOwned = document.documentElement?.dataset?.magkyServerAgent === '1' || Boolean(document.querySelector('meta[name="magky-server-agent"]'))
        if (!isServerOwned && typeof res?.open === 'boolean') {
          window.postMessage(
            {
              source: 'MAGICKMONKEY_EXTENSION',
              type: 'MAGICKMONKEY_SIDEPANEL_STATE',
              payload: { open: res.open },
            },
            '*'
          )
        }
      })
      .catch(() => undefined)
    chrome.storage.onChanged.addListener((changes, area) => {
      if (!bridgeShellActive || area !== 'local') return
      const isServerOwned = document.documentElement?.dataset?.magkyServerAgent === '1' || Boolean(document.querySelector('meta[name="magky-server-agent"]'))
      if (changes[MODEL_PROFILES_STORAGE_KEY]) {
        const sanitized = stripSecretsFromModelProfilesJson(changes[MODEL_PROFILES_STORAGE_KEY].newValue as string | undefined)
        window.postMessage(
          {
            source: 'MAGICKMONKEY_EXTENSION',
            type: 'MAGICKMONKEY_MODEL_PROFILES_CHANGED',
            payload: { raw: sanitized },
          },
          '*'
        )
      }
      if (!isServerOwned && changes[LOCALE_STORAGE_KEY]) {
        const effectiveLocale = resolveEffectiveBridgeLocale(changes[LOCALE_STORAGE_KEY].newValue)
        window.postMessage(
          {
            source: 'MAGICKMONKEY_EXTENSION',
            type: 'MAGICKMONKEY_LOCALE_CHANGED',
            payload: { locale: effectiveLocale },
          },
          '*'
        )
      }
      if (!isServerOwned && changes[EXT_CHAT_SESSIONS_KEY]) {
        const sessionSnap = extractActiveExtSessionSnapshot(changes[EXT_CHAT_SESSIONS_KEY].newValue)
        window.postMessage(
          {
            source: 'MAGICKMONKEY_EXTENSION',
            type: 'MAGICKMONKEY_AGENT_SESSIONS_CHANGED',
            payload: sessionSnap,
          },
          '*'
        )
      }
    })
  } catch (error) {
    isExtensionContextInvalidated(error)
  }

  const runtimeId = getRuntimeId()
  void installUniversalInPageAgentHost({ preverifiedShellEnabled: true })
    .then(async () => {
      const isServerOwned = document.documentElement?.dataset?.magkyServerAgent === '1' || Boolean(document.querySelector('meta[name="magky-server-agent"]'))
      if (isServerOwned) return
      const data = await chrome.storage.local.get(PENDING_WAKE_STORAGE_KEY).catch(() => ({}))
      const raw = (data as Record<string, unknown>)[PENDING_WAKE_STORAGE_KEY] as PendingAgentWakeRecord | undefined
      if (!raw || typeof raw !== 'object' || typeof raw.wakeId !== 'string' || typeof raw.createdAt !== 'number') return
      const currentHost = typeof location !== 'undefined' ? location.hostname.toLowerCase() : ''
      if (currentHost && raw.host === currentHost && Date.now() - raw.createdAt < 15_000) {
        window.dispatchEvent(new CustomEvent('vws:agent_wake', { detail: raw }))
        window.postMessage(
          {
            source: 'MAGICKMONKEY_EXTENSION',
            type: 'MAGICKMONKEY_AGENT_WAKE',
            payload: raw,
          },
          '*'
        )
      }
    })
    .catch(() => undefined)
  const alreadyBootstrapped = Boolean(runtimeId && typeof document !== 'undefined' && document.getElementById(`${LAUNCHER_SCRIPT_PREFIX}${runtimeId}`))
  if (!alreadyBootstrapped) {
    notifyTabPageLoad()
    void bootstrapPageBridge().catch(() => undefined)
  }
}

if (!isCloudflareChallengeRtTkUrl(pageUrl) && getRuntimeId()) {
  void isShellEnabledBeforeBridgeInit(pageUrl).then((enabled) => {
    if (!enabled) {
      return
    }
    initializeEnabledContentBridge()
  })
}
