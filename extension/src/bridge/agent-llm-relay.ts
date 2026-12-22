/**
 * Content-script relay connecting the in-page Agent Pill to background streaming LLM proxy
 * and tab-scoped WebMCP tools. Ensures API keys never leave the Service Worker.
 */

import {
  AGENT_BRIDGE_SOURCE,
  AGENT_LLM_STREAM_PORT,
  AGENT_RESPONSE_SOURCE,
  type AgentLlmPortEvent,
  type AgentLlmStreamAbortMessage,
  type AgentLlmStreamEventMessage,
  type AgentLlmStreamStartMessage,
  type AgentWebMcpExecuteRequestMessage,
  type AgentWebMcpListRequestMessage,
  type AgentWebMcpResponseMessage,
} from '@shared/agent/agent-bridge'

let streamPort: chrome.runtime.Port | null = null
const requestOrigins = new Map<string, string>()

function ensureStreamPort(): chrome.runtime.Port {
  if (streamPort) {
    return streamPort
  }
  const port = chrome.runtime.connect({ name: AGENT_LLM_STREAM_PORT })
  streamPort = port

  port.onMessage.addListener((event: AgentLlmPortEvent) => {
    if (!event || typeof event !== 'object' || typeof event.requestId !== 'string') return
    const targetOrigin = requestOrigins.get(event.requestId) || window.location.origin || '*'

    if (event.type === 'delta') {
      window.postMessage(
        {
          source: AGENT_RESPONSE_SOURCE,
          type: 'AGENT_LLM_STREAM_EVENT',
          requestId: event.requestId,
          payload: { kind: 'delta', delta: event.delta },
        } satisfies AgentLlmStreamEventMessage,
        targetOrigin
      )
      return
    }

    if (event.type === 'done') {
      requestOrigins.delete(event.requestId)
      window.postMessage(
        {
          source: AGENT_RESPONSE_SOURCE,
          type: 'AGENT_LLM_STREAM_EVENT',
          requestId: event.requestId,
          payload: { kind: 'done', response: event.response },
        } satisfies AgentLlmStreamEventMessage,
        targetOrigin
      )
      return
    }

    if (event.type === 'on_device_required') {
      requestOrigins.delete(event.requestId)
      window.postMessage(
        {
          source: AGENT_RESPONSE_SOURCE,
          type: 'AGENT_LLM_STREAM_EVENT',
          requestId: event.requestId,
          payload: { kind: 'on_device_required', provider: event.provider, model: event.model },
        } satisfies AgentLlmStreamEventMessage,
        targetOrigin
      )
      return
    }

    if (event.type === 'error') {
      requestOrigins.delete(event.requestId)
      window.postMessage(
        {
          source: AGENT_RESPONSE_SOURCE,
          type: 'AGENT_LLM_STREAM_EVENT',
          requestId: event.requestId,
          payload: { kind: 'error', error: event.error },
        } satisfies AgentLlmStreamEventMessage,
        targetOrigin
      )
    }
  })

  port.onDisconnect.addListener(() => {
    streamPort = null
    for (const [requestId, origin] of requestOrigins.entries()) {
      window.postMessage(
        {
          source: AGENT_RESPONSE_SOURCE,
          type: 'AGENT_LLM_STREAM_EVENT',
          requestId,
          payload: { kind: 'error', error: 'Extension background connection closed. Reload the page and try again.' },
        } satisfies AgentLlmStreamEventMessage,
        origin
      )
    }
    requestOrigins.clear()
  })

  return port
}

/**
 * Type guard for page→bridge streaming LLM or WebMCP relay messages.
 */
export function isAgentRelayMessage(
  data: unknown
): data is AgentLlmStreamStartMessage | AgentLlmStreamAbortMessage | AgentWebMcpListRequestMessage | AgentWebMcpExecuteRequestMessage {
  if (!data || typeof data !== 'object') return false
  const msg = data as { source?: unknown; type?: unknown; requestId?: unknown }
  if (msg.source !== AGENT_BRIDGE_SOURCE || typeof msg.requestId !== 'string') {
    return false
  }
  return msg.type === 'AGENT_LLM_STREAM_START' || msg.type === 'AGENT_LLM_STREAM_ABORT' || msg.type === 'AGENT_WEBMCP_LIST' || msg.type === 'AGENT_WEBMCP_EXECUTE'
}

/**
 * Forward page Agent LLM stream or WebMCP relay requests to the extension background.
 */
export async function handleAgentRelayMessage(
  event: MessageEvent,
  data: AgentLlmStreamStartMessage | AgentLlmStreamAbortMessage | AgentWebMcpListRequestMessage | AgentWebMcpExecuteRequestMessage
): Promise<void> {
  const targetOrigin = event.origin && event.origin !== 'null' ? event.origin : '*'

  if (data.type === 'AGENT_LLM_STREAM_START') {
    try {
      // Acknowledge receipt immediately so page world knows extension bridge is live even for slow models
      window.postMessage(
        {
          source: AGENT_RESPONSE_SOURCE,
          type: 'AGENT_LLM_STREAM_EVENT',
          requestId: data.requestId,
          payload: { kind: 'ack' },
        } satisfies AgentLlmStreamEventMessage,
        targetOrigin
      )
      const port = ensureStreamPort()
      requestOrigins.set(data.requestId, targetOrigin)
      port.postMessage({
        type: 'start',
        requestId: data.requestId,
        messages: data.payload.messages,
        tools: data.payload.tools,
      })
    } catch (error) {
      requestOrigins.delete(data.requestId)
      window.postMessage(
        {
          source: AGENT_RESPONSE_SOURCE,
          type: 'AGENT_LLM_STREAM_EVENT',
          requestId: data.requestId,
          payload: { kind: 'error', error: error instanceof Error ? error.message : String(error) },
        } satisfies AgentLlmStreamEventMessage,
        targetOrigin
      )
    }
    return
  }

  if (data.type === 'AGENT_LLM_STREAM_ABORT') {
    try {
      streamPort?.postMessage({ type: 'abort', requestId: data.requestId })
    } catch {
      // Ignore disconnected port
    }
    requestOrigins.delete(data.requestId)
    return
  }

  if (data.type === 'AGENT_WEBMCP_LIST') {
    try {
      const response = (await chrome.runtime.sendMessage({ type: 'WEBMCP_LIST_TOOLS' })) as {
        ok?: boolean
        webmcp?: { ok?: boolean; data?: unknown; message?: string }
        error?: string
      }
      if (!response?.ok || !response.webmcp?.ok) {
        window.postMessage(
          {
            source: AGENT_RESPONSE_SOURCE,
            type: 'AGENT_WEBMCP_RESULT',
            requestId: data.requestId,
            payload: { ok: false, error: response?.webmcp?.message ?? response?.error ?? 'WebMCP unavailable' },
          } satisfies AgentWebMcpResponseMessage,
          targetOrigin
        )
        return
      }
      window.postMessage(
        {
          source: AGENT_RESPONSE_SOURCE,
          type: 'AGENT_WEBMCP_RESULT',
          requestId: data.requestId,
          payload: { ok: true, data: response.webmcp.data },
        } satisfies AgentWebMcpResponseMessage,
        targetOrigin
      )
    } catch (error) {
      window.postMessage(
        {
          source: AGENT_RESPONSE_SOURCE,
          type: 'AGENT_WEBMCP_RESULT',
          requestId: data.requestId,
          payload: { ok: false, error: error instanceof Error ? error.message : String(error) },
        } satisfies AgentWebMcpResponseMessage,
        targetOrigin
      )
    }
    return
  }

  if (data.type === 'AGENT_WEBMCP_EXECUTE') {
    try {
      const response = (await chrome.runtime.sendMessage({
        type: 'WEBMCP_EXECUTE_TOOL',
        name: data.payload.name,
        args: data.payload.args,
      })) as {
        ok?: boolean
        webmcp?: { ok?: boolean; data?: { result?: unknown }; message?: string }
        error?: string
      }
      if (!response?.ok || !response.webmcp?.ok) {
        window.postMessage(
          {
            source: AGENT_RESPONSE_SOURCE,
            type: 'AGENT_WEBMCP_RESULT',
            requestId: data.requestId,
            payload: { ok: false, error: response?.webmcp?.message ?? response?.error ?? 'WebMCP tool execution failed' },
          } satisfies AgentWebMcpResponseMessage,
          targetOrigin
        )
        return
      }
      window.postMessage(
        {
          source: AGENT_RESPONSE_SOURCE,
          type: 'AGENT_WEBMCP_RESULT',
          requestId: data.requestId,
          payload: { ok: true, data: response.webmcp.data?.result },
        } satisfies AgentWebMcpResponseMessage,
        targetOrigin
      )
    } catch (error) {
      window.postMessage(
        {
          source: AGENT_RESPONSE_SOURCE,
          type: 'AGENT_WEBMCP_RESULT',
          requestId: data.requestId,
          payload: { ok: false, error: error instanceof Error ? error.message : String(error) },
        } satisfies AgentWebMcpResponseMessage,
        targetOrigin
      )
    }
  }
}
