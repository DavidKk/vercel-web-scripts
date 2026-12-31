/**
 * Single Background Agent Runtime Engine residing in the MV3 Service Worker.
 *
 * All Extension Agent runs (initiated from `<magky-agent-pill>`, Chrome Native Side Panel,
 * `<magky-agent-drawer>`, or background script wake prompts) execute here as the single source
 * of truth. UI views connect via `AGENT_RUNTIME_SYNC_PORT` as stateless subscribers:
 * closing any UI view (including Chrome's native Side Panel) NEVER aborts an in-flight run.
 */

import { isShellEnabledForTab, loadScriptKeyScriptsGroupsFromCache } from '@ext/shared/extension-storage'
import { loadMergedSkills } from '@ext/shared/extension-storage/skills-cache'
import { focusOrOpenExtensionPage } from '@ext/shared/focus-or-open-tab'
import { hasStoredExtensionModelProfiles, loadExtensionModelProfilesStore } from '@ext/shared/model-profiles-vault'
import { type AgentChatSession, type AgentChatSessionStore, createEmptySession, loadAgentSessionStore, saveAgentSessionStore } from '@ext/ui/sidepanel/agent-session-storage'
import { loadAgentPrefs } from '@ext/ui/sidepanel/agent-storage'
import { buildAgentSystemPrompt, filterToolsForAgent, fromLlmToolName, resolvePageToolsHint, shouldConfirmTool, toLlmToolName } from '@ext/ui/sidepanel/agent-tools'
import { type AgentTurnGeneratorInput, runUnifiedAgentLoop } from '@shared/agent/agent-loop'
import { PERMISSION_TIMEOUT_MS, SENSITIVE_AGENT_TOOLS } from '@shared/agent/agent-permission'
import { rankCapabilitiesHybridAsync } from '@shared/agent/capability-retrieval'
import type { CapabilityItem } from '@shared/agent/capability-retrieval-types'
import { AGENT_EXTENSION_TOOLS, IN_PAGE_SANDBOX_TOOL, isExtensionAgentToolName } from '@shared/agent/extension-tools'
import { getActiveModelProfile } from '@shared/agent/model-profiles'
import { streamOpenApiChat } from '@shared/agent/openapi-client'
import { getModelPreset } from '@shared/agent/presets'
import type { ActiveAgentRunSnapshot, AgentChatSessionSummary, AgentRuntimeClientCommand, AgentRuntimeServerEvent, AgentRuntimeUiMessage } from '@shared/agent/runtime-sync'
import { buildL1BoundaryPromptNotice, COMPACT_SYSTEM_PROMPT_BODY, isSmallModelConfig, resolveEffectivePromptMode } from '@shared/agent/system-prompt'
import { detectPrunedL2CapabilityBoundary, hasProfileCredentials, isCompactAgentProvider } from '@shared/agent/task-complexity'
import { lookupToolCatalogEntry } from '@shared/agent/tool-catalog'
import { formatCompactToolSignature } from '@shared/agent/tool-code-parser'
import { executeMagkyDiscoverTools, MAGKY_DISCOVER_TOOL_DEFINITION, MAGKY_DISCOVER_TOOL_NAME } from '@shared/agent/tool-discovery'
import { selectActiveToolsAsync } from '@shared/agent/tool-pruning'
import type { AgentChatMessage, AgentCompletionResponse, AgentToolCall, AgentToolDefinition, EphemeralAgentConfig } from '@shared/agent/types'
import { normalizeCapabilitySiteDomain, normalizeCapabilitySlug } from '@shared/capabilities/capability-metadata'
import { currentLocale } from '@shared/i18n'
import type { AgentTraceToolExecution } from '@shared/logging/types'
import { maskSensitiveTokens, redactSensitiveValue } from '@shared/security/secret-rules'
import { buildSkillsSystemPrompt, matchSkillsForContext } from '@shared/skills/matcher'
import { buildManualSlashSkillPrompt, resolveDirectSlashSkillSubmission } from '@shared/skills/slash-command'

import {
  handleAgentConfigUpdate,
  handleAgentRulesDelete,
  handleAgentRulesList,
  handleAgentRulesUpsert,
  handleAgentScriptsGet,
  handleAgentScriptsList,
  handleAgentScriptsToggle,
  handleAgentScriptsUpsert,
  type ScriptUpsertProvenanceContext,
} from './agent-extension-tools'
import { appendExtensionAgentTrace, initExtensionAgentLogStore } from './agent-log-store'
import { handleAgentSkillsGet, handleAgentSkillsList, handleAgentSkillsToggle, handleAgentSkillsUpsert } from './agent-skill-tools'
import { getProbeDiagnostics, resetWakeCooldown } from './agent-wake-store'
import { executeBackgroundBrowserTool } from './background-browser-tools'
import { getVaultStatus } from './vault-manager'
import { generateAgentLlmResponse } from './webmcp/agent-llm'
import { ensureOllamaOriginBypassRules } from './webmcp/agent-llm-ollama-origin-bypass'
import type { AgentLlmMessage, AgentLlmToolDefinition } from './webmcp/agent-types'
import { isOperableWebMcpTabUrl } from './webmcp/webmcp-support'
import { webMcpExecuteTool, webMcpListTools } from './webmcp/webmcp-tab-proxy'
import type { WebMcpListedTool } from './webmcp/webmcp-types'

declare const __EXTENSION_IS_STORE_BUILD__: boolean | undefined
const IS_STORE_BUILD = typeof __EXTENSION_IS_STORE_BUILD__ === 'boolean' && __EXTENSION_IS_STORE_BUILD__ === true

/** Interval in ms for keeping the MV3 Service Worker active while an Agent run is executing. */
const SW_KEEPALIVE_INTERVAL_MS = 20_000

/** Minimum interval in ms between streaming `run_updated` delta broadcasts to connected UI views. */
const STREAM_BROADCAST_THROTTLE_MS = 40

/** Maximum number of prior user/assistant turns included in multi-turn LLM context. */
const MAX_PRIOR_CONVERSATION_MESSAGES = 16

/**
 * Optional dependency overrides for unit testing `AgentRuntimeEngine` in isolation.
 */
export interface AgentRuntimeEngineTestOverrides {
  /** Optional custom LLM turn generator override */
  generateTurn?: (input: AgentTurnGeneratorInput) => Promise<AgentCompletionResponse>
  /** Optional custom extension tool executor override */
  executeExtensionTool?: (name: string, args: Record<string, unknown>, activeTabId?: number, activeHost?: string) => Promise<{ ok: boolean; result?: unknown; error?: string }>
  /** Optional custom WebMCP tool lister override */
  listTabWebMcpTools?: (tabId: number) => Promise<{ tools: WebMcpListedTool[]; pageToolsHint?: string }>
  /** Optional custom WebMCP tool executor override */
  executeTabWebMcpTool?: (tabId: number, canonicalName: string, args: Record<string, unknown>) => Promise<unknown>
}

interface ActiveRunContext {
  snapshot: ActiveAgentRunSnapshot
  abortController: AbortController
  donePromise: Promise<void>
  approvalId: string | null
  approvalResolver: ((approved: boolean) => void) | null
  deltaFlushTimer: ReturnType<typeof setTimeout> | null
}

const subscribers = new Set<chrome.runtime.Port>()
let currentRun: ActiveRunContext | null = null
let draftModeActive = false
let testOverrides: AgentRuntimeEngineTestOverrides | null = null

function uid(): string {
  return crypto.randomUUID()
}

function summarizeSessions(sessions: readonly AgentChatSession[]): AgentChatSessionSummary[] {
  return [...sessions]
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .map((s) => ({
      id: s.id,
      title: s.title,
      messageCount: s.messages.length,
      createdAt: s.createdAt,
      updatedAt: s.updatedAt,
    }))
}

function safePostToPort(port: chrome.runtime.Port, event: AgentRuntimeServerEvent): void {
  try {
    port.postMessage(event)
  } catch {
    subscribers.delete(port)
  }
}

function broadcastEvent(event: AgentRuntimeServerEvent): void {
  for (const port of Array.from(subscribers)) {
    safePostToPort(port, event)
  }
}

function cloneSnapshot(snap: ActiveAgentRunSnapshot): ActiveAgentRunSnapshot {
  return {
    ...snap,
    thinkingSteps: snap.thinkingSteps.map((step) => ({ ...step })),
    pendingApproval: snap.pendingApproval ? { ...snap.pendingApproval, params: { ...snap.pendingApproval.params } } : null,
  }
}

function broadcastRunUpdated(run: ActiveRunContext): void {
  if (run.deltaFlushTimer !== null) {
    clearTimeout(run.deltaFlushTimer)
    run.deltaFlushTimer = null
  }
  broadcastEvent({
    type: 'run_updated',
    activeRun: cloneSnapshot(run.snapshot),
  })
}

function scheduleThrottledRunUpdated(run: ActiveRunContext): void {
  if (run.deltaFlushTimer !== null) {
    return
  }
  run.deltaFlushTimer = setTimeout(() => {
    run.deltaFlushTimer = null
    if (currentRun === run) {
      broadcastEvent({
        type: 'run_updated',
        activeRun: cloneSnapshot(run.snapshot),
      })
    }
  }, STREAM_BROADCAST_THROTTLE_MS)
}

async function buildStateSyncEvent(storeOverride?: AgentChatSessionStore): Promise<AgentRuntimeServerEvent> {
  const store = storeOverride ?? (await loadAgentSessionStore())
  const effectiveActiveId = draftModeActive ? null : store.activeSessionId
  const activeSession = effectiveActiveId ? store.sessions.find((s) => s.id === effectiveActiveId) : undefined
  return {
    type: 'state_sync',
    activeRun: currentRun ? cloneSnapshot(currentRun.snapshot) : null,
    activeSessionId: effectiveActiveId,
    sessions: summarizeSessions(store.sessions),
    activeMessages: activeSession ? (activeSession.messages as AgentRuntimeUiMessage[]) : [],
  }
}

async function broadcastStateSync(storeOverride?: AgentChatSessionStore): Promise<void> {
  const event = await buildStateSyncEvent(storeOverride)
  broadcastEvent(event)
}

async function resolveActiveBrowserTab(): Promise<{ tabId: number | null; tabUrl: string }> {
  if (typeof chrome === 'undefined' || !chrome.tabs?.query) {
    return { tabId: null, tabUrl: '' }
  }
  try {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true })
    const tab = tabs[0]
    return {
      tabId: typeof tab?.id === 'number' ? tab.id : null,
      tabUrl: typeof tab?.url === 'string' ? tab.url : '',
    }
  } catch {
    return { tabId: null, tabUrl: '' }
  }
}

async function listToolsForTabDirect(tabId: number): Promise<{ tools: WebMcpListedTool[]; pageToolsHint?: string }> {
  if (testOverrides?.listTabWebMcpTools) {
    return testOverrides.listTabWebMcpTools(tabId)
  }
  const result = await webMcpListTools(tabId).catch((err) => ({
    ok: false as const,
    message: err instanceof Error ? err.message : String(err),
  }))
  if (!result.ok || !('data' in result) || !result.data) {
    return {
      tools: [],
      pageToolsHint: resolvePageToolsHint([], undefined, result.message ?? 'Failed to list WebMCP tools.'),
    }
  }
  const tools = result.data.tools ?? []
  return {
    tools,
    pageToolsHint: resolvePageToolsHint(tools, result.data.pageToolsEnsure),
  }
}

async function executeWebMcpToolDirect(tabId: number, canonical: string, args: Record<string, unknown>): Promise<unknown> {
  if (testOverrides?.executeTabWebMcpTool) {
    return testOverrides.executeTabWebMcpTool(tabId, canonical, args)
  }
  const res = await webMcpExecuteTool(tabId, canonical, args)
  if (!res.ok) {
    throw new Error(res.message ?? `Failed to execute ${canonical}.`)
  }
  return res.data?.result
}

async function executeInPageSandboxOnTab(tabId: number | null, code: string): Promise<{ ok: boolean; result?: unknown; error?: string }> {
  if (IS_STORE_BUILD) {
    return { ok: false, error: 'Unsupported tool.' }
  }
  if (tabId === null || typeof chrome === 'undefined' || !chrome.tabs?.sendMessage) {
    return { ok: false, error: 'No active HTTP(S) tab available for page_execute_script.' }
  }
  if (!(await isShellEnabledForTab(tabId))) {
    return { ok: false, error: 'Extension is disabled on this tab.' }
  }
  try {
    const response = (await chrome.tabs.sendMessage(tabId, {
      type: 'MAGICKMONKEY_RUN_PAGE_SANDBOX',
      payload: { code },
    })) as { ok?: boolean; result?: unknown; logs?: string[]; error?: string; modifiedCount?: number } | undefined
    if (!response) {
      return { ok: false, error: 'Content bridge did not respond on the target tab. Reload the tab and retry.' }
    }
    if (!response.ok) {
      return { ok: false, error: response.error ?? 'Sandbox script execution failed.' }
    }
    return {
      ok: true,
      result: {
        result: response.result,
        logs: response.logs ?? [],
        modifiedCount: response.modifiedCount ?? 0,
      },
    }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
}

async function executeExtensionToolDirect(
  name: string,
  args: Record<string, unknown>,
  activeTabId?: number,
  activeHost?: string,
  provenanceCtx?: ScriptUpsertProvenanceContext
): Promise<{ ok: boolean; result?: unknown; error?: string }> {
  if (testOverrides?.executeExtensionTool) {
    return testOverrides.executeExtensionTool(name, args, activeTabId, activeHost)
  }

  switch (name) {
    case 'ext_scripts_list': {
      const res = await handleAgentScriptsList()
      return res.ok ? { ok: true, result: res.data } : { ok: false, error: res.error }
    }
    case 'ext_scripts_get': {
      const res = await handleAgentScriptsGet(args as { scriptKey?: string; file?: string })
      return res.ok ? { ok: true, result: res.data } : { ok: false, error: res.error }
    }
    case 'ext_scripts_toggle': {
      const res = await handleAgentScriptsToggle(args as { scriptKey?: string; file?: string; enabled?: boolean })
      return res.ok ? { ok: true, result: res.data } : { ok: false, error: res.error }
    }
    case 'ext_scripts_upsert': {
      const res = await handleAgentScriptsUpsert(args as { scriptKey?: string; file?: string; content?: string; enabled?: boolean }, provenanceCtx)
      return res.ok ? { ok: true, result: res.data } : { ok: false, error: res.error }
    }
    case 'ext_rules_list': {
      const res = await handleAgentRulesList(args as { scriptKey?: string })
      return res.ok ? { ok: true, result: res.data } : { ok: false, error: res.error }
    }
    case 'ext_rules_upsert': {
      const res = await handleAgentRulesUpsert(args as Parameters<typeof handleAgentRulesUpsert>[0])
      return res.ok ? { ok: true, result: res.data } : { ok: false, error: res.error }
    }
    case 'ext_rules_delete': {
      const res = await handleAgentRulesDelete(args as Parameters<typeof handleAgentRulesDelete>[0])
      return res.ok ? { ok: true, result: res.data } : { ok: false, error: res.error }
    }
    case 'ext_config_update': {
      const res = await handleAgentConfigUpdate(args as { key?: string; value?: string })
      return res.ok ? { ok: true, result: res.data } : { ok: false, error: res.error }
    }
    case 'ext_skills_list': {
      const res = await handleAgentSkillsList()
      return res.ok ? { ok: true, result: res.data } : { ok: false, error: res.error }
    }
    case 'ext_vault_list': {
      const status = await getVaultStatus()
      const summary =
        status.items.length > 0
          ? `${status.items.length} Vault credential(s) (${status.state}): ${status.items.map((i) => `${i.key} [${i.type}] -> ${i.allowedHosts.join(', ')}`).join('; ')}.`
          : `0 Vault credentials (${status.state}). Direct user to Extension Admin -> Vault (admin.html#vault) to add credentials.`
      return {
        ok: true,
        result: {
          state: status.state,
          count: status.items.length,
          summary,
          items: status.items,
        },
      }
    }
    case 'ext_skills_get': {
      const res = await handleAgentSkillsGet(args as { id?: string; filename?: string })
      return res.ok ? { ok: true, result: res.data } : { ok: false, error: res.error }
    }
    case 'ext_skills_toggle': {
      const res = await handleAgentSkillsToggle(args as { id?: string; enabled?: boolean })
      return res.ok ? { ok: true, result: res.data } : { ok: false, error: res.error }
    }
    case 'ext_skills_upsert': {
      const res = await handleAgentSkillsUpsert(args as Parameters<typeof handleAgentSkillsUpsert>[0])
      return res.ok ? { ok: true, result: res.data } : { ok: false, error: res.error }
    }
    case 'ext_probe_diagnose': {
      const data = await getProbeDiagnostics({
        host: typeof args.host === 'string' && args.host.trim() ? args.host.trim() : activeHost,
        tabId: activeTabId,
      })
      return { ok: true, result: data }
    }
    case 'ext_wake_reset': {
      const data = await resetWakeCooldown(typeof args.key === 'string' && args.key.trim() ? args.key.trim() : undefined)
      return { ok: true, result: data }
    }
    case 'ext_open_admin': {
      const page = typeof args.page === 'string' && args.page ? args.page : 'admin.html#agents/models'
      await focusOrOpenExtensionPage(page)
      return { ok: true, result: { ok: true, page } }
    }
    case 'app_set_theme':
    case 'app_navigate':
    case 'page_navigate':
    case 'page_screenshot':
    case 'tabs_manage':
    case 'page_vision_analyze': {
      const res = await executeBackgroundBrowserTool(name, args, activeTabId, focusOrOpenExtensionPage)
      return res.ok ? { ok: true, result: res.data } : { ok: false, error: res.error }
    }
    default:
      return { ok: false, error: `Unknown extension tool: ${name}` }
  }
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
        toolResults.push({ name: toolMsg.name ?? 'tool', result: parsed })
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

async function generateBackgroundModelTurn(
  input: AgentTurnGeneratorInput,
  profileConfig: EphemeralAgentConfig | null,
  targetTabId: number | null
): Promise<AgentCompletionResponse> {
  if (testOverrides?.generateTurn) {
    return testOverrides.generateTurn(input)
  }

  if (profileConfig && (profileConfig.provider === 'browser-ai' || profileConfig.provider === 'browser-local')) {
    if (targetTabId === null || typeof chrome === 'undefined' || !chrome.tabs?.sendMessage) {
      throw new Error('On-device browser AI requires an active HTTP(S) web tab.')
    }
    if (!(await isShellEnabledForTab(targetTabId))) {
      throw new Error('Extension is disabled on this tab.')
    }
    const delegated = (await chrome.tabs.sendMessage(targetTabId, {
      type: 'MAGICKMONKEY_ON_DEVICE_AGENT_TURN',
      payload: {
        provider: profileConfig.provider,
        model: profileConfig.model,
        messages: input.messages,
        tools: input.tools,
      },
    })) as { ok?: boolean; response?: AgentCompletionResponse; error?: string } | undefined
    if (!delegated?.ok || !delegated.response) {
      throw new Error(delegated?.error ?? 'On-device model turn failed on the target tab.')
    }
    if (delegated.response.text) {
      input.onDelta(delegated.response.text)
    }
    return delegated.response
  }

  if (profileConfig && isOpenAiCompatProvider(profileConfig.provider)) {
    const preset = getModelPreset(profileConfig.provider)
    if (preset.requiresKey && !profileConfig.apiKey?.trim()) {
      throw new Error('No API key configured for the active model channel. Open Admin → Agents → Model Channels to configure it.')
    }
    if (!profileConfig.model?.trim()) {
      throw new Error('No model selected for the active model channel. Open Admin → Agents → Model Channels to configure it.')
    }
    const effectiveBaseUrl = profileConfig.baseUrl?.trim() || preset.baseUrl
    if (profileConfig.provider === 'ollama' || isLoopbackUrl(effectiveBaseUrl)) {
      await ensureOllamaOriginBypassRules(effectiveBaseUrl).catch(() => undefined)
    }
    return streamOpenApiChat({
      config: profileConfig,
      messages: input.messages,
      tools: input.tools,
      signal: input.signal,
      onDelta: input.onDelta,
    })
  }

  const legacyResult = await generateAgentLlmResponse({
    requestId: uid(),
    messages: toLegacyMessages(input.messages),
    tools: toLegacyTools(input.tools),
  })
  if (input.signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError')
  }
  if (legacyResult.content) {
    input.onDelta(legacyResult.content)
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
  return {
    text: legacyResult.content ?? '',
    toolCalls: toolCalls && toolCalls.length > 0 ? toolCalls : undefined,
    emptyReason: legacyResult.emptyReason,
  }
}

async function requestCrossViewApproval(run: ActiveRunContext, toolName: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<boolean> {
  if (signal?.aborted) {
    return false
  }
  const approvalId = `appr_${Date.now().toString(36)}_${Math.random().toString(16).slice(2, 6)}`
  const redactedParams = redactSensitiveValue(args, {
    maxDepth: 3,
    maxArrayItems: 20,
    maxStringChars: 300,
  })
  run.approvalId = approvalId
  run.snapshot.status = 'waiting_approval'
  run.snapshot.phaseLabel = `Waiting to approve ${toolName}…`
  run.snapshot.pendingApproval = {
    approvalId,
    runId: run.snapshot.runId,
    tool: toolName,
    params: redactedParams,
    createdAt: Date.now(),
  }
  broadcastRunUpdated(run)

  return new Promise<boolean>((resolve) => {
    let settled = false
    const finish = (approved: boolean): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
      if (run.approvalId === approvalId) {
        run.approvalId = null
        run.approvalResolver = null
        run.snapshot.status = 'running'
        run.snapshot.pendingApproval = null
        broadcastRunUpdated(run)
      }
      resolve(approved)
    }
    const onAbort = (): void => finish(false)
    const timer = setTimeout(() => finish(false), PERMISSION_TIMEOUT_MS)
    signal?.addEventListener('abort', onAbort, { once: true })
    run.approvalResolver = finish
  })
}

async function appendAssistantMessageToSession(sessionId: string, text: string): Promise<void> {
  const trimmed = text.trim()
  if (!trimmed) return
  const store = await loadAgentSessionStore()
  const session = store.sessions.find((s) => s.id === sessionId)
  if (!session) return
  const last = session.messages[session.messages.length - 1]
  if (last?.kind === 'assistant' && last.text === trimmed) {
    return
  }
  const now = Date.now()
  session.messages.push({
    id: uid(),
    kind: 'assistant',
    text: trimmed,
    createdAt: now,
  })
  session.updatedAt = now
  store.activeSessionId = session.id
  await saveAgentSessionStore(store)
}

async function startBackgroundRun(cmd: Extract<AgentRuntimeClientCommand, { type: 'start_run' }>, senderTab?: { tabId?: number; tabUrl?: string }): Promise<void> {
  const displayText = cmd.displayText.trim()
  if (!displayText) {
    return
  }

  // If an earlier run is still active, abort it cleanly and wait for its finalizer before starting.
  if (currentRun) {
    currentRun.abortController.abort()
    await currentRun.donePromise.catch(() => undefined)
  }

  const fallbackTab = cmd.tabId == null && senderTab?.tabId == null ? await resolveActiveBrowserTab() : { tabId: null, tabUrl: '' }
  const targetTabId = cmd.tabId ?? senderTab?.tabId ?? fallbackTab.tabId
  const targetTabUrl = cmd.tabUrl || senderTab?.tabUrl || fallbackTab.tabUrl || ''
  const isHttpTab = targetTabUrl.startsWith('http://') || targetTabUrl.startsWith('https://')
  const isWebMcpTab = isOperableWebMcpTabUrl(targetTabUrl)

  const store = await loadAgentSessionStore()
  let targetSession: AgentChatSession | undefined
  if (cmd.sessionId) {
    targetSession = store.sessions.find((s) => s.id === cmd.sessionId)
  } else if (!draftModeActive && store.activeSessionId) {
    targetSession = store.sessions.find((s) => s.id === store.activeSessionId)
  }

  if (!targetSession) {
    targetSession = createEmptySession(displayText.slice(0, 60))
    store.sessions.unshift(targetSession)
  } else if (targetSession.messages.length === 0) {
    targetSession.title = displayText.slice(0, 60)
  }

  const priorHistoryMessages: AgentChatMessage[] = targetSession.messages
    .filter((m): m is Extract<AgentRuntimeUiMessage, { kind: 'user' | 'assistant' }> => m.kind === 'user' || m.kind === 'assistant')
    .slice(-MAX_PRIOR_CONVERSATION_MESSAGES)
    .map((m) => ({
      role: m.kind,
      content: m.text,
    }))

  const now = Date.now()
  targetSession.messages.push({
    id: uid(),
    kind: 'user',
    text: displayText,
    createdAt: now,
  })
  targetSession.updatedAt = now
  store.activeSessionId = targetSession.id
  draftModeActive = false
  await saveAgentSessionStore(store)

  const runId = `run_${now.toString(36)}_${Math.random().toString(16).slice(2, 7)}`
  const traceId = `tr_${now.toString(36)}_${Math.random().toString(16).slice(2, 7)}`
  const abortController = new AbortController()

  let resolveDone!: () => void
  const donePromise = new Promise<void>((resolve) => {
    resolveDone = resolve
  })

  const runCtx: ActiveRunContext = {
    snapshot: {
      runId,
      traceId,
      sessionId: targetSession.id,
      tabId: targetTabId ?? null,
      tabUrl: targetTabUrl,
      status: 'running',
      startedAt: now,
      userDisplayText: displayText,
      phaseLabel: isWebMcpTab ? 'Connecting to page…' : 'Preparing tools…',
      thinkingSteps: [],
      streamingAssistantText: '',
      pendingApproval: null,
    },
    abortController,
    donePromise,
    approvalId: null,
    approvalResolver: null,
    deltaFlushTimer: null,
  }

  currentRun = runCtx
  await broadcastStateSync(store)

  const keepaliveTimer = setInterval(() => {
    try {
      chrome.runtime?.getPlatformInfo?.(() => {
        void chrome.runtime?.lastError
      })
    } catch {
      // Ignore outside Chrome extension runtime (e.g. unit tests)
    }
  }, SW_KEEPALIVE_INTERVAL_MS)

  const recordStep = (label: string, detail?: string): void => {
    runCtx.snapshot.phaseLabel = label
    const last = runCtx.snapshot.thinkingSteps[runCtx.snapshot.thinkingSteps.length - 1]
    if (!last || last.label !== label || last.detail !== detail) {
      runCtx.snapshot.thinkingSteps.push({
        id: uid(),
        label,
        ...(detail ? { detail } : {}),
        ts: Date.now(),
      })
    }
    broadcastRunUpdated(runCtx)
  }

  const traceToolExecutions: AgentTraceToolExecution[] = []
  let latestAssistantText = ''
  let terminalOutcome: 'done' | 'stopped' | 'error' = 'done'
  let terminalError: string | undefined
  let matchedSkillNames: string[] = []
  let activeProfile: ReturnType<typeof getActiveModelProfile> | null = null

  try {
    const prefs = await loadAgentPrefs()
    const host = (() => {
      try {
        return new URL(targetTabUrl).hostname
      } catch {
        return ''
      }
    })()

    recordStep(
      isWebMcpTab ? 'Connecting to page…' : 'Using extension tools',
      isWebMcpTab ? 'Checking the active tab and discovering WebMCP tools.' : 'Active tab does not host WebMCP page tools; extension tools remain active.'
    )

    const listed = isWebMcpTab && targetTabId !== null ? await listToolsForTabDirect(targetTabId) : { tools: [] as WebMcpListedTool[] }
    const webMcpTools = filterToolsForAgent(listed.tools, prefs)
    const toolCount = webMcpTools.length
    recordStep(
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

    const profilesStore = (await hasStoredExtensionModelProfiles()) ? await loadExtensionModelProfilesStore() : null
    activeProfile = profilesStore ? getActiveModelProfile(profilesStore) : null
    if (cmd.preferLargeModel && profilesStore && activeProfile && (isCompactAgentProvider(activeProfile.config.provider) || isSmallModelConfig(activeProfile.config))) {
      const largeCandidate =
        profilesStore.profiles.find((p) => !isCompactAgentProvider(p.config.provider) && !isSmallModelConfig(p.config) && hasProfileCredentials(p.config)) ??
        profilesStore.profiles.find((p) => !isCompactAgentProvider(p.config.provider) && hasProfileCredentials(p.config))
      if (largeCandidate && largeCandidate.id !== activeProfile.id) {
        activeProfile = largeCandidate
        recordStep(
          `Routed to large model: ${largeCandidate.name}`,
          `Selected ${largeCandidate.name} (${largeCandidate.config.model || largeCandidate.config.provider}) for script materialization.`
        )
      }
    }
    const promptMode = resolveEffectivePromptMode(activeProfile?.config)
    const isCompactPrompt = promptMode === 'compact'

    const allSkills = await loadMergedSkills().catch(() => [])
    const scriptGroups = await loadScriptKeyScriptsGroupsFromCache().catch(() => [])

    const rawPromptText = (cmd.executionPrompt && cmd.executionPrompt.trim()) || displayText
    const explicitSkillQuery = cmd.explicitSkillId?.trim() || ''
    const explicitSkill = explicitSkillQuery
      ? allSkills.find((s) => {
          const stem = explicitSkillQuery.replace(/\.skill\.md$/i, '').toLowerCase()
          const fn = (s.source.filename ?? '').toLowerCase()
          const fnStem = fn.replace(/\.skill\.md$/i, '')
          return (
            s.id === explicitSkillQuery || s.name === explicitSkillQuery || s.name.toLowerCase() === stem || fn === explicitSkillQuery.toLowerCase() || (fnStem && fnStem === stem)
          )
        })
      : undefined

    const directSlash = !explicitSkill
      ? resolveDirectSlashSkillSubmission(
          displayText,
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
      : null

    const effectiveUserPrompt =
      directSlash && !cmd.executionPrompt ? buildManualSlashSkillPrompt(directSlash.skill.name, directSlash.trailingPrompt, targetTabUrl, currentLocale() === 'zh') : rawPromptText

    const matchedSkills = explicitSkill
      ? [{ skill: explicitSkill, score: 100, reasons: ['explicit' as const] }]
      : directSlash
        ? [{ skill: directSlash.skill.skill, score: 100, reasons: ['explicit' as const] }]
        : matchSkillsForContext(allSkills, {
            url: targetTabUrl,
            userText: effectiveUserPrompt,
            toolNames: webMcpTools.map((t) => t.name),
            maxMatched: isCompactPrompt ? 2 : 3,
          })
    matchedSkillNames = matchedSkills.map((m) => m.skill.name)
    const skillsPrompt = buildSkillsSystemPrompt(matchedSkills, explicitSkill || directSlash ? 'full' : isCompactPrompt ? 'compact' : 'full')
    if (matchedSkills.length > 0) {
      recordStep(`Matched ${matchedSkills.length} skill${matchedSkills.length === 1 ? '' : 's'}`, `Active Skills: ${matchedSkillNames.join(', ')}`)
    }

    const allTools: AgentToolDefinition[] = [
      ...AGENT_EXTENSION_TOOLS,
      ...(!IS_STORE_BUILD && isHttpTab && targetTabId !== null ? [IN_PAGE_SANDBOX_TOOL] : []),
      ...webMcpDefs,
      MAGKY_DISCOVER_TOOL_DEFINITION,
    ]
    const effectiveTools: AgentToolDefinition[] = isCompactPrompt
      ? allTools.filter((tool) => {
          const meta = lookupToolCatalogEntry(tool.function.name)
          return !meta || meta.tier === 'L1'
        })
      : allTools

    const discoveredToolNames = new Set<string>()
    const effectiveToolByName = new Map<string, AgentToolDefinition>(effectiveTools.map((tool) => [tool.function.name, tool]))
    const prunedSelection = await selectActiveToolsAsync({
      query: effectiveUserPrompt,
      availableTools: effectiveTools,
      isCompactModel: isCompactPrompt,
      discoveredToolNames,
    })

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
    })

    const getActiveTurnTools = (): AgentToolDefinition[] => {
      const out = [...prunedSelection.tools]
      const present = new Set(out.map((t) => t.function.name))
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

    const capabilityBlock =
      retrieved.items.length > 0
        ? [
            `## Relevant Capabilities (${retrieved.usedEmbedding ? 'BM25 + Embedding' : 'BM25'})`,
            ...retrieved.items.map((item) => {
              const toolDef = item.kind === 'tool' ? effectiveToolByName.get(item.name) : undefined
              const label = toolDef && isCompactPrompt ? formatCompactToolSignature(toolDef) : item.name
              return `- [${item.kind}] ${label}: ${item.description.slice(0, isCompactPrompt ? 90 : 140)}`
            }),
          ].join('\n')
        : ''

    const l1BoundaryNotice = isCompactPrompt ? buildL1BoundaryPromptNotice(detectPrunedL2CapabilityBoundary(effectiveUserPrompt)) : ''
    const baseSystemPrompt = isCompactPrompt
      ? [COMPACT_SYSTEM_PROMPT_BODY, `Current URL: ${targetTabUrl || 'unknown'}.`, listed.pageToolsHint || '', l1BoundaryNotice].filter(Boolean).join('\n')
      : buildAgentSystemPrompt(
          targetTabUrl,
          prefs.byHost?.[host],
          webMcpTools.map((tool) => tool.name),
          listed.pageToolsHint
        )
    const fullSystemPrompt = [baseSystemPrompt, capabilityBlock, skillsPrompt].filter(Boolean).join('\n\n')

    const messages: AgentChatMessage[] = [{ role: 'system', content: fullSystemPrompt }, ...priorHistoryMessages, { role: 'user', content: effectiveUserPrompt }]

    const allowAll = cmd.allowAll === true
    const activeSkillSlug = normalizeCapabilitySlug(explicitSkill?.name || directSlash?.skill.name || cmd.explicitSkillId || '')
    const isWakePrompt = Boolean(cmd.executionPrompt && cmd.executionPrompt.includes('[Probe Wake — Pattern 3'))
    const upsertProvenanceCtx: ScriptUpsertProvenanceContext | undefined = activeSkillSlug
      ? {
          capabilityId: activeSkillSlug,
          source: isWakePrompt ? `wake:${activeSkillSlug}.probe.ts` : `slash:/${activeSkillSlug}`,
          targetSite: normalizeCapabilitySiteDomain(targetTabUrl),
          isMaterializationRun: isWakePrompt || Boolean(explicitSkill || directSlash),
        }
      : undefined

    await runUnifiedAgentLoop({
      messages,
      tools: prunedSelection.tools,
      getTools: getActiveTurnTools,
      signal: abortController.signal,
      generateTurn: async (turnInput) => {
        runCtx.snapshot.streamingAssistantText = ''
        return generateBackgroundModelTurn(turnInput, activeProfile?.config ?? null, targetTabId ?? null)
      },
      executeTool: async (call, args, signal) => {
        const llmName = call.function.name
        const toolStartAt = Date.now()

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

        if (!IS_STORE_BUILD && llmName === IN_PAGE_SANDBOX_TOOL.function.name) {
          const code = typeof args.code === 'string' ? args.code : ''
          return executeInPageSandboxOnTab(targetTabId ?? null, code)
        }

        if (isExtensionAgentToolName(llmName)) {
          const needsConfirm =
            SENSITIVE_AGENT_TOOLS.has(llmName) || (llmName === 'tabs_manage' && args.action === 'close') || (llmName === 'page_navigate' && args.action === 'goto')
          if (!allowAll && prefs.global?.confirmBeforeWriteTools !== false && needsConfirm) {
            const approved = await requestCrossViewApproval(runCtx, llmName, args, signal)
            if (!approved) {
              return { ok: false, error: 'Cancelled by user.' }
            }
          }
          const res = await executeExtensionToolDirect(llmName, args, targetTabId ?? undefined, host || undefined, upsertProvenanceCtx)
          void toolStartAt
          return res
        }

        const canonical = fromLlmToolName(llmName, webMcpTools)
        if (!canonical || targetTabId === null) {
          return { ok: false, error: `Unknown tool: ${llmName}` }
        }
        const toolMeta = webMcpTools.find((tool) => tool.name === canonical)
        if (!allowAll && shouldConfirmTool(toolMeta, prefs)) {
          const approved = await requestCrossViewApproval(runCtx, canonical, args, signal)
          if (!approved) {
            return { ok: false, error: 'Cancelled by user.' }
          }
        }
        try {
          const result = await executeWebMcpToolDirect(targetTabId, canonical, args)
          return { ok: true, result }
        } catch (err) {
          return { ok: false, error: err instanceof Error ? err.message : String(err) }
        }
      },
      onEvent: (event) => {
        switch (event.type) {
          case 'status':
            recordStep(event.text, event.detail)
            break
          case 'delta':
            runCtx.snapshot.streamingAssistantText = event.fullText
            scheduleThrottledRunUpdated(runCtx)
            break
          case 'assistant':
            latestAssistantText = event.text
            runCtx.snapshot.streamingAssistantText = ''
            void appendAssistantMessageToSession(runCtx.snapshot.sessionId, event.text).then(() => broadcastStateSync())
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
            break
          }
          case 'error':
            terminalOutcome = 'error'
            terminalError = event.message
            break
          case 'done':
            break
        }
      },
    })
  } catch (err) {
    if (abortController.signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
      terminalOutcome = 'stopped'
    } else {
      terminalOutcome = 'error'
      terminalError = maskSensitiveTokens(err instanceof Error ? err.message : String(err))
    }
  } finally {
    clearInterval(keepaliveTimer)
    if (runCtx.deltaFlushTimer !== null) {
      clearTimeout(runCtx.deltaFlushTimer)
      runCtx.deltaFlushTimer = null
    }

    const partialStream = runCtx.snapshot.streamingAssistantText.trim()
    if (terminalOutcome === 'stopped') {
      const stoppedNote = partialStream ? `${partialStream}\n\n_(Stopped)_` : '_(Stopped)_'
      latestAssistantText = stoppedNote
      await appendAssistantMessageToSession(runCtx.snapshot.sessionId, stoppedNote)
    } else if (terminalOutcome === 'error' && terminalError) {
      const errorNote = partialStream ? `${partialStream}\n\n⚠️ ${terminalError}` : `⚠️ ${terminalError}`
      latestAssistantText = errorNote
      await appendAssistantMessageToSession(runCtx.snapshot.sessionId, errorNote)
    } else if (partialStream && !latestAssistantText) {
      latestAssistantText = partialStream
      await appendAssistantMessageToSession(runCtx.snapshot.sessionId, partialStream)
    }

    await initExtensionAgentLogStore().catch(() => undefined)
    appendExtensionAgentTrace({
      domain: 'extension',
      source: cmd.source ?? 'extension-sidepanel',
      status: terminalOutcome === 'error' ? 'error' : 'success',
      durationMs: Math.max(0, Date.now() - runCtx.snapshot.startedAt),
      sessionId: runCtx.snapshot.sessionId,
      runId: runCtx.snapshot.runId,
      traceId: runCtx.snapshot.traceId,
      provider: activeProfile?.config.provider,
      model: activeProfile?.config.model,
      pathname: targetTabUrl,
      userPrompt: displayText,
      matchedSkills: matchedSkillNames,
      toolNames: [...new Set(traceToolExecutions.map((item) => item.name))],
      toolExecutions: traceToolExecutions,
      visibleContent: latestAssistantText || undefined,
      ...(terminalError ? { error: terminalError } : {}),
    })

    if (currentRun === runCtx) {
      currentRun = null
    }

    broadcastEvent({
      type: 'run_finished',
      runId: runCtx.snapshot.runId,
      sessionId: runCtx.snapshot.sessionId,
      outcome: terminalOutcome,
      assistantText: latestAssistantText,
      ...(terminalError ? { error: terminalError } : {}),
    })
    await broadcastStateSync()
    resolveDone()
  }
}

/**
 * Handle an `AgentRuntimeClientCommand` coming from any connected UI view port.
 * @param cmd Client command
 * @param senderTab Optional sender tab context extracted from `port.sender.tab`
 */
export async function handleAgentRuntimeCommand(cmd: AgentRuntimeClientCommand, senderTab?: { tabId?: number; tabUrl?: string }): Promise<void> {
  if (!cmd || typeof cmd !== 'object') {
    return
  }

  switch (cmd.type) {
    case 'get_state':
      await broadcastStateSync()
      return

    case 'start_run':
      void startBackgroundRun(cmd, senderTab)
      return

    case 'stop_run':
      if (currentRun && (!cmd.runId || currentRun.snapshot.runId === cmd.runId)) {
        currentRun.abortController.abort()
      }
      return

    case 'resolve_approval':
      if (currentRun && currentRun.approvalId === cmd.approvalId && currentRun.approvalResolver) {
        currentRun.approvalResolver(Boolean(cmd.approved))
      }
      return

    case 'new_session':
      draftModeActive = true
      await broadcastStateSync()
      return

    case 'switch_session': {
      const store = await loadAgentSessionStore()
      if (!cmd.sessionId) {
        draftModeActive = true
      } else if (store.sessions.some((s) => s.id === cmd.sessionId)) {
        draftModeActive = false
        store.activeSessionId = cmd.sessionId
        await saveAgentSessionStore(store)
      }
      await broadcastStateSync(store)
      return
    }

    case 'delete_session': {
      const store = await loadAgentSessionStore()
      store.sessions = store.sessions.filter((s) => s.id !== cmd.sessionId)
      if (store.activeSessionId === cmd.sessionId) {
        store.activeSessionId = store.sessions[0]?.id ?? null
      }
      draftModeActive = store.activeSessionId === null
      await saveAgentSessionStore(store)
      await broadcastStateSync(store)
      return
    }
  }
}

/**
 * Attach a UI view's `chrome.runtime.Port` (`AGENT_RUNTIME_SYNC_PORT`) to the single
 * Background Agent Runtime Engine.
 *
 * CRITICAL INVARIANT: `port.onDisconnect` ONLY unsubscribes that view port and NEVER aborts
 * `currentRun`, guaranteeing zero task interruption when the Side Panel or a tab closes.
 * @param port Connected Chrome runtime port
 */
export function attachAgentRuntimeSyncPort(port: chrome.runtime.Port): void {
  subscribers.add(port)

  const senderTab = {
    tabId: typeof port.sender?.tab?.id === 'number' ? port.sender.tab.id : undefined,
    tabUrl: typeof port.sender?.tab?.url === 'string' ? port.sender.tab.url : undefined,
  }

  void buildStateSyncEvent().then((initialEvent) => {
    if (subscribers.has(port)) {
      safePostToPort(port, initialEvent)
    }
  })

  port.onMessage.addListener((raw: unknown) => {
    void handleAgentRuntimeCommand(raw as AgentRuntimeClientCommand, senderTab)
  })

  port.onDisconnect.addListener(() => {
    subscribers.delete(port)
  })
}

/**
 * Read the live active run snapshot in Background (for diagnostics or unit tests).
 * @returns Cloned active run snapshot or null when idle
 */
export function getActiveBackgroundAgentRun(): ActiveAgentRunSnapshot | null {
  return currentRun ? cloneSnapshot(currentRun.snapshot) : null
}

/**
 * Configure or clear unit-test dependency overrides and reset in-memory engine state.
 * @param overrides Test overrides or null to restore production behavior
 */
export async function configureAgentRuntimeEngineForTests(overrides: AgentRuntimeEngineTestOverrides | null): Promise<void> {
  if (currentRun) {
    currentRun.abortController.abort()
    await currentRun.donePromise.catch(() => undefined)
  }
  subscribers.clear()
  currentRun = null
  draftModeActive = false
  testOverrides = overrides
}
