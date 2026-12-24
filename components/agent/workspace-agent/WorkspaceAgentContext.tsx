'use client'

import { usePathname } from 'next/navigation'
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'

import { executeLivePageTool, getLivePageTools } from '@/initializer/webmcp'
import { runUnifiedAgentLoop } from '@/shared/agent/agent-loop'
import { BROWSER_AI_MODEL_ID, BROWSER_AI_MODEL_NAME, generateBrowserAiTurn } from '@/shared/agent/browser-ai-client'
import { generateBrowserLocalTurn } from '@/shared/agent/browser-local-client'
import { embedTextsInCapabilityWorker } from '@/shared/agent/capability-embedding-client'
import { rankCapabilitiesHybridAsync } from '@/shared/agent/capability-retrieval'
import type { CapabilityItem } from '@/shared/agent/capability-retrieval-types'
import { LOCAL_BROWSER_MODELS } from '@/shared/agent/local-models'
import { readSharedAgentSessions, type SharedAgentMessage, type SharedAgentSession, subscribeSharedAgentSessions, writeSharedAgentSessions } from '@/shared/agent/shared-sessions'
import { lookupToolCatalogEntry } from '@/shared/agent/tool-catalog'
import { formatCompactToolSignature } from '@/shared/agent/tool-code-parser'
import { executeMagkyDiscoverTools, MAGKY_DISCOVER_TOOL_DEFINITION, MAGKY_DISCOVER_TOOL_NAME } from '@/shared/agent/tool-discovery'
import { selectActiveToolsAsync } from '@/shared/agent/tool-pruning'
import type { AgentChatMessage, AgentToolCall, AgentToolDefinition } from '@/shared/agent/types'
import { currentLocale } from '@/shared/i18n'
import { recordAgentTrace } from '@/shared/logging/agentTraceStore'
import { recordLocalLog } from '@/shared/logging/localLogStore'
import type { AgentTraceToolExecution } from '@/shared/logging/types'
import { showCustomConfirm } from '@/shared/ui/confirm-dialog'

import { isAgentBlockedRoute } from './agentAuthGate'
import { ensureServiceLocalWorkers } from './localWorkers'
import { createAgentId, deriveSessionTitle } from './telemetry'

const BROWSER_AI_CHANNEL_ID = 'browser-ai'
const BROWSER_LOCAL_CHANNEL_ID = 'browser-local'
const BROWSER_LOCAL_OPTIONS: WorkspaceAgentModelOption[] = [
  {
    channelId: BROWSER_AI_CHANNEL_ID,
    channelName: 'Browser AI',
    provider: 'browser-ai',
    id: BROWSER_AI_MODEL_ID,
    name: BROWSER_AI_MODEL_NAME,
    isDefault: false,
  },
  ...LOCAL_BROWSER_MODELS.map((m) => ({
    channelId: BROWSER_LOCAL_CHANNEL_ID,
    channelName: 'Web Local',
    provider: 'browser-local',
    id: m.id,
    name: m.name,
    isDefault: false,
  })),
]

const MAX_PAGE_TOOL_ROUNDS = 12
const MAX_TOOL_RESULT_CHARS = 8_000

const DESTRUCTIVE_PAGE_TOOLS = new Set(['mm_rules_delete', 'mm_rule_editor_delete', 'editor_delete_file', 'editor_delete_rule', 'editor_discard_changes', 'editor_publish_stable'])

function describeDestructivePageTool(toolName: string, args: Record<string, unknown>, isZh: boolean): { title: string; message: string } {
  const title = isZh ? '需要确认危险操作' : 'Confirm sensitive action'
  const id = typeof args.id === 'string' && args.id.trim() ? args.id.trim() : ''
  const file = typeof args.file === 'string' && args.file.trim() ? args.file.trim() : ''
  switch (toolName) {
    case 'mm_rules_delete':
      return {
        title,
        message: isZh ? `即将删除一条 URL 规则${id ? `（${id}）` : ''}，是否继续？` : `About to delete a URL rule${id ? ` (${id})` : ''}. Continue?`,
      }
    case 'mm_rule_editor_delete':
      return {
        title,
        message: isZh ? '即将删除当前正在编辑的规则，是否继续？' : 'About to delete the rule currently being edited. Continue?',
      }
    case 'editor_delete_file':
      return {
        title,
        message: isZh ? `即将删除脚本文件${file ? `「${file}」` : ''}，是否继续？` : `About to delete script file${file ? ` "${file}"` : ''}. Continue?`,
      }
    case 'editor_delete_rule':
      return {
        title,
        message: isZh ? '即将删除当前脚本关联的规则，是否继续？' : 'About to delete a rule associated with this script. Continue?',
      }
    case 'editor_discard_changes':
      return {
        title,
        message: isZh ? '即将放弃未保存的编辑器修改，是否继续？' : 'About to discard unsaved editor changes. Continue?',
      }
    case 'editor_publish_stable':
      return {
        title,
        message: isZh ? '即将发布当前脚本到正式版，是否继续？' : 'About to publish this script to stable. Continue?',
      }
    default:
      return {
        title,
        message: isZh ? `即将执行敏感操作「${toolName}」，是否继续？` : `About to run sensitive action "${toolName}". Continue?`,
      }
  }
}

function getL1ClientPageTools(): AgentToolDefinition[] {
  return buildClientPageToolDefinitions().filter((tool) => {
    const meta = lookupToolCatalogEntry(tool.function.name)
    return !meta || meta.tier === 'L1'
  })
}

async function waitForRouteAndTools(
  targetPath: string,
  prevToolNames: ReadonlySet<string>,
  options: { l1Only?: boolean; timeoutMs?: number } = {}
): Promise<{ tools: AgentToolDefinition[]; arrived: boolean }> {
  const { l1Only = true, timeoutMs = 15_000 } = options
  const readTools = () => (l1Only ? getL1ClientPageTools() : buildClientPageToolDefinitions())
  if (typeof window === 'undefined') return { tools: readTools(), arrived: false }
  const cleanTarget = targetPath.split('?')[0].split('#')[0]
  const deadline = Date.now() + timeoutMs
  let arrived = false
  while (Date.now() < deadline) {
    if (window.location.pathname === cleanTarget) {
      arrived = true
      break
    }
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  if (!arrived) {
    return { tools: readTools(), arrived: false }
  }
  // Wait briefly for newly mounted route components to register `usePageWebMcp` tools.
  const mountDeadline = Math.min(deadline, Date.now() + 2_500)
  while (Date.now() < mountDeadline) {
    const fresh = readTools()
    if (fresh.some((t) => !prevToolNames.has(t.function.name))) {
      return { tools: fresh, arrived: true }
    }
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  return { tools: readTools(), arrived: true }
}

function buildClientPageToolDefinitions(): AgentToolDefinition[] {
  return getLivePageTools().map((tool) => ({
    type: 'function',
    function: {
      name: tool.name,
      description: tool.description || '',
      parameters: tool.inputSchema && typeof tool.inputSchema === 'object' ? (tool.inputSchema as Record<string, unknown>) : { type: 'object', properties: {} },
    },
  }))
}

function parseToolArgs(rawArgs: string | undefined): Record<string, unknown> {
  if (!rawArgs || !rawArgs.trim()) return {}
  try {
    const parsed = JSON.parse(rawArgs) as unknown
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

export interface WorkspaceAgentModelOption {
  channelId: string
  channelName: string
  provider: string
  id: string
  name: string
  isDefault: boolean
}

export type WorkspaceAgentMessage = SharedAgentMessage

export type WorkspaceAgentSession = SharedAgentSession

interface WorkspaceAgentContextValue {
  canUseAgent: boolean
  open: boolean
  setOpen: (next: boolean) => void
  toggle: () => void
  close: () => void
  width: number
  setWidth: (next: number) => void
  adjustWidth: (delta: number) => void
  persistWidth: () => void
  resetWidth: () => void
  sessionId: string
  sessions: WorkspaceAgentSession[]
  messages: WorkspaceAgentMessage[]
  sending: boolean
  activeModel: string | null
  availableModels: WorkspaceAgentModelOption[]
  selectedChannelId: string | null
  selectedModel: string | null
  modelsLoading: boolean
  modelsError: string | null
  refreshModels: (force?: boolean) => Promise<void>
  selectModel: (channelId: string, modelId: string) => void
  currentRunId: string | null
  currentTraceId: string | null
  lastRunId: string | null
  lastTraceId: string | null
  sendMessage: (prompt: string, pathname?: string) => Promise<void>
  stopRun: () => void
  clearConversation: () => void
  createNewSession: () => string
  switchSession: (targetSessionId: string) => void
  renameSession: (targetSessionId: string, nextTitle: string) => void
  deleteSession: (targetSessionId: string) => void
}

const WIDTH_STORAGE_KEY = 'magickmonkey.agent.drawerWidth'
const OPEN_STORAGE_KEY = 'magickmonkey.agent.drawerOpen'
const SELECTED_MODEL_STORAGE_KEY = 'magickmonkey.agent.selectedModel'
const WORKSPACE_MODEL_CHANGED_EVENT = 'mm:workspace-agent-model-changed'
const MAX_SESSIONS = 20
const MAX_MESSAGES_PER_SESSION = 60

export const DEFAULT_AGENT_DRAWER_WIDTH = 420
export const MIN_AGENT_DRAWER_WIDTH = 320
export const MAX_AGENT_DRAWER_WIDTH = 720

const WorkspaceAgentContext = createContext<WorkspaceAgentContextValue | null>(null)

export function clampAgentDrawerWidth(value: number): number {
  const viewportMax = typeof window !== 'undefined' ? Math.max(MIN_AGENT_DRAWER_WIDTH, Math.floor(window.innerWidth * 0.65)) : MAX_AGENT_DRAWER_WIDTH
  return Math.max(MIN_AGENT_DRAWER_WIDTH, Math.min(Math.min(MAX_AGENT_DRAWER_WIDTH, viewportMax), Math.round(value)))
}

function createEmptySession(sessionId?: string): WorkspaceAgentSession {
  return {
    sessionId: sessionId || createAgentId('sess'),
    title: '',
    updatedAt: Date.now(),
    messages: [],
  }
}

export function WorkspaceAgentProvider({ children, initialAuthenticated = false }: { children: ReactNode; initialAuthenticated?: boolean }) {
  const pathname = usePathname()
  const canUseAgent = !isAgentBlockedRoute(pathname, initialAuthenticated)
  const canUseAgentRef = useRef(canUseAgent)
  canUseAgentRef.current = canUseAgent
  const [open, setOpenState] = useState(false)
  const [width, setWidthState] = useState(DEFAULT_AGENT_DRAWER_WIDTH)
  const widthRef = useRef(width)
  widthRef.current = width

  const [sessions, setSessions] = useState<WorkspaceAgentSession[]>([])
  const [activeSessionId, setActiveSessionId] = useState<string>('')
  const sessionsRef = useRef(sessions)
  sessionsRef.current = sessions
  const activeSessionIdRef = useRef(activeSessionId)
  activeSessionIdRef.current = activeSessionId

  const [hydrated, setHydrated] = useState(false)
  const [sending, setSending] = useState(false)
  const [activeModel, setActiveModel] = useState<string | null>(null)
  const [availableModels, setAvailableModels] = useState<WorkspaceAgentModelOption[]>(BROWSER_LOCAL_OPTIONS)
  const [selectedChannelId, setSelectedChannelId] = useState<string | null>(null)
  const [selectedModel, setSelectedModel] = useState<string | null>(null)
  const selectedChannelIdRef = useRef<string | null>(null)
  selectedChannelIdRef.current = selectedChannelId
  const selectedModelRef = useRef<string | null>(null)
  selectedModelRef.current = selectedModel
  const [modelsLoading, setModelsLoading] = useState(false)
  const [modelsError, setModelsError] = useState<string | null>(null)
  const modelsLoadedRef = useRef(false)
  const [currentRunId, setCurrentRunId] = useState<string | null>(null)
  const [currentTraceId, setCurrentTraceId] = useState<string | null>(null)
  const abortRef = useRef<AbortController | null>(null)

  const refreshModels = useCallback(async (force = false) => {
    if (modelsLoadedRef.current && !force) return
    setModelsLoading(true)
    setModelsError(null)
    try {
      const res = await fetch('/api/ai/models', { method: 'GET', cache: 'no-store' })
      const json = (await res.json().catch(() => null)) as {
        message?: string
        data?: {
          models?: WorkspaceAgentModelOption[]
          defaultChannelId?: string | null
          defaultModel?: string | null
        }
      } | null
      if (!res.ok) {
        setAvailableModels(BROWSER_LOCAL_OPTIONS)
        setModelsError(json?.message || `HTTP ${res.status}`)
        return
      }
      const remoteModels = Array.isArray(json?.data?.models) ? json!.data!.models : []
      const models = [...remoteModels, ...BROWSER_LOCAL_OPTIONS]
      setAvailableModels(models)
      modelsLoadedRef.current = true

      const currentCh = selectedChannelIdRef.current
      const currentM = selectedModelRef.current
      const stillValid = currentCh && currentM && models.some((m) => m.channelId === currentCh && m.id === currentM)
      if (!stillValid) {
        const def = remoteModels.find((m) => m.isDefault) ?? remoteModels[0] ?? BROWSER_LOCAL_OPTIONS[0]
        if (def) {
          setSelectedChannelId(def.channelId)
          setSelectedModel(def.id)
          setActiveModel(def.id)
        }
      }
    } catch (err) {
      setAvailableModels(BROWSER_LOCAL_OPTIONS)
      setModelsError(err instanceof Error ? err.message : 'Failed to load models')
    } finally {
      setModelsLoading(false)
    }
  }, [])

  const selectModel = useCallback((channelId: string, modelId: string) => {
    setSelectedChannelId(channelId)
    setSelectedModel(modelId)
    setActiveModel(modelId)
    try {
      window.localStorage.setItem(SELECTED_MODEL_STORAGE_KEY, JSON.stringify({ channelId, modelId }))
      window.dispatchEvent(new CustomEvent(WORKSPACE_MODEL_CHANGED_EVENT, { detail: { channelId, modelId } }))
    } catch {
      // Ignore storage errors
    }
  }, [])

  // Hydrate persisted drawer state, width, selected model, and sessions on client mount.
  useEffect(() => {
    try {
      const savedWidth = Number(window.localStorage.getItem(WIDTH_STORAGE_KEY))
      if (Number.isFinite(savedWidth) && savedWidth >= MIN_AGENT_DRAWER_WIDTH) {
        setWidthState(clampAgentDrawerWidth(savedWidth))
      }
      const savedOpen = window.localStorage.getItem(OPEN_STORAGE_KEY)
      if (savedOpen === '1' && canUseAgentRef.current) {
        setOpenState(true)
      }
      const savedModelRaw = window.localStorage.getItem(SELECTED_MODEL_STORAGE_KEY)
      if (savedModelRaw) {
        const parsed = JSON.parse(savedModelRaw) as { channelId?: unknown; modelId?: unknown }
        if (typeof parsed.channelId === 'string' && typeof parsed.modelId === 'string' && parsed.modelId.trim()) {
          setSelectedChannelId(parsed.channelId)
          setSelectedModel(parsed.modelId)
          setActiveModel(parsed.modelId)
        }
      }
    } catch {
      // Ignore storage errors
    }

    const restored = readSharedAgentSessions()
    if (restored) {
      setSessions(restored.sessions)
      setActiveSessionId(restored.activeSessionId)
    } else {
      const initial = createEmptySession()
      setSessions([initial])
      setActiveSessionId(initial.sessionId)
    }
    setHydrated(true)

    // Keep drawer in real-time sync with the Kiki pill (mini sidebar) and other tabs.
    const onExternalModelChange = (event: Event) => {
      const detail = (event as CustomEvent<{ channelId?: string; modelId?: string }>).detail
      if (!detail?.channelId || !detail?.modelId) return
      if (detail.channelId === selectedChannelIdRef.current && detail.modelId === selectedModelRef.current) return
      setSelectedChannelId(detail.channelId)
      setSelectedModel(detail.modelId)
      setActiveModel(detail.modelId)
    }
    window.addEventListener(WORKSPACE_MODEL_CHANGED_EVENT, onExternalModelChange)

    const unsubscribe = subscribeSharedAgentSessions((snapshot, source) => {
      if (source === 'drawer' || !snapshot) return
      setSessions(snapshot.sessions)
      setActiveSessionId(snapshot.activeSessionId)
    })
    return () => {
      window.removeEventListener(WORKSPACE_MODEL_CHANGED_EVENT, onExternalModelChange)
      unsubscribe()
    }
  }, [])

  // Persist sessions whenever they change after hydration (tagged `source: 'drawer'` so self-echo is ignored while pill updates live).
  useEffect(() => {
    if (!hydrated || !activeSessionId) return
    writeSharedAgentSessions(activeSessionId, sessions, { source: 'drawer' })
  }, [hydrated, activeSessionId, sessions])

  useEffect(() => {
    if (!canUseAgent && open) {
      setOpenState(false)
    }
  }, [canUseAgent, open])

  const setOpen = useCallback((next: boolean) => {
    if (next && !canUseAgentRef.current) {
      setOpenState(false)
      return
    }
    setOpenState(next)
    try {
      window.localStorage.setItem(OPEN_STORAGE_KEY, next ? '1' : '0')
    } catch {
      // Ignore storage errors
    }
  }, [])

  const persistWidthValue = useCallback((value: number) => {
    try {
      window.localStorage.setItem(WIDTH_STORAGE_KEY, String(clampAgentDrawerWidth(value)))
    } catch {
      // Ignore storage errors
    }
  }, [])

  const setWidth = useCallback(
    (next: number) => {
      const clamped = clampAgentDrawerWidth(next)
      setWidthState(clamped)
      persistWidthValue(clamped)
    },
    [persistWidthValue]
  )

  const adjustWidth = useCallback((delta: number) => {
    setWidthState((prev) => clampAgentDrawerWidth(prev - delta))
  }, [])

  const persistWidth = useCallback(() => {
    persistWidthValue(widthRef.current)
  }, [persistWidthValue])

  const resetWidth = useCallback(() => {
    const clamped = clampAgentDrawerWidth(DEFAULT_AGENT_DRAWER_WIDTH)
    setWidthState(clamped)
    persistWidthValue(clamped)
  }, [persistWidthValue])

  const toggle = useCallback(() => {
    // Prefer the Server Kiki drawer immediately (no waiting for extension initialization).
    setOpen(!open)
  }, [open, setOpen])

  const close = useCallback(() => setOpen(false), [setOpen])

  const activeSession = useMemo(() => {
    return sessions.find((s) => s.sessionId === activeSessionId) ?? sessions[0] ?? null
  }, [sessions, activeSessionId])

  const messages = useMemo(() => activeSession?.messages ?? [], [activeSession])

  const lastRunMeta = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      const m = messages[i]
      if (m.runId || m.traceId) {
        return { runId: m.runId ?? null, traceId: m.traceId ?? null }
      }
    }
    return { runId: null, traceId: null }
  }, [messages])

  const stopRun = useCallback(() => {
    abortRef.current?.abort()
    abortRef.current = null
  }, [])

  const createNewSession = useCallback(() => {
    stopRun()
    const existingEmpty = sessionsRef.current.find((s) => s.messages.length === 0 && !s.customTitle)
    if (existingEmpty) {
      setActiveSessionId(existingEmpty.sessionId)
      return existingEmpty.sessionId
    }
    const next = createEmptySession()
    setSessions((prev) => [next, ...prev].slice(0, MAX_SESSIONS))
    setActiveSessionId(next.sessionId)
    return next.sessionId
  }, [stopRun])

  const switchSession = useCallback((targetSessionId: string) => {
    if (targetSessionId === activeSessionIdRef.current) return
    if (!sessionsRef.current.some((s) => s.sessionId === targetSessionId)) return
    setActiveSessionId(targetSessionId)
  }, [])

  const renameSession = useCallback((targetSessionId: string, nextTitle: string) => {
    const trimmed = nextTitle.trim()
    setSessions((prev) =>
      prev.map((s) => {
        if (s.sessionId !== targetSessionId) return s
        return {
          ...s,
          customTitle: trimmed || undefined,
          updatedAt: Date.now(),
        }
      })
    )
  }, [])

  const deleteSession = useCallback((targetSessionId: string) => {
    setSessions((prev) => {
      const remaining = prev.filter((s) => s.sessionId !== targetSessionId)
      if (remaining.length === 0) {
        const fresh = createEmptySession()
        setActiveSessionId(fresh.sessionId)
        return [fresh]
      }
      if (activeSessionIdRef.current === targetSessionId) {
        setActiveSessionId(remaining[0].sessionId)
      }
      return remaining
    })
  }, [])

  const clearConversation = useCallback(() => {
    createNewSession()
  }, [createNewSession])

  const appendMessageToSession = useCallback((targetSessionId: string, message: WorkspaceAgentMessage) => {
    setSessions((prev) => {
      const updated = prev.map((s) => {
        if (s.sessionId !== targetSessionId) return s
        const nextMessages = [...s.messages, message].slice(-MAX_MESSAGES_PER_SESSION)
        return {
          ...s,
          title: s.customTitle ? s.title : deriveSessionTitle(nextMessages, s.title),
          updatedAt: Date.now(),
          messages: nextMessages,
        }
      })
      return [...updated].sort((a, b) => b.updatedAt - a.updatedAt)
    })
  }, [])

  const sendMessage = useCallback(
    async (rawPrompt: string, pathname?: string) => {
      const content = rawPrompt.trim()
      if (!content || sending) return

      const targetSessionId = activeSessionIdRef.current || createAgentId('sess')
      if (!sessionsRef.current.some((s) => s.sessionId === targetSessionId)) {
        const created = createEmptySession(targetSessionId)
        setSessions((prev) => [created, ...prev].slice(0, MAX_SESSIONS))
        setActiveSessionId(targetSessionId)
      }

      const runId = createAgentId('run')
      const traceId = createAgentId('tr')
      const startedAt = Date.now()

      const userMsg: WorkspaceAgentMessage = {
        id: `u-${startedAt}`,
        role: 'user',
        content,
        sessionId: targetSessionId,
        runId,
        traceId,
        createdAt: startedAt,
      }

      const currentSession = sessionsRef.current.find((s) => s.sessionId === targetSessionId)
      const nextHistory = [...(currentSession?.messages ?? []), userMsg]

      appendMessageToSession(targetSessionId, userMsg)
      setSending(true)
      setCurrentRunId(runId)
      setCurrentTraceId(traceId)

      const controller = new AbortController()
      abortRef.current = controller
      recordLocalLog({
        domain: 'service',
        level: 'info',
        module: 'agent-drawer',
        message: `Run started: ${content.slice(0, 80)}`,
        sessionId: targetSessionId,
        runId,
        traceId,
        meta: { pathname: pathname || (typeof window !== 'undefined' ? window.location.pathname : '/') },
      })

      try {
        const turnMessages: AgentChatMessage[] = nextHistory
          .filter((m): m is WorkspaceAgentMessage & { role: 'user' | 'assistant' } => m.role === 'user' || m.role === 'assistant')
          .map((m) => ({ role: m.role, content: m.content }))

        let resolvedRunId = runId
        let resolvedTraceId = traceId
        let modelLabel: string | null = null
        let providerLabel: string | null = null
        let finalReply = ''
        const toolExecutions: AgentTraceToolExecution[] = []

        if (selectedChannelIdRef.current === BROWSER_AI_CHANNEL_ID || selectedChannelIdRef.current === BROWSER_LOCAL_CHANNEL_ID) {
          const isBrowserAi = selectedChannelIdRef.current === BROWSER_AI_CHANNEL_ID
          ensureServiceLocalWorkers()
          const activePathname = typeof window !== 'undefined' ? window.location.pathname : pathname || '/'
          const effectiveTools = getL1ClientPageTools()
          const toolByName = new Map<string, AgentToolDefinition>(effectiveTools.map((tool) => [tool.function.name, tool]))
          const retrieved = await rankCapabilitiesHybridAsync({
            query: content,
            items: effectiveTools.map<CapabilityItem>((tool) => {
              const meta = lookupToolCatalogEntry(tool.function.name)
              return {
                id: `tool:${tool.function.name}`,
                kind: 'tool',
                name: tool.function.name,
                description: tool.function.description || tool.function.name,
                ...(meta ? { aliases: meta.aliases, detail: `${meta.priority} ${meta.tier}` } : {}),
              }
            }),
            topK: 6,
            deps: { embedTexts: embedTextsInCapabilityWorker },
          })
          const sysContent = [
            isBrowserAi
              ? 'You are Kiki, a concise AI assistant running on-device via Chrome Built-in AI inside Magky.'
              : 'You are Kiki, a concise AI assistant running locally in the browser inside Magky.',
            `Current page: ${activePathname}.`,
            retrieved.items.length > 0
              ? `Relevant page capabilities (${retrieved.usedEmbedding ? 'BM25 + Embedding' : 'BM25'}):\n${retrieved.items
                  .map((item) => {
                    const toolDef = toolByName.get(item.name)
                    const label = toolDef ? formatCompactToolSignature(toolDef) : item.name
                    return `- [${item.kind}] ${label}: ${item.description.slice(0, 100)}`
                  })
                  .join('\n')}`
              : 'No page capabilities discovered for this page.',
          ].join('\n\n')
          const localMessages: AgentChatMessage[] = [{ role: 'system', content: sysContent }, ...turnMessages]
          const localModelId = isBrowserAi ? BROWSER_AI_MODEL_ID : selectedModelRef.current || LOCAL_BROWSER_MODELS[0].id
          modelLabel = localModelId
          providerLabel = isBrowserAi ? 'browser-ai' : 'browser-local'
          let lastAssistantText = ''

          await runUnifiedAgentLoop({
            messages: localMessages,
            tools: effectiveTools,
            getTools: () => getL1ClientPageTools(),
            maxRounds: MAX_PAGE_TOOL_ROUNDS,
            signal: controller.signal,
            generateTurn: async (turnInput) =>
              isBrowserAi
                ? generateBrowserAiTurn({
                    messages: turnInput.messages,
                    tools: turnInput.tools,
                    onDelta: turnInput.onDelta,
                    signal: turnInput.signal,
                  })
                : generateBrowserLocalTurn({
                    modelId: localModelId,
                    messages: turnInput.messages,
                    tools: turnInput.tools,
                    onDelta: turnInput.onDelta,
                    signal: turnInput.signal,
                  }),
            executeTool: async (call, args) => {
              const toolName = call.function.name
              const toolStartedAt = Date.now()
              try {
                const output = await executeLivePageTool(toolName, args)
                const isExplicitFailure = Boolean(output && typeof output === 'object' && 'ok' in output && (output as { ok?: unknown }).ok === false)
                const navTarget =
                  !isExplicitFailure && output && typeof output === 'object'
                    ? typeof (output as { navigatedTo?: unknown }).navigatedTo === 'string'
                      ? (output as { navigatedTo: string }).navigatedTo
                      : typeof (output as { href?: unknown }).href === 'string'
                        ? (output as { href: string }).href
                        : null
                    : null
                let enrichedOutput: unknown = output ?? { ok: true }
                if (navTarget && navTarget.startsWith('/')) {
                  const prevNames = new Set(effectiveTools.map((t) => t.function.name))
                  const { tools: freshTools, arrived } = await waitForRouteAndTools(navTarget, prevNames)
                  const newlyMounted = freshTools.filter((t) => !prevNames.has(t.function.name)).map((t) => formatCompactToolSignature(t))
                  enrichedOutput = {
                    ...(output && typeof output === 'object' ? (output as Record<string, unknown>) : { ok: true }),
                    currentPathname: typeof window !== 'undefined' ? window.location.pathname : navTarget,
                    ...(newlyMounted.length > 0 ? { newlyMountedTools: newlyMounted } : {}),
                    ...(!arrived ? { navigationTimedOut: true, note: 'Target page is still loading; do NOT claim any form fields were filled.' } : {}),
                  }
                }
                const preview = JSON.stringify(enrichedOutput).slice(0, 300)
                toolExecutions.push({
                  name: toolName,
                  args,
                  ok: !isExplicitFailure,
                  outputPreview: preview,
                  durationMs: Math.max(0, Date.now() - toolStartedAt),
                })
                if (isExplicitFailure) {
                  const errMsg =
                    output && typeof output === 'object' && 'message' in output && typeof (output as { message?: unknown }).message === 'string'
                      ? (output as { message: string }).message
                      : preview
                  return { ok: false, error: errMsg, result: enrichedOutput }
                }
                return { ok: true, result: enrichedOutput }
              } catch (toolErr) {
                const errMsg = toolErr instanceof Error ? toolErr.message : String(toolErr)
                toolExecutions.push({
                  name: toolName,
                  args,
                  ok: false,
                  outputPreview: errMsg.slice(0, 300),
                  durationMs: Math.max(0, Date.now() - toolStartedAt),
                })
                return { ok: false, error: errMsg }
              }
            },
            onEvent: (event) => {
              if (event.type === 'assistant' && event.text.trim()) {
                lastAssistantText = event.text.trim()
              } else if (event.type === 'error' && !lastAssistantText) {
                lastAssistantText = event.message
              }
            },
          })

          finalReply = lastAssistantText || '(Empty response)'
          const durationMs = Math.max(0, Date.now() - startedAt)
          recordAgentTrace({
            domain: 'service',
            source: 'service-drawer',
            status: 'success',
            durationMs,
            sessionId: targetSessionId,
            runId: resolvedRunId,
            traceId: resolvedTraceId,
            provider: providerLabel,
            model: modelLabel,
            pathname: activePathname,
            userPrompt: content,
            matchedSkills: [],
            toolNames: toolExecutions.map((t) => t.name),
            toolExecutions,
            visibleContent: finalReply,
          })
          appendMessageToSession(targetSessionId, {
            id: `a-${Date.now()}`,
            role: 'assistant',
            content: finalReply,
            model: modelLabel,
            sessionId: targetSessionId,
            runId: resolvedRunId,
            traceId: resolvedTraceId,
            durationMs,
            createdAt: Date.now(),
          })
          return
        }

        const cloudDiscoveredNames = new Set<string>()
        let destructiveDeniedThisTurn = false
        for (let round = 0; round < MAX_PAGE_TOOL_ROUNDS; round++) {
          const allClientTools = [...buildClientPageToolDefinitions(), MAGKY_DISCOVER_TOOL_DEFINITION]
          const activePathname = typeof window !== 'undefined' ? window.location.pathname : pathname || '/'
          ensureServiceLocalWorkers()
          const prunedCloud = await selectActiveToolsAsync({
            query: content,
            availableTools: allClientTools,
            history: turnMessages,
            discoveredToolNames: cloudDiscoveredNames,
            embedTexts: embedTextsInCapabilityWorker,
          })
          const clientTools = prunedCloud.tools
          const res = await fetch('/api/ai/chat', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-session-id': targetSessionId,
              'x-run-id': resolvedRunId,
              'x-trace-id': resolvedTraceId,
            },
            signal: controller.signal,
            body: JSON.stringify({
              sessionId: targetSessionId,
              runId: resolvedRunId,
              traceId: resolvedTraceId,
              pathname: activePathname,
              messages: turnMessages,
              ...(selectedChannelIdRef.current ? { channelId: selectedChannelIdRef.current } : {}),
              ...(selectedModelRef.current ? { model: selectedModelRef.current } : {}),
              ...(clientTools.length > 0 ? { tools: clientTools } : {}),
            }),
          })
          const json = (await res.json().catch(() => null)) as {
            message?: string
            data?: {
              reply?: string
              toolCalls?: AgentToolCall[]
              model?: string
              provider?: string
              sessionId?: string
              runId?: string
              traceId?: string
              durationMs?: number
            }
          } | null

          resolvedRunId = json?.data?.runId || res.headers.get('x-run-id') || resolvedRunId
          resolvedTraceId = json?.data?.traceId || res.headers.get('x-trace-id') || resolvedTraceId

          if (!res.ok) {
            const errMsg = json?.message || `HTTP ${res.status}`
            recordLocalLog({
              domain: 'service',
              level: 'error',
              module: 'agent-drawer',
              message: errMsg,
              sessionId: targetSessionId,
              runId: resolvedRunId,
              traceId: resolvedTraceId,
              durationMs: Math.max(0, Date.now() - startedAt),
              meta: { status: res.status, pathname: activePathname },
            })
            recordAgentTrace({
              domain: 'service',
              source: 'service-drawer',
              status: 'error',
              durationMs: Math.max(0, Date.now() - startedAt),
              sessionId: targetSessionId,
              runId: resolvedRunId,
              traceId: resolvedTraceId,
              provider: providerLabel ?? undefined,
              model: modelLabel ?? undefined,
              pathname: activePathname,
              userPrompt: content,
              matchedSkills: [],
              toolNames: toolExecutions.map((t) => t.name),
              toolExecutions,
              error: errMsg,
            })
            appendMessageToSession(targetSessionId, {
              id: `e-${Date.now()}`,
              role: 'error',
              content: errMsg,
              sessionId: targetSessionId,
              runId: resolvedRunId,
              traceId: resolvedTraceId,
              durationMs: Math.max(0, Date.now() - startedAt),
              createdAt: Date.now(),
            })
            return
          }

          if (json?.data?.model) {
            modelLabel = json.data.model
            setActiveModel(modelLabel)
          }
          if (json?.data?.provider) {
            providerLabel = json.data.provider
          }

          const toolCalls = Array.isArray(json?.data?.toolCalls) ? json.data.toolCalls : []
          finalReply = json?.data?.reply || ''

          if (toolCalls.length === 0) {
            break
          }

          turnMessages.push({
            role: 'assistant',
            content: finalReply || null,
            tool_calls: toolCalls,
          })

          for (const call of toolCalls) {
            const toolName = call.function.name
            const toolArgs = parseToolArgs(call.function.arguments)
            const toolStartedAt = Date.now()
            recordLocalLog({
              domain: 'service',
              level: 'debug',
              module: 'webmcp',
              message: `Tool start: ${toolName}`,
              sessionId: targetSessionId,
              runId: resolvedRunId,
              traceId: resolvedTraceId,
              meta: { tool: toolName, args: toolArgs },
            })
            let resultPayload: string
            try {
              if (DESTRUCTIVE_PAGE_TOOLS.has(toolName)) {
                if (destructiveDeniedThisTurn) {
                  resultPayload = JSON.stringify({
                    ok: false,
                    deniedByUser: true,
                    skippedAfterDenial: true,
                    error: 'Skipped because an earlier sensitive action in this turn was denied by the user.',
                  })
                  const toolDurationMs = Math.max(0, Date.now() - toolStartedAt)
                  toolExecutions.push({
                    name: toolName,
                    args: toolArgs,
                    ok: false,
                    outputPreview: resultPayload.slice(0, 300),
                    durationMs: toolDurationMs,
                  })
                  recordLocalLog({
                    domain: 'service',
                    level: 'warn',
                    module: 'webmcp',
                    message: `Tool skipped after denial: ${toolName}`,
                    sessionId: targetSessionId,
                    runId: resolvedRunId,
                    traceId: resolvedTraceId,
                    durationMs: toolDurationMs,
                    meta: { tool: toolName },
                  })
                  turnMessages.push({
                    role: 'tool',
                    tool_call_id: call.id,
                    name: toolName,
                    content: resultPayload,
                  })
                  continue
                }
                const isZh = currentLocale() === 'zh'
                const copy = describeDestructivePageTool(toolName, toolArgs, isZh)
                const approved = await showCustomConfirm({
                  title: copy.title,
                  message: copy.message,
                  confirmLabel: isZh ? '允许' : 'Allow',
                  cancelLabel: isZh ? '拒绝' : 'Deny',
                  danger: true,
                })
                if (!approved) {
                  destructiveDeniedThisTurn = true
                  resultPayload = JSON.stringify({
                    ok: false,
                    deniedByUser: true,
                    error:
                      'User denied this sensitive action. Do NOT retry or invoke other destructive/bulk-delete/toggle tools in this turn; summarize honestly what was completed and what remains unchanged.',
                  })
                  const toolDurationMs = Math.max(0, Date.now() - toolStartedAt)
                  toolExecutions.push({
                    name: toolName,
                    args: toolArgs,
                    ok: false,
                    outputPreview: resultPayload.slice(0, 300),
                    durationMs: toolDurationMs,
                  })
                  recordLocalLog({
                    domain: 'service',
                    level: 'warn',
                    module: 'webmcp',
                    message: `Tool denied by user: ${toolName}`,
                    sessionId: targetSessionId,
                    runId: resolvedRunId,
                    traceId: resolvedTraceId,
                    durationMs: toolDurationMs,
                    meta: { tool: toolName },
                  })
                  turnMessages.push({
                    role: 'tool',
                    tool_call_id: call.id,
                    name: toolName,
                    content: resultPayload,
                  })
                  continue
                }
              }

              const prevToolNames = new Set(allClientTools.map((t) => t.function.name))
              const output = toolName === MAGKY_DISCOVER_TOOL_NAME ? executeMagkyDiscoverTools(toolArgs, allClientTools) : await executeLivePageTool(toolName, toolArgs)
              if (toolName === MAGKY_DISCOVER_TOOL_NAME && output && typeof output === 'object' && 'ok' in output && output.ok === true && 'discoveredToolNames' in output) {
                for (const name of (output as { discoveredToolNames: string[] }).discoveredToolNames) {
                  cloudDiscoveredNames.add(name)
                }
              }
              const isExplicitFailure = Boolean(output && typeof output === 'object' && 'ok' in output && (output as { ok?: unknown }).ok === false)
              const navTarget =
                !isExplicitFailure && output && typeof output === 'object'
                  ? typeof (output as { navigatedTo?: unknown }).navigatedTo === 'string'
                    ? (output as { navigatedTo: string }).navigatedTo
                    : typeof (output as { href?: unknown }).href === 'string'
                      ? (output as { href: string }).href
                      : null
                  : null
              let enrichedOutput: unknown = output ?? { ok: true }
              if (navTarget && navTarget.startsWith('/')) {
                const { tools: freshTools, arrived } = await waitForRouteAndTools(navTarget, prevToolNames, { l1Only: false })
                const newlyMounted = freshTools.filter((t) => !prevToolNames.has(t.function.name)).map((t) => t.function.name)
                for (const name of newlyMounted) {
                  cloudDiscoveredNames.add(name)
                }
                enrichedOutput = {
                  ...(output && typeof output === 'object' ? (output as Record<string, unknown>) : { ok: true }),
                  currentPathname: typeof window !== 'undefined' ? window.location.pathname : navTarget,
                  ...(newlyMounted.length > 0 ? { newlyMountedTools: newlyMounted } : {}),
                  ...(!arrived ? { navigationTimedOut: true, note: 'Target page is still loading; do NOT claim completion.' } : {}),
                }
              }
              resultPayload = JSON.stringify(enrichedOutput)
              const toolDurationMs = Math.max(0, Date.now() - toolStartedAt)
              toolExecutions.push({
                name: toolName,
                args: toolArgs,
                ok: !isExplicitFailure,
                outputPreview: resultPayload.slice(0, 300),
                durationMs: toolDurationMs,
              })
              recordLocalLog({
                domain: 'service',
                level: isExplicitFailure ? 'error' : 'ok',
                module: 'webmcp',
                message: isExplicitFailure ? `Tool failed: ${toolName}` : `Tool ok: ${toolName}`,
                sessionId: targetSessionId,
                runId: resolvedRunId,
                traceId: resolvedTraceId,
                durationMs: toolDurationMs,
                meta: { tool: toolName, resultPreview: resultPayload.slice(0, 300) },
              })
            } catch (toolErr) {
              const errMsg = toolErr instanceof Error ? toolErr.message : String(toolErr)
              resultPayload = JSON.stringify({
                ok: false,
                error: errMsg,
              })
              const toolDurationMs = Math.max(0, Date.now() - toolStartedAt)
              toolExecutions.push({
                name: toolName,
                args: toolArgs,
                ok: false,
                outputPreview: errMsg.slice(0, 300),
                durationMs: toolDurationMs,
              })
              recordLocalLog({
                domain: 'service',
                level: 'error',
                module: 'webmcp',
                message: `Tool failed: ${toolName}`,
                sessionId: targetSessionId,
                runId: resolvedRunId,
                traceId: resolvedTraceId,
                durationMs: toolDurationMs,
                meta: { tool: toolName, error: errMsg },
              })
            }
            turnMessages.push({
              role: 'tool',
              tool_call_id: call.id,
              name: toolName,
              content: resultPayload.slice(0, MAX_TOOL_RESULT_CHARS),
            })
          }

          // Allow Next.js client navigation (`mm_nav_goto`) a tick to mount new page WebMCP scopes.
          await new Promise((resolve) => setTimeout(resolve, 60))
        }

        const runDurationMs = Math.max(0, Date.now() - startedAt)
        recordLocalLog({
          domain: 'service',
          level: 'ok',
          module: 'agent-drawer',
          message: `Run completed${modelLabel ? ` (${modelLabel})` : ''}`,
          sessionId: targetSessionId,
          runId: resolvedRunId,
          traceId: resolvedTraceId,
          durationMs: runDurationMs,
          meta: { model: modelLabel, replyPreview: finalReply.slice(0, 200) },
        })
        recordAgentTrace({
          domain: 'service',
          source: 'service-drawer',
          status: 'success',
          durationMs: runDurationMs,
          sessionId: targetSessionId,
          runId: resolvedRunId,
          traceId: resolvedTraceId,
          provider: providerLabel ?? undefined,
          model: modelLabel ?? undefined,
          pathname: typeof window !== 'undefined' ? window.location.pathname : pathname || '/',
          userPrompt: content,
          matchedSkills: [],
          toolNames: [...new Set(toolExecutions.map((t) => t.name))],
          toolExecutions,
          visibleContent: finalReply || '(Done)',
        })
        appendMessageToSession(targetSessionId, {
          id: `a-${Date.now()}`,
          role: 'assistant',
          content: finalReply || '(Done)',
          model: modelLabel ?? undefined,
          sessionId: targetSessionId,
          runId: resolvedRunId,
          traceId: resolvedTraceId,
          durationMs: Math.max(0, Date.now() - startedAt),
          createdAt: Date.now(),
        })
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          appendMessageToSession(targetSessionId, {
            id: `e-${Date.now()}`,
            role: 'error',
            content: 'Stopped.',
            sessionId: targetSessionId,
            runId,
            traceId,
            durationMs: Math.max(0, Date.now() - startedAt),
            createdAt: Date.now(),
          })
          return
        }
        appendMessageToSession(targetSessionId, {
          id: `e-${Date.now()}`,
          role: 'error',
          content: err instanceof Error ? err.message : 'Network error',
          sessionId: targetSessionId,
          runId,
          traceId,
          durationMs: Math.max(0, Date.now() - startedAt),
          createdAt: Date.now(),
        })
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null
        }
        setSending(false)
        setCurrentRunId(null)
        setCurrentTraceId(null)
      }
    },
    [appendMessageToSession, sending]
  )

  return (
    <WorkspaceAgentContext.Provider
      value={{
        canUseAgent,
        open: canUseAgent && open,
        setOpen,
        toggle,
        close,
        width,
        setWidth,
        adjustWidth,
        persistWidth,
        resetWidth,
        sessionId: activeSession?.sessionId ?? activeSessionId,
        sessions,
        messages,
        sending,
        activeModel,
        availableModels,
        selectedChannelId,
        selectedModel,
        modelsLoading,
        modelsError,
        refreshModels,
        selectModel,
        currentRunId,
        currentTraceId,
        lastRunId: lastRunMeta.runId,
        lastTraceId: lastRunMeta.traceId,
        sendMessage,
        stopRun,
        clearConversation,
        createNewSession,
        switchSession,
        renameSession,
        deleteSession,
      }}
    >
      {children}
    </WorkspaceAgentContext.Provider>
  )
}

export function useWorkspaceAgent(): WorkspaceAgentContextValue {
  const ctx = useContext(WorkspaceAgentContext)
  if (!ctx) {
    throw new Error('useWorkspaceAgent must be used inside WorkspaceAgentProvider.')
  }
  return ctx
}
