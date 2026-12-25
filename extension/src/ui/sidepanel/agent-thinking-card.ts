import { hydrateIconSlot, setIconSlotKey, setIconSlotLoading } from '@ext/ui/mm-icons'
import {
  type AgentThinkingOutcome,
  createSidebarThinkingCard,
  finalizeSidebarThinkingCard,
  formatThinkingDuration,
  updateSidebarThinkingCard,
} from '@shared/agent/sidebar-view/sidebar-thinking-card'

export { type AgentThinkingOutcome, formatThinkingDuration }

/**
 * Build an ephemeral Codex-style Thinking card (not persisted in session history).
 * Delegates DOM construction to the shared sidebar view so Side Panel and <magky-agent-drawer> stay identical.
 */
export function createThinkingCardElement(): HTMLElement {
  return createSidebarThinkingCard({
    hydrateIcon: (el, _key, loading) => {
      if (loading) {
        setIconSlotLoading(el, true)
      } else {
        hydrateIconSlot(el)
      }
    },
  })
}

/**
 * Append a phase line and update the header subtitle on a Thinking card.
 */
export function updateThinkingCard(root: HTMLElement, text: string, detail?: string): void {
  updateSidebarThinkingCard(root, text, detail)
}

/**
 * Mark the Thinking card complete and collapse the body by default.
 */
export function finalizeThinkingCard(root: HTMLElement, outcome: AgentThinkingOutcome, startedAtMs: number, endedAtMs: number): void {
  finalizeSidebarThinkingCard(root, outcome, startedAtMs, endedAtMs, {
    setIcon: (el, key) => setIconSlotKey(el, key),
  })
}
