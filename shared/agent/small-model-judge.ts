/**
 * Shared contracts, JSON schema validation, URL path-pattern cache key normalization,
 * and secret redaction helpers for `GME_askModel` / `GME_askSmallModel` and `GME_hasSiteAdapter`.
 */

import { maskSensitiveTokens, redactSensitiveValue } from '../security/secret-rules'
import type { EphemeralAgentConfig } from './types'

/** Storage key controlling background script model invocation policy. */
export const AGENT_SCRIPT_MODEL_POLICY_STORAGE_KEY = 'vws.agent.script-model-policy.v1'

/** Default background script model invocation policy (small model auto, ask user when only a large model exists). */
export const DEFAULT_SCRIPT_MODEL_POLICY: ScriptModelInvocationPolicy = 'small_auto_large_confirm'

/** Maximum serialized input JSON character length sent from a userscript to a single-shot judgment model. */
export const MAX_SCRIPT_MODEL_INPUT_CHARS = 6_000

/** Maximum prompt character length sent from a userscript to a single-shot judgment model. */
export const MAX_SCRIPT_MODEL_PROMPT_CHARS = 1_600

/** Default cache TTL in milliseconds for `GME_askModel` single-shot judgments (5 minutes). */
export const DEFAULT_SCRIPT_MODEL_CACHE_TTL_MS = 5 * 60_000

/**
 * Policy controlling how `GME_askModel` / `GME_askSmallModel` handles background requests:
 * - `small_auto_large_confirm`: auto-call ready small models; if no small model is ready, return `skippedForConfirm: true`
 *   so the script asks the user directly (saving 1 precheck LLM call).
 * - `auto_small_to_large`: prioritize small models; fall back automatically to the active model when no small model exists.
 * - `confirm_or_manual`: never invoke any model silently from background scripts; always return `skippedForConfirm: true`.
 */
export type ScriptModelInvocationPolicy = 'small_auto_large_confirm' | 'auto_small_to_large' | 'confirm_or_manual'

/**
 * Options passed to `GME_hasSiteAdapter`.
 */
export interface GME_SiteAdapterCheckOptions {
  /** Optional script filenames to exclude from matching (e.g. the calling global probe script itself). */
  excludeFiles?: string[]
  /** Optional capability/skill slug used to check page-level `dataset` fast-skip markers. */
  capabilityKey?: string
}

/**
 * Privacy-scoped result returned by `GME_hasSiteAdapter` for the current tab URL.
 */
export interface GME_SiteAdapterCheckResult {
  /** True when the check completed without transport failure. */
  ok: boolean
  /** True when at least one enabled non-global URL rule + enabled script covers the current tab URL. */
  adapted: boolean
  /** Count of matching enabled site-specific scripts on the current tab URL. */
  matchedCount: number
}

/**
 * Primitive property schema supported by `GME_askModel` fixed JSON validation.
 */
export interface GME_ModelFieldSchema {
  /** Expected JSON primitive value type. */
  type: 'boolean' | 'string' | 'number' | 'integer'
  /** Allow `null` in addition to `type`. */
  nullable?: boolean
  /** Optional allowed literal values. */
  enum?: readonly (string | number | boolean)[]
  /** Short field description forwarded to the model. */
  description?: string
}

/**
 * Flat deterministic JSON object schema expected from `GME_askModel`.
 */
export interface GME_ModelJsonSchema {
  /** Root schema type (always `'object'`). */
  type: 'object'
  /** Allowed output properties and their types. */
  properties: Record<string, GME_ModelFieldSchema>
  /** Required property names. */
  required?: readonly string[]
}

/**
 * Stateless single-shot inference request from an injected userscript.
 */
export interface GME_AskModelRequest {
  /** Focused single-decision instruction for the model. */
  prompt: string
  /** Optional compact structured input (e.g. candidate control descriptors). */
  input?: unknown
  /**
   * Optional visual input:
   * - `'viewport'`: extension background captures and downscales the visible tab (`capture-screenshot` permission).
   * - `data:image/...;base64,...`: script-supplied image data URL (`<= 512 KB`).
   */
  image?: 'viewport' | string
  /** Required flat JSON object schema enforced on the response. */
  schema: GME_ModelJsonSchema
  /**
   * Model tier preference (`'small-first'` by default, following small-to-large priority;
   * `'small-only'` strictly forbids falling back to a non-small model even under `auto_small_to_large`).
   */
  tierPriority?: 'small-first' | 'small-only'
  /** Optional custom cache key suffix. */
  cacheKey?: string
  /** Cache TTL in milliseconds (default `300_000`; `0` disables caching). */
  cacheTtlMs?: number
  /** Max output tokens (default `256`, clamped to `[32, 512]`). */
  maxTokens?: number
}

/**
 * Machine-readable failure or skip codes returned by `GME_askModel`.
 */
export type GME_AskModelErrorCode =
  | 'CONFIRM_REQUIRED'
  | 'NO_SMALL_MODEL'
  | 'NO_VISION_MODEL'
  | 'NO_MODEL_CONFIGURED'
  | 'PERMISSION_DENIED'
  | 'RATE_LIMITED'
  | 'INVALID_REQUEST'
  | 'INVALID_JSON_SCHEMA'
  | 'UPSTREAM_ERROR'
  | 'TIMEOUT'

/**
 * Structured response returned by `GME_askModel` / `GME_askSmallModel`.
 */
export interface GME_AskModelResult<T = Record<string, unknown>> {
  /** True when the model produced a JSON object passing schema validation. */
  ok: boolean
  /** Validated fixed JSON object when `ok === true`. */
  data?: T
  /** Model tier that answered (`'small'` or `'large'`). */
  usedTier?: 'small' | 'large'
  /** Model identifier that answered the request. */
  model?: string
  /** True when served from in-memory path-pattern cache. */
  cached?: boolean
  /**
   * True when background model execution was intentionally skipped per user policy
   * so the probe script can ask the user directly via `GME_requestAgent` (saving 1 LLM call).
   */
  skippedForConfirm?: boolean
  /** Machine-readable error or skip code when `ok === false`. */
  errorCode?: GME_AskModelErrorCode
  /** Diagnostic message when `ok === false`. */
  error?: string
}

const VISION_MODEL_TOKENS = [
  'vl',
  'vision',
  'gpt-4o',
  'gpt-4\\.1',
  'gpt-5',
  'chatgpt-4o',
  'claude-3',
  'claude-4',
  'claude-sonnet-4',
  'claude-haiku-4',
  'gemini-1\\.5',
  'gemini-2',
  'gemini-2\\.5',
  'gemini-3',
  'pixtral',
  'qwen2(?:\\.5)?-vl',
  'qwen-vl',
  'internvl',
  'llava',
  'minicpm-v',
  'kimi-vl',
  'glm-4v',
  'yi-vision',
  'nemotron-[^/]*vl',
]
const VISION_MODEL_ID_PATTERN = new RegExp(`(^|[-_/:.])(${VISION_MODEL_TOKENS.join('|')})([-_/:.\\d]|$)`, 'i')

/**
 * Normalize an arbitrary stored value into a valid `ScriptModelInvocationPolicy`.
 * @param raw Raw stored policy string
 * @returns Normalized `ScriptModelInvocationPolicy`
 */
export function normalizeScriptModelPolicy(raw: unknown): ScriptModelInvocationPolicy {
  if (raw === 'auto_small_to_large' || raw === 'confirm_or_manual' || raw === 'small_auto_large_confirm') {
    return raw
  }
  return DEFAULT_SCRIPT_MODEL_POLICY
}

/**
 * Check whether a URL rule wildcard represents a global all-sites catch-all pattern
 * (which should not count as a site-specific adapter in `GME_hasSiteAdapter`).
 * @param wildcard Raw URL wildcard pattern
 * @returns True when the pattern matches all websites globally
 */
export function isGlobalAllSitesPattern(wildcard: string): boolean {
  const trimmed = String(wildcard ?? '')
    .trim()
    .toLowerCase()
  const fixed = /^(\*|https?):\/\/\/(.*)$/.exec(trimmed)
  const normalized = fixed ? `${fixed[1]}://*/${fixed[2]}` : trimmed
  return normalized === '*' || normalized === '<all_urls>' || normalized === '*://*/*' || normalized === 'https://*/*' || normalized === 'http://*/*' || normalized === '*://*'
}

/**
 * Detect whether a model configuration likely supports multimodal image input.
 * @param config Model configuration hint
 * @returns True when the provider/model identifier indicates vision capability
 */
export function isVisionCapableModel(config?: Partial<Pick<EphemeralAgentConfig, 'provider' | 'model'>> | null): boolean {
  if (!config) return false
  if (config.provider === 'browser-ai' || config.provider === 'browser-local') return false
  const modelId = (config.model ?? '').trim()
  if (!modelId) return false
  return VISION_MODEL_ID_PATTERN.test(modelId)
}

/**
 * Normalize a page URL into an `origin + path-shape` bucket for `GME_askModel` caching
 * so a negative check on a site root (`/`) does not suppress detail routes (`/video/:id`).
 * @param rawUrl Full page URL
 * @returns Normalized `origin + pathPattern` string
 */
export function normalizeUrlPathPatternForCache(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl)
    const segments = parsed.pathname
      .split('/')
      .filter(Boolean)
      .slice(0, 5)
      .map((seg) => {
        if (/^\d{2,}$/.test(seg)) return ':num'
        if (/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(seg)) return ':uuid'
        if (/^(?:BV|av)[0-9A-Za-z]{6,}$/.test(seg)) return ':vid'
        if (seg.length >= 12 && /[0-9]/.test(seg) && /[A-Za-z]/.test(seg)) return ':id'
        if (seg.length > 32) return ':long'
        return seg.toLowerCase()
      })
    const pathShape = segments.length > 0 ? `/${segments.join('/')}` : '/'
    return `${parsed.origin.toLowerCase()}${pathShape}`
  } catch {
    return 'unknown:/'
  }
}

function fnv1aHex(text: string): string {
  let hash = 0x811c9dc5
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

/**
 * Compute a deterministic cache key for a single-shot `GME_askModel` request.
 * @param params Script identity, page URL, prompt, sanitized input text, image marker, and optional custom suffix
 * @returns Stable cache key string
 */
export function buildScriptModelCacheKey(params: { scriptFile: string; pageUrl: string; prompt: string; serializedInput: string; hasImage: boolean; customKey?: string }): string {
  const pathBucket = normalizeUrlPathPatternForCache(params.pageUrl)
  const custom = params.customKey?.trim() ? `::${params.customKey.trim().slice(0, 80)}` : ''
  const signature = fnv1aHex(`${params.prompt}\n${params.serializedInput}\nimg=${params.hasImage ? '1' : '0'}`)
  return `${params.scriptFile || 'script'}::${pathBucket}::${signature}${custom}`
}

/**
 * Redact sensitive credentials and cap payload length on script-supplied prompt and input data.
 * @param prompt Raw prompt string from script
 * @param input Optional structured input from script
 * @returns Sanitized prompt and bounded JSON string representation of input
 */
export function sanitizeScriptModelRequestPayload(prompt: string, input: unknown): { cleanPrompt: string; serializedInput: string } {
  const cleanPrompt = maskSensitiveTokens(String(prompt ?? '').trim()).slice(0, MAX_SCRIPT_MODEL_PROMPT_CHARS)
  if (input === undefined) {
    return { cleanPrompt, serializedInput: '' }
  }
  const redacted = redactSensitiveValue(input, {
    maxDepth: 5,
    maxArrayItems: 36,
    maxStringChars: 320,
  })
  let serialized = ''
  try {
    serialized = JSON.stringify(redacted)
  } catch {
    serialized = String(redacted ?? '')
  }
  serialized = maskSensitiveTokens(serialized)
  if (serialized.length > MAX_SCRIPT_MODEL_INPUT_CHARS) {
    serialized = `${serialized.slice(0, MAX_SCRIPT_MODEL_INPUT_CHARS)}...[truncated]`
  }
  return { cleanPrompt, serializedInput: serialized }
}

function extractFirstJsonObjectText(raw: string): string | null {
  const withoutThink = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').trim()
  const fenceMatch = /```(?:json)?\s*([\s\S]*?)```/i.exec(withoutThink)
  const candidate = (fenceMatch?.[1] ?? withoutThink).trim()

  const start = candidate.indexOf('{')
  if (start < 0) return null

  let depth = 0
  let inString = false
  let escaped = false
  for (let i = start; i < candidate.length; i += 1) {
    const ch = candidate[i]!
    if (inString) {
      if (escaped) {
        escaped = false
      } else if (ch === '\\') {
        escaped = true
      } else if (ch === '"') {
        inString = false
      }
      continue
    }
    if (ch === '"') {
      inString = true
      continue
    }
    if (ch === '{') {
      depth += 1
    } else if (ch === '}') {
      depth -= 1
      if (depth === 0) {
        return candidate.slice(start, i + 1)
      }
    }
  }
  return null
}

function validateFieldValue(value: unknown, spec: GME_ModelFieldSchema): { ok: true; value: unknown } | { ok: false; error: string } {
  if (value === null) {
    return spec.nullable ? { ok: true, value: null } : { ok: false, error: 'unexpected null' }
  }
  let normalized: unknown = value
  if (spec.type === 'boolean') {
    if (typeof value === 'boolean') {
      normalized = value
    } else if (value === 'true' || value === 'false') {
      normalized = value === 'true'
    } else {
      return { ok: false, error: 'expected boolean' }
    }
  } else if (spec.type === 'string') {
    if (typeof value !== 'string') {
      return { ok: false, error: 'expected string' }
    }
    normalized = value
  } else if (spec.type === 'number') {
    const num = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN
    if (!Number.isFinite(num)) {
      return { ok: false, error: 'expected finite number' }
    }
    normalized = num
  } else if (spec.type === 'integer') {
    const num = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN
    if (!Number.isInteger(num)) {
      return { ok: false, error: 'expected integer' }
    }
    normalized = num
  } else {
    return { ok: false, error: `unsupported field type "${String(spec.type)}"` }
  }

  if (Array.isArray(spec.enum) && spec.enum.length > 0 && !spec.enum.includes(normalized as string | number | boolean)) {
    return { ok: false, error: `value ${JSON.stringify(normalized)} not in enum [${spec.enum.join(', ')}]` }
  }
  return { ok: true, value: normalized }
}

/**
 * Validate whether a caller-provided schema is a well-formed flat `GME_ModelJsonSchema`.
 * @param schema Candidate schema object
 * @returns Null if valid, otherwise an error reason string
 */
export function validateAskModelSchemaSpec(schema: unknown): string | null {
  if (!schema || typeof schema !== 'object' || Array.isArray(schema)) {
    return 'Missing required JSON schema object.'
  }
  const s = schema as Partial<GME_ModelJsonSchema>
  if (s.type !== 'object') {
    return 'Schema root type must be "object".'
  }
  if (!s.properties || typeof s.properties !== 'object' || Array.isArray(s.properties)) {
    return 'Schema must define a non-empty properties map.'
  }
  const keys = Object.keys(s.properties)
  if (keys.length === 0 || keys.length > 24) {
    return 'Schema properties must contain between 1 and 24 fields.'
  }
  for (const key of keys) {
    const field = s.properties[key]
    if (!field || !['boolean', 'string', 'number', 'integer'].includes(field.type)) {
      return `Invalid type on schema property "${key}".`
    }
  }
  return null
}

/**
 * Extract a JSON object from raw LLM output and validate/strip it against `schema`.
 * @param rawText Raw model completion text
 * @param schema Expected flat JSON object schema
 * @returns Validated clean JSON object or failure message
 */
export function extractAndValidateModelJson<T = Record<string, unknown>>(rawText: string, schema: GME_ModelJsonSchema): { ok: true; data: T } | { ok: false; error: string } {
  const jsonSlice = extractFirstJsonObjectText(String(rawText ?? ''))
  if (!jsonSlice) {
    return { ok: false, error: 'Model output did not contain a JSON object.' }
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(jsonSlice)
  } catch (err) {
    return { ok: false, error: `Invalid JSON syntax: ${err instanceof Error ? err.message : String(err)}` }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'Parsed JSON root is not an object.' }
  }

  const record = parsed as Record<string, unknown>
  const required = new Set(schema.required ?? Object.keys(schema.properties))
  for (const reqKey of required) {
    if (!(reqKey in record) || record[reqKey] === undefined) {
      return { ok: false, error: `Missing required property "${reqKey}".` }
    }
  }

  const clean: Record<string, unknown> = {}
  for (const [key, fieldSpec] of Object.entries(schema.properties)) {
    if (!(key in record) || record[key] === undefined) {
      continue
    }
    const checked = validateFieldValue(record[key], fieldSpec)
    if (!checked.ok) {
      return { ok: false, error: `Property "${key}": ${checked.error}.` }
    }
    clean[key] = checked.value
  }

  return { ok: true, data: clean as T }
}
