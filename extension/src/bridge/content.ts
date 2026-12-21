/**
 * Isolated content script entry: storage/XHR bridge + inject page-world launcher.
 */

import { isCloudflareChallengeRtTkUrl } from '../shared/extension-storage/shell-master-switch-pure'
import { installBridgeListeners } from './bridge-listeners'
import { bootstrapPageBridge, notifyTabPageLoad } from './page-bootstrap'
import { installPermissionAllowSyncListener } from './permission-allow-sync'
import { installPermissionModalListener } from './permission-modal'

const pageUrl = typeof location !== 'undefined' ? location.href : ''

/**
 * Cloudflare `__cf_chl_rt_tk` must be handled before any bridge / PRESET work.
 * Manual “This tab only” works because the tab is already disabled before load; we
 * mirror that by bailing out synchronously here (session write alone is too late / async).
 */
if (isCloudflareChallengeRtTkUrl(pageUrl)) {
  void chrome.runtime
    .sendMessage({
      type: 'SYNC_CLOUDFLARE_CHALLENGE_SHELL_DISABLE',
      details: { url: pageUrl },
    })
    .catch(() => undefined)
} else {
  installBridgeListeners()
  installPermissionModalListener()
  installPermissionAllowSyncListener()
  notifyTabPageLoad()
  const handleOpenAdmin = (event: Event): void => {
    const customEv = event as CustomEvent<{ page?: string }>
    const page = customEv.detail?.page || 'admin.html#agents/inpage'
    void chrome.runtime.sendMessage({ type: 'OPEN_ADMIN_PAGE', page }).catch(() => undefined)
  }
  window.addEventListener('vws:open_admin_page', handleOpenAdmin as EventListener)
  document.addEventListener('vws:open_admin_page', handleOpenAdmin as EventListener)
  chrome.runtime.onMessage.addListener((message: { type?: string; payload?: unknown }) => {
    const isServerOwned = document.documentElement?.dataset?.magkyServerAgent === '1' || Boolean(document.querySelector('meta[name="magky-server-agent"]'))
    if (isServerOwned && (message?.type === 'MAGICKMONKEY_OPEN_AGENT_PILL' || message?.type === 'MAGICKMONKEY_PILL_CONFIG_CHANGED')) {
      return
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
    }
  })
  void bootstrapPageBridge().catch(() => undefined)
}
