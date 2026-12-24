/**
 * Isolated content script entry: storage/XHR bridge + inject page-world launcher.
 */

import { MODEL_PROFILES_STORAGE_KEY } from '@shared/agent/model-profiles'
import { LOCALE_STORAGE_KEY } from '@shared/i18n'

import { isCloudflareChallengeRtTkUrl } from '../shared/extension-storage/shell-master-switch-pure'
import { stripSecretsFromModelProfilesJson } from '../shared/model-profiles-vault'
import { installBridgeListeners } from './bridge-listeners'
import { LAUNCHER_SCRIPT_PREFIX } from './constants'
import { getRuntimeId, isExtensionContextInvalidated, requestOpenAdminPage } from './extension-context'
import { bootstrapPageBridge, notifyTabPageLoad } from './page-bootstrap'
import { installPermissionAllowSyncListener } from './permission-allow-sync'
import { installPermissionModalListener } from './permission-modal'
import { extractActiveExtSessionSnapshot, resolveEffectiveBridgeLocale } from './web-install-bridge'

const EXT_CHAT_SESSIONS_KEY = 'vws_agent_chat_sessions'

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
} else if (getRuntimeId()) {
  installBridgeListeners()
  installPermissionModalListener()
  installPermissionAllowSyncListener()
  const handleOpenAdmin = (event: Event): void => {
    if (!getRuntimeId()) {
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
      if (message?.type === 'MAGICKMONKEY_BRIDGE_PING') {
        sendResponse({ ok: true })
        return false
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
      if (area !== 'local') return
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
  const alreadyBootstrapped = Boolean(runtimeId && typeof document !== 'undefined' && document.getElementById(`${LAUNCHER_SCRIPT_PREFIX}${runtimeId}`))
  if (!alreadyBootstrapped) {
    notifyTabPageLoad()
    void bootstrapPageBridge().catch(() => undefined)
  }
}
