/**
 * Generic "Script -> Wake Agent" contract and pure guard helpers.
 * Keeps Magky free of hardcoded domain-specific sniffers (video, table, form, etc.):
 * Agent-generated probe scripts report lightweight signals via `GME_requestAgent` and
 * `GME_reportProbeStatus`, while the extension enforces cooldowns, redaction, and diagnostics.
 */

import { buildCapabilitySkillFilename, buildMaterializedAdapterFilename, normalizeCapabilitySiteDomain, normalizeCapabilitySlug } from '../capabilities/capability-metadata'
import { redactSensitiveValue } from '../security/secret-rules'

declare const __EXTENSION_IS_STORE_BUILD__: boolean | undefined
const IS_STORE_BUILD = typeof __EXTENSION_IS_STORE_BUILD__ === 'boolean' && __EXTENSION_IS_STORE_BUILD__ === true

export const DEFAULT_WAKE_COOLDOWN_MS = 10 * 60_000
export const MIN_WAKE_COOLDOWN_MS = 5_000
export const MAX_WAKE_COOLDOWN_MS = 24 * 60 * 60_000
export const MAX_WAKE_CONTEXT_BYTES = 4_096
export const MAX_PROBE_NOTES = 100

export const AGENT_WAKE_MESSAGE_SOURCE = 'MAGICKMONKEY_PAGE_AGENT'
export const AGENT_WAKE_REQUEST_TYPE = 'MAGICKMONKEY_REQUEST_AGENT_WAKE'
export const AGENT_WAKE_RESULT_TYPE = 'MAGICKMONKEY_REQUEST_AGENT_WAKE_RESULT'
export const PROBE_NOTE_MESSAGE_TYPE = 'MAGICKMONKEY_REPORT_PROBE_NOTE'
/** Shared `chrome.storage.local` key storing the latest pending wake record for Pill & Side Panel synchronization. */
export const PENDING_WAKE_STORAGE_KEY = 'vws_pending_agent_wake'

export type AgentWakeIntentMode = 'materialize' | 'always_agent'
export type AgentWakeModelTier = 'auto' | 'small' | 'large'

export interface AgentWakeRequest {
  /** Optional target Skill name or ID to invoke when woken up. */
  skill?: string
  /** Common LLM alias for `skill` (`skillId`). */
  skillId?: string
  /** Common LLM alias for `skill` (`skillName`). */
  skillName?: string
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
  /** Common LLM alias for `context` (`data`). */
  data?: Record<string, unknown>
  /** Common LLM alias for `context` (`payload`). */
  payload?: Record<string, unknown>
  /** Optional cooldown override in milliseconds (clamped between 5s and 24h). */
  cooldownMs?: number
  /** Optional user-facing confirmation prompt shown in `<magky-agent-pill>` wake banner. */
  confirmPrompt?: string
  /** True when model precheck was skipped (e.g. no small model configured); forces `ask` confirmation banner. */
  precheckSkipped?: boolean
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
  pending?: PendingAgentWakeRecord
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
  /** Optional sanitized user-facing banner prompt supplied by the probe script. */
  confirmPrompt?: string
  /** True when model precheck was skipped so user confirmation is required before running L2. */
  precheckSkipped?: boolean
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
 * Resolve normalized target skill identifier from `skill` or common LLM aliases (`skillId`, `skillName`).
 * @param request Incoming wake request payload
 * @returns Trimmed skill identifier or empty string
 */
export function resolveWakeSkillRef(request: { skill?: string; skillId?: string; skillName?: string } | null | undefined): string {
  if (!request) return ''
  const raw =
    typeof request.skill === 'string' && request.skill.trim()
      ? request.skill
      : typeof request.skillId === 'string' && request.skillId.trim()
        ? request.skillId
        : typeof request.skillName === 'string' && request.skillName.trim()
          ? request.skillName
          : ''
  return raw.trim()
}

/**
 * Resolve wake context object from `context` or common LLM aliases (`data`, `payload`).
 * @param request Incoming wake request payload
 * @returns Raw context record if present
 */
export function resolveWakeContextPayload(
  request: { context?: Record<string, unknown>; data?: Record<string, unknown>; payload?: Record<string, unknown> } | null | undefined
): Record<string, unknown> | undefined {
  if (!request) return undefined
  return request.context ?? request.data ?? request.payload
}

/**
 * Build a stable normalized cooldown key for a wake request.
 */
export function normalizeWakeKey(request: { skill?: string; skillId?: string; skillName?: string; key?: string }, host: string): string {
  const explicit = typeof request.key === 'string' ? request.key.trim() : ''
  if (explicit) return explicit.slice(0, 120)
  const skill = resolveWakeSkillRef(request)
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

/**
 * Build a concise, clean 1-line user-facing chat bubble title for a wake execution
 * so internal multi-line SOP instructions never pollute the chat UI or session history.
 * @param wake Pending wake record emitted by `GME_requestAgent`
 * @param isZh Whether the active UI locale is Chinese
 * @param fallbackUrl Optional fallback active tab URL when `wake.url` is empty
 * @returns Concise 1-line user-visible wake request title
 */
export function buildAgentWakeDisplayTitle(wake: PendingAgentWakeRecord, isZh: boolean, fallbackUrl = ''): string {
  const url = wake.url || fallbackUrl
  let host = wake.host || 'unknown'
  if ((!host || host === 'unknown') && url) {
    try {
      host = new URL(url).hostname || 'unknown'
    } catch {
      host = 'unknown'
    }
  }
  const cleanSkill = (wake.skill ?? '')
    .replace(/^builtin:/i, '')
    .replace(/^remote:[^:]+:/i, '')
    .replace(/^local:/i, '')
    .replace(/\.skill\.md$/i, '')
    .trim()

  if (wake.intentMode === 'always_agent') {
    if (cleanSkill) {
      return isZh ? `⚡ 在 ${host} 执行技能「${cleanSkill}」` : `⚡ Run skill "${cleanSkill}" on ${host}`
    }
    return isZh ? `⚡ 在 ${host} 处理页面辅助请求` : `⚡ Assist on ${host}`
  }

  if (cleanSkill) {
    return isZh ? `⚡ 为 ${host} 生成「${cleanSkill}」专属脚本` : `⚡ Materialize "${cleanSkill}" script for ${host}`
  }
  return isZh ? `⚡ 为 ${host} 生成站点专属适配脚本` : `⚡ Materialize site adapter script for ${host}`
}

/**
 * Build the structured L2 materialization/execution prompt from a `PendingAgentWakeRecord`
 * (shared across `<magky-agent-pill>`, `<magky-agent-drawer>`, and Chrome Side Panel).
 * @param wake Pending wake record emitted by `GME_requestAgent`
 * @param fallbackUrl Optional fallback active tab URL
 * @returns Prompt string instructing Kiki to materialize or execute the requested capability
 */
export function buildAgentWakeExecutionPrompt(wake: PendingAgentWakeRecord, fallbackUrl = ''): string {
  const url = wake.url || fallbackUrl
  let host = wake.host || 'unknown'
  if ((!host || host === 'unknown') && url) {
    try {
      host = new URL(url).hostname || 'unknown'
    } catch {
      host = 'unknown'
    }
  }
  const baseDomain = normalizeCapabilitySiteDomain(host) || host.replace(/^www\./i, '')
  const contextJson = wake.context ? JSON.stringify(wake.context) : '{}'
  const skillSlug = wake.skill ? normalizeCapabilitySlug(wake.skill) : ''
  const canonicalAdapterFile = skillSlug ? buildMaterializedAdapterFilename(skillSlug, baseDomain) : `${baseDomain}-adapter.ts`
  const canonicalSkillFile = skillSlug ? buildCapabilitySkillFilename(skillSlug) : ''

  if (wake.intentMode === 'always_agent') {
    return `Probe wake request on ${host} (${url}). Reason: ${wake.reason}. Probe context: ${contextJson}. Follow the matched Skill instructions concisely.`
  }

  return [
    '[Probe Wake — Pattern 3 Materialize Standalone Site Adapter]',
    `Host: ${host}`,
    `URL: ${url}`,
    ...(wake.skill ? [`Skill: ${wake.skill}`] : []),
    `Target Filename: ${canonicalAdapterFile}`,
    `Reason: ${wake.reason}`,
    `Probe context: ${contextJson}`,
    'Mandatory Materialization Steps:',
    `1. Call ext_scripts_list and ext_rules_list FIRST. Check whether a site-specific adapter script for ${host} already exists, and call ext_scripts_get on the global probe script to check the exact document.documentElement.dataset.<marker> fast-skip property name it checks!`,
    `2. Inspect the live page DOM via ${IS_STORE_BUILD ? 'vws__page__dom_find' : 'page_execute_script or vws__page__dom_find'} to find the PRIMARY page/player target control — EXCLUDE secondary controls inside comment threads (#comments, comment-renderer) or sidebars! Verify the exact selector matches a visible primary button right now and inspect its active/pressed attribute (e.g. aria-pressed === "false" vs "true" or active class token).`,
    `3. Materialize a COMPLETE, STANDALONE, ZERO-LLM-COST userscript ONLY for ${host} via ext_scripts_upsert using file="${canonicalAdapterFile}":`,
    ...(canonicalSkillFile ? [`   - Include Userscript provenance headers: // @skill ${canonicalSkillFile}, // @magky-role materialized, and // @magky-site ${baseDomain}.`] : []),
    '   - CRITICAL: Do NOT call GME_requestAgent inside the materialized site adapter script! The site adapter replaces LLM calls on this host.',
    `   - Immediately set the global probe’s exact document.documentElement.dataset.<marker> = "1" on startup (and call GME_reportProbeStatus("already_adapted", { host: "${host}" }) if available) so the global probe never re-wakes on ${host}.`,
    '   - Implement the full deterministic runtime logic required by the Skill/reason (for watch-time thresholds: accumulate active playback seconds via a 1s interval ONLY while !video.paused && !video.ended && video.readyState >= 2 — NEVER use video.currentTime — reset the counter on SPA URL/video-ID changes, and when accumulated seconds reach the threshold, re-query the primary action button, verify it exists in DOM and is NOT already pressed/active, then click it once per video!).',
    '   - Register a lightweight read-only GME_registerWebMcpTool status helper if GME_registerWebMcpTool is available so users/agents can inspect live progress and button detection state.',
    `4. Bind the URL rule (*://*.${baseDomain}/*) to "${canonicalAdapterFile}" via ext_rules_upsert.`,
  ].join('\n')
}
