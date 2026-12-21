/**
 * Generic "Script -> Wake Agent" contract and pure guard helpers.
 * Keeps Magky free of hardcoded domain-specific sniffers (video, table, form, etc.):
 * Agent-generated probe scripts report lightweight signals via `GME_requestAgent` and
 * `GME_reportProbeStatus`, while the extension enforces cooldowns, redaction, and diagnostics.
 */

import { redactSensitiveValue } from '../security/secret-rules'

export const DEFAULT_WAKE_COOLDOWN_MS = 10 * 60_000
export const MIN_WAKE_COOLDOWN_MS = 5_000
export const MAX_WAKE_COOLDOWN_MS = 24 * 60 * 60_000
export const MAX_WAKE_CONTEXT_BYTES = 4_096
export const MAX_PROBE_NOTES = 100

export const AGENT_WAKE_MESSAGE_SOURCE = 'MAGICKMONKEY_PAGE_AGENT'
export const AGENT_WAKE_REQUEST_TYPE = 'MAGICKMONKEY_REQUEST_AGENT_WAKE'
export const AGENT_WAKE_RESULT_TYPE = 'MAGICKMONKEY_REQUEST_AGENT_WAKE_RESULT'
export const PROBE_NOTE_MESSAGE_TYPE = 'MAGICKMONKEY_REPORT_PROBE_NOTE'

export type AgentWakeIntentMode = 'materialize' | 'always_agent'
export type AgentWakeModelTier = 'auto' | 'small' | 'large'

export interface AgentWakeRequest {
  /** Optional target Skill name or ID to invoke when woken up. */
  skill?: string
  /** Optional dedupe/cooldown key (defaults to hostname or `skill:host`). */
  key?: string
  /** Short machine/human reason explaining why the script requested Agent help. */
  reason: string
  /**
   * Execution intent aligned with the Capability Design SOP:
   * - `materialize` (Pattern 3, default): wake once to generate a reusable deterministic script.
   * - `always_agent` (Pattern 4): recurring live LLM reasoning — defaults to `ask` unless explicitly opted into `silent`.
   */
  mode?: AgentWakeIntentMode
  /** Preferred model tier (`auto`, `small`, or `large`). */
  modelTier?: AgentWakeModelTier
  /** When true, prioritize a configured L2 large model; fall back if `allowFallback !== false`. */
  requireLarge?: boolean
  /** Allow graceful fallback to a compact on-device model when no large model is available (default: true). */
  allowFallback?: boolean
  /** Optional lightweight page summary (redacted & size-capped automatically). */
  context?: Record<string, unknown>
  /** Optional cooldown override in milliseconds (clamped between 5s and 24h). */
  cooldownMs?: number
}

export interface AgentWakeResult {
  ok: boolean
  decision: 'allowed' | 'cooldown' | 'auto_run_off' | 'invalid' | 'error'
  key?: string
  wakeId?: string
  retryAfterMs?: number
  actualTier?: 'large' | 'small'
  actualModel?: string
  fallbackUsed?: boolean
  notice?: string
  message?: string
}

export interface AgentWakeProbeNote {
  id: string
  host: string
  url?: string
  script?: string
  reason: string
  detail?: Record<string, unknown>
  ts: number
}

export interface PendingAgentWakeRecord {
  wakeId: string
  key: string
  host: string
  url?: string
  tabId?: number
  skill?: string
  reason: string
  intentMode?: AgentWakeIntentMode
  requestedTier?: AgentWakeModelTier
  actualTier?: 'large' | 'small'
  actualModel?: string
  fallbackUsed?: boolean
  notice?: string
  context?: Record<string, unknown>
  mode: 'ask' | 'silent'
  createdAt: number
}

/**
 * Clamp requested cooldown into a safe range (`5s`..`24h`).
 */
export function normalizeWakeCooldownMs(raw: unknown): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) {
    return DEFAULT_WAKE_COOLDOWN_MS
  }
  return Math.max(MIN_WAKE_COOLDOWN_MS, Math.min(MAX_WAKE_COOLDOWN_MS, Math.round(raw)))
}

/**
 * Build a stable normalized cooldown key for a wake request.
 */
export function normalizeWakeKey(request: { skill?: string; key?: string }, host: string): string {
  const explicit = typeof request.key === 'string' ? request.key.trim() : ''
  if (explicit) return explicit.slice(0, 120)
  const skill = typeof request.skill === 'string' ? request.skill.trim() : ''
  const cleanHost = (host || 'unknown').trim().toLowerCase()
  return skill ? `${skill}:${cleanHost}`.slice(0, 120) : `wake:${cleanHost}`.slice(0, 120)
}

/**
 * Evaluate whether a wake key is still inside its cooldown window.
 */
export function evaluateWakeCooldown(
  lastWakeAt: number | undefined,
  now: number,
  cooldownMs: number
): { allowed: true; retryAfterMs: 0 } | { allowed: false; retryAfterMs: number } {
  if (typeof lastWakeAt !== 'number' || !Number.isFinite(lastWakeAt) || lastWakeAt <= 0) {
    return { allowed: true, retryAfterMs: 0 }
  }
  const elapsed = now - lastWakeAt
  if (elapsed >= cooldownMs) {
    return { allowed: true, retryAfterMs: 0 }
  }
  return { allowed: false, retryAfterMs: Math.max(0, cooldownMs - elapsed) }
}

/**
 * Programmatically redact secrets and cap serialized byte size on script-supplied context/details.
 */
export function sanitizeWakePayload(raw: unknown): Record<string, unknown> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return undefined
  }
  const redacted = redactSensitiveValue(raw as Record<string, unknown>, {
    maxDepth: 4,
    maxArrayItems: 30,
    maxStringChars: 400,
  })
  try {
    const serialized = JSON.stringify(redacted)
    if (serialized.length <= MAX_PROBE_PAYLOAD_CHARS) {
      return redacted
    }
    return {
      truncated: true,
      originalBytes: serialized.length,
      preview: serialized.slice(0, 800),
    }
  } catch {
    return { truncated: true, error: 'unserializable context' }
  }
}

const MAX_PROBE_PAYLOAD_CHARS = MAX_WAKE_CONTEXT_BYTES

/**
 * Append a probe diagnostic note while deduplicating rapid identical `(host, reason, script)` entries.
 */
export function appendProbeNoteBounded(existing: readonly AgentWakeProbeNote[], incoming: AgentWakeProbeNote, dedupeWindowMs = 60_000): AgentWakeProbeNote[] {
  const filtered = existing.filter((item) => {
    const same = item.host === incoming.host && item.reason === incoming.reason && (item.script ?? '') === (incoming.script ?? '')
    return !(same && Math.abs(incoming.ts - item.ts) < dedupeWindowMs)
  })
  const next = [...filtered, incoming]
  return next.length > MAX_PROBE_NOTES ? next.slice(-MAX_PROBE_NOTES) : next
}

export interface WakeModelDecision {
  allowed: boolean
  requestedTier: AgentWakeModelTier
  actualTier?: 'large' | 'small'
  actualModel?: string
  fallbackUsed: boolean
  notice?: string
}

/**
 * Resolve which model tier (`large` vs `small`) fulfills a script wake request,
 * honoring `requireLarge` with optional graceful fallback and an explicit user-facing notice.
 */
export function resolveWakeModelDecision(input: {
  modelTier?: AgentWakeModelTier
  requireLarge?: boolean
  allowFallback?: boolean
  largeModelLabel?: string | null
  smallModelLabel?: string | null
}): WakeModelDecision {
  const wantsLarge = input.requireLarge === true || input.modelTier === 'large'
  const requestedTier: AgentWakeModelTier = wantsLarge ? 'large' : input.modelTier === 'small' ? 'small' : 'auto'
  const hasLarge = Boolean(input.largeModelLabel?.trim())
  const allowFallback = input.allowFallback !== false
  const smallLabel = input.smallModelLabel?.trim() || 'Gemini Nano'

  if (requestedTier === 'small') {
    return { allowed: true, requestedTier, actualTier: 'small', actualModel: smallLabel, fallbackUsed: false }
  }

  if (hasLarge) {
    return { allowed: true, requestedTier, actualTier: 'large', actualModel: input.largeModelLabel!.trim(), fallbackUsed: false }
  }

  if (wantsLarge) {
    if (!allowFallback) {
      return {
        allowed: false,
        requestedTier,
        fallbackUsed: false,
        notice: 'Script requires a large model, but no configured L2 model is available.',
      }
    }
    return {
      allowed: true,
      requestedTier,
      actualTier: 'small',
      actualModel: smallLabel,
      fallbackUsed: true,
      notice: `Script requested a large model, but none is available; fell back to on-device small model (${smallLabel}).`,
    }
  }

  return { allowed: true, requestedTier, actualTier: 'small', actualModel: smallLabel, fallbackUsed: false }
}
