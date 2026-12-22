/**
 * Background streaming LLM proxy over chrome.runtime.connect port.
 * Keeps API keys strictly inside the extension Service Worker while streaming SSE deltas
 * to both the In-Page Agent Pill (via content-bridge relay) and the Sidepanel Agent.
 */

import { hasStoredExtensionModelProfiles, loadExtensionModelProfilesStore } from '@ext/shared/model-profiles-vault'
import type { AgentLlmPortEvent, AgentLlmPortRequest } from '@shared/agent/agent-bridge'
import { getActiveModelProfile } from '@shared/agent/model-profiles'
import { streamOpenApiChat } from '@shared/agent/openapi-client'
import { getModelPreset } from '@shared/agent/presets'
import type { AgentChatMessage, AgentCompletionResponse, AgentToolCall, AgentToolDefinition, EphemeralAgentConfig } from '@shared/agent/types'

import { generateAgentLlmResponse } from './agent-llm'
import { ensureOllamaOriginBypassRules } from './agent-llm-ollama-origin-bypass'
import type { AgentLlmMessage, AgentLlmToolDefinition } from './agent-types'

function toLegacyMessages(messages: AgentChatMessage[]): AgentLlmMessage[] {
  const out: AgentLlmMessage[] = []
  let i = 0
  while (i < messages.length) {
    const msg = messages[i]!
    if (msg.role === 'system') {
      out.push({ role: 'system', text: msg.content ?? '' })
      i += 1
      continue
    }
    if (msg.role === 'user') {
      out.push({ role: 'user', text: msg.content ?? '' })
      i += 1
      continue
    }
    if (msg.role === 'assistant') {
      const toolCalls = msg.tool_calls?.map((tc) => {
        let args: Record<string, unknown> = {}
        try {
          args = JSON.parse(tc.function.arguments || '{}') as Record<string, unknown>
        } catch {
          args = {}
        }
        return {
          name: tc.function.name,
          args,
          ...(tc.thoughtSignature ? { thoughtSignature: tc.thoughtSignature } : {}),
        }
      })
      const toolResults: NonNullable<AgentLlmMessage['toolResults']> = []
      let j = i + 1
      while (j < messages.length && messages[j]!.role === 'tool') {
        const toolMsg = messages[j]!
        let parsed: unknown = toolMsg.content ?? null
        if (typeof toolMsg.content === 'string') {
          try {
            parsed = JSON.parse(toolMsg.content)
          } catch {
            parsed = toolMsg.content
          }
        }
        toolResults.push({
          name: toolMsg.name ?? 'tool',
          result: parsed,
        })
        j += 1
      }
      out.push({
        role: 'model',
        text: msg.content ?? undefined,
        ...(toolCalls && toolCalls.length > 0 ? { toolCalls } : {}),
        ...(toolResults.length > 0 ? { toolResults } : {}),
      })
      i = j
      continue
    }
    i += 1
  }
  return out
}

function toLegacyTools(tools: AgentToolDefinition[] | undefined): AgentLlmToolDefinition[] | undefined {
  if (!tools || tools.length === 0) return undefined
  return tools.map((tool) => ({
    name: tool.function.name,
    description: tool.function.description,
    parameters: tool.function.parameters,
  }))
}

async function loadActiveProfileConfig(): Promise<EphemeralAgentConfig | null> {
  if (await hasStoredExtensionModelProfiles()) {
    const store = await loadExtensionModelProfilesStore()
    const active = getActiveModelProfile(store)
    return active?.config ?? null
  }
  return null
}

function isOpenAiCompatProvider(provider: EphemeralAgentConfig['provider']): boolean {
  return (
    provider === 'gpt' ||
    provider === 'openai' ||
    provider === 'deepseek' ||
    provider === 'cpa' ||
    provider === 'magpie' ||
    provider === 'ollama' ||
    provider === 'lm-studio' ||
    provider === 'vercel-free' ||
    provider === 'kilo-free' ||
    provider === 'custom'
  )
}

function isLoopbackUrl(url: string | undefined): boolean {
  return Boolean(url && /^https?:\/\/(localhost|127\.0\.0\.1|\[\:\:1\])(?::\d+)?(?:\/|$)/i.test(url.trim()))
}

async function runStreamRequest(port: chrome.runtime.Port, request: Extract<AgentLlmPortRequest, { type: 'start' }>, signal: AbortSignal): Promise<void> {
  const safePost = (event: AgentLlmPortEvent): void => {
    try {
      port.postMessage(event)
    } catch {
      // Port may already be disconnected
    }
  }

  try {
    const profileConfig = await loadActiveProfileConfig()

    if (profileConfig && (profileConfig.provider === 'browser-ai' || profileConfig.provider === 'browser-local')) {
      safePost({
        type: 'on_device_required',
        requestId: request.requestId,
        provider: profileConfig.provider,
        model: profileConfig.model,
      })
      return
    }

    // OpenAI-compatible channels (incl. CPA, Magpie, Ollama, LM Studio, gateways) stream natively via Zero-SDK fetch + SSE
    if (profileConfig && isOpenAiCompatProvider(profileConfig.provider)) {
      const preset = getModelPreset(profileConfig.provider)
      const needsKey = preset.requiresKey
      if (needsKey && !profileConfig.apiKey?.trim()) {
        safePost({
          type: 'error',
          requestId: request.requestId,
          error: 'No API key configured for the active model channel. Open Admin → Agents → Model Channels to configure it.',
        })
        return
      }
      if (!profileConfig.model?.trim()) {
        safePost({
          type: 'error',
          requestId: request.requestId,
          error: 'No model selected for the active model channel. Open Admin → Agents → Model Channels to configure it.',
        })
        return
      }
      const effectiveBaseUrl = profileConfig.baseUrl?.trim() || preset.baseUrl
      if (profileConfig.provider === 'ollama' || isLoopbackUrl(effectiveBaseUrl)) {
        await ensureOllamaOriginBypassRules(effectiveBaseUrl).catch(() => undefined)
      }

      const response = await streamOpenApiChat({
        config: profileConfig,
        messages: request.messages,
        tools: request.tools,
        signal,
        onDelta: (delta) => {
          safePost({ type: 'delta', requestId: request.requestId, delta })
        },
      })
      safePost({ type: 'done', requestId: request.requestId, response })
      return
    }

    // Gemini / Claude / legacy config path preserves provider-specific adapters (e.g. thoughtSignature)
    const legacyResult = await generateAgentLlmResponse({
      requestId: request.requestId,
      messages: toLegacyMessages(request.messages),
      tools: toLegacyTools(request.tools),
    })

    if (signal.aborted) {
      return
    }

    if (legacyResult.content) {
      safePost({ type: 'delta', requestId: request.requestId, delta: legacyResult.content })
    }

    const toolCalls: AgentToolCall[] | undefined = legacyResult.toolCalls?.map((call, idx) => ({
      id: `call_${Date.now()}_${idx}`,
      type: 'function',
      function: {
        name: call.name,
        arguments: JSON.stringify(call.args ?? {}),
      },
      ...(call.thoughtSignature ? { thoughtSignature: call.thoughtSignature } : {}),
    }))

    const response: AgentCompletionResponse = {
      text: legacyResult.content ?? '',
      toolCalls: toolCalls && toolCalls.length > 0 ? toolCalls : undefined,
      emptyReason: legacyResult.emptyReason,
    }
    safePost({ type: 'done', requestId: request.requestId, response })
  } catch (error) {
    if (signal.aborted || (error instanceof DOMException && error.name === 'AbortError')) {
      safePost({ type: 'error', requestId: request.requestId, error: 'Aborted' })
      return
    }
    safePost({
      type: 'error',
      requestId: request.requestId,
      error: error instanceof Error ? error.message : String(error),
    })
  }
}

/**
 * Attach streaming LLM port listeners for a connected content script or sidepanel port.
 * @param port Chrome runtime port named AGENT_LLM_STREAM_PORT
 */
export function attachAgentLlmStreamPort(port: chrome.runtime.Port): void {
  const controllers = new Map<string, AbortController>()

  port.onMessage.addListener((raw: AgentLlmPortRequest) => {
    if (!raw || typeof raw !== 'object') return
    if (raw.type === 'abort') {
      controllers.get(raw.requestId)?.abort()
      controllers.delete(raw.requestId)
      return
    }
    if (raw.type === 'start' && typeof raw.requestId === 'string') {
      controllers.get(raw.requestId)?.abort()
      const controller = new AbortController()
      controllers.set(raw.requestId, controller)
      void runStreamRequest(port, raw, controller.signal).finally(() => {
        if (controllers.get(raw.requestId) === controller) {
          controllers.delete(raw.requestId)
        }
      })
    }
  })

  port.onDisconnect.addListener(() => {
    for (const controller of controllers.values()) {
      controller.abort()
    }
    controllers.clear()
  })
}
