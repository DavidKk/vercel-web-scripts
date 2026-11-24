/**
 * Message definitions and content script handler for the Agent Bridge.
 */

import { defaultAgentPermissionGate } from './agent-permission'

export const AGENT_BRIDGE_SOURCE = 'MAGICKMONKEY_PAGE_AGENT'
export const AGENT_RESPONSE_SOURCE = 'MAGICKMONKEY_PAGE_AGENT_RESPONSE'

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
 * Handle incoming agent tool call messages in the extension content script environment.
 * @param event MessageEvent received on window
 * @param data Validated AgentToolMessage
 */
export async function handleAgentToolMessage(event: MessageEvent, data: AgentToolMessage): Promise<void> {
  const { tool, params, allowAll } = data.payload

  defaultAgentPermissionGate.setAllowAll(allowAll === true)

  const authorized = await defaultAgentPermissionGate.requestAuthorization(tool, JSON.stringify(params), params, async () => {
    // In-page confirmation modal fallback
    return window.confirm(`[MagickMonkey Agent 权限请求]\n\nAgent 请求执行敏感操作: ${tool}\n参数: ${JSON.stringify(params, null, 2)}\n\n是否授权执行？`)
  })

  if (!authorized) {
    window.postMessage(
      {
        source: AGENT_RESPONSE_SOURCE,
        type: 'AGENT_TOOL_RESULT',
        requestId: data.requestId,
        payload: { ok: false, error: `操作已被拒绝或授权超时 (60s): ${tool}` },
      } satisfies AgentToolResponseMessage,
      event.origin
    )
    return
  }

  try {
    let result: unknown

    switch (tool) {
      case 'ext_scripts_list': {
        const response = await chrome.runtime.sendMessage({ type: 'POPUP_LOAD_SCRIPTS' })
        result = response?.scripts || []
        break
      }
      case 'ext_scripts_toggle': {
        const { scriptKey, file, enabled } = params as { scriptKey?: string; file?: string; enabled?: boolean }
        const response = await chrome.runtime.sendMessage({
          type: 'SET_SCRIPT_ENABLED',
          details: { scriptKey, file, enabled },
        })
        result = response || { ok: true }
        break
      }
      case 'ext_scripts_upsert': {
        const response = await chrome.runtime.sendMessage({
          type: 'UPSERT_SCRIPT_CONTENT',
          details: params,
        })
        result = response || { ok: true }
        break
      }
      case 'ext_config_update': {
        const response = await chrome.runtime.sendMessage({
          type: 'UPDATE_EXTENSION_CONFIG',
          details: params,
        })
        result = response || { ok: true }
        break
      }
      case 'ext_open_admin': {
        const targetPage = typeof params.page === 'string' && params.page ? params.page : 'admin.html#agents/inpage'
        const response = await chrome.runtime.sendMessage({
          type: 'OPEN_ADMIN_PAGE',
          page: targetPage,
        })
        result = response || { ok: true }
        break
      }
      default:
        throw new Error(`Unknown extension tool: ${tool}`)
    }

    window.postMessage(
      {
        source: AGENT_RESPONSE_SOURCE,
        type: 'AGENT_TOOL_RESULT',
        requestId: data.requestId,
        payload: { ok: true, result },
      } satisfies AgentToolResponseMessage,
      event.origin
    )
  } catch (error) {
    window.postMessage(
      {
        source: AGENT_RESPONSE_SOURCE,
        type: 'AGENT_TOOL_RESULT',
        requestId: data.requestId,
        payload: { ok: false, error: error instanceof Error ? error.message : String(error) },
      } satisfies AgentToolResponseMessage,
      event.origin
    )
  }
}
