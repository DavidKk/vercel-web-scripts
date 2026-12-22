/**
 * Lightweight Zero-SDK OpenAPI Client for Agent completions, streaming, and connection testing.
 * Communicates strictly via standard OpenAI-compatible HTTP REST protocols.
 */

import { AGENT_PRESETS } from './presets'
import type { AgentChatMessage, AgentCompletionResponse, AgentToolCall, AgentToolDefinition, EphemeralAgentConfig } from './types'

/**
 * Options for sending chat completions through OpenAPI.
 */
export interface OpenApiCompletionOptions {
  config: EphemeralAgentConfig
  messages: AgentChatMessage[]
  tools?: AgentToolDefinition[]
  onDelta?: (delta: string) => void
  signal?: AbortSignal
  /** Optional fetch implementation (used server-side to inject SSRF-guarded `safeFetch`). */
  fetchImpl?: typeof fetch
}

/**
 * Resolve the standard Chat Completions endpoint URL from configuration.
 * @param config Ephemeral agent configuration
 * @returns Fully qualified chat completions endpoint URL
 */
export function resolveChatCompletionsEndpoint(config: EphemeralAgentConfig): string {
  let base = config.baseUrl?.trim()
  if (!base) {
    const preset = AGENT_PRESETS[config.provider]
    base = preset?.baseUrl || AGENT_PRESETS.deepseek.baseUrl
  }

  // Remove trailing slashes
  base = base.replace(/\/+$/, '')

  // If already ends with /chat/completions, return as is
  if (base.endsWith('/chat/completions')) {
    return base
  }

  return `${base}/chat/completions`
}

/**
 * Build authentication and content headers for the OpenAPI request.
 * @param config Ephemeral agent configuration
 * @returns Header key-value pairs
 */
export function buildAuthHeaders(config: EphemeralAgentConfig): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  }

  const key = config.apiKey?.trim()
  if (!key) {
    return headers
  }

  const base = (config.baseUrl ?? '').toLowerCase()
  if (config.provider === 'claude' || base.includes('anthropic.com')) {
    headers['x-api-key'] = key
    headers['anthropic-version'] = '2023-06-01'
  } else if (config.provider === 'gemini' || base.includes('googleapis.com')) {
    headers['x-goog-api-key'] = key
    headers['Authorization'] = `Bearer ${key}`
  } else if (config.provider === 'vercel-free' || base.includes('ai-gateway.vercel.sh')) {
    headers['x-ai-gateway-api-key'] = key
    headers['Authorization'] = `Bearer ${key}`
  } else {
    headers['Authorization'] = `Bearer ${key}`
  }

  return headers
}

/**
 * Test connectivity and measure network latency to a configured model endpoint.
 * Sends a minimal probe request without consuming significant tokens.
 * @param config Ephemeral agent configuration to test
 * @returns Latency and success status with optional error detail
 */
export async function testAgentConnection(config: EphemeralAgentConfig): Promise<{
  ok: boolean
  latencyMs: number
  error?: string
}> {
  const start = performance.now()
  try {
    const endpoint = resolveChatCompletionsEndpoint(config)
    const headers = buildAuthHeaders(config)

    const res = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: config.model,
        messages: [{ role: 'user', content: 'ping' }],
        max_tokens: 1,
        stream: false,
      }),
    })

    const latencyMs = Math.round(performance.now() - start)
    if (!res.ok) {
      const errBody = (await res.json().catch(() => null)) as { error?: { message?: string }; message?: string } | null
      const message = errBody?.error?.message || errBody?.message || `HTTP ${res.status}: ${res.statusText}`
      return { ok: false, latencyMs, error: message }
    }

    return { ok: true, latencyMs }
  } catch (err) {
    const latencyMs = Math.round(performance.now() - start)
    const message = err instanceof Error ? err.message : 'Connection failed'
    return { ok: false, latencyMs, error: message }
  }
}

export interface RemoteModelItem {
  id: string
  name: string
}

/**
 * Resolve the primary models list endpoint URL from configuration.
 * Supports full URLs, origin-relative paths (e.g. `/v1/codex/models`), and relative paths (`/models`).
 * @param config Ephemeral agent configuration
 * @returns Fully qualified models listing URL
 */
export function resolveModelsEndpoint(config: EphemeralAgentConfig): string {
  const custom = config.modelsEndpoint?.trim()
  if (custom && /^https?:\/\//i.test(custom)) {
    return custom
  }

  let base = config.baseUrl?.trim()
  if (!base) {
    const preset = AGENT_PRESETS[config.provider]
    base = preset?.baseUrl || AGENT_PRESETS.deepseek.baseUrl
  }
  base = base.replace(/\/+$/, '')

  if (custom) {
    // Origin-relative paths like `/v1/codex/models` or `/api/tags` resolve against origin,
    // while simple `/models` appends cleanly to base (e.g. `.../v1` + `/models` → `.../v1/models`).
    if (custom.startsWith('/') && /^\/(?:v\d+|api)\b/i.test(custom)) {
      try {
        return `${new URL(base).origin}${custom}`
      } catch {
        return `${base}${custom}`
      }
    }
    const rel = custom.startsWith('/') ? custom : `/${custom}`
    return `${base}${rel}`
  }

  if (base.endsWith('/chat/completions')) {
    return base.replace(/\/chat\/completions$/, '/models')
  }

  return `${base}/models`
}

/**
 * Build prioritized model catalog probe URLs (aligned with Yggdrasil `models-catalog.ts`).
 */
export function buildModelsCandidateUrls(config: EphemeralAgentConfig): string[] {
  const primary = resolveModelsEndpoint(config)
  const urls: string[] = [primary]

  const hasCustom = Boolean(config.modelsEndpoint?.trim())
  const base = (config.baseUrl?.trim() || AGENT_PRESETS[config.provider]?.baseUrl || '').replace(/\/+$/, '')
  const cleanBase = base.endsWith('/chat/completions') ? base.replace(/\/chat\/completions$/, '') : base

  if (!hasCustom && cleanBase) {
    const v1Candidate = cleanBase.endsWith('/v1') ? `${cleanBase}/models` : `${cleanBase}/v1/models`
    if (!urls.includes(v1Candidate)) {
      urls.push(v1Candidate)
    }
  }

  const isOllama = config.provider === 'ollama' || cleanBase.includes(':11434')
  if (isOllama && cleanBase) {
    const tagsUrl = `${cleanBase.replace(/\/v1$/, '')}/api/tags`
    if (!urls.includes(tagsUrl)) {
      urls.push(tagsUrl)
    }
  }

  const isGemini = config.provider === 'gemini' || cleanBase.includes('googleapis.com')
  if (isGemini && cleanBase.endsWith('/openai')) {
    const nativeUrl = `${cleanBase.slice(0, -'/openai'.length)}/models`
    if (!urls.includes(nativeUrl)) {
      urls.push(nativeUrl)
    }
  }

  return urls
}

/**
 * Parses diverse model catalogue payloads from OpenAI, Anthropic, Ollama, LiteLLM, vLLM, etc.
 */
export function extractModelsFromResponse(json: unknown): RemoteModelItem[] {
  if (!json) return []
  const results: RemoteModelItem[] = []
  const seen = new Set<string>()

  function addModel(rawId: unknown, rawName?: unknown) {
    if (typeof rawId !== 'string') return
    let id = rawId.trim()
    if (!id) return
    if (id.startsWith('models/')) {
      id = id.slice(7)
    }
    if (seen.has(id)) return
    seen.add(id)
    const name = typeof rawName === 'string' && rawName.trim() ? rawName.trim() : id
    results.push({ id, name })
  }

  function processItem(item: unknown) {
    if (typeof item === 'string') {
      addModel(item)
      return
    }
    if (typeof item === 'object' && item !== null) {
      const obj = item as Record<string, unknown>
      const id = obj.id ?? obj.slug ?? obj.model ?? obj.model_name ?? obj.modelId ?? obj.name
      const name = obj.display_name ?? obj.name ?? obj.model_name ?? obj.slug ?? obj.id ?? obj.model
      if (id) {
        addModel(id, name)
      } else if (obj.provider && obj.model) {
        addModel(`${obj.provider}/${obj.model}`)
      }
    }
  }

  if (Array.isArray(json)) {
    for (const item of json) processItem(item)
  } else if (typeof json === 'object') {
    const obj = json as Record<string, unknown>
    const candidates = [obj.data, obj.models, obj.result, obj.list, obj.items]
    for (const cand of candidates) {
      if (Array.isArray(cand)) {
        for (const item of cand) processItem(item)
      }
    }
    if (results.length === 0 && Array.isArray(obj.routing_groups)) {
      for (const rg of obj.routing_groups) {
        processItem(rg)
      }
    }
  }

  return results.sort((a, b) => a.id.localeCompare(b.id))
}

/**
 * Fetch available models from an upstream LLM endpoint with YGGIT-style fallback probing
 * (`/models` → `/v1/models` → Ollama `/api/tags` → Gemini native `/models`).
 * @param config Ephemeral agent configuration with optional modelsEndpoint
 * @returns Remote model items or error details
 */
export async function fetchRemoteModels(
  config: EphemeralAgentConfig,
  options?: { fetchImpl?: typeof fetch }
): Promise<{
  ok: boolean
  models: RemoteModelItem[]
  error?: string
}> {
  const fetchFn = options?.fetchImpl ?? fetch
  const candidates = buildModelsCandidateUrls(config)
  const headers = buildAuthHeaders(config)
  const isLoopback = /^https?:\/\/(localhost|127\.0\.0\.1|\[\:\:1\])/i.test(config.baseUrl?.trim() || AGENT_PRESETS[config.provider]?.baseUrl || '')
  let lastError: string | undefined

  for (const endpoint of candidates) {
    try {
      let res = await fetchFn(endpoint, { method: 'GET', headers })

      // Local gateways (CPA / Magpie / Ollama / LM Studio) sometimes reject stale Bearer headers
      if ((res.status === 401 || res.status === 403) && isLoopback && headers.Authorization) {
        const unauthHeaders: Record<string, string> = { 'Content-Type': 'application/json' }
        res = await fetchFn(endpoint, { method: 'GET', headers: unauthHeaders })
      }

      if (!res.ok) {
        const errBody = (await res.json().catch(() => null)) as { error?: { message?: string }; message?: string } | null
        lastError = errBody?.error?.message || errBody?.message || `HTTP ${res.status}: ${res.statusText}`
        continue
      }

      const data = await res.json()
      const models = extractModelsFromResponse(data)
      if (models.length > 0) {
        return { ok: true, models }
      }
    } catch (err) {
      lastError = err instanceof Error ? err.message : 'Failed to fetch models'
    }
  }

  if (!lastError) {
    return { ok: true, models: [] }
  }
  return { ok: false, models: [], error: lastError }
}

/**
 * Stream an OpenAPI chat completion with Server-Sent Events (SSE).
 * Parses incremental text deltas and tool calls chunks.
 * @param options Streaming options
 * @returns Accumulated text and extracted tool calls
 */
export async function streamOpenApiChat(options: OpenApiCompletionOptions): Promise<AgentCompletionResponse> {
  const { config, messages, tools, onDelta, signal } = options
  const start = performance.now()
  const endpoint = resolveChatCompletionsEndpoint(config)
  const headers = buildAuthHeaders(config)

  const payload: Record<string, unknown> = {
    model: config.model,
    messages,
    temperature: config.temperature ?? 0.2,
    stream: true,
  }

  if (typeof config.maxTokens === 'number') {
    payload.max_tokens = config.maxTokens
  }

  if (tools && tools.length > 0) {
    payload.tools = tools
    payload.tool_choice = 'auto'
  }

  const fetchFn = options.fetchImpl ?? fetch
  const response = await fetchFn(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
    signal,
  })

  if (!response.ok) {
    const errBody = (await response.json().catch(() => null)) as { error?: { message?: string }; message?: string } | null
    const message = errBody?.error?.message || errBody?.message || `OpenAPI HTTP Error ${response.status}: ${response.statusText}`
    throw new Error(message)
  }

  const reader = response.body?.getReader()
  if (!reader) {
    throw new Error('Response body stream is not readable')
  }

  const decoder = new TextDecoder('utf-8')
  let buffer = ''
  let fullText = ''
  let finishReason: string | undefined
  const toolCallMap = new Map<number, { id: string; name: string; args: string }>()

  while (true) {
    const { done, value } = await reader.read()
    if (done) break

    buffer += decoder.decode(value, { stream: true })
    const lines = buffer.split('\n')
    buffer = lines.pop() ?? ''

    for (const line of lines) {
      const trimmed = line.trim()
      if (!trimmed || !trimmed.startsWith('data:')) continue

      const dataStr = trimmed.slice(5).trim()
      if (dataStr === '[DONE]') break

      try {
        const json = JSON.parse(dataStr) as {
          choices?: Array<{
            delta?: {
              content?: string | null
              tool_calls?: Array<{
                index?: number
                id?: string
                function?: {
                  name?: string
                  arguments?: string
                }
              }>
            }
            finish_reason?: string
          }>
        }

        const choice = json.choices?.[0]
        if (choice?.finish_reason) {
          finishReason = choice.finish_reason
        }

        const delta = choice?.delta
        if (delta?.content) {
          fullText += delta.content
          if (onDelta) {
            onDelta(delta.content)
          }
        }

        if (Array.isArray(delta?.tool_calls)) {
          for (const tc of delta.tool_calls) {
            const idx = tc.index ?? 0
            if (!toolCallMap.has(idx)) {
              toolCallMap.set(idx, {
                id: tc.id ?? '',
                name: tc.function?.name ?? '',
                args: '',
              })
            }
            const record = toolCallMap.get(idx)!
            if (tc.id) record.id = tc.id
            if (tc.function?.name) record.name = tc.function.name
            if (tc.function?.arguments) record.args += tc.function.arguments
          }
        }
      } catch {
        // Skip malformed chunks gracefully
      }
    }
  }

  const latencyMs = Math.round(performance.now() - start)
  const toolCalls: AgentToolCall[] = Array.from(toolCallMap.values()).map((tc) => ({
    id: tc.id || crypto.randomUUID(),
    type: 'function',
    function: {
      name: tc.name,
      arguments: tc.args,
    },
  }))

  return {
    text: fullText,
    toolCalls: toolCalls.length > 0 ? toolCalls : undefined,
    latencyMs,
    finishReason,
  }
}

/**
 * Execute a non-streaming OpenAPI chat completion.
 * @param options Completion options
 * @returns Completed message text, tool calls, and latency
 */
export async function sendOpenApiChatCompletion(options: OpenApiCompletionOptions): Promise<AgentCompletionResponse> {
  const { config, messages, tools, signal } = options
  const start = performance.now()
  const endpoint = resolveChatCompletionsEndpoint(config)
  const headers = buildAuthHeaders(config)

  const payload: Record<string, unknown> = {
    model: config.model,
    messages,
    temperature: config.temperature ?? 0.2,
    stream: false,
  }

  if (typeof config.maxTokens === 'number') {
    payload.max_tokens = config.maxTokens
  }

  if (tools && tools.length > 0) {
    payload.tools = tools
    payload.tool_choice = 'auto'
  }

  const fetchFn = options.fetchImpl ?? fetch
  const response = await fetchFn(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
    signal,
  })

  const latencyMs = Math.round(performance.now() - start)
  if (!response.ok) {
    const errBody = (await response.json().catch(() => null)) as { error?: { message?: string }; message?: string } | null
    const message = errBody?.error?.message || errBody?.message || `OpenAPI HTTP Error ${response.status}: ${response.statusText}`
    throw new Error(message)
  }

  const json = (await response.json()) as {
    choices?: Array<{
      message?: {
        content?: string | null
        tool_calls?: Array<{
          id?: string
          function?: {
            name?: string
            arguments?: string
          }
        }>
      }
      finish_reason?: string
    }>
  }

  const choice = json.choices?.[0]
  const msg = choice?.message
  const text = msg?.content ?? ''

  const toolCalls: AgentToolCall[] = Array.isArray(msg?.tool_calls)
    ? msg.tool_calls.map((tc) => ({
        id: tc.id || crypto.randomUUID(),
        type: 'function',
        function: {
          name: tc.function?.name ?? '',
          arguments: tc.function?.arguments ?? '{}',
        },
      }))
    : []

  return {
    text,
    toolCalls: toolCalls.length > 0 ? toolCalls : undefined,
    latencyMs,
    finishReason: choice?.finish_reason,
  }
}
