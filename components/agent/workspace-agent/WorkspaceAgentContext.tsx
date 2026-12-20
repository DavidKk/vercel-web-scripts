'use client'

import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'

import { executeLivePageTool, getLivePageTools } from '@/initializer/webmcp'
import { readSharedAgentSessions, type SharedAgentMessage, type SharedAgentSession, subscribeSharedAgentSessions, writeSharedAgentSessions } from '@/shared/agent/shared-sessions'
import type { AgentChatMessage, AgentToolCall, AgentToolDefinition } from '@/shared/agent/types'

import { createAgentId, deriveSessionTitle } from './telemetry'

const MAX_PAGE_TOOL_ROUNDS = 6
const MAX_TOOL_RESULT_CHARS = 8_000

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

export type WorkspaceAgentMessage = SharedAgentMessage

export type WorkspaceAgentSession = SharedAgentSession

interface WorkspaceAgentContextValue {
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

export function WorkspaceAgentProvider({ children }: { children: ReactNode }) {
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
  const [currentRunId, setCurrentRunId] = useState<string | null>(null)
  const [currentTraceId, setCurrentTraceId] = useState<string | null>(null)
  const abortRef = useRef<AbortController | null>(null)

  // Hydrate persisted drawer state, width, and sessions on client mount.
  useEffect(() => {
    try {
      const savedWidth = Number(window.localStorage.getItem(WIDTH_STORAGE_KEY))
      if (Number.isFinite(savedWidth) && savedWidth >= MIN_AGENT_DRAWER_WIDTH) {
        setWidthState(clampAgentDrawerWidth(savedWidth))
      }
      const savedOpen = window.localStorage.getItem(OPEN_STORAGE_KEY)
      if (savedOpen === '1') {
        setOpenState(true)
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
    const unsubscribe = subscribeSharedAgentSessions((snapshot, source) => {
      if (source === 'drawer' || !snapshot) return
      setSessions(snapshot.sessions)
      setActiveSessionId(snapshot.activeSessionId)
    })
    return unsubscribe
  }, [])

  // Persist sessions whenever they change after hydration (tagged `source: 'drawer'` so self-echo is ignored while pill updates live).
  useEffect(() => {
    if (!hydrated || !activeSessionId) return
    writeSharedAgentSessions(activeSessionId, sessions, { source: 'drawer' })
  }, [hydrated, activeSessionId, sessions])

  const setOpen = useCallback((next: boolean) => {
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

      try {
        const turnMessages: AgentChatMessage[] = nextHistory
          .filter((m): m is WorkspaceAgentMessage & { role: 'user' | 'assistant' } => m.role === 'user' || m.role === 'assistant')
          .map((m) => ({ role: m.role, content: m.content }))

        let resolvedRunId = runId
        let resolvedTraceId = traceId
        let modelLabel: string | null = null
        let finalReply = ''

        for (let round = 0; round < MAX_PAGE_TOOL_ROUNDS; round++) {
          const clientTools = buildClientPageToolDefinitions()
          const activePathname = typeof window !== 'undefined' ? window.location.pathname : pathname || '/'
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
            appendMessageToSession(targetSessionId, {
              id: `e-${Date.now()}`,
              role: 'error',
              content: json?.message || `HTTP ${res.status}`,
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
            let resultPayload: string
            try {
              const output = await executeLivePageTool(toolName, toolArgs)
              resultPayload = JSON.stringify(output ?? { ok: true })
            } catch (toolErr) {
              resultPayload = JSON.stringify({
                ok: false,
                error: toolErr instanceof Error ? toolErr.message : String(toolErr),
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
        open,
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
