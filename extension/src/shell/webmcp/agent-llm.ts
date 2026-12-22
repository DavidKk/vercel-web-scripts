import { hasStoredExtensionModelProfiles, loadExtensionModelProfilesStore } from '@ext/shared/model-profiles-vault'
import { BROWSER_AI_MODEL_ID, BROWSER_AI_MODEL_NAME } from '@shared/agent/browser-ai-client'
import { LOCAL_BROWSER_MODELS } from '@shared/agent/local-models'
import { getActiveModelProfile } from '@shared/agent/model-profiles'
import { fetchRemoteModels } from '@shared/agent/openapi-client'
import type { AgentModelProfile } from '@shared/agent/types'

import { createExtensionLogger } from '../../shared/logger'
import { generateAnthropicAgentLlmResponse, listAnthropicAgentModels } from './agent-llm-anthropic'
import { buildGeminiGenerationConfig, parseGeminiResponse, summarizeGeminiResponseForLog, toGeminiContents, toGeminiToolDeclarations } from './agent-llm-gemini-messages'
import { buildGeminiGenerateContentUrl, buildGeminiListModelsUrl, resolveGeminiApiRoot } from './agent-llm-gemini-url'
import { generateOllamaAgentLlmResponse, listOllamaAgentModels } from './agent-llm-ollama'
import { generateOpenAiAgentLlmResponse, listOpenAiAgentModels } from './agent-llm-openai'
import { isAgentLlmProviderId } from './agent-llm-providers'
import { buildAgentLlmFetchHeaders, normalizeProxyHeaders } from './agent-llm-proxy-headers'
import type { AgentLlmConfig, AgentLlmGenerateResult, AgentLlmMessage, AgentLlmModelInfo, AgentLlmToolDefinition } from './agent-types'
import { DEFAULT_AGENT_LLM_CONFIG, VWS_AGENT_LLM_CONFIG_KEY } from './agent-types'

const agentLlmLogger = createExtensionLogger('AgentLLM')

/**
 * Redact API key query params before writing request URLs to logs.
 * @param url Full request URL
 * @returns URL safe for logs
 */
function redactAgentLlmRequestUrl(url: string): string {
  try {
    const parsed = new URL(url)
    if (parsed.searchParams.has('key')) {
      parsed.searchParams.set('key', '[redacted]')
    }
    return parsed.toString()
  } catch {
    return url.replace(/([?&]key=)[^&]*/gi, '$1[redacted]')
  }
}

/** Optional unsaved form overrides for models.list. */
export type AgentLlmListModelsOverrides = {
  apiKey?: string
  proxyEnabled?: boolean
  baseUrl?: string
  proxyHeaders?: Record<string, string>
  provider?: AgentLlmConfig['provider']
}

async function loadAgentLlmConfig(): Promise<AgentLlmConfig> {
  if (await hasStoredExtensionModelProfiles()) {
    const store = await loadExtensionModelProfilesStore()
    const active = getActiveModelProfile(store)
    if (active.config.provider === 'browser-ai' || active.config.provider === 'browser-local') {
      return {
        ...DEFAULT_AGENT_LLM_CONFIG,
        provider: 'openai',
        apiKey: '',
        model: active.config.model?.trim() ?? '',
        baseUrl: '',
        proxyEnabled: false,
        proxyHeaders: {},
      }
    }
    const provider: AgentLlmConfig['provider'] =
      active.config.provider === 'claude' ? 'anthropic' : active.config.provider === 'gemini' ? 'gemini' : active.config.provider === 'ollama' ? 'ollama' : 'openai'
    const baseUrl = active.config.baseUrl?.trim() ?? ''
    return {
      ...DEFAULT_AGENT_LLM_CONFIG,
      provider,
      apiKey: active.config.apiKey?.trim() ?? '',
      model: active.config.model?.trim() ?? '',
      baseUrl,
      proxyEnabled: Boolean(baseUrl),
      proxyHeaders: {},
    }
  }
  const stored = await chrome.storage.local.get(VWS_AGENT_LLM_CONFIG_KEY)
  const raw = stored?.[VWS_AGENT_LLM_CONFIG_KEY] as Partial<AgentLlmConfig> | undefined
  const provider = raw?.provider && isAgentLlmProviderId(raw.provider) ? raw.provider : DEFAULT_AGENT_LLM_CONFIG.provider
  return {
    ...DEFAULT_AGENT_LLM_CONFIG,
    ...raw,
    provider,
    proxyHeaders: normalizeProxyHeaders(raw?.proxyHeaders ?? DEFAULT_AGENT_LLM_CONFIG.proxyHeaders),
    byProvider: {
      ...DEFAULT_AGENT_LLM_CONFIG.byProvider,
      ...raw?.byProvider,
    },
  }
}

type GeminiListModelsResponse = {
  models?: Array<{
    name?: string
    displayName?: string
    supportedGenerationMethods?: string[]
  }>
  nextPageToken?: string
  error?: { message?: string }
}

function normalizeGeminiModelId(name: string): string {
  return name.replace(/^models\//, '').trim()
}

function readProviderApiErrorMessage(errorText: string): string | undefined {
  const trimmed = errorText.trim()
  if (!trimmed) {
    return undefined
  }
  const jsonStart = trimmed.indexOf('{')
  if (jsonStart < 0) {
    return undefined
  }
  try {
    const parsed = JSON.parse(trimmed.slice(jsonStart)) as { error?: { message?: string }; message?: string }
    const message = String(parsed.error?.message ?? parsed.message ?? '').trim()
    return message || undefined
  } catch {
    return undefined
  }
}

async function generateGeminiAgentLlmResponse(input: {
  requestId: string
  messages: AgentLlmMessage[]
  tools?: AgentLlmToolDefinition[]
  config: AgentLlmConfig
}): Promise<AgentLlmGenerateResult> {
  if (!input.config.proxyEnabled && !input.config.apiKey.trim()) {
    throw new Error('Gemini API key is not configured. Open Agent settings in the side panel.')
  }

  const model = input.config.model.trim()
  if (!model) {
    throw new Error('Select a model next to Send before chatting.')
  }

  const body: Record<string, unknown> = {
    contents: toGeminiContents(input.messages),
    generationConfig: buildGeminiGenerationConfig(model),
  }

  if (input.tools && input.tools.length > 0) {
    body.tools = [{ functionDeclarations: toGeminiToolDeclarations(input.tools) }]
    body.toolConfig = { functionCallingConfig: { mode: 'AUTO' } }
  }
  const root = resolveGeminiApiRoot(input.config)
  const requestUrl = buildGeminiGenerateContentUrl(root, model, input.config.apiKey)
  const headerNames = Object.keys(
    buildAgentLlmFetchHeaders({
      proxyEnabled: input.config.proxyEnabled,
      proxyHeaders: input.config.proxyHeaders,
      contentType: 'application/json',
    })
  )
  agentLlmLogger.info(
    `Gemini generate → ${redactAgentLlmRequestUrl(requestUrl)} model=${model} tools=${input.tools?.length ?? 0} proxy=${Boolean(input.config.proxyEnabled)} headers=${headerNames.join(',') || 'none'} generationConfig=${JSON.stringify(body.generationConfig)}`
  )

  const response = await fetch(requestUrl, {
    method: 'POST',
    headers: buildAgentLlmFetchHeaders({
      proxyEnabled: input.config.proxyEnabled,
      proxyHeaders: input.config.proxyHeaders,
      contentType: 'application/json',
    }),
    body: JSON.stringify(body),
  })

  if (!response.ok) {
    const errorText = await response.text().catch(() => response.statusText)
    agentLlmLogger.error(`Gemini generate failed status=${response.status} body=${errorText.slice(0, 500)}`)
    throw new Error(readProviderApiErrorMessage(errorText) ?? `Gemini API error: ${response.status} ${errorText}`)
  }

  const data = (await response.json()) as Parameters<typeof parseGeminiResponse>[0]
  agentLlmLogger.info(`Gemini generate ← ${summarizeGeminiResponseForLog(data)}`)
  const parsed = parseGeminiResponse(data)
  if (parsed.emptyReason) {
    agentLlmLogger.warn(`Gemini empty answer: ${parsed.emptyReason}`)
  }
  return { ...parsed, requestId: input.requestId }
}

async function listGeminiAgentModels(config: Pick<AgentLlmConfig, 'apiKey' | 'proxyEnabled' | 'baseUrl' | 'proxyHeaders'>): Promise<AgentLlmModelInfo[]> {
  const apiKey = config.apiKey.trim()
  if (!config.proxyEnabled && !apiKey) {
    throw new Error('Gemini API key is not configured.')
  }

  const root = resolveGeminiApiRoot(config)
  const requestHeaders = buildAgentLlmFetchHeaders({
    proxyEnabled: config.proxyEnabled,
    proxyHeaders: normalizeProxyHeaders(config.proxyHeaders),
  })

  const models: AgentLlmModelInfo[] = []
  let pageToken = ''

  for (let page = 0; page < 10; page += 1) {
    const response = await fetch(buildGeminiListModelsUrl(root, apiKey, pageToken || undefined), {
      headers: requestHeaders,
    })
    if (!response.ok) {
      const errorText = await response.text().catch(() => response.statusText)
      throw new Error(readProviderApiErrorMessage(errorText) ?? `Gemini models.list failed: ${response.status} ${errorText}`)
    }

    const data = (await response.json()) as GeminiListModelsResponse
    if (data.error?.message) {
      throw new Error(data.error.message)
    }

    for (const model of data.models ?? []) {
      const methods = model.supportedGenerationMethods ?? []
      if (!methods.includes('generateContent')) {
        continue
      }
      const rawName = String(model.name ?? '').trim()
      if (!rawName) {
        continue
      }
      const id = normalizeGeminiModelId(rawName)
      if (!id.startsWith('gemini')) {
        continue
      }
      models.push({
        id,
        displayName: String(model.displayName ?? id).trim() || id,
      })
    }

    pageToken = String(data.nextPageToken ?? '').trim()
    if (!pageToken) {
      break
    }
  }

  models.sort((a, b) => a.displayName.localeCompare(b.displayName) || a.id.localeCompare(b.id))
  return models
}

function resolveConfigWithOverrides(config: AgentLlmConfig, overrides?: AgentLlmListModelsOverrides): AgentLlmConfig {
  return {
    ...config,
    provider: overrides?.provider && isAgentLlmProviderId(overrides.provider) ? overrides.provider : config.provider,
    apiKey: overrides?.apiKey ?? config.apiKey,
    proxyEnabled: overrides?.proxyEnabled ?? config.proxyEnabled,
    baseUrl: overrides?.baseUrl ?? config.baseUrl,
    proxyHeaders: normalizeProxyHeaders(overrides?.proxyHeaders ?? config.proxyHeaders),
  }
}

/**
 * Call the active provider generate API from the extension background.
 * @param input Request id, chat turns, optional tools
 * @returns Normalized generate result
 */
export async function generateAgentLlmResponse(input: { requestId: string; messages: AgentLlmMessage[]; tools?: AgentLlmToolDefinition[] }): Promise<AgentLlmGenerateResult> {
  const config = await loadAgentLlmConfig()
  switch (config.provider) {
    case 'openai':
      return generateOpenAiAgentLlmResponse({ ...input, config })
    case 'anthropic':
      return generateAnthropicAgentLlmResponse({ ...input, config })
    case 'ollama':
      return generateOllamaAgentLlmResponse({ ...input, config })
    case 'gemini':
    default:
      return generateGeminiAgentLlmResponse({ ...input, config })
  }
}

function applyModelFilter(models: AgentLlmModelInfo[], filter?: AgentModelProfile['filter']): AgentLlmModelInfo[] {
  const allow = (filter?.whitelist ?? []).map((item) => item.trim().toLowerCase()).filter(Boolean)
  const block = new Set((filter?.blacklist ?? []).map((item) => item.trim().toLowerCase()).filter(Boolean))
  const allowSet = allow.length > 0 ? new Set(allow) : null
  return models.filter((model) => {
    const key = model.id.trim().toLowerCase()
    if (block.has(key)) return false
    if (allowSet && !allowSet.has(key)) return false
    return true
  })
}

async function loadActiveModelProfile(): Promise<AgentModelProfile | null> {
  if (!(await hasStoredExtensionModelProfiles())) {
    return null
  }
  return getActiveModelProfile(await loadExtensionModelProfilesStore())
}

/**
 * List models for the active (or overridden) provider.
 * Prefers the shared `fetchRemoteModels` client when an Admin Model Channel is active
 * so custom `modelsEndpoint` and whitelist/blacklist rules are respected.
 * @param overrides Optional unsaved settings from the side-panel form
 * @returns Model options for the side-panel picker
 */
export async function listAgentLlmModels(overrides?: AgentLlmListModelsOverrides): Promise<AgentLlmModelInfo[]> {
  const activeProfile = await loadActiveModelProfile()
  if (activeProfile) {
    if (activeProfile.config.provider === 'browser-ai') {
      return [
        {
          id: BROWSER_AI_MODEL_ID,
          displayName: BROWSER_AI_MODEL_NAME,
        },
      ]
    }
    if (activeProfile.config.provider === 'browser-local') {
      return LOCAL_BROWSER_MODELS.map((m) => ({
        id: m.id,
        displayName: m.name,
      }))
    }
    const apiKey = overrides?.apiKey !== undefined ? overrides.apiKey.trim() || undefined : activeProfile.config.apiKey
    const baseUrl = overrides?.baseUrl !== undefined ? overrides.baseUrl.trim() || undefined : activeProfile.config.baseUrl
    const res = await fetchRemoteModels({
      ...activeProfile.config,
      apiKey,
      baseUrl,
    })
    if (!res.ok) {
      throw new Error(res.error || 'Failed to fetch models.')
    }
    const items: AgentLlmModelInfo[] = res.models.map((model) => ({
      id: model.id,
      displayName: model.name || model.id,
    }))
    return applyModelFilter(items, activeProfile.filter).sort((a, b) => a.displayName.localeCompare(b.displayName) || a.id.localeCompare(b.id))
  }

  const config = resolveConfigWithOverrides(await loadAgentLlmConfig(), overrides)
  switch (config.provider) {
    case 'openai':
      return listOpenAiAgentModels(config)
    case 'anthropic':
      return listAnthropicAgentModels(config)
    case 'ollama':
      return listOllamaAgentModels(config)
    case 'gemini':
    default:
      return listGeminiAgentModels(config)
  }
}

/** @deprecated Prefer {@link listAgentLlmModels} */
export async function listAgentGeminiModels(overrides?: AgentLlmListModelsOverrides): Promise<AgentLlmModelInfo[]> {
  return listAgentLlmModels(overrides)
}
