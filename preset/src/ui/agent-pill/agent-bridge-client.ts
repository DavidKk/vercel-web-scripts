/**
 * In-page client for invoking Agent tools, streaming LLM turns, and calling WebMCP
 * across the extension content bridge — without exposing API keys to the page world.
 */

import {
  AGENT_BRIDGE_SOURCE,
  AGENT_RESPONSE_SOURCE,
  type AgentLlmStreamAbortMessage,
  type AgentLlmStreamEventMessage,
  type AgentLlmStreamStartMessage,
  type AgentPermissionAckMessage,
  type AgentPermissionDecisionMessage,
  type AgentToolMessage,
  type AgentToolResponseMessage,
  type AgentWebMcpExecuteRequestMessage,
  type AgentWebMcpListRequestMessage,
  type AgentWebMcpResponseMessage,
} from '@shared/agent/agent-bridge'
import type { AgentChatMessage, AgentCompletionResponse, AgentToolDefinition } from '@shared/agent/types'

import { executeInPageSandbox } from './live-code-runner'

declare const __EXTENSION_IS_STORE_BUILD__: boolean | undefined
const IS_STORE_BUILD = typeof __EXTENSION_IS_STORE_BUILD__ === 'boolean' && __EXTENSION_IS_STORE_BUILD__ === true

export interface ListedPageWebMcpTool {
  name: string
  description?: string
  inputSchema?: Record<string, unknown>
  provider?: string
  readOnlyHint?: boolean
  /** Where the tool was discovered so execution routes cleanly. */
  source?: 'bridge' | 'direct'
}

interface WebMcpModelContextLike {
  listTools?: () => Promise<unknown[]> | unknown[]
  getTools?: () => Promise<unknown[]> | unknown[]
  executeTool?: (nameOrTool: string | Record<string, unknown>, args: unknown) => Promise<unknown> | unknown
}

function getDirectWebMcpContexts(): {
  testing: WebMcpModelContextLike | null
  navCtx: WebMcpModelContextLike | null
  docCtx: WebMcpModelContextLike | null
} {
  const nav = typeof navigator !== 'undefined' ? (navigator as unknown as { modelContextTesting?: WebMcpModelContextLike; modelContext?: WebMcpModelContextLike }) : undefined
  const doc = typeof document !== 'undefined' ? (document as unknown as { modelContext?: WebMcpModelContextLike }) : undefined
  return {
    testing: nav?.modelContextTesting ?? null,
    navCtx: nav?.modelContext ?? null,
    docCtx: doc?.modelContext ?? null,
  }
}

function toolPriority(tool: ListedPageWebMcpTool): number {
  if (tool.name.startsWith('vws.page.')) return 2
  if (tool.name.startsWith('vws.')) return 0
  return 1
}

function normalizeDirectTool(raw: unknown): ListedPageWebMcpTool | null {
  if (!raw || typeof raw !== 'object') return null
  const rec = raw as {
    name?: unknown
    description?: unknown
    inputSchema?: unknown
    annotations?: { readOnlyHint?: unknown; readOnly?: unknown }
    readOnlyHint?: unknown
  }
  const name = typeof rec.name === 'string' ? rec.name.trim() : ''
  if (!name) return null
  const readOnlyHint = rec.annotations?.readOnlyHint === true || rec.annotations?.readOnly === true || rec.readOnlyHint === true
  return {
    name,
    description: typeof rec.description === 'string' ? rec.description : undefined,
    inputSchema: rec.inputSchema && typeof rec.inputSchema === 'object' ? (rec.inputSchema as Record<string, unknown>) : undefined,
    provider: name.startsWith('vws.') ? 'magickmonkey' : 'native',
    readOnlyHint,
    source: 'direct',
  }
}

function getLivePageScopeTools(): Array<{
  name: string
  description?: string
  inputSchema?: Record<string, unknown>
  annotations?: { readOnlyHint?: boolean }
  execute?: (args: Record<string, unknown>) => unknown
}> {
  const scopes = (globalThis as Record<string, unknown>).__VWS_LIVE_PAGE_SCOPES__
  if (!(scopes instanceof Map)) return []
  const byName = new Map<
    string,
    {
      name: string
      description?: string
      inputSchema?: Record<string, unknown>
      annotations?: { readOnlyHint?: boolean }
      execute?: (args: Record<string, unknown>) => unknown
    }
  >()
  for (const tools of scopes.values()) {
    if (!Array.isArray(tools)) continue
    for (const tool of tools) {
      if (tool && typeof tool === 'object' && typeof (tool as { name?: unknown }).name === 'string') {
        byName.set(
          (tool as { name: string }).name,
          tool as {
            name: string
            description?: string
            inputSchema?: Record<string, unknown>
            annotations?: { readOnlyHint?: boolean }
            execute?: (args: Record<string, unknown>) => unknown
          }
        )
      }
    }
  }
  return Array.from(byName.values())
}

/**
 * Probe WebMCP tools directly inside the current page context
 * (works even when extension userScripts, content bridge, or Chrome WebMCP flag is unavailable).
 */
export async function listDirectPageWebMcpTools(): Promise<ListedPageWebMcpTool[]> {
  const byName = new Map<string, ListedPageWebMcpTool>()
  try {
    const { testing, navCtx, docCtx } = getDirectWebMcpContexts()
    let rawTools: unknown[] | null = null
    if (typeof testing?.listTools === 'function') {
      rawTools = await testing.listTools()
    } else if (typeof navCtx?.getTools === 'function') {
      rawTools = await navCtx.getTools()
    } else if (typeof docCtx?.getTools === 'function') {
      rawTools = await docCtx.getTools()
    }
    if (Array.isArray(rawTools)) {
      for (const t of rawTools.map(normalizeDirectTool)) {
        if (t) byName.set(t.name, t)
      }
    }
  } catch {
    // Fall through to live in-memory page tools
  }
  for (const live of getLivePageScopeTools()) {
    if (byName.has(live.name)) continue
    byName.set(live.name, {
      name: live.name,
      description: live.description,
      inputSchema: live.inputSchema,
      provider: live.name.startsWith('vws.') || live.name.startsWith('mm_') ? 'magickmonkey' : 'native',
      readOnlyHint: live.annotations?.readOnlyHint === true,
      source: 'direct',
    })
  }
  return Array.from(byName.values())
}

/**
 * Execute a WebMCP tool directly inside the current page context.
 */
export async function executeDirectPageWebMcpTool(name: string, args: Record<string, unknown>): Promise<{ ok: boolean; result?: unknown; error?: string }> {
  const parse = (value: unknown): unknown => {
    if (typeof value === 'string') {
      try {
        return JSON.parse(value)
      } catch {
        return value
      }
    }
    return value
  }
  const wrapResult = (raw: unknown): { ok: boolean; result?: unknown; error?: string } => {
    const parsed = parse(raw)
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) && (parsed as { ok?: unknown }).ok === false) {
      const errField = (parsed as { error?: unknown; message?: unknown }).error
      const errMsg =
        typeof errField === 'string'
          ? errField
          : errField && typeof errField === 'object' && typeof (errField as { message?: unknown }).message === 'string'
            ? (errField as { message: string }).message
            : typeof (parsed as { message?: unknown }).message === 'string'
              ? (parsed as { message: string }).message
              : `Tool "${name}" returned ok: false`
      return { ok: false, result: parsed, error: errMsg }
    }
    return { ok: true, result: parsed }
  }

  try {
    const liveMatch = getLivePageScopeTools().find((t) => t.name === name && typeof t.execute === 'function')
    if (liveMatch?.execute) {
      const result = await liveMatch.execute(args ?? {})
      return wrapResult(result)
    }
    const invokeModelContext = async (ctx: WebMcpModelContextLike | null): Promise<{ hit: true; result: unknown } | null> => {
      if (!ctx) return null
      let found: Record<string, unknown> | null = null
      if (typeof ctx.getTools === 'function') {
        const listed = await ctx.getTools()
        if (Array.isArray(listed)) {
          const match = listed.find((item) => item && typeof item === 'object' && (item as { name?: unknown }).name === name)
          if (match) {
            found = match as Record<string, unknown>
          }
        }
      }
      if (typeof ctx.executeTool === 'function') {
        if (found) {
          try {
            return { hit: true, result: await ctx.executeTool(found, args ?? {}) }
          } catch (error) {
            if (!(error instanceof TypeError)) {
              throw error
            }
          }
        }
        try {
          return { hit: true, result: await ctx.executeTool(name, args ?? {}) }
        } catch (error) {
          if (!(error instanceof TypeError) || !found || typeof found.execute !== 'function') {
            throw error
          }
        }
      }
      if (found && typeof found.execute === 'function') {
        return { hit: true, result: await (found.execute as (input: unknown) => Promise<unknown> | unknown)(args ?? {}) }
      }
      return null
    }

    const { testing, navCtx, docCtx } = getDirectWebMcpContexts()
    if (typeof testing?.executeTool === 'function') {
      const result = await testing.executeTool(name, JSON.stringify(args ?? {}))
      return wrapResult(result)
    }
    const navRes = await invokeModelContext(navCtx)
    if (navRes?.hit) {
      return wrapResult(navRes.result)
    }
    const docRes = await invokeModelContext(docCtx)
    if (docRes?.hit) {
      return wrapResult(docRes.result)
    }
    return { ok: false, error: `WebMCP executeTool unavailable for "${name}".` }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}

/**
 * Merge bridge-discovered and directly-probed WebMCP tools, deduplicated and
 * sorted by priority (`vws.{scriptKey}.*` → site-native WebMCP → `vws.page.*`).
 */
export function mergeAndPrioritizeWebMcpTools(bridgeTools: ListedPageWebMcpTool[], directTools: ListedPageWebMcpTool[]): ListedPageWebMcpTool[] {
  const byName = new Map<string, ListedPageWebMcpTool>()
  for (const tool of bridgeTools) {
    if (!tool?.name) continue
    byName.set(tool.name, { ...tool, source: 'bridge' })
  }
  for (const tool of directTools) {
    if (!tool?.name || byName.has(tool.name)) continue
    byName.set(tool.name, { ...tool, source: 'direct' })
  }
  return Array.from(byName.values()).sort((a, b) => toolPriority(a) - toolPriority(b))
}

function getTargetOrigin(): string {
  if (typeof window === 'undefined') return '*'
  return window.location.origin && window.location.origin !== 'null' ? window.location.origin : '*'
}

/**
 * Call an extension tool from the page environment, awaiting bridge response.
 * Handles page_execute_script directly within the page sandbox.
 * @param tool Tool name (e.g. ext_scripts_list, ext_scripts_toggle, page_execute_script)
 * @param params Tool arguments
 * @param allowAll Whether Allow All mode was activated for this prompt cycle
 * @param timeoutMs Timeout in milliseconds (defaults to 65,000ms)
 * @returns Result object from the tool execution
 */
export async function callAgentTool(
  tool: string,
  params: Record<string, unknown> = {},
  allowAll = false,
  timeoutMs = 65_000
): Promise<{ ok: boolean; result?: unknown; error?: string }> {
  if (typeof window === 'undefined') {
    return { ok: false, error: 'Window context is unavailable.' }
  }

  // Handle in-page live code execution directly in page context
  if (!IS_STORE_BUILD && tool === 'page_execute_script') {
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
      getTargetOrigin()
    )

    timer = setTimeout(() => {
      window.removeEventListener('message', onMessage)
      resolve({ ok: false, error: `Tool execution timed out after ${timeoutMs}ms.` })
    }, timeoutMs)
  })
}

/**
 * Stream a single LLM turn via the extension background Service Worker.
 * Resolves with `{ available: false }` quickly if no extension bridge responds.
 */
export async function streamAgentTurnViaBridge(input: {
  messages: AgentChatMessage[]
  tools?: AgentToolDefinition[]
  onDelta: (delta: string) => void
  signal?: AbortSignal
  connectTimeoutMs?: number
}): Promise<
  | { available: true; response: AgentCompletionResponse }
  | { available: true; onDeviceRequired: { provider: 'browser-ai' | 'browser-local'; model?: string } }
  | { available: false }
> {
  if (typeof window === 'undefined') {
    return { available: false }
  }

  const requestId = `agent_llm_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
  const targetOrigin = getTargetOrigin()
  const connectTimeoutMs = input.connectTimeoutMs ?? 600

  return new Promise((resolve, reject) => {
    let settled = false
    let receivedAnyEvent = false
    let connectTimer: ReturnType<typeof setTimeout> | undefined

    const cleanup = (): void => {
      if (connectTimer) clearTimeout(connectTimer)
      window.removeEventListener('message', onMessage)
      input.signal?.removeEventListener('abort', onAbort)
    }

    const onAbort = (): void => {
      if (settled) return
      settled = true
      cleanup()
      window.postMessage(
        {
          source: AGENT_BRIDGE_SOURCE,
          type: 'AGENT_LLM_STREAM_ABORT',
          requestId,
        } satisfies AgentLlmStreamAbortMessage,
        targetOrigin
      )
      reject(new DOMException('Aborted', 'AbortError'))
    }

    const onMessage = (event: MessageEvent): void => {
      if (event.source !== window || !event.data || typeof event.data !== 'object') return
      const data = event.data as Partial<AgentLlmStreamEventMessage>
      if (data.source !== AGENT_RESPONSE_SOURCE || data.type !== 'AGENT_LLM_STREAM_EVENT' || data.requestId !== requestId || !data.payload) {
        return
      }

      receivedAnyEvent = true
      if (connectTimer) {
        clearTimeout(connectTimer)
        connectTimer = undefined
      }

      if (data.payload.kind === 'ack') {
        return
      }
      if (data.payload.kind === 'delta') {
        input.onDelta(data.payload.delta)
        return
      }
      if (data.payload.kind === 'done') {
        if (settled) return
        settled = true
        cleanup()
        resolve({ available: true, response: data.payload.response })
        return
      }
      if (data.payload.kind === 'on_device_required') {
        if (settled) return
        settled = true
        cleanup()
        resolve({ available: true, onDeviceRequired: { provider: data.payload.provider, model: data.payload.model } })
        return
      }
      if (data.payload.kind === 'error') {
        if (settled) return
        settled = true
        cleanup()
        reject(new Error(data.payload.error))
      }
    }

    if (input.signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'))
      return
    }

    window.addEventListener('message', onMessage)
    input.signal?.addEventListener('abort', onAbort, { once: true })

    window.postMessage(
      {
        source: AGENT_BRIDGE_SOURCE,
        type: 'AGENT_LLM_STREAM_START',
        requestId,
        payload: {
          messages: input.messages,
          tools: input.tools,
        },
      } satisfies AgentLlmStreamStartMessage,
      targetOrigin
    )

    // Note: if the bridge responds with even a slow LLM, once we get the first chunk it won't hit this.
    // Wait up to connectTimeoutMs only for standalone detection when there's no extension at all.
    connectTimer = setTimeout(() => {
      if (receivedAnyEvent || settled) return
      // Give slow non-streaming providers (Gemini/Claude) a bit more patience? No: if extension is present
      // and request is running, we can still hear back only if we don't fall back on timeout prematurely.
      // Only treat as unavailable if we have never seen any bridge response in this environment.
      settled = true
      cleanup()
      resolve({ available: false })
    }, connectTimeoutMs)
  })
}

/**
 * List WebMCP tools registered on the current page via the extension background proxy,
 * merged with direct in-page WebMCP discovery so site-native WebMCP tools always work.
 */
export async function listPageWebMcpToolsViaBridge(timeoutMs = 3_500): Promise<ListedPageWebMcpTool[]> {
  if (typeof window === 'undefined') {
    return []
  }

  const directPromise = listDirectPageWebMcpTools()
  const requestId = `agent_wmcp_list_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
  const bridgePromise = new Promise<ListedPageWebMcpTool[]>((resolve) => {
    let timer: ReturnType<typeof setTimeout> | undefined

    const onMessage = (event: MessageEvent): void => {
      if (event.source !== window || !event.data || typeof event.data !== 'object') return
      const data = event.data as Partial<AgentWebMcpResponseMessage>
      if (data.source !== AGENT_RESPONSE_SOURCE || data.type !== 'AGENT_WEBMCP_RESULT' || data.requestId !== requestId) {
        return
      }
      if (timer) clearTimeout(timer)
      window.removeEventListener('message', onMessage)
      const payload = data.payload?.data as { tools?: ListedPageWebMcpTool[] } | undefined
      resolve(data.payload?.ok && Array.isArray(payload?.tools) ? payload.tools : [])
    }

    window.addEventListener('message', onMessage)
    window.postMessage(
      {
        source: AGENT_BRIDGE_SOURCE,
        type: 'AGENT_WEBMCP_LIST',
        requestId,
      } satisfies AgentWebMcpListRequestMessage,
      getTargetOrigin()
    )

    timer = setTimeout(() => {
      window.removeEventListener('message', onMessage)
      resolve([])
    }, timeoutMs)
  })

  const [directTools, bridgeTools] = await Promise.all([directPromise, bridgePromise])
  return mergeAndPrioritizeWebMcpTools(bridgeTools, directTools)
}

/**
 * Execute a WebMCP tool on the current page via the extension background proxy.
 */
export async function executePageWebMcpToolViaBridge(name: string, args: Record<string, unknown>, timeoutMs = 30_000): Promise<{ ok: boolean; result?: unknown; error?: string }> {
  if (typeof window === 'undefined') {
    return { ok: false, error: 'Window context is unavailable.' }
  }

  const requestId = `agent_wmcp_exec_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
  return new Promise((resolve) => {
    let timer: ReturnType<typeof setTimeout> | undefined

    const onMessage = (event: MessageEvent): void => {
      if (event.source !== window || !event.data || typeof event.data !== 'object') return
      const data = event.data as Partial<AgentWebMcpResponseMessage>
      if (data.source !== AGENT_RESPONSE_SOURCE || data.type !== 'AGENT_WEBMCP_RESULT' || data.requestId !== requestId) {
        return
      }
      if (timer) clearTimeout(timer)
      window.removeEventListener('message', onMessage)
      if (data.payload?.ok) {
        resolve({ ok: true, result: data.payload.data })
      } else {
        resolve({ ok: false, error: data.payload?.error ?? `Failed to execute ${name}` })
      }
    }

    window.addEventListener('message', onMessage)
    window.postMessage(
      {
        source: AGENT_BRIDGE_SOURCE,
        type: 'AGENT_WEBMCP_EXECUTE',
        requestId,
        payload: { name, args },
      } satisfies AgentWebMcpExecuteRequestMessage,
      getTargetOrigin()
    )

    timer = setTimeout(() => {
      window.removeEventListener('message', onMessage)
      resolve({ ok: false, error: `WebMCP tool ${name} timed out after ${timeoutMs}ms.` })
    }, timeoutMs)
  })
}

/**
 * Acknowledge ownership of an incoming cross-world approval prompt so bridge skips window.confirm.
 */
export function ackPermissionPrompt(requestId: string): void {
  if (typeof window === 'undefined') return
  window.postMessage(
    {
      source: AGENT_BRIDGE_SOURCE,
      type: 'AGENT_PERMISSION_ACK',
      requestId,
    } satisfies AgentPermissionAckMessage,
    getTargetOrigin()
  )
}

/**
 * Send user approval decision back to the extension content bridge.
 */
export function sendPermissionDecision(requestId: string, approved: boolean): void {
  if (typeof window === 'undefined') return
  window.postMessage(
    {
      source: AGENT_BRIDGE_SOURCE,
      type: 'AGENT_PERMISSION_DECISION',
      requestId,
      payload: { approved },
    } satisfies AgentPermissionDecisionMessage,
    getTargetOrigin()
  )
}
