/**
 * Message definitions and content script handler for the Agent Bridge.
 * Connects the in-page Agent Pill with extension background tools, WebMCP, and streaming LLM proxy
 * without exposing API keys to the page world.
 */

import { showCustomConfirm } from '../ui/confirm-dialog'
import { defaultAgentPermissionGate } from './agent-permission'
import type { AgentChatMessage, AgentCompletionResponse, AgentToolDefinition } from './types'

export const AGENT_BRIDGE_SOURCE = 'MAGICKMONKEY_PAGE_AGENT'
export const AGENT_RESPONSE_SOURCE = 'MAGICKMONKEY_PAGE_AGENT_RESPONSE'
export const AGENT_LLM_STREAM_PORT = 'mm-agent-llm-stream'

export interface AgentToolMessage {
  source: typeof AGENT_BRIDGE_SOURCE
  type: 'AGENT_TOOL_CALL'
  requestId: string
  payload: {
    tool: string
    params: Record<string, unknown>
    allowAll?: boolean
  }
}

export interface AgentToolResponseMessage {
  source: typeof AGENT_RESPONSE_SOURCE
  type: 'AGENT_TOOL_RESULT'
  requestId: string
  payload: {
    ok: boolean
    result?: unknown
    error?: string
  }
}

export interface AgentLlmStreamStartMessage {
  source: typeof AGENT_BRIDGE_SOURCE
  type: 'AGENT_LLM_STREAM_START'
  requestId: string
  payload: {
    messages: AgentChatMessage[]
    tools?: AgentToolDefinition[]
  }
}

export interface AgentLlmStreamAbortMessage {
  source: typeof AGENT_BRIDGE_SOURCE
  type: 'AGENT_LLM_STREAM_ABORT'
  requestId: string
}

export interface AgentLlmStreamEventMessage {
  source: typeof AGENT_RESPONSE_SOURCE
  type: 'AGENT_LLM_STREAM_EVENT'
  requestId: string
  payload:
    | { kind: 'ack' }
    | { kind: 'delta'; delta: string }
    | { kind: 'done'; response: AgentCompletionResponse }
    | { kind: 'on_device_required'; provider: 'browser-ai' | 'browser-local'; model?: string }
    | { kind: 'error'; error: string }
}

export interface AgentWebMcpListRequestMessage {
  source: typeof AGENT_BRIDGE_SOURCE
  type: 'AGENT_WEBMCP_LIST'
  requestId: string
}

export interface AgentWebMcpExecuteRequestMessage {
  source: typeof AGENT_BRIDGE_SOURCE
  type: 'AGENT_WEBMCP_EXECUTE'
  requestId: string
  payload: {
    name: string
    args: Record<string, unknown>
  }
}

export interface AgentWebMcpResponseMessage {
  source: typeof AGENT_RESPONSE_SOURCE
  type: 'AGENT_WEBMCP_RESULT'
  requestId: string
  payload: {
    ok: boolean
    data?: unknown
    error?: string
  }
}

export interface AgentPermissionPromptMessage {
  source: typeof AGENT_RESPONSE_SOURCE
  type: 'AGENT_PERMISSION_PROMPT'
  requestId: string
  payload: {
    tool: string
    params: Record<string, unknown>
  }
}

export interface AgentPermissionAckMessage {
  source: typeof AGENT_BRIDGE_SOURCE
  type: 'AGENT_PERMISSION_ACK'
  requestId: string
}

export interface AgentPermissionDecisionMessage {
  source: typeof AGENT_BRIDGE_SOURCE
  type: 'AGENT_PERMISSION_DECISION'
  requestId: string
  payload: {
    approved: boolean
  }
}

export type AgentLlmPortRequest =
  | {
      type: 'start'
      requestId: string
      messages: AgentChatMessage[]
      tools?: AgentToolDefinition[]
    }
  | {
      type: 'abort'
      requestId: string
    }

export type AgentLlmPortEvent =
  | { type: 'delta'; requestId: string; delta: string }
  | { type: 'done'; requestId: string; response: AgentCompletionResponse }
  | { type: 'on_device_required'; requestId: string; provider: 'browser-ai' | 'browser-local'; model?: string }
  | { type: 'error'; requestId: string; error: string }

/**
 * Type guard for agent tool execution messages from in-page UI.
 * @param data Unknown message payload
 * @returns True if message is an AgentToolMessage
 */
export function isAgentToolMessage(data: unknown): data is AgentToolMessage {
  if (!data || typeof data !== 'object') return false
  const msg = data as Partial<AgentToolMessage>
  return msg.source === AGENT_BRIDGE_SOURCE && msg.type === 'AGENT_TOOL_CALL' && typeof msg.requestId === 'string' && Boolean(msg.payload && typeof msg.payload.tool === 'string')
}

/**
 * Request approval from the in-page Quick Card banner over postMessage.
 * Falls back to `window.confirm` only if no in-page UI acknowledges the prompt quickly.
 */
function requestInPageApproval(origin: string, tool: string, params: Record<string, unknown>): Promise<boolean> {
  if (typeof window === 'undefined') {
    return Promise.resolve(false)
  }

  const requestId = `perm_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
  const targetOrigin = origin && origin !== 'null' ? origin : '*'

  return new Promise((resolve) => {
    let settled = false
    let acked = false
    let ackTimer: ReturnType<typeof setTimeout> | undefined

    const cleanup = (): void => {
      if (ackTimer) clearTimeout(ackTimer)
      window.removeEventListener('message', onMessage)
    }

    const finish = (approved: boolean): void => {
      if (settled) return
      settled = true
      cleanup()
      resolve(approved)
    }

    const onMessage = (event: MessageEvent): void => {
      if (event.source !== window || !event.data || typeof event.data !== 'object') return
      const msg = event.data as { source?: unknown; type?: unknown; requestId?: unknown; payload?: { approved?: unknown } }
      if (msg.source !== AGENT_BRIDGE_SOURCE || msg.requestId !== requestId) return

      if (msg.type === 'AGENT_PERMISSION_ACK') {
        acked = true
        if (ackTimer) {
          clearTimeout(ackTimer)
          ackTimer = undefined
        }
        return
      }

      if (msg.type === 'AGENT_PERMISSION_DECISION') {
        finish(msg.payload?.approved === true)
      }
    }

    window.addEventListener('message', onMessage)
    window.postMessage(
      {
        source: AGENT_RESPONSE_SOURCE,
        type: 'AGENT_PERMISSION_PROMPT',
        requestId,
        payload: { tool, params },
      } satisfies AgentPermissionPromptMessage,
      targetOrigin
    )

    // If no in-page Agent Pill UI claims the prompt within 150ms, fall back to custom confirm dialog
    ackTimer = setTimeout(() => {
      if (acked || settled) return
      cleanup()
      void showCustomConfirm({
        title: 'Kiki Agent',
        message: `Allow sensitive action: ${tool}\n\n${JSON.stringify(params, null, 2)}`,
        danger: true,
      })
        .then((ok) => resolve(ok))
        .catch(() => resolve(false))
    }, 150)
  })
}

/**
 * Handle incoming agent tool call messages in the extension content script environment.
 * Routes to real background AGENT_* handlers with permission gating and audit logging.
 * @param event MessageEvent received on window
 * @param data Validated AgentToolMessage
 */
export async function handleAgentToolMessage(event: MessageEvent, data: AgentToolMessage): Promise<void> {
  const { tool, params, allowAll } = data.payload
  const targetOrigin = event.origin && event.origin !== 'null' ? event.origin : '*'

  defaultAgentPermissionGate.setAllowAll(allowAll === true)

  const authorized = await defaultAgentPermissionGate.requestAuthorization(tool, JSON.stringify(params), params, () => requestInPageApproval(targetOrigin, tool, params))

  // Always reset run-scoped allowAll flag when a single authorization step finishes from bridge
  defaultAgentPermissionGate.resetRunState()

  if (!authorized) {
    window.postMessage(
      {
        source: AGENT_RESPONSE_SOURCE,
        type: 'AGENT_TOOL_RESULT',
        requestId: data.requestId,
        payload: { ok: false, error: `Denied or timed out (60s): ${tool}` },
      } satisfies AgentToolResponseMessage,
      targetOrigin
    )
    return
  }

  try {
    let response: { ok?: boolean; result?: unknown; data?: unknown; error?: string } | undefined

    switch (tool) {
      case 'ext_scripts_list': {
        response = (await chrome.runtime.sendMessage({ type: 'AGENT_SCRIPTS_LIST' })) as typeof response
        break
      }
      case 'ext_scripts_get': {
        response = (await chrome.runtime.sendMessage({
          type: 'AGENT_SCRIPTS_GET',
          details: params,
        })) as typeof response
        break
      }
      case 'ext_scripts_toggle': {
        response = (await chrome.runtime.sendMessage({
          type: 'AGENT_SCRIPTS_TOGGLE',
          details: params,
        })) as typeof response
        break
      }
      case 'ext_scripts_upsert': {
        response = (await chrome.runtime.sendMessage({
          type: 'AGENT_SCRIPTS_UPSERT',
          details: params,
        })) as typeof response
        break
      }
      case 'ext_rules_list': {
        response = (await chrome.runtime.sendMessage({
          type: 'AGENT_RULES_LIST',
          details: params,
        })) as typeof response
        break
      }
      case 'ext_rules_upsert': {
        response = (await chrome.runtime.sendMessage({
          type: 'AGENT_RULES_UPSERT',
          details: params,
        })) as typeof response
        break
      }
      case 'ext_rules_delete': {
        response = (await chrome.runtime.sendMessage({
          type: 'AGENT_RULES_DELETE',
          details: params,
        })) as typeof response
        break
      }
      case 'ext_config_update': {
        response = (await chrome.runtime.sendMessage({
          type: 'AGENT_CONFIG_UPDATE',
          details: params,
        })) as typeof response
        break
      }
      case 'ext_skills_list': {
        response = (await chrome.runtime.sendMessage({ type: 'AGENT_SKILLS_LIST' })) as typeof response
        break
      }
      case 'ext_vault_list': {
        response = (await chrome.runtime.sendMessage({ type: 'AGENT_VAULT_LIST' })) as typeof response
        break
      }
      case 'ext_skills_get': {
        response = (await chrome.runtime.sendMessage({ type: 'AGENT_SKILLS_GET', details: params })) as typeof response
        break
      }
      case 'ext_skills_toggle': {
        response = (await chrome.runtime.sendMessage({ type: 'AGENT_SKILLS_TOGGLE', details: params })) as typeof response
        break
      }
      case 'ext_skills_upsert': {
        response = (await chrome.runtime.sendMessage({ type: 'AGENT_SKILLS_UPSERT', details: params })) as typeof response
        break
      }
      case 'ext_skills_match': {
        response = (await chrome.runtime.sendMessage({ type: 'AGENT_SKILLS_MATCH', details: params })) as typeof response
        break
      }
      case 'ext_probe_diagnose': {
        const host = typeof params.host === 'string' && params.host.trim() ? params.host.trim() : typeof window !== 'undefined' ? window.location.hostname : undefined
        response = (await chrome.runtime.sendMessage({
          type: 'GET_PROBE_DIAGNOSTICS',
          details: { ...(host ? { host } : {}) },
        })) as typeof response
        break
      }
      case 'ext_wake_reset': {
        const key = typeof params.key === 'string' && params.key.trim() ? params.key.trim() : undefined
        response = (await chrome.runtime.sendMessage({
          type: 'RESET_WAKE_COOLDOWN',
          details: { ...(key ? { key } : {}) },
        })) as typeof response
        break
      }
      case 'ext_open_admin': {
        const targetPage = typeof params.page === 'string' && params.page ? params.page : 'admin.html#agents/inpage'
        response = (await chrome.runtime.sendMessage({
          type: 'OPEN_ADMIN_PAGE',
          page: targetPage,
        })) as typeof response
        break
      }
      case 'app_set_theme':
      case 'app_navigate':
      case 'page_navigate':
      case 'page_screenshot':
      case 'tabs_manage':
      case 'page_vision_analyze': {
        response = (await chrome.runtime.sendMessage({
          type: 'AGENT_BROWSER_CONTROL',
          tool,
          details: params,
        })) as typeof response
        break
      }
      default:
        throw new Error(`Unknown extension tool: ${tool}`)
    }

    if (response && response.ok === false) {
      window.postMessage(
        {
          source: AGENT_RESPONSE_SOURCE,
          type: 'AGENT_TOOL_RESULT',
          requestId: data.requestId,
          payload: { ok: false, error: response.error ?? `Tool ${tool} failed.` },
        } satisfies AgentToolResponseMessage,
        targetOrigin
      )
      return
    }

    window.postMessage(
      {
        source: AGENT_RESPONSE_SOURCE,
        type: 'AGENT_TOOL_RESULT',
        requestId: data.requestId,
        payload: { ok: true, result: response?.data ?? response?.result ?? response ?? { ok: true } },
      } satisfies AgentToolResponseMessage,
      targetOrigin
    )
  } catch (error) {
    window.postMessage(
      {
        source: AGENT_RESPONSE_SOURCE,
        type: 'AGENT_TOOL_RESULT',
        requestId: data.requestId,
        payload: { ok: false, error: error instanceof Error ? error.message : String(error) },
      } satisfies AgentToolResponseMessage,
      targetOrigin
    )
  }
}
