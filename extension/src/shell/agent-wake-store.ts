/**
 * Extension background store for generic `GME_requestAgent` wake requests,
 * per-key cooldown tracking, and lightweight probe diagnostic notes.
 *
 * Powers the "why didn't it trigger / adapt this page" self-healing loop:
 * probe scripts record tiny skip reasons (e.g. `no_video_element`, `canvas_detected`,
 * `cross_origin_iframe`), and Kiki inspects them alongside live `tab.audible` state.
 */

import {
  type AgentWakeProbeNote,
  type AgentWakeRequest,
  type AgentWakeResult,
  appendProbeNoteBounded,
  evaluateWakeCooldown,
  normalizeWakeCooldownMs,
  normalizeWakeKey,
  type PendingAgentWakeRecord,
  resolveWakeContextPayload,
  resolveWakeModelDecision,
  resolveWakeSkillRef,
  sanitizeWakePayload,
} from '@shared/agent/agent-wake'
import { hasProfileCredentials, isCompactAgentProvider } from '@shared/agent/task-complexity'
import { maskSensitiveTokens } from '@shared/security/secret-rules'
import { resolveSkillInvocationPolicy } from '@shared/skills/matcher'

import { loadMergedSkills } from '../shared/extension-storage/skills-cache'
import { hasStoredExtensionModelProfiles, loadExtensionModelProfilesStore } from '../shared/model-profiles-vault'
import { appendDebugLog, initDebugLogStore } from './debug-log-store'

export const WAKE_COOLDOWNS_KEY = 'vws_agent_wake_cooldowns'
export const PROBE_NOTES_KEY = 'vws_agent_probe_notes'
export const PENDING_WAKE_KEY = 'vws_pending_agent_wake'

let cooldownsCache: Record<string, number> | null = null
let probeNotesCache: AgentWakeProbeNote[] | null = null

function extractHost(url: string | undefined): string {
  if (!url) return 'unknown'
  try {
    return new URL(url).hostname.toLowerCase() || 'unknown'
  } catch {
    return 'unknown'
  }
}

async function loadCooldowns(): Promise<Record<string, number>> {
  if (cooldownsCache) return cooldownsCache
  if (typeof chrome === 'undefined' || !chrome.storage?.local) {
    cooldownsCache = {}
    return cooldownsCache
  }
  const data = await chrome.storage.local.get(WAKE_COOLDOWNS_KEY).catch(() => ({}))
  const raw = (data as Record<string, unknown>)[WAKE_COOLDOWNS_KEY]
  cooldownsCache = raw && typeof raw === 'object' && !Array.isArray(raw) ? { ...(raw as Record<string, number>) } : {}
  return cooldownsCache
}

async function saveCooldowns(next: Record<string, number>): Promise<void> {
  cooldownsCache = next
  if (typeof chrome === 'undefined' || !chrome.storage?.local) return
  await chrome.storage.local.set({ [WAKE_COOLDOWNS_KEY]: next }).catch(() => undefined)
}

async function loadProbeNotes(): Promise<AgentWakeProbeNote[]> {
  if (probeNotesCache) return probeNotesCache
  if (typeof chrome === 'undefined' || !chrome.storage?.local) {
    probeNotesCache = []
    return probeNotesCache
  }
  const data = await chrome.storage.local.get(PROBE_NOTES_KEY).catch(() => ({}))
  const raw = (data as Record<string, unknown>)[PROBE_NOTES_KEY]
  probeNotesCache = Array.isArray(raw) ? (raw as AgentWakeProbeNote[]).slice() : []
  return probeNotesCache
}

async function saveProbeNotes(next: AgentWakeProbeNote[]): Promise<void> {
  probeNotesCache = next
  if (typeof chrome === 'undefined' || !chrome.storage?.local) return
  await chrome.storage.local.set({ [PROBE_NOTES_KEY]: next }).catch(() => undefined)
}

async function logWakeDiagnostic(level: 'info' | 'warn', message: string, url?: string, tabId?: number): Promise<void> {
  await initDebugLogStore().catch(() => undefined)
  appendDebugLog({
    source: 'background',
    level,
    scope: 'AgentWake',
    message: maskSensitiveTokens(message),
    ...(url || tabId != null ? { meta: { ...(url ? { url: maskSensitiveTokens(url) } : {}), ...(tabId != null ? { tabId } : {}) } } : {}),
  })
}

/**
 * Record a lightweight deduplicated diagnostic note from an Agent-generated probe script.
 */
export async function recordAgentProbeNote(input: {
  reason: string
  script?: string
  detail?: Record<string, unknown>
  url?: string
  tabId?: number
}): Promise<AgentWakeProbeNote | null> {
  const reason = maskSensitiveTokens(String(input.reason ?? '').trim()).slice(0, 120)
  if (!reason) return null

  const host = extractHost(input.url)
  const note: AgentWakeProbeNote = {
    id: `probe_${Date.now().toString(36)}_${Math.random().toString(16).slice(2, 6)}`,
    host,
    ...(input.url ? { url: maskSensitiveTokens(input.url).slice(0, 300) } : {}),
    ...(input.script ? { script: maskSensitiveTokens(input.script).slice(0, 80) } : {}),
    reason,
    ...(input.detail ? { detail: sanitizeWakePayload(input.detail) } : {}),
    ts: Date.now(),
  }

  const prev = await loadProbeNotes()
  const next = appendProbeNoteBounded(prev, note)
  await saveProbeNotes(next)
  await logWakeDiagnostic('info', `probe:${reason} host=${host}${note.script ? ` script=${note.script}` : ''}`, input.url, input.tabId)
  return note
}

/**
 * Evaluate and persist a generic `GME_requestAgent` wake request with cooldown,
 * Skill `autoRun` policy gate, secret redaction, and diagnostic logging.
 */
export async function handleAgentWakeRequest(request: AgentWakeRequest, sender?: { tabId?: number; url?: string }): Promise<AgentWakeResult> {
  const reason = maskSensitiveTokens(String(request?.reason ?? '').trim()).slice(0, 200)
  if (!reason) {
    return { ok: false, decision: 'invalid', message: 'Missing required reason.' }
  }

  const host = extractHost(sender?.url)
  const skillRef = resolveWakeSkillRef(request)
  const rawContext = resolveWakeContextPayload(request)
  const key = normalizeWakeKey(request, host)
  const cooldownMs = normalizeWakeCooldownMs(request.cooldownMs)
  const now = Date.now()

  // Respect Skill's autoRun policy when a target skill is specified.
  let mode: 'ask' | 'silent' = 'ask'
  let resolvedSkillId = skillRef
  if (skillRef) {
    const skills = await loadMergedSkills().catch(() => [])
    const normalizedStem = skillRef.replace(/\.skill\.md$/i, '').toLowerCase()
    const target = skills.find((s) => {
      const fn = (s.source.filename ?? '').toLowerCase()
      const fnStem = fn.replace(/\.skill\.md$/i, '')
      return s.id === skillRef || s.name === skillRef || s.name.toLowerCase() === normalizedStem || fn === skillRef.toLowerCase() || (fnStem && fnStem === normalizedStem)
    })
    if (target) {
      resolvedSkillId = target.id
      if (target.triggers?.autoRun === 'off') {
        await recordAgentProbeNote({ reason: 'auto_run_off', script: skillRef, detail: { key }, url: sender?.url, tabId: sender?.tabId })
        return { ok: false, decision: 'auto_run_off', key, message: `Skill "${target.name}" has autoRun explicitly set to off.` }
      }
      const policy = resolveSkillInvocationPolicy(target)
      mode = policy.autoRun === 'silent' ? 'silent' : 'ask'
    }
  }

  // When model precheck was skipped (e.g. no small model configured), always ask the user via banner before invoking L2.
  const precheckSkipped = request.precheckSkipped === true
  if (precheckSkipped) {
    mode = 'ask'
  }
  const confirmPrompt = typeof request.confirmPrompt === 'string' && request.confirmPrompt.trim() ? maskSensitiveTokens(request.confirmPrompt.trim()).slice(0, 180) : undefined

  const cooldowns = await loadCooldowns()
  const check = evaluateWakeCooldown(cooldowns[key], now, cooldownMs)
  if (!check.allowed) {
    await recordAgentProbeNote({
      reason: 'cooldown_active',
      script: skillRef || undefined,
      detail: { key, retryAfterMs: check.retryAfterMs },
      url: sender?.url,
      tabId: sender?.tabId,
    })
    return { ok: false, decision: 'cooldown', key, retryAfterMs: check.retryAfterMs, message: 'Wake request skipped due to cooldown.' }
  }

  let largeModelLabel: string | null = null
  try {
    if (await hasStoredExtensionModelProfiles()) {
      const store = await loadExtensionModelProfilesStore()
      const candidate = store.profiles.find((p) => !isCompactAgentProvider(p.config.provider) && hasProfileCredentials(p.config))
      if (candidate) {
        largeModelLabel = `${candidate.name} · ${candidate.config.model || candidate.config.provider}`
      }
    }
  } catch {
    largeModelLabel = null
  }
  const modelDecision = resolveWakeModelDecision({
    modelTier: request.modelTier,
    requireLarge: request.requireLarge,
    allowFallback: request.allowFallback,
    largeModelLabel,
  })
  if (!modelDecision.allowed) {
    await logWakeDiagnostic('warn', `wake:large-required-unavailable key=${key} reason=${reason}`, sender?.url, sender?.tabId)
    return {
      ok: false,
      decision: 'error',
      key,
      fallbackUsed: false,
      notice: modelDecision.notice,
      message: modelDecision.notice,
    }
  }

  const wakeId = `wake_${now.toString(36)}_${Math.random().toString(16).slice(2, 6)}`
  const intentMode = request.mode === 'always_agent' ? 'always_agent' : 'materialize'
  const pending: PendingAgentWakeRecord = {
    wakeId,
    key,
    host,
    ...(sender?.url ? { url: maskSensitiveTokens(sender.url).slice(0, 300) } : {}),
    ...(sender?.tabId != null ? { tabId: sender.tabId } : {}),
    ...(resolvedSkillId ? { skill: resolvedSkillId.slice(0, 140) } : {}),
    reason,
    intentMode,
    requestedTier: modelDecision.requestedTier,
    ...(modelDecision.actualTier ? { actualTier: modelDecision.actualTier } : {}),
    ...(modelDecision.actualModel ? { actualModel: modelDecision.actualModel } : {}),
    fallbackUsed: modelDecision.fallbackUsed,
    ...(modelDecision.notice ? { notice: modelDecision.notice } : {}),
    ...(rawContext ? { context: sanitizeWakePayload(rawContext) } : {}),
    ...(confirmPrompt ? { confirmPrompt } : {}),
    ...(precheckSkipped ? { precheckSkipped: true } : {}),
    mode,
    createdAt: now,
  }

  cooldowns[key] = now
  await saveCooldowns(cooldowns)

  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    await chrome.storage.local.set({ [PENDING_WAKE_KEY]: pending }).catch(() => undefined)
  }

  await logWakeDiagnostic(
    modelDecision.fallbackUsed ? 'warn' : 'info',
    `wake:allowed key=${key} intent=${intentMode} tier=${modelDecision.actualTier ?? 'auto'} fallback=${modelDecision.fallbackUsed} reason=${reason}`,
    sender?.url,
    sender?.tabId
  )
  return {
    ok: true,
    decision: 'allowed',
    key,
    wakeId,
    ...(modelDecision.actualTier ? { actualTier: modelDecision.actualTier } : {}),
    ...(modelDecision.actualModel ? { actualModel: modelDecision.actualModel } : {}),
    fallbackUsed: modelDecision.fallbackUsed,
    ...(modelDecision.notice ? { notice: modelDecision.notice } : {}),
    pending,
  }
}

/**
 * Return recent probe diagnostics, cooldowns, pending wake, and live `tab.audible` state
 * for Kiki's "why didn't it trigger / adapt this page" tool.
 */
export async function getProbeDiagnostics(options?: { host?: string; tabId?: number }): Promise<{
  host: string | null
  tabAudible: boolean | null
  pendingWake: PendingAgentWakeRecord | null
  cooldowns: Record<string, number>
  notes: AgentWakeProbeNote[]
}> {
  const hostFilter = options?.host?.trim().toLowerCase() || null
  const [notes, cooldowns] = await Promise.all([loadProbeNotes(), loadCooldowns()])

  let tabAudible: boolean | null = null
  if (typeof chrome !== 'undefined' && chrome.tabs?.get && options?.tabId != null) {
    try {
      const tab = await chrome.tabs.get(options.tabId)
      tabAudible = Boolean(tab.audible)
    } catch {
      tabAudible = null
    }
  }

  let pendingWake: PendingAgentWakeRecord | null = null
  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    const data = await chrome.storage.local.get(PENDING_WAKE_KEY).catch(() => ({}))
    const raw = (data as Record<string, unknown>)[PENDING_WAKE_KEY]
    pendingWake = raw && typeof raw === 'object' ? (raw as PendingAgentWakeRecord) : null
  }

  const filteredNotes = hostFilter ? notes.filter((n) => n.host === hostFilter || n.host.endsWith(`.${hostFilter}`)) : notes.slice(-30)
  return {
    host: hostFilter,
    tabAudible,
    pendingWake,
    cooldowns,
    notes: filteredNotes.slice(-30).reverse(),
  }
}

/**
 * Clear one or all Agent wake cooldown entries so a probe can re-trigger immediately.
 */
export async function resetWakeCooldown(key?: string): Promise<{ cleared: number }> {
  const cooldowns = await loadCooldowns()
  if (key?.trim()) {
    if (key.trim() in cooldowns) {
      delete cooldowns[key.trim()]
      await saveCooldowns(cooldowns)
      return { cleared: 1 }
    }
    return { cleared: 0 }
  }
  const count = Object.keys(cooldowns).length
  await saveCooldowns({})
  return { cleared: count }
}
