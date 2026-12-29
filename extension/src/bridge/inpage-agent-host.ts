/**
 * Universal Content-Script (`ISOLATED` world) host for Kiki in-page Agent (`<magky-agent-pill>` & `<magky-agent-drawer>`).
 *
 * Mounting directly from Chromium's Content Script Isolated World guarantees:
 * 1. Complete immunity to host-page Trusted Types (`TrustedHTML` / `TrustedScript`), strict CSP (`style-src`, `img-src`),
 *    and framework monkey-patches on `CustomElementRegistry` / `Element.prototype` (e.g. YouTube Polymer, Google apps).
 * 2. Zero dependency on `preset-ui.js` OTA network downloads or having a Magky Server configured.
 * 3. Seamless SPA resilience (`document.documentElement` root mount + self-healing observer) and automatic handoff
 *    to Magky Server's own `InPageAgentPillHost` whenever `data-magky-server-agent="1"` is present.
 */

import {
  EXT_AGENT_HOST_DATASET_KEY,
  EXT_AGENT_OWNER_ATTR,
  initAgentPill,
  isMagkyServerAgentPage,
  MAGKY_AGENT_PILL_TAG,
  unmountMagkyAgentDrawer,
  unmountMagkyAgentPill,
} from '../../../preset/src/ui/agent-pill/index'
import type { ShellResponse } from '../shared/messages'
import { getRuntimeId, isExtensionContextInvalidated } from './extension-context'
import { isHtmlDocumentForInjection } from './injection-gate'

let hostInstalled = false
let shellEnabledForTab = true
let reconcileScheduled = false
let trackedExtensionPill: HTMLElement | null = null
let hostObserver: MutationObserver | null = null

function isEligibleTopHttpDocument(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return false
  }
  const url = typeof location !== 'undefined' ? location.href : ''
  if (!url.startsWith('http://') && !url.startsWith('https://')) {
    return false
  }
  try {
    if (window.top && window !== window.top) {
      return false
    }
  } catch {
    return false
  }
  return isHtmlDocumentForInjection()
}

function removeExtensionOwnedAgentElements(): void {
  if (typeof document === 'undefined') return
  if (trackedExtensionPill) {
    unmountMagkyAgentPill(trackedExtensionPill)
    trackedExtensionPill = null
  }
  document.querySelectorAll<HTMLElement>(`${MAGKY_AGENT_PILL_TAG}[${EXT_AGENT_OWNER_ATTR}="extension"]`).forEach((el) => {
    unmountMagkyAgentPill(el)
    el.remove()
  })
  if (!shellEnabledForTab || isMagkyServerAgentPage()) {
    document.querySelectorAll<HTMLElement>('magky-agent-drawer').forEach((el) => {
      unmountMagkyAgentDrawer(el)
      el.remove()
    })
  }
}

function waitForDocumentRoot(): Promise<HTMLElement> {
  if (document.documentElement) {
    return Promise.resolve(document.documentElement)
  }
  return new Promise((resolve) => {
    const observer = new MutationObserver(() => {
      if (!document.documentElement) return
      observer.disconnect()
      resolve(document.documentElement)
    })
    observer.observe(document, { childList: true })
  })
}

function reconcileExtensionAgentMount(): void {
  reconcileScheduled = false
  if (typeof document === 'undefined' || !document.documentElement) {
    return
  }

  if (trackedExtensionPill && !trackedExtensionPill.isConnected) {
    unmountMagkyAgentPill(trackedExtensionPill)
    trackedExtensionPill = null
  }

  if (!shellEnabledForTab || isMagkyServerAgentPage()) {
    delete document.documentElement.dataset[EXT_AGENT_HOST_DATASET_KEY]
    removeExtensionOwnedAgentElements()
    return
  }

  try {
    document.documentElement.dataset[EXT_AGENT_HOST_DATASET_KEY] = '1'
    if (!document.querySelector(MAGKY_AGENT_PILL_TAG)) {
      initAgentPill({
        mountTarget: document.documentElement,
        ownerTag: 'extension',
        fromExtensionHost: true,
      })
    }
    trackedExtensionPill = document.querySelector<HTMLElement>(`${MAGKY_AGENT_PILL_TAG}[${EXT_AGENT_OWNER_ATTR}="extension"]`)
  } catch (err) {
    delete document.documentElement.dataset[EXT_AGENT_HOST_DATASET_KEY]
    // eslint-disable-next-line no-console -- Surface unexpected isolated-world mount failure instead of leaving host deadlocked
    console.warn('[Magky] Isolated-world <magky-agent-pill> mount failed:', err)
  }
}

function scheduleReconcile(): void {
  if (reconcileScheduled) return
  reconcileScheduled = true
  if (typeof queueMicrotask === 'function') {
    queueMicrotask(reconcileExtensionAgentMount)
  } else {
    setTimeout(reconcileExtensionAgentMount, 0)
  }
}

async function queryShellEnabledForSender(): Promise<boolean> {
  if (!getRuntimeId()) return false
  try {
    const url = typeof location !== 'undefined' ? location.href : undefined
    const res = (await chrome.runtime.sendMessage({ type: 'GET_SHELL_ENABLED_FOR_SENDER', url })) as ShellResponse
    if (!res?.ok || !('shellEnabled' in res)) {
      return false
    }
    return res.shellEnabled === true
  } catch (error) {
    isExtensionContextInvalidated(error)
    return false
  }
}

/**
 * Bootstrap the universal Content-Script (`ISOLATED` world) Kiki Pill host.
 * @param options Optional pre-verification flag when caller already checked `GET_SHELL_ENABLED_FOR_SENDER`
 * @returns Promise resolving once the host has either mounted or bailed out
 */
export async function installUniversalInPageAgentHost(options?: { preverifiedShellEnabled?: boolean }): Promise<void> {
  if (hostInstalled || !getRuntimeId()) {
    return
  }
  const root = await waitForDocumentRoot()
  if (!isEligibleTopHttpDocument()) {
    return
  }

  shellEnabledForTab = options?.preverifiedShellEnabled ? true : await queryShellEnabledForSender()
  if (!shellEnabledForTab) {
    delete root.dataset[EXT_AGENT_HOST_DATASET_KEY]
    removeExtensionOwnedAgentElements()
    return
  }

  hostInstalled = true
  // Claim extension host ownership only after confirming this tab is enabled so `preset-ui.js` in MAIN world skips duplicate mounting.
  if (!isMagkyServerAgentPage()) {
    root.dataset[EXT_AGENT_HOST_DATASET_KEY] = '1'
  }

  reconcileExtensionAgentMount()

  hostObserver?.disconnect()
  hostObserver = new MutationObserver(() => {
    scheduleReconcile()
  })
  hostObserver.observe(root, {
    childList: true,
    attributes: true,
    attributeFilter: ['data-magky-server-agent'],
  })

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => scheduleReconcile(), { once: true })
  }
}

/**
 * Immediately unmount all extension-owned in-page Agent UI (`<magky-agent-pill>` and `<magky-agent-drawer>`)
 * and stop DOM reconciliation when the extension is disabled on the current tab.
 * @returns Nothing
 */
export function teardownUniversalInPageAgentHost(): void {
  shellEnabledForTab = false
  hostInstalled = false
  reconcileScheduled = false
  if (hostObserver) {
    hostObserver.disconnect()
    hostObserver = null
  }
  if (typeof document !== 'undefined' && document.documentElement) {
    delete document.documentElement.dataset[EXT_AGENT_HOST_DATASET_KEY]
  }
  removeExtensionOwnedAgentElements()
}
