/**
 * Lightweight telemetry ID generators and clipboard helper for the Kiki workspace Agent.
 */

export type AgentIdPrefix = 'sess' | 'run' | 'tr'

/**
 * Generates a compact readable telemetry ID (`sess_...`, `run_...`, or `tr_...`).
 */
export function createAgentId(prefix: AgentIdPrefix): string {
  const randomPart =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
  return `${prefix}_${randomPart}`
}

/**
 * Copies text to the clipboard with a legacy textarea fallback for restricted contexts.
 */
export async function copyAgentText(text: string): Promise<boolean> {
  if (!text) return false
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // Fall through to legacy execCommand fallback
  }
  try {
    if (typeof document === 'undefined') return false
    const el = document.createElement('textarea')
    el.value = text
    el.setAttribute('readonly', '')
    el.style.position = 'fixed'
    el.style.opacity = '0'
    document.body.appendChild(el)
    el.select()
    const ok = document.execCommand('copy')
    document.body.removeChild(el)
    return ok
  } catch {
    return false
  }
}

/**
 * Derives a compact display title from a session's messages.
 */
export function deriveSessionTitle(messages: Array<{ role: string; content: string }>, fallback: string): string {
  const firstUser = messages.find((m) => m.role === 'user' && m.content.trim().length > 0)
  if (!firstUser) return fallback
  const normalized = firstUser.content.replace(/\s+/g, ' ').trim()
  return normalized.length > 36 ? `${normalized.slice(0, 36)}…` : normalized
}
