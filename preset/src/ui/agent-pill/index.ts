/**
 * In-page Agent Pill entry module.
 * Mounts <magky-agent-pill> into the target page DOM.
 */

import { debugInjectedDrawerUi, defineVwsAgentDrawer, openInjectedAgentDrawer, previewInjectedDrawerUpgradeBanner } from './agent-drawer-element'
import { defineMagkyAgentPill, defineVwsAgentPill, MAGKY_AGENT_PILL_TAG, MagkyAgentPillElement, mountMagkyAgentPill, unmountMagkyAgentPill } from './agent-pill-element'

export {
  debugInjectedDrawerUi,
  defineVwsAgentDrawer,
  type DrawerUiDebugPreset,
  mountMagkyAgentDrawer,
  openInjectedAgentDrawer,
  previewInjectedDrawerUpgradeBanner,
  unmountMagkyAgentDrawer,
} from './agent-drawer-element'
export { defineMagkyAgentPill, defineVwsAgentPill, MAGKY_AGENT_PILL_TAG, MagkyAgentPillElement, mountMagkyAgentPill, unmountMagkyAgentPill }
export { executeInPageSandbox, MAGKY_AGENT_ELEMENT_ATTR, undoSandboxModifications, VWS_AGENT_ELEMENT_ATTR } from './live-code-runner'

export const EXT_AGENT_HOST_DATASET_KEY = 'magkyExtAgentHost'
export const EXT_AGENT_OWNER_ATTR = 'data-magky-owner'

export interface InitAgentPillOptions {
  /** Force mounting even on Magky Server pages or subframes (used by Server `InPageAgentPillHost` and Extension Admin). */
  force?: boolean
  /** Explicit parent container to append `<magky-agent-pill>` into (defaults to `document.documentElement || document.body`). */
  mountTarget?: Element
  /** Optional ownership tag (`extension` | `server` | `preset`) set on `data-magky-owner`. */
  ownerTag?: string
  /** True when called by the extension's Isolated World content-script host itself. */
  fromExtensionHost?: boolean
}

/**
 * Detects whether the current document is served by Magky Server, which owns its own Kiki Agent
 * immediately without waiting for Chrome extension initialization.
 * @returns True when Magky Server owns Kiki on this document
 */
export function isMagkyServerAgentPage(): boolean {
  if (typeof document === 'undefined') return false
  return document.documentElement?.dataset?.magkyServerAgent === '1' || Boolean(document.querySelector('meta[name="magky-server-agent"]'))
}

function isSubframeWindow(): boolean {
  if (typeof window === 'undefined') return false
  try {
    return Boolean(window.top && window !== window.top)
  } catch {
    return true
  }
}

/**
 * Open the in-page Agent Pill input bar, revealing it if dormant.
 * @param options Optional open mode (`chat` or `command`)
 */
export function GME_openAgentPill(options?: { mode?: 'chat' | 'command' }): void {
  if (typeof document === 'undefined') return
  const el = document.querySelector(MAGKY_AGENT_PILL_TAG) as (HTMLElement & { revealAndOpenBar?: (opts?: { mode?: 'chat' | 'command' }) => void }) | null
  if (el?.revealAndOpenBar) {
    el.revealAndOpenBar(options)
  } else {
    window.dispatchEvent(new CustomEvent('vws:agent_open', { detail: options }))
  }
}

function wireCrossWorldAgentGlobals(): void {
  const g = globalThis as Record<string, unknown>
  g.GME_openAgentPill = GME_openAgentPill
  g.GME_openAgentDrawer = () => {
    if (document.documentElement?.dataset?.[EXT_AGENT_HOST_DATASET_KEY] === '1') {
      window.dispatchEvent(new CustomEvent('vws:agent_drawer_open'))
      return
    }
    openInjectedAgentDrawer()
  }
  g.GME_previewUpgradeBanner = previewInjectedDrawerUpgradeBanner
  g.GME_debugDrawerUi = debugInjectedDrawerUi
}

/**
 * Initialize and mount the in-page Agent Pill element into the document.
 * - Skips subframes and Magky Server pages unless `options.force` is `true`.
 * - When the Chrome extension Content Script (`ISOLATED` world) owns the host
 *   (`data-vws-ext-agent-host="1"`), `MAIN`-world `preset-ui.js` skips duplicate mounting
 *   while still exposing `GME_openAgentPill` / `GME_openAgentDrawer` globals.
 * @param options Mount options
 */
export function initAgentPill(options?: InitAgentPillOptions): void {
  if (typeof document === 'undefined') return
  wireCrossWorldAgentGlobals()

  if (!options?.force) {
    if (isSubframeWindow() || isMagkyServerAgentPage()) {
      return
    }
    if (!options?.fromExtensionHost && document.documentElement?.dataset?.[EXT_AGENT_HOST_DATASET_KEY] === '1') {
      return
    }
  }

  defineMagkyAgentPill()
  defineVwsAgentDrawer()

  let pill = document.querySelector(MAGKY_AGENT_PILL_TAG) as HTMLElement | null
  if (!pill) {
    pill = document.createElement(MAGKY_AGENT_PILL_TAG)
    if (options?.ownerTag) {
      pill.setAttribute(EXT_AGENT_OWNER_ATTR, options.ownerTag)
    }
    const container = options?.mountTarget || document.documentElement || document.body
    if (container) {
      container.appendChild(pill)
    }
  }
  if (pill.isConnected) {
    mountMagkyAgentPill(pill)
  }
}

/**
 * Auto-initialize the in-page Agent Pill for standalone `preset-ui.js` bundles (e.g. Tampermonkey).
 * Must NOT run as a top-level side effect when imported by the extension `content-bridge.js`,
 * otherwise disabled tabs would still mount `<magky-agent-pill>` on `DOMContentLoaded`.
 * @returns Nothing
 */
export function autoInitPresetUiAgentPill(): void {
  if (typeof document === 'undefined') {
    return
  }
  const safeAutoInit = (): void => {
    try {
      initAgentPill()
    } catch {
      // Never block preset-ui module registration if a host page blocks MAIN-world custom elements
    }
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', safeAutoInit, { once: true })
  } else {
    safeAutoInit()
  }
}
