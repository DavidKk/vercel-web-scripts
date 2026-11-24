/**
 * In-page Agent Pill entry module.
 * Mounts <vws-agent-pill> into the target page DOM.
 */

import { defineVwsAgentPill } from './agent-pill-element'

export { defineVwsAgentPill } from './agent-pill-element'
export { executeInPageSandbox, undoSandboxModifications } from './live-code-runner'

/**
 * Open the in-page Agent Pill input bar, revealing it if dormant.
 */
export function GME_openAgentPill(): void {
  if (typeof document === 'undefined') return
  const el = document.querySelector('vws-agent-pill') as (HTMLElement & { revealAndOpenBar?: () => void }) | null
  if (el?.revealAndOpenBar) {
    el.revealAndOpenBar()
  } else {
    window.dispatchEvent(new CustomEvent('vws:agent_open'))
  }
}

/**
 * Initialize and mount the in-page Agent Pill element into the document.
 */
export function initAgentPill(): void {
  if (typeof document === 'undefined') return

  defineVwsAgentPill()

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
