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
 * Append a phase line, update the header subtitle, and optionally update the startup progress bar on a Thinking card.
 * @param root Thinking card root element
 * @param text Header phase label
 * @param detail Optional detail line for the thinking log
 * @param progressPercent Optional progress percentage (`0..100`) or `null` to hide
 */
export function updateThinkingCard(root: HTMLElement, text: string, detail?: string, progressPercent?: number | null): void {
  updateSidebarThinkingCard(root, text, detail, progressPercent)
}

/**
 * Mark the Thinking card complete and collapse the body by default.
 */
export function finalizeThinkingCard(root: HTMLElement, outcome: AgentThinkingOutcome, startedAtMs: number, endedAtMs: number): void {
  finalizeSidebarThinkingCard(root, outcome, startedAtMs, endedAtMs, {
    setIcon: (el, key) => setIconSlotKey(el, key),
  })
}
