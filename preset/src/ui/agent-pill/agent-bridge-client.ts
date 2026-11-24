/**
 * In-page client for invoking Agent tools across the content bridge.
 */

import { AGENT_BRIDGE_SOURCE, AGENT_RESPONSE_SOURCE, type AgentToolMessage, type AgentToolResponseMessage } from '@shared/agent/agent-bridge'

import { executeInPageSandbox } from './live-code-runner'

/**
 * Call an extension tool from the page environment, awaiting bridge response.
 * Handles page_execute_script directly within the page sandbox.
 * @param tool Tool name (e.g. ext_scripts_list, ext_scripts_toggle, page_execute_script)
 * @param params Tool arguments
 * @param allowAll Whether Allow All mode was activated for this prompt cycle
 * @param timeoutMs Timeout in milliseconds (defaults to 60,000ms)
 * @returns Result object from the tool execution
 */
export async function callAgentTool(
  tool: string,
  params: Record<string, unknown> = {},
  allowAll = false,
  timeoutMs = 60_000
): Promise<{ ok: boolean; result?: unknown; error?: string }> {
  if (typeof window === 'undefined') {
    return { ok: false, error: 'Window context is unavailable.' }
  }

  // Handle in-page live code execution directly in page context
  if (tool === 'page_execute_script') {
    const code = typeof params.code === 'string' ? params.code : ''
    if (!code) {
      return { ok: false, error: 'Missing code parameter for page_execute_script.' }
    }
    const res = await executeInPageSandbox(code, document)
    return { ok: res.ok, result: res.result ?? res.logs, error: res.error }
  }

  return new Promise((resolve) => {
    const requestId = `agent_tool_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
    let timer: ReturnType<typeof setTimeout> | undefined

    function onMessage(event: MessageEvent): void {
      if (event.source !== window || !event.data || typeof event.data !== 'object') return
      const data = event.data as Partial<AgentToolResponseMessage>

      if (data.source === AGENT_RESPONSE_SOURCE && data.type === 'AGENT_TOOL_RESULT' && data.requestId === requestId) {
        if (timer) clearTimeout(timer)
        window.removeEventListener('message', onMessage)
        resolve(data.payload || { ok: false, error: 'Empty tool result payload.' })
      }
    }

    window.addEventListener('message', onMessage)
    window.postMessage(
      {
        source: AGENT_BRIDGE_SOURCE,
        type: 'AGENT_TOOL_CALL',
        requestId,
        payload: { tool, params, allowAll },
      } satisfies AgentToolMessage,
      window.location.origin
    )

    timer = setTimeout(() => {
      window.removeEventListener('message', onMessage)
      resolve({ ok: false, error: `Tool execution timed out after ${timeoutMs}ms.` })
    }, timeoutMs)
  })
}
