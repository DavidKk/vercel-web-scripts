/**
 * In-page Agent Pill entry module.
 * Mounts <vws-agent-pill> into the target page DOM.
 */

import { debugInjectedDrawerUi, defineVwsAgentDrawer, openInjectedAgentDrawer, previewInjectedDrawerUpgradeBanner } from './agent-drawer-element'
import { defineVwsAgentPill } from './agent-pill-element'

export { debugInjectedDrawerUi, defineVwsAgentDrawer, type DrawerUiDebugPreset, openInjectedAgentDrawer, previewInjectedDrawerUpgradeBanner } from './agent-drawer-element'
export { defineVwsAgentPill } from './agent-pill-element'
export { executeInPageSandbox, undoSandboxModifications } from './live-code-runner'

/**
 * Detects whether the current document is served by Magky Server, which owns its own Kiki Agent
 * immediately without waiting for Chrome extension initialization.
 */
export function isMagkyServerAgentPage(): boolean {
  if (typeof document === 'undefined') return false
  return document.documentElement?.dataset?.magkyServerAgent === '1' || Boolean(document.querySelector('meta[name="magky-server-agent"]'))
}

/**
 * Open the in-page Agent Pill input bar, revealing it if dormant.
 */
export function GME_openAgentPill(options?: { mode?: 'chat' | 'command' }): void {
  if (typeof document === 'undefined') return
  const el = document.querySelector('vws-agent-pill') as (HTMLElement & { revealAndOpenBar?: (opts?: { mode?: 'chat' | 'command' }) => void }) | null
  if (el?.revealAndOpenBar) {
    el.revealAndOpenBar(options)
  } else {
    window.dispatchEvent(new CustomEvent('vws:agent_open', { detail: options }))
  }
}

/**
 * Initialize and mount the in-page Agent Pill element into the document.
 * When invoked by the extension / `preset-ui.js` bundle on a Magky Server page, skips injection
 * unless `options.force` is `true` (used by the Server's own `InPageAgentPillHost`).
 */
export function initAgentPill(options?: { force?: boolean }): void {
  if (typeof document === 'undefined') return
  if (!options?.force && isMagkyServerAgentPage()) {
    return
  }

  defineVwsAgentPill()
  defineVwsAgentDrawer()
  ;(globalThis as Record<string, unknown>).GME_openAgentDrawer = openInjectedAgentDrawer
  ;(globalThis as Record<string, unknown>).GME_previewUpgradeBanner = previewInjectedDrawerUpgradeBanner
  ;(globalThis as Record<string, unknown>).GME_debugDrawerUi = debugInjectedDrawerUi

  if (!document.querySelector('vws-agent-pill')) {
    const pill = document.createElement('vws-agent-pill')
    const container = document.body || document.documentElement
    if (container) {
      container.appendChild(pill)
    }
  }
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => initAgentPill(), { once: true })
  } else {
    initAgentPill()
  }
}
