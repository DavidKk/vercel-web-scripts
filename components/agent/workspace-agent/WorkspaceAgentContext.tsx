'use client'

import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'

import { tryOpenExtensionAgentSidePanel } from '@/shared/agent/web-storage-client'

import { createAgentId, deriveSessionTitle } from './telemetry'

export interface WorkspaceAgentMessage {
  id: string
  role: 'user' | 'assistant' | 'error'
  content: string
  model?: string
  sessionId: string
  runId?: string
  traceId?: string
  durationMs?: number
  createdAt: number
}

export interface WorkspaceAgentSession {
  sessionId: string
  title: string
  customTitle?: string
  updatedAt: number
  messages: WorkspaceAgentMessage[]
}

interface PersistedAgentSessions {
  activeSessionId: string
  sessions: WorkspaceAgentSession[]
}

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
const SESSIONS_STORAGE_KEY = 'magickmonkey.agent.sessions.v1'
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

function readPersistedSessions(): PersistedAgentSessions | null {
  try {
    const raw = window.localStorage.getItem(SESSIONS_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<PersistedAgentSessions> | null
    if (!parsed || !Array.isArray(parsed.sessions) || parsed.sessions.length === 0) return null
    const sessions = parsed.sessions
      .filter((s): s is WorkspaceAgentSession => Boolean(s && typeof s.sessionId === 'string' && Array.isArray(s.messages)))
      .slice(0, MAX_SESSIONS)
      .map((s) => ({
        sessionId: s.sessionId,
        title: typeof s.title === 'string' ? s.title : '',
        ...(typeof s.customTitle === 'string' && s.customTitle.trim() ? { customTitle: s.customTitle.trim() } : {}),
        updatedAt: typeof s.updatedAt === 'number' ? s.updatedAt : Date.now(),
        messages: s.messages.slice(-MAX_MESSAGES_PER_SESSION),
      }))
    if (sessions.length === 0) return null
    const activeSessionId =
      typeof parsed.activeSessionId === 'string' && sessions.some((s) => s.sessionId === parsed.activeSessionId) ? parsed.activeSessionId : sessions[0].sessionId
    return { activeSessionId, sessions }
  } catch {
    return null
  }
}

function writePersistedSessions(activeSessionId: string, sessions: WorkspaceAgentSession[]): void {
  try {
    const trimmed = sessions.slice(0, MAX_SESSIONS).map((s) => ({
      ...s,
      messages: s.messages.slice(-MAX_MESSAGES_PER_SESSION),
    }))
    const payload: PersistedAgentSessions = { activeSessionId, sessions: trimmed }
    window.localStorage.setItem(SESSIONS_STORAGE_KEY, JSON.stringify(payload))
  } catch {
    // Ignore storage quota errors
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

    const restored = readPersistedSessions()
    if (restored) {
      setSessions(restored.sessions)
      setActiveSessionId(restored.activeSessionId)
    } else {
      const initial = createEmptySession()
      setSessions([initial])
      setActiveSessionId(initial.sessionId)
    }
    setHydrated(true)
  }, [])

  // Persist sessions whenever they change after hydration.
  useEffect(() => {
    if (!hydrated || !activeSessionId) return
    writePersistedSessions(activeSessionId, sessions)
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
    if (open) {
      setOpen(false)
      return
    }
    void tryOpenExtensionAgentSidePanel().then((openedExtension) => {
      if (!openedExtension) {
        setOpen(true)
      }
    })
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
        const res = await fetch('/api/ai/chat', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-session-id': targetSessionId,
            'x-run-id': runId,
            'x-trace-id': traceId,
          },
          signal: controller.signal,
          body: JSON.stringify({
            sessionId: targetSessionId,
            runId,
            traceId,
            pathname: pathname || (typeof window !== 'undefined' ? window.location.pathname : '/'),
            messages: nextHistory
              .filter((m): m is WorkspaceAgentMessage & { role: 'user' | 'assistant' } => m.role === 'user' || m.role === 'assistant')
              .map((m) => ({ role: m.role, content: m.content })),
          }),
        })
        const json = (await res.json().catch(() => null)) as {
          message?: string
          data?: { reply?: string; model?: string; provider?: string; sessionId?: string; runId?: string; traceId?: string; durationMs?: number }
        } | null

        const resolvedRunId = json?.data?.runId || res.headers.get('x-run-id') || runId
        const resolvedTraceId = json?.data?.traceId || res.headers.get('x-trace-id') || traceId
        const durationMs = typeof json?.data?.durationMs === 'number' ? json.data.durationMs : Math.max(0, Date.now() - startedAt)

        if (!res.ok) {
          appendMessageToSession(targetSessionId, {
            id: `e-${Date.now()}`,
            role: 'error',
            content: json?.message || `HTTP ${res.status}`,
            sessionId: targetSessionId,
            runId: resolvedRunId,
            traceId: resolvedTraceId,
            durationMs,
            createdAt: Date.now(),
          })
          return
        }

        const modelLabel = json?.data?.model || null
        if (modelLabel) setActiveModel(modelLabel)

        appendMessageToSession(targetSessionId, {
          id: `a-${Date.now()}`,
          role: 'assistant',
          content: json?.data?.reply || '',
          model: modelLabel ?? undefined,
          sessionId: targetSessionId,
          runId: resolvedRunId,
          traceId: resolvedTraceId,
          durationMs,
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
