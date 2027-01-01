import { loadScriptKeyScriptsGroupsFromCache } from '@ext/shared/extension-storage'
import { loadMergedSkills } from '@ext/shared/extension-storage/skills-cache'
import { ensureExtensionLocalWorkers } from '@ext/shared/local-workers'
import { sendShellMessage } from '@ext/shared/messages'
import { hasStoredExtensionModelProfiles, loadExtensionModelProfilesStore } from '@ext/shared/model-profiles-vault'
import type { AgentLlmMessage, AgentLlmToolDefinition } from '@ext/shell/webmcp/agent-types'
import { isOperableWebMcpTabUrl } from '@ext/shell/webmcp/webmcp-support'
import type { WebMcpListedTool } from '@ext/shell/webmcp/webmcp-types'
import { AGENT_LLM_STREAM_PORT, type AgentLlmPortEvent, type AgentLlmPortRequest } from '@shared/agent/agent-bridge'
import { runUnifiedAgentLoop } from '@shared/agent/agent-loop'
import { generateBrowserAiTurn } from '@shared/agent/browser-ai-client'
import { generateBrowserLocalTurn } from '@shared/agent/browser-local-client'
import { embedTextsInCapabilityWorker } from '@shared/agent/capability-embedding-client'
import { rankCapabilitiesHybridAsync } from '@shared/agent/capability-retrieval'
import type { CapabilityItem } from '@shared/agent/capability-retrieval-types'
import { AGENT_EXTENSION_TOOLS, isExtensionAgentToolName } from '@shared/agent/extension-tools'
import { createLocalStartupProgressTracker } from '@shared/agent/local-startup-progress'
import { getActiveModelProfile } from '@shared/agent/model-profiles'
import { buildL1BoundaryPromptNotice, COMPACT_SYSTEM_PROMPT_BODY, resolveEffectivePromptMode } from '@shared/agent/system-prompt'
import { detectPrunedL2CapabilityBoundary } from '@shared/agent/task-complexity'
import { lookupToolCatalogEntry } from '@shared/agent/tool-catalog'
import { formatCompactToolSignature } from '@shared/agent/tool-code-parser'
import { executeMagkyDiscoverTools, MAGKY_DISCOVER_TOOL_DEFINITION, MAGKY_DISCOVER_TOOL_NAME } from '@shared/agent/tool-discovery'
import { selectActiveToolsAsync } from '@shared/agent/tool-pruning'
import type { AgentChatMessage, AgentCompletionResponse, AgentToolCall, AgentToolDefinition } from '@shared/agent/types'
import { currentLocale, t } from '@shared/i18n'
import type { AgentTraceToolExecution } from '@shared/logging/types'
import { maskSensitiveTokens } from '@shared/security/secret-rules'
import { buildSkillsSystemPrompt, matchSkillsForContext } from '@shared/skills/matcher'
import { buildManualSlashSkillPrompt, resolveDirectSlashSkillSubmission } from '@shared/skills/slash-command'
import { showCustomConfirm } from '@shared/ui/confirm-dialog'

import { loadAgentPrefs } from './agent-storage'
import { buildAgentSystemPrompt, filterToolsForAgent, fromLlmToolName, resolvePageToolsHint, shouldConfirmTool, toLlmToolName } from './agent-tools'

export type AgentUiMessage =
  | { id: string; kind: 'user'; text: string; createdAt: number }
  | { id: string; kind: 'assistant'; text: string; createdAt: number }
  | { id: string; kind: 'tool'; name: string; args: Record<string, unknown>; ok: boolean; summary: string; createdAt: number }

export type AgentLoopEvent =
  | { type: 'message'; message: AgentUiMessage }
  | {
      type: 'status'
      /** Short phase label shown in the Thinking card header (Codex-style). */
      text: string
      /** Optional longer description appended to the Thinking log body. */
      detail?: string
      /** Optional determinate/cold-start progress percentage (`0..100`), or `null` to clear. */
      progress?: number | null
    }
  | { type: 'done' }
  | { type: 'error'; message: string }

const SENSITIVE_EXTENSION_TOOLS = new Set([
  'ext_scripts_upsert',
  'ext_scripts_toggle',
  'ext_rules_upsert',
  'ext_rules_delete',
  'ext_config_update',
  'ext_skills_upsert',
  'ext_skills_toggle',
])

function uid(): string {
  return crypto.randomUUID()
}

function emitStatus(onEvent: (event: AgentLoopEvent) => void, text: string, detail?: string, progress?: number | null): void {
  onEvent({ type: 'status', text, detail, progress })
}

/**
 * List tools for a tab. Soft-fails to an empty list + diagnostic when WebMCP is unavailable
 * so the Agent can explain setup steps instead of aborting the turn.
 */
async function listToolsForTab(tabId: number): Promise<{ tools: WebMcpListedTool[]; pageToolsHint?: string }> {
  const response = await sendShellMessage({ type: 'WEBMCP_LIST_TOOLS', tabId })
  if (!response.ok) {
    return {
      tools: [],
      pageToolsHint: resolvePageToolsHint([], undefined, response.error ?? 'Failed to list WebMCP tools.'),
    }
  }
  if (!('webmcp' in response) || !response.webmcp) {
    return {
      tools: [],
      pageToolsHint: resolvePageToolsHint([], undefined, 'Failed to list WebMCP tools.'),
    }
  }
  if (!response.webmcp.ok || !response.webmcp.data) {
    return {
      tools: [],
      pageToolsHint: resolvePageToolsHint([], undefined, response.webmcp.message ?? 'Failed to list WebMCP tools.'),
    }
  }
  const payload = response.webmcp.data as {
    tools?: WebMcpListedTool[]
    pageToolsEnsure?: {
      attempted: boolean
      ok: boolean
      skippedReason?: string
      message?: string
      registered?: string[]
    }
  }
  const tools = payload.tools ?? []
  return {
    tools,
    pageToolsHint: resolvePageToolsHint(tools, payload.pageToolsEnsure),
  }
}

async function executeWebMcpToolForTab(tabId: number, name: string, args: Record<string, unknown>): Promise<unknown> {
  const response = await sendShellMessage({ type: 'WEBMCP_EXECUTE_TOOL', tabId, name, args })
  if (!response.ok) {
    throw new Error(response.error ?? `Failed to execute ${name}.`)
  }
  if (!('webmcp' in response) || !response.webmcp?.ok) {
    throw new Error('webmcp' in response ? (response.webmcp?.message ?? `Failed to execute ${name}.`) : `Failed to execute ${name}.`)
  }
  const payload = response.webmcp.data as { result?: unknown } | undefined
  return payload?.result
}

async function executeExtensionAgentTool(
  name: string,
  args: Record<string, unknown>,
  activeTabId?: number,
  activeHost?: string
): Promise<{ ok: boolean; result?: unknown; error?: string }> {
  let response: { ok?: boolean; data?: unknown; error?: string } | undefined

  switch (name) {
    case 'ext_scripts_list':
      response = (await sendShellMessage({ type: 'AGENT_SCRIPTS_LIST' })) as typeof response
      break
    case 'ext_scripts_get':
      response = (await sendShellMessage({ type: 'AGENT_SCRIPTS_GET', details: args })) as typeof response
      break
    case 'ext_scripts_toggle':
      response = (await sendShellMessage({ type: 'AGENT_SCRIPTS_TOGGLE', details: args })) as typeof response
      break
    case 'ext_scripts_upsert':
      response = (await sendShellMessage({ type: 'AGENT_SCRIPTS_UPSERT', details: args })) as typeof response
      break
    case 'ext_rules_list':
      response = (await sendShellMessage({ type: 'AGENT_RULES_LIST', details: args })) as typeof response
      break
    case 'ext_rules_upsert':
      response = (await sendShellMessage({ type: 'AGENT_RULES_UPSERT', details: args })) as typeof response
      break
    case 'ext_rules_delete':
      response = (await sendShellMessage({ type: 'AGENT_RULES_DELETE', details: args })) as typeof response
      break
    case 'ext_config_update':
      response = (await sendShellMessage({ type: 'AGENT_CONFIG_UPDATE', details: args })) as typeof response
      break
    case 'ext_skills_list':
      response = (await sendShellMessage({ type: 'AGENT_SKILLS_LIST' })) as typeof response
      break
    case 'ext_vault_list':
      response = (await sendShellMessage({ type: 'AGENT_VAULT_LIST' })) as typeof response
      break
    case 'ext_skills_get':
      response = (await sendShellMessage({ type: 'AGENT_SKILLS_GET', details: args })) as typeof response
      break
    case 'ext_skills_toggle':
      response = (await sendShellMessage({ type: 'AGENT_SKILLS_TOGGLE', details: args })) as typeof response
      break
    case 'ext_skills_upsert':
      response = (await sendShellMessage({ type: 'AGENT_SKILLS_UPSERT', details: args })) as typeof response
      break
    case 'ext_probe_diagnose':
      response = (await sendShellMessage({
        type: 'GET_PROBE_DIAGNOSTICS',
        details: {
          host: typeof args.host === 'string' && args.host.trim() ? args.host.trim() : activeHost,
          tabId: activeTabId,
        },
      })) as typeof response
      break
    case 'ext_wake_reset':
      response = (await sendShellMessage({
        type: 'RESET_WAKE_COOLDOWN',
        details: {
          key: typeof args.key === 'string' && args.key.trim() ? args.key.trim() : undefined,
        },
      })) as typeof response
      break
    case 'ext_open_admin':
      response = (await sendShellMessage({
        type: 'OPEN_ADMIN_PAGE',
        page: typeof args.page === 'string' && args.page ? args.page : 'admin.html#agents/models',
      })) as typeof response
      break
    case 'app_set_theme':
    case 'app_navigate':
    case 'page_navigate':
    case 'page_screenshot':
    case 'tabs_manage':
    case 'page_vision_analyze':
      response = (await sendShellMessage({
        type: 'AGENT_BROWSER_CONTROL',
        tool: name,
        details: args,
        tabId: activeTabId,
      })) as typeof response
      break
    default:
      return { ok: false, error: `Unknown extension tool: ${name}` }
  }

  if (!response?.ok) {
    return { ok: false, error: response?.error ?? `Tool ${name} failed.` }
  }
  return { ok: true, result: response.data ?? { ok: true } }
}

function toLegacyMessages(messages: AgentChatMessage[]): AgentLlmMessage[] {
  const out: AgentLlmMessage[] = []
  let i = 0
  while (i < messages.length) {
    const msg = messages[i]!
    if (msg.role === 'system' || msg.role === 'user') {
      out.push({ role: msg.role, text: msg.content ?? '' })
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
        return { name: tc.function.name, args, ...(tc.thoughtSignature ? { thoughtSignature: tc.thoughtSignature } : {}) }
      })
      const toolResults: NonNullable<AgentLlmMessage['toolResults']> = []
      let j = i + 1
      while (j < messages.length && messages[j]!.role === 'tool') {
        const tm = messages[j]!
        let result: unknown = tm.content ?? null
        if (typeof tm.content === 'string') {
          try {
            result = JSON.parse(tm.content)
          } catch {
            result = tm.content
          }
        }
        toolResults.push({ name: tm.name ?? 'tool', result })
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
  return tools.map((t) => ({ name: t.function.name, description: t.function.description, parameters: t.function.parameters }))
}

async function generateSidepanelTurn(input: {
  messages: AgentChatMessage[]
  tools?: AgentToolDefinition[]
  onDelta: (delta: string) => void
  signal?: AbortSignal
}): Promise<AgentCompletionResponse> {
  const requestId = uid()

  // Prefer background streaming port so OpenAI-compatible models stream natively
  if (typeof chrome !== 'undefined' && typeof chrome.runtime?.connect === 'function') {
    return new Promise<AgentCompletionResponse>((resolve, reject) => {
      let port: chrome.runtime.Port | null = null
      let settled = false

      const cleanup = (): void => {
        input.signal?.removeEventListener('abort', onAbort)
        try {
          port?.disconnect()
        } catch {
          // Ignore
        }
        port = null
      }

      const onAbort = (): void => {
        if (settled) return
        settled = true
        try {
          port?.postMessage({ type: 'abort', requestId } satisfies AgentLlmPortRequest)
        } catch {
          // Ignore
        }
        cleanup()
        reject(new DOMException('Aborted', 'AbortError'))
      }

      if (input.signal?.aborted) {
        reject(new DOMException('Aborted', 'AbortError'))
        return
      }

      try {
        port = chrome.runtime.connect({ name: AGENT_LLM_STREAM_PORT })
      } catch (err) {
        reject(err instanceof Error ? err : new Error(String(err)))
        return
      }

      port.onMessage.addListener((event: AgentLlmPortEvent) => {
        if (!event || event.requestId !== requestId) return
        if (event.type === 'delta') {
          input.onDelta(event.delta)
          return
        }
        if (event.type === 'done') {
          if (settled) return
          settled = true
          cleanup()
          resolve(event.response)
          return
        }
        if (event.type === 'error') {
          if (settled) return
          settled = true
          cleanup()
          reject(new Error(event.error))
        }
      })

      port.onDisconnect.addListener(() => {
        if (settled) return
        settled = true
        cleanup()
        reject(new Error('Background LLM stream disconnected.'))
      })

      input.signal?.addEventListener('abort', onAbort, { once: true })
      port.postMessage({
        type: 'start',
        requestId,
        messages: input.messages,
        tools: input.tools,
      } satisfies AgentLlmPortRequest)
    })
  }

  // Fallback RPC (e.g. unit tests / non-streaming environments)
  const response = await sendShellMessage({
    type: 'AGENT_LLM_GENERATE',
    requestId,
    messages: toLegacyMessages(input.messages),
    tools: toLegacyTools(input.tools),
  })
  if (!response.ok || !('agentLlm' in response) || !response.agentLlm) {
    throw new Error(!response.ok ? (response.error ?? 'LLM request failed.') : 'LLM request failed.')
  }
  const { content, toolCalls, emptyReason } = response.agentLlm
  if (content) {
    input.onDelta(content)
  }
  const mappedCalls: AgentToolCall[] | undefined = toolCalls?.map((call, idx) => ({
    id: `call_${Date.now()}_${idx}`,
    type: 'function',
    function: { name: call.name, arguments: JSON.stringify(call.args ?? {}) },
    ...(call.thoughtSignature ? { thoughtSignature: call.thoughtSignature } : {}),
  }))
  return {
    text: content ?? '',
    toolCalls: mappedCalls && mappedCalls.length > 0 ? mappedCalls : undefined,
    emptyReason,
  }
}

/**
 * Run a multi-turn agent loop for a user message against the active tab.
 * Powered by the unified shared Agent Core with both WebMCP and Agent-maintained script tools.
 * @param input Loop parameters
 */
export async function runAgentLoop(input: {
  tabId: number
  tabUrl: string
  userText: string
  signal?: AbortSignal
  /** When true, the caller already rendered/updated the user message. */
  skipUserMessageEvent?: boolean
  onEvent: (event: AgentLoopEvent) => void
}): Promise<void> {
  const prefs = await loadAgentPrefs()
  const host = (() => {
    try {
      return new URL(input.tabUrl).hostname
    } catch {
      return ''
    }
  })()

  if (!input.skipUserMessageEvent) {
    input.onEvent({
      type: 'message',
      message: { id: uid(), kind: 'user', text: input.userText, createdAt: Date.now() },
    })
  }

  const isWebMcpTab = isOperableWebMcpTabUrl(input.tabUrl)
  if (isWebMcpTab) {
    emitStatus(input.onEvent, 'Connecting to page…', 'Checking the active tab and discovering WebMCP tools.')
  } else {
    emitStatus(input.onEvent, 'Using extension tools', 'Active tab does not host WebMCP tools; extension tools remain active.')
  }
  const listed = isWebMcpTab ? await listToolsForTab(input.tabId) : { tools: [] as WebMcpListedTool[] }
  const webMcpTools = filterToolsForAgent(listed.tools, prefs)
  const toolCount = webMcpTools.length
  emitStatus(
    input.onEvent,
    toolCount > 0 ? `Found ${toolCount} page tool${toolCount === 1 ? '' : 's'}` : 'Using script & extension tools',
    toolCount > 0
      ? `Ready to use ${toolCount} WebMCP tool${toolCount === 1 ? '' : 's'} + ${AGENT_EXTENSION_TOOLS.length} script maintenance tools.`
      : listed.pageToolsHint
        ? `No WebMCP tools listed (${listed.pageToolsHint}). Script maintenance tools remain available.`
        : 'No WebMCP tools are registered on this page right now; script maintenance tools remain available.'
  )

  const webMcpDefs: AgentToolDefinition[] = webMcpTools.slice(0, 32).map((tool) => ({
    type: 'function',
    function: {
      name: toLlmToolName(tool.name),
      description: tool.description ?? tool.name,
      parameters: tool.inputSchema ?? { type: 'object', properties: {} },
    },
  }))

  const activeProfile = (await hasStoredExtensionModelProfiles()) ? getActiveModelProfile(await loadExtensionModelProfilesStore()) : null
  const isBrowserAi = activeProfile?.config.provider === 'browser-ai'
  const isBrowserLocal = activeProfile?.config.provider === 'browser-local'
  if (isBrowserLocal) {
    ensureExtensionLocalWorkers()
  }

  const allSkills = await loadMergedSkills().catch(() => [])
  const scriptGroups = await loadScriptKeyScriptsGroupsFromCache().catch(() => [])
  const promptMode = resolveEffectivePromptMode(activeProfile?.config)
  const isCompactPrompt = promptMode === 'compact'

  const directSlash = resolveDirectSlashSkillSubmission(
    input.userText,
    allSkills.map((s) => ({
      id: s.id,
      name: s.name,
      description: s.description,
      sourceType: s.source.type,
      allowManual: s.triggers?.allowManual !== false,
      enabled: s.enabled,
      skill: s,
    }))
  )
  const effectiveUserPrompt = directSlash
    ? buildManualSlashSkillPrompt(directSlash.skill.name, directSlash.trailingPrompt, input.tabUrl || '', currentLocale() === 'zh')
    : input.userText

  const matchedSkills = directSlash
    ? [{ skill: directSlash.skill.skill, score: 100, reasons: ['explicit' as const] }]
    : matchSkillsForContext(allSkills, {
        url: input.tabUrl,
        userText: effectiveUserPrompt,
        toolNames: webMcpTools.map((tool) => tool.name),
        maxMatched: isCompactPrompt ? 2 : 3,
      })
  const skillsPrompt = buildSkillsSystemPrompt(matchedSkills, directSlash ? 'full' : isCompactPrompt ? 'compact' : 'full')
  if (matchedSkills.length > 0) {
    emitStatus(
      input.onEvent,
      `Matched ${matchedSkills.length} skill${matchedSkills.length === 1 ? '' : 's'}`,
      `Active Skills: ${matchedSkills.map((m) => m.skill.name).join(', ')}`
    )
  }

  const allTools: AgentToolDefinition[] = [...AGENT_EXTENSION_TOOLS, ...webMcpDefs, MAGKY_DISCOVER_TOOL_DEFINITION]
  const effectiveTools: AgentToolDefinition[] = isCompactPrompt
    ? allTools.filter((tool) => {
        const meta = lookupToolCatalogEntry(tool.function.name)
        return !meta || meta.tier === 'L1'
      })
    : allTools
  const discoveredToolNames = new Set<string>()
  const effectiveToolByName = new Map<string, AgentToolDefinition>(effectiveTools.map((tool) => [tool.function.name, tool]))
  ensureExtensionLocalWorkers()
  const prunedSelection = await selectActiveToolsAsync({
    query: effectiveUserPrompt,
    availableTools: effectiveTools,
    isCompactModel: isCompactPrompt,
    discoveredToolNames,
    embedTexts: embedTextsInCapabilityWorker,
  })
  const getActiveTurnTools = (): AgentToolDefinition[] => {
    const out = [...prunedSelection.tools]
    const present = new Set(out.map((t) => t.function.name))
    // Ensure every tool advertised in capabilityBlock is always callable on Turn 1.
    for (const item of retrieved.items) {
      if (item.kind !== 'tool' || present.has(item.name)) continue
      const def = effectiveToolByName.get(item.name)
      if (def) {
        out.push(def)
        present.add(item.name)
      }
    }
    for (const name of discoveredToolNames) {
      if (present.has(name)) continue
      const def = effectiveToolByName.get(name)
      if (def) {
        out.push(def)
        present.add(name)
      }
    }
    return out
  }
  const toolByName = effectiveToolByName
  const capabilityItems: CapabilityItem[] = [
    ...effectiveTools.map<CapabilityItem>((tool) => {
      const meta = lookupToolCatalogEntry(tool.function.name)
      return {
        id: `tool:${tool.function.name}`,
        kind: 'tool',
        name: tool.function.name,
        description: tool.function.description || tool.function.name,
        ...(meta ? { aliases: meta.aliases, detail: `${meta.priority} ${meta.tier}` } : {}),
      }
    }),
    ...allSkills
      .filter((s) => s.enabled !== false)
      .map<CapabilityItem>((s) => ({
        id: `skill:${s.id}`,
        kind: 'skill',
        name: s.name,
        description: s.description || s.name,
        detail: s.triggers?.matches?.join(' '),
      })),
    ...scriptGroups.flatMap((group) =>
      group.scripts.map<CapabilityItem>((s) => ({
        id: `script:${group.scriptKey}/${s.file}`,
        kind: 'script',
        name: s.name || s.file,
        description: s.description || s.file,
        detail: `${s.file} ${group.primaryServiceLabel}`,
      }))
    ),
  ]

  const retrieved = await rankCapabilitiesHybridAsync({
    query: effectiveUserPrompt,
    items: capabilityItems,
    topK: isCompactPrompt ? 6 : 12,
    deps: {
      embedTexts: embedTextsInCapabilityWorker,
    },
  })
  const capabilityBlock =
    retrieved.items.length > 0
      ? [
          `## Relevant Capabilities (${retrieved.usedEmbedding ? 'BM25 + Embedding' : 'BM25'})`,
          ...retrieved.items.map((item) => {
            const toolDef = item.kind === 'tool' ? toolByName.get(item.name) : undefined
            const label = toolDef && isCompactPrompt ? formatCompactToolSignature(toolDef) : item.name
            return `- [${item.kind}] ${label}: ${item.description.slice(0, isCompactPrompt ? 90 : 140)}`
          }),
        ].join('\n')
      : ''

  const l1BoundaryNotice = isCompactPrompt ? buildL1BoundaryPromptNotice(detectPrunedL2CapabilityBoundary(effectiveUserPrompt)) : ''
  const baseSystemPrompt = isCompactPrompt
    ? [COMPACT_SYSTEM_PROMPT_BODY, `Current URL: ${input.tabUrl || 'unknown'}.`, listed.pageToolsHint || '', l1BoundaryNotice].filter(Boolean).join('\n')
    : buildAgentSystemPrompt(
        input.tabUrl,
        prefs.byHost?.[host],
        webMcpTools.map((tool) => tool.name),
        listed.pageToolsHint
      )
  const fullSystemPrompt = [baseSystemPrompt, capabilityBlock, skillsPrompt].filter(Boolean).join('\n\n')
  const messages: AgentChatMessage[] = [
    {
      role: 'system',
      content: fullSystemPrompt,
    },
    { role: 'user', content: effectiveUserPrompt },
  ]

  const traceStartedAt = Date.now()
  const traceToolExecutions: AgentTraceToolExecution[] = []
  let traceAssistantText = ''
  let traceError: string | undefined

  const isZhLocale = currentLocale() === 'zh' || currentLocale() === 'cht'

  const turnGenerator = isBrowserAi
    ? async (turnInput: { messages: AgentChatMessage[]; tools?: AgentToolDefinition[]; onDelta: (delta: string) => void; signal?: AbortSignal }) => {
        const tracker = createLocalStartupProgressTracker({
          provider: 'browser-ai',
          isZh: isZhLocale,
          onUpdate: ({ label, detail, percent }) => emitStatus(input.onEvent, label, detail, percent),
        })
        try {
          return await generateBrowserAiTurn({
            messages: turnInput.messages,
            tools: turnInput.tools,
            onDelta: tracker.wrapOnDelta(turnInput.onDelta),
            signal: turnInput.signal,
            onStatusChange: tracker.onBrowserAiStatus,
          })
        } finally {
          tracker.stop()
        }
      }
    : isBrowserLocal
      ? async (turnInput: { messages: AgentChatMessage[]; tools?: AgentToolDefinition[]; onDelta: (delta: string) => void; signal?: AbortSignal }) => {
          const tracker = createLocalStartupProgressTracker({
            provider: 'browser-local',
            isZh: isZhLocale,
            onUpdate: ({ label, detail, percent }) => emitStatus(input.onEvent, label, detail, percent),
          })
          try {
            return await generateBrowserLocalTurn({
              modelId: activeProfile?.config.model,
              messages: turnInput.messages,
              tools: turnInput.tools,
              onDelta: tracker.wrapOnDelta(turnInput.onDelta),
              signal: turnInput.signal,
              onProgress: tracker.onBrowserLocalProgress,
            })
          } finally {
            tracker.stop()
          }
        }
      : generateSidepanelTurn

  await runUnifiedAgentLoop({
    messages,
    tools: prunedSelection.tools,
    getTools: getActiveTurnTools,
    signal: input.signal,
    generateTurn: turnGenerator,
    executeTool: async (call, args) => {
      const llmName = call.function.name

      // 0. Dynamic on-demand tool discovery (unlocks matches for the next round)
      if (llmName === MAGKY_DISCOVER_TOOL_NAME) {
        const discovered = executeMagkyDiscoverTools(args, effectiveTools)
        if (discovered.ok) {
          for (const name of discovered.discoveredToolNames) {
            discoveredToolNames.add(name)
          }
          return { ok: true, result: discovered }
        }
        return { ok: false, error: discovered.error }
      }

      // 1. Extension & Agent-maintained Web Script tools
      if (isExtensionAgentToolName(llmName)) {
        const needsConfirm =
          SENSITIVE_EXTENSION_TOOLS.has(llmName) || (llmName === 'tabs_manage' && args.action === 'close') || (llmName === 'page_navigate' && args.action === 'goto')
        if (prefs.global?.confirmBeforeWriteTools !== false && needsConfirm) {
          emitStatus(input.onEvent, 'Waiting for confirmation…', `Confirm whether to run “${llmName}”.`)
          const ok = await showCustomConfirm({
            title: t('common.confirm'),
            message: `Execute tool "${llmName}"?\n\n${maskSensitiveTokens(JSON.stringify(args, null, 2))}`,
            confirmLabel: t('common.confirm'),
            cancelLabel: t('common.cancel'),
            danger: true,
          })
          if (!ok) {
            return { ok: false, error: 'Cancelled by user.' }
          }
        }
        return executeExtensionAgentTool(llmName, args, input.tabId, host || undefined)
      }

      // 2. WebMCP page tools
      const canonical = fromLlmToolName(llmName, webMcpTools)
      if (!canonical) {
        return { ok: false, error: `Unknown tool: ${llmName}` }
      }

      const toolMeta = webMcpTools.find((tool) => tool.name === canonical)
      if (shouldConfirmTool(toolMeta, prefs)) {
        emitStatus(input.onEvent, 'Waiting for confirmation…', `Confirm whether to run “${canonical}”.`)
        const ok = await showCustomConfirm({
          title: t('common.confirm'),
          message: `Execute tool "${canonical}"?\n\n${maskSensitiveTokens(JSON.stringify(args, null, 2))}`,
          confirmLabel: t('common.confirm'),
          cancelLabel: t('common.cancel'),
          danger: true,
        })
        if (!ok) {
          return { ok: false, error: 'Cancelled by user.' }
        }
      }

      try {
        const result = await executeWebMcpToolForTab(input.tabId, canonical, args)
        return { ok: true, result }
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) }
      }
    },
    onEvent: (event) => {
      switch (event.type) {
        case 'status':
          emitStatus(input.onEvent, event.text, event.detail)
          break
        case 'assistant':
          traceAssistantText = event.text
          input.onEvent({
            type: 'message',
            message: { id: uid(), kind: 'assistant', text: event.text, createdAt: Date.now() },
          })
          break
        case 'tool_end': {
          const canonical = fromLlmToolName(event.name, webMcpTools) ?? event.name
          traceToolExecutions.push({
            name: canonical,
            args: event.args,
            ok: event.ok,
            outputPreview: event.summary,
            durationMs: 0,
          })
          // Keep tool execution details inside the collapsible Thinking card & Agent trace logs
          // instead of cluttering the user-facing chat stream with standalone tool bubbles.
          break
        }
        case 'error':
          traceError = event.message
          input.onEvent({ type: 'error', message: event.message })
          break
        case 'done':
          void sendShellMessage({
            type: 'APPEND_AGENT_TRACE',
            trace: {
              domain: 'extension',
              source: 'extension-sidepanel',
              status: traceError ? 'error' : 'success',
              durationMs: Math.max(0, Date.now() - traceStartedAt),
              pathname: input.tabUrl,
              userPrompt: input.userText,
              matchedSkills: matchedSkills.map((m) => m.skill.name),
              toolNames: [...new Set(traceToolExecutions.map((item) => item.name))],
              toolExecutions: traceToolExecutions,
              visibleContent: traceAssistantText || undefined,
              ...(traceError ? { error: traceError } : {}),
            },
          }).catch(() => undefined)
          input.onEvent({ type: 'done' })
          break
      }
    },
  })
}
