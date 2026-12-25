/**
 * Background executor for `GME_askModel` / `GME_askSmallModel`.
 * Implements Small-to-Large model routing (`isSmallModel` tag priority + ready on-device fallback +
 * user-configurable `ScriptModelInvocationPolicy`), zero-tool/zero-Skill stateless single-shot JSON inference,
 * viewport screenshot permission gating, secret redaction, path-pattern LRU caching, and per-tab rate limiting.
 */

import { hasStoredExtensionModelProfiles, loadExtensionModelProfilesStore } from '@ext/shared/model-profiles-vault'
import { isLocalModelMarkedReady } from '@shared/agent/local-models'
import { getActiveModelProfile } from '@shared/agent/model-profiles'
import { buildAuthHeaders, resolveChatCompletionsEndpoint } from '@shared/agent/openapi-client'
import { getModelPreset, isBrowserResidentProvider } from '@shared/agent/presets'
import {
  AGENT_SCRIPT_MODEL_POLICY_STORAGE_KEY,
  buildScriptModelCacheKey,
  DEFAULT_SCRIPT_MODEL_CACHE_TTL_MS,
  extractAndValidateModelJson,
  type GME_AskModelRequest,
  type GME_AskModelResult,
  isVisionCapableModel,
  normalizeScriptModelPolicy,
  sanitizeScriptModelRequestPayload,
  type ScriptModelInvocationPolicy,
  validateAskModelSchemaSpec,
} from '@shared/agent/small-model-judge'
import { isSmallModelConfig } from '@shared/agent/system-prompt'
import { hasProfileCredentials } from '@shared/agent/task-complexity'
import type { AgentModelProfile, EphemeralAgentConfig, ModelChannelStore } from '@shared/agent/types'
import type { ScriptPermissionRequest } from '@shared/script-permission'
import { maskSensitiveTokens } from '@shared/security/secret-rules'

import { captureVisibleTabThrottled } from './capture-visible-tab-throttle'
import { appendDebugLog, initDebugLogStore } from './debug-log-store'
import { ensureScriptPermissionForTab } from './permission-manager'
import { ensureOllamaOriginBypassRules } from './webmcp/agent-llm-ollama-origin-bypass'

const SCRIPT_JUDGE_SYSTEM_PROMPT = [
  'You are a stateless JSON judgment helper for a browser userscript.',
  'Evaluate ONLY the provided input (and optional image) against the task prompt.',
  'Respond with a single valid JSON object matching the required schema. Do NOT output markdown code fences or extra commentary.',
].join(' ')

const REQUEST_TIMEOUT_MS = 18_000
const ON_DEVICE_TIMEOUT_MS = 30_000
const MAX_INLINE_IMAGE_CHARS = 720_000
const MAX_CACHE_ENTRIES = 200
const RATE_WINDOW_SHORT_MS = 10_000
const RATE_LIMIT_SHORT = 3
const RATE_WINDOW_MINUTE_MS = 60_000
const RATE_LIMIT_MINUTE = 10
const ON_DEVICE_PROBE_TTL_MS = 60_000

interface CacheEntry {
  data: Record<string, unknown>
  usedTier: 'small' | 'large'
  model: string
  expiresAt: number
}

const judgmentCache = new Map<string, CacheEntry>()
const tabCallTimestamps = new Map<number, number[]>()
let cachedOnDeviceAiStatus: { available: boolean; checkedAt: number } | null = null

/**
 * Outcome of resolving which model profile (if any) should handle a userscript `GME_askModel` call.
 */
export type ScriptModelRouteDecision =
  | {
      kind: 'selected'
      profile: AgentModelProfile
      usedTier: 'small' | 'large'
    }
  | {
      kind: 'on_device_nano'
      usedTier: 'small'
      model: string
    }
  | {
      kind: 'skip_for_confirm'
      errorCode: 'CONFIRM_REQUIRED'
      reason: string
    }
  | {
      kind: 'error'
      errorCode: 'NO_SMALL_MODEL' | 'NO_VISION_MODEL' | 'NO_MODEL_CONFIGURED'
      reason: string
    }

function isRemoteProfileUsable(profile: AgentModelProfile): boolean {
  if (isBrowserResidentProvider(profile.config.provider)) return false
  if (!profile.config.model?.trim()) return false
  return hasProfileCredentials(profile.config)
}

function isLoopbackUrl(url: string | undefined): boolean {
  return Boolean(url && /^https?:\/\/(localhost|127\.0\.0\.1|\[\:\:1\])(?::\d+)?(?:\/|$)/i.test(url.trim()))
}

/**
 * Select the execution model for a userscript judgment following Small-to-Large priority
 * and the user's `ScriptModelInvocationPolicy`. Exported for deterministic unit testing.
 * @param params Model channel store, policy, request options, and live on-device readiness flags
 * @returns Routing decision (`selected`, `on_device_nano`, `skip_for_confirm`, or `error`)
 */
export function selectScriptJudgmentModel(params: {
  store: ModelChannelStore | null
  policy: ScriptModelInvocationPolicy
  hasImage: boolean
  tierPriority?: 'small-first' | 'small-only'
  onDeviceAiAvailable: boolean
  readyLocalModelIds?: ReadonlySet<string>
}): ScriptModelRouteDecision {
  const { store, policy, hasImage, onDeviceAiAvailable } = params
  const tierPriority = params.tierPriority ?? 'small-first'
  const readyLocalIds = params.readyLocalModelIds ?? new Set<string>()

  if (policy === 'confirm_or_manual') {
    return {
      kind: 'skip_for_confirm',
      errorCode: 'CONFIRM_REQUIRED',
      reason: 'Background script model calls require user confirmation per policy.',
    }
  }

  const profiles = store?.profiles ?? []
  const active = store ? getActiveModelProfile(store) : null

  const usableRemote = profiles.filter(isRemoteProfileUsable)
  const orderedRemote = active && isRemoteProfileUsable(active) ? [active, ...usableRemote.filter((p) => p.id !== active.id)] : usableRemote

  // 1. Explicit `isSmallModel === true` remote/local-server profiles
  const explicitSmallRemote = orderedRemote.filter((p) => p.config.isSmallModel === true && (!hasImage || isVisionCapableModel(p.config)))
  if (explicitSmallRemote.length > 0) {
    return { kind: 'selected', profile: explicitSmallRemote[0]!, usedTier: 'small' }
  }

  // 2. Heuristic small remote profiles (Flash/Lite/Mini/Nano where `isSmallModel` was not explicitly set to false)
  const heuristicSmallRemote = orderedRemote.filter((p) => p.config.isSmallModel !== false && isSmallModelConfig(p.config) && (!hasImage || isVisionCapableModel(p.config)))
  if (heuristicSmallRemote.length > 0) {
    return { kind: 'selected', profile: heuristicSmallRemote[0]!, usedTier: 'small' }
  }

  // 3. Ready on-device small models (text-only): only auto-selected when currently active or explicitly marked `isSmallModel === true`
  // so users who only selected a single fixed cloud model are not silently stalled by GPU cold-start loads.
  if (!hasImage) {
    if (active?.config.provider === 'browser-local' && readyLocalIds.has(active.config.model)) {
      return { kind: 'selected', profile: active, usedTier: 'small' }
    }
    if (onDeviceAiAvailable) {
      if (active?.config.provider === 'browser-ai') {
        return { kind: 'selected', profile: active, usedTier: 'small' }
      }
      const explicitNanoProfile = profiles.find((p) => p.config.provider === 'browser-ai' && p.config.isSmallModel === true)
      if (explicitNanoProfile) {
        return { kind: 'selected', profile: explicitNanoProfile, usedTier: 'small' }
      }
    }
    const explicitLocalProfile = profiles.find((p) => p.config.provider === 'browser-local' && p.config.isSmallModel === true && readyLocalIds.has(p.config.model))
    if (explicitLocalProfile) {
      return { kind: 'selected', profile: explicitLocalProfile, usedTier: 'small' }
    }
  }

  // 4. No ready small model available — apply tierPriority and user policy
  if (tierPriority === 'small-only') {
    return {
      kind: 'error',
      errorCode: hasImage ? 'NO_VISION_MODEL' : 'NO_SMALL_MODEL',
      reason: hasImage ? 'No vision-capable small model channel is configured.' : 'No small model channel is configured or ready.',
    }
  }

  if (policy === 'small_auto_large_confirm') {
    return {
      kind: 'skip_for_confirm',
      errorCode: 'CONFIRM_REQUIRED',
      reason: 'No small model is ready; skipping background precheck so the user can confirm directly.',
    }
  }

  // `policy === 'auto_small_to_large'` — fall back to active / first usable large model
  const largeCandidates = orderedRemote.filter((p) => !hasImage || isVisionCapableModel(p.config))
  if (largeCandidates.length > 0) {
    return { kind: 'selected', profile: largeCandidates[0]!, usedTier: 'large' }
  }

  if (hasImage && orderedRemote.length > 0) {
    return {
      kind: 'error',
      errorCode: 'NO_VISION_MODEL',
      reason: 'Configured model channel does not advertise multimodal vision support.',
    }
  }

  return {
    kind: 'error',
    errorCode: 'NO_MODEL_CONFIGURED',
    reason: 'No usable model channel is configured.',
  }
}

async function readStoredScriptModelPolicy(): Promise<ScriptModelInvocationPolicy> {
  if (typeof chrome === 'undefined' || !chrome.storage?.local) {
    return normalizeScriptModelPolicy(undefined)
  }
  const data = await chrome.storage.local.get(AGENT_SCRIPT_MODEL_POLICY_STORAGE_KEY).catch(() => ({}))
  return normalizeScriptModelPolicy((data as Record<string, unknown>)[AGENT_SCRIPT_MODEL_POLICY_STORAGE_KEY])
}

async function probeOnDeviceAiAvailability(tabId?: number): Promise<boolean> {
  const now = Date.now()
  if (cachedOnDeviceAiStatus && now - cachedOnDeviceAiStatus.checkedAt < ON_DEVICE_PROBE_TTL_MS) {
    return cachedOnDeviceAiStatus.available
  }
  let available = false
  try {
    const g = globalThis as Record<string, unknown>
    const lm = (g.LanguageModel ?? (g.ai as Record<string, unknown> | undefined)?.languageModel) as { availability?: () => Promise<string> } | undefined
    if (typeof lm?.availability === 'function') {
      const status = await lm.availability()
      available = status === 'available' || status === 'readily'
    } else if (tabId != null && typeof chrome !== 'undefined' && chrome.tabs?.sendMessage) {
      const res = (await Promise.race([
        chrome.tabs.sendMessage(tabId, { type: 'MAGICKMONKEY_ON_DEVICE_SMALL_MODEL_PROBE' }),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 600)),
      ]).catch(() => null)) as { available?: boolean } | null
      available = res?.available === true
    }
  } catch {
    available = false
  }
  cachedOnDeviceAiStatus = { available, checkedAt: now }
  return available
}

function checkAndRecordTabRateLimit(tabId: number | undefined): boolean {
  if (tabId == null) return true
  const now = Date.now()
  const prev = (tabCallTimestamps.get(tabId) ?? []).filter((ts) => now - ts < RATE_WINDOW_MINUTE_MS)
  const shortCount = prev.filter((ts) => now - ts < RATE_WINDOW_SHORT_MS).length
  if (shortCount >= RATE_LIMIT_SHORT || prev.length >= RATE_LIMIT_MINUTE) {
    tabCallTimestamps.set(tabId, prev)
    return false
  }
  prev.push(now)
  tabCallTimestamps.set(tabId, prev)
  return true
}

function readCachedJudgment(key: string): CacheEntry | null {
  const hit = judgmentCache.get(key)
  if (!hit) return null
  if (Date.now() >= hit.expiresAt) {
    judgmentCache.delete(key)
    return null
  }
  // Refresh LRU order
  judgmentCache.delete(key)
  judgmentCache.set(key, hit)
  return hit
}

function writeCachedJudgment(key: string, entry: CacheEntry): void {
  if (judgmentCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = judgmentCache.keys().next().value
    if (oldest) judgmentCache.delete(oldest)
  }
  judgmentCache.set(key, entry)
}

function buildUserPromptBody(cleanPrompt: string, serializedInput: string, schema: GME_AskModelRequest['schema']): string {
  const lines = [
    `Task:\n${cleanPrompt}`,
    ...(serializedInput ? [`Input JSON:\n${serializedInput}`] : []),
    `Required JSON Schema:\n${JSON.stringify(schema)}`,
    'Return ONLY a single raw JSON object matching the schema.',
  ]
  return lines.join('\n\n')
}

function parseDataUrlParts(dataUrl: string): { mimeType: string; base64: string } | null {
  const match = /^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=]+)$/i.exec(dataUrl.trim())
  if (!match?.[1] || !match[2]) return null
  return {
    mimeType: match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase(),
    base64: match[2],
  }
}

async function invokeRemoteStatelessModel(params: { config: EphemeralAgentConfig; userText: string; imageDataUrl?: string; maxTokens: number }): Promise<string> {
  const { config, userText, imageDataUrl, maxTokens } = params
  const preset = getModelPreset(config.provider)
  const effectiveBaseUrl = (config.baseUrl?.trim() || preset.baseUrl).replace(/\/+$/, '')

  if (config.provider === 'ollama' || isLoopbackUrl(effectiveBaseUrl)) {
    await ensureOllamaOriginBypassRules(effectiveBaseUrl).catch(() => undefined)
  }

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)

  try {
    // Native Anthropic Messages API path when targeting api.anthropic.com directly
    if (config.provider === 'claude' && effectiveBaseUrl.toLowerCase().includes('anthropic.com')) {
      const endpoint = effectiveBaseUrl.endsWith('/messages') ? effectiveBaseUrl : `${effectiveBaseUrl}/messages`
      const headers = buildAuthHeaders(config)
      const imgParts = imageDataUrl ? parseDataUrlParts(imageDataUrl) : null
      const userContent = imgParts
        ? [
            {
              type: 'image',
              source: { type: 'base64', media_type: imgParts.mimeType, data: imgParts.base64 },
            },
            { type: 'text', text: userText },
          ]
        : userText

      const res = await fetch(endpoint, {
        method: 'POST',
        headers,
        signal: controller.signal,
        body: JSON.stringify({
          model: config.model,
          system: SCRIPT_JUDGE_SYSTEM_PROMPT,
          max_tokens: maxTokens,
          temperature: 0,
          messages: [{ role: 'user', content: userContent }],
        }),
      })
      if (!res.ok) {
        const text = await res.text().catch(() => res.statusText)
        throw new Error(`HTTP ${res.status}: ${maskSensitiveTokens(text).slice(0, 220)}`)
      }
      const body = (await res.json()) as { content?: Array<{ type?: string; text?: string }> }
      return (body.content ?? [])
        .filter((part) => part.type === 'text' && typeof part.text === 'string')
        .map((part) => part.text)
        .join('\n')
    }

    // Standard OpenAI-compatible Chat Completions endpoint (GPT, DeepSeek, Gemini OpenAPI, Magpie, CPA, Ollama, Gateways)
    const endpoint = resolveChatCompletionsEndpoint({ ...config, baseUrl: effectiveBaseUrl })
    const headers = buildAuthHeaders(config)
    const userContent = imageDataUrl
      ? [
          { type: 'text', text: userText },
          { type: 'image_url', image_url: { url: imageDataUrl } },
        ]
      : userText

    const res = await fetch(endpoint, {
      method: 'POST',
      headers,
      signal: controller.signal,
      body: JSON.stringify({
        model: config.model,
        stream: false,
        temperature: 0,
        max_tokens: maxTokens,
        messages: [
          { role: 'system', content: SCRIPT_JUDGE_SYSTEM_PROMPT },
          { role: 'user', content: userContent },
        ],
      }),
    })

    if (!res.ok) {
      const text = await res.text().catch(() => res.statusText)
      throw new Error(`HTTP ${res.status}: ${maskSensitiveTokens(text).slice(0, 220)}`)
    }

    const body = (await res.json()) as {
      choices?: Array<{ message?: { content?: string | Array<{ type?: string; text?: string }> } }>
    }
    const rawContent = body.choices?.[0]?.message?.content
    if (typeof rawContent === 'string') return rawContent
    if (Array.isArray(rawContent)) {
      return rawContent.map((item) => (typeof item?.text === 'string' ? item.text : '')).join('\n')
    }
    return ''
  } finally {
    clearTimeout(timer)
  }
}

async function invokeOnDeviceTabModel(params: { tabId: number; provider: 'browser-ai' | 'browser-local'; model: string; userText: string }): Promise<string> {
  const res = (await Promise.race([
    chrome.tabs.sendMessage(params.tabId, {
      type: 'MAGICKMONKEY_ON_DEVICE_SMALL_MODEL_RUN',
      payload: {
        provider: params.provider,
        model: params.model,
        systemPrompt: SCRIPT_JUDGE_SYSTEM_PROMPT,
        userPrompt: params.userText,
      },
    }),
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error('On-device model timed out')), ON_DEVICE_TIMEOUT_MS)),
  ])) as { ok?: boolean; text?: string; error?: string } | undefined

  if (!res?.ok) {
    throw new Error(res?.error || 'On-device small model execution failed.')
  }
  return String(res.text ?? '')
}

async function logSmallModelEvent(level: 'info' | 'warn' | 'error', message: string, sender?: { tabId?: number; url?: string }): Promise<void> {
  await initDebugLogStore().catch(() => undefined)
  appendDebugLog({
    source: 'background',
    level,
    scope: 'ScriptModel',
    message: maskSensitiveTokens(message),
    ...(sender?.url || sender?.tabId != null
      ? {
          meta: {
            ...(sender.url ? { url: maskSensitiveTokens(sender.url) } : {}),
            ...(sender.tabId != null ? { tabId: sender.tabId } : {}),
          },
        }
      : {}),
  })
}

/**
 * Execute a stateless single-shot `GME_askModel` / `GME_askSmallModel` request from an injected userscript.
 * @param details Script model request payload and optional script permission context
 * @param sender Trusted Chrome runtime sender tab metadata
 * @returns Validated fixed JSON judgment or structured error/skip status
 */
export async function executeScriptModelJudgment(
  details: {
    request: GME_AskModelRequest
    scriptFile?: string
    permission?: ScriptPermissionRequest
  },
  sender?: { tabId?: number; url?: string }
): Promise<GME_AskModelResult> {
  const req = details?.request
  if (!req || typeof req !== 'object' || typeof req.prompt !== 'string' || !req.prompt.trim()) {
    return { ok: false, errorCode: 'INVALID_REQUEST', error: 'Missing non-empty prompt.' }
  }

  const schemaError = validateAskModelSchemaSpec(req.schema)
  if (schemaError) {
    return { ok: false, errorCode: 'INVALID_REQUEST', error: schemaError }
  }

  const hasImage = Boolean(req.image && typeof req.image === 'string' && req.image.trim())
  const { cleanPrompt, serializedInput } = sanitizeScriptModelRequestPayload(req.prompt, req.input)
  const scriptFile = String(details.scriptFile ?? details.permission?.file ?? 'userscript').trim()
  const pageUrl = String(sender?.url ?? '')
  const cacheTtlMs =
    typeof req.cacheTtlMs === 'number' && Number.isFinite(req.cacheTtlMs) ? Math.max(0, Math.min(30 * 60_000, Math.round(req.cacheTtlMs))) : DEFAULT_SCRIPT_MODEL_CACHE_TTL_MS
  const cacheKey = buildScriptModelCacheKey({
    scriptFile,
    pageUrl,
    prompt: cleanPrompt,
    serializedInput,
    hasImage,
    customKey: req.cacheKey,
  })

  if (cacheTtlMs > 0) {
    const cached = readCachedJudgment(cacheKey)
    if (cached) {
      return {
        ok: true,
        data: cached.data,
        usedTier: cached.usedTier,
        model: cached.model,
        cached: true,
      }
    }
  }

  const policy = await readStoredScriptModelPolicy()
  const store = (await hasStoredExtensionModelProfiles().catch(() => false)) ? await loadExtensionModelProfilesStore().catch(() => null) : null
  const onDeviceAiAvailable = !hasImage ? await probeOnDeviceAiAvailability(sender?.tabId) : false
  const readyLocalIds = new Set<string>()
  if (store) {
    for (const p of store.profiles) {
      if (p.config.provider === 'browser-local' && p.config.model && isLocalModelMarkedReady(p.config.model)) {
        readyLocalIds.add(p.config.model)
      }
    }
  }

  const route = selectScriptJudgmentModel({
    store,
    policy,
    hasImage,
    tierPriority: req.tierPriority,
    onDeviceAiAvailable,
    readyLocalModelIds: readyLocalIds,
  })

  if (route.kind === 'skip_for_confirm') {
    await logSmallModelEvent('info', `skip-for-confirm script=${scriptFile} policy=${policy}`, sender)
    return {
      ok: false,
      skippedForConfirm: true,
      errorCode: 'CONFIRM_REQUIRED',
      error: route.reason,
    }
  }

  if (route.kind === 'error') {
    await logSmallModelEvent('warn', `route-error code=${route.errorCode} script=${scriptFile}`, sender)
    return {
      ok: false,
      errorCode: route.errorCode,
      error: route.reason,
    }
  }

  if (!checkAndRecordTabRateLimit(sender?.tabId)) {
    await logSmallModelEvent('warn', `rate-limited script=${scriptFile}`, sender)
    return {
      ok: false,
      errorCode: 'RATE_LIMITED',
      error: 'Too many script model requests on this tab. Wait before retrying.',
    }
  }

  let resolvedImageDataUrl: string | undefined
  if (hasImage && typeof req.image === 'string') {
    if (req.image === 'viewport') {
      if (sender?.tabId == null) {
        return { ok: false, errorCode: 'INVALID_REQUEST', error: 'No active tab available for viewport capture.' }
      }
      if (details.permission) {
        const allowed = await ensureScriptPermissionForTab(sender.tabId, details.permission)
        if (!allowed) {
          return { ok: false, errorCode: 'PERMISSION_DENIED', error: 'Screenshot capture permission denied.' }
        }
      }
      const tab = await chrome.tabs.get(sender.tabId).catch(() => null)
      if (!tab?.windowId) {
        return { ok: false, errorCode: 'UPSTREAM_ERROR', error: 'Unable to resolve browser window for capture.' }
      }
      resolvedImageDataUrl = await captureVisibleTabThrottled(tab.windowId, { format: 'jpeg', quality: 65 })
    } else {
      if (req.image.length > MAX_INLINE_IMAGE_CHARS || !parseDataUrlParts(req.image)) {
        return {
          ok: false,
          errorCode: 'INVALID_REQUEST',
          error: 'Inline image must be a base64 PNG/JPEG/WEBP data URL under 512 KB.',
        }
      }
      resolvedImageDataUrl = req.image
    }
  }

  const maxTokens = typeof req.maxTokens === 'number' && Number.isFinite(req.maxTokens) ? Math.max(64, Math.min(1536, Math.round(req.maxTokens))) : 768
  const userText = buildUserPromptBody(cleanPrompt, serializedInput, req.schema)

  try {
    let rawOutput = ''
    let modelLabel = ''
    const usedTier = route.usedTier

    if (route.kind === 'on_device_nano') {
      if (sender?.tabId == null) {
        return { ok: false, errorCode: 'NO_SMALL_MODEL', error: 'No sender tab for on-device Nano inference.' }
      }
      modelLabel = route.model
      rawOutput = await invokeOnDeviceTabModel({
        tabId: sender.tabId,
        provider: 'browser-ai',
        model: route.model,
        userText,
      })
    } else if (isBrowserResidentProvider(route.profile.config.provider)) {
      if (sender?.tabId == null) {
        return { ok: false, errorCode: 'NO_SMALL_MODEL', error: 'No sender tab for on-device inference.' }
      }
      modelLabel = route.profile.config.model || route.profile.config.provider
      rawOutput = await invokeOnDeviceTabModel({
        tabId: sender.tabId,
        provider: route.profile.config.provider === 'browser-local' ? 'browser-local' : 'browser-ai',
        model: route.profile.config.model,
        userText,
      })
    } else {
      modelLabel = route.profile.config.model
      rawOutput = await invokeRemoteStatelessModel({
        config: route.profile.config,
        userText,
        imageDataUrl: resolvedImageDataUrl,
        maxTokens,
      })
    }

    const validated = extractAndValidateModelJson(rawOutput, req.schema)
    if (!validated.ok) {
      await logSmallModelEvent('warn', `schema-invalid model=${modelLabel} tier=${usedTier} script=${scriptFile} err=${validated.error}`, sender)
      return {
        ok: false,
        usedTier,
        model: modelLabel,
        errorCode: 'INVALID_JSON_SCHEMA',
        error: validated.error,
      }
    }

    if (cacheTtlMs > 0) {
      writeCachedJudgment(cacheKey, {
        data: validated.data,
        usedTier,
        model: modelLabel,
        expiresAt: Date.now() + cacheTtlMs,
      })
    }

    await logSmallModelEvent('info', `ok model=${modelLabel} tier=${usedTier} script=${scriptFile}`, sender)
    return {
      ok: true,
      data: validated.data,
      usedTier,
      model: modelLabel,
      cached: false,
    }
  } catch (err) {
    const isAbort = err instanceof DOMException && err.name === 'AbortError'
    const message = maskSensitiveTokens(err instanceof Error ? err.message : String(err))
    await logSmallModelEvent('warn', `fail script=${scriptFile} err=${message}`, sender)
    return {
      ok: false,
      errorCode: isAbort ? 'TIMEOUT' : 'UPSTREAM_ERROR',
      error: message,
    }
  }
}

/**
 * Clear in-memory script model judgment cache and rate-limit buckets (used by tests and runtime reset).
 */
export function resetScriptModelExecutorState(): void {
  judgmentCache.clear()
  tabCallTimestamps.clear()
  cachedOnDeviceAiStatus = null
}
