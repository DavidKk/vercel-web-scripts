/**
 * Shared localStorage session store for Kiki (right-hand workspace drawer + in-page Kiki pill).
 * Mirrors YGGIT's "mini sidebar" model: both surfaces read/write the exact same `activeSessionId`
 * and message list, staying synchronized in real time via a custom window event and `storage`.
 */

export interface SharedAgentMessage {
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

export interface SharedAgentSession {
  sessionId: string
  title: string
  customTitle?: string
  updatedAt: number
  messages: SharedAgentMessage[]
}

export interface SharedAgentSessionsEnvelope {
  activeSessionId: string
  sessions: SharedAgentSession[]
}

export const SHARED_AGENT_SESSIONS_STORAGE_KEY = 'magickmonkey.agent.sessions.v1'
export const SHARED_AGENT_SESSIONS_EVENT = 'vws:agent_sessions_updated'
export const MAX_SHARED_AGENT_SESSIONS = 20
export const MAX_SHARED_AGENT_MESSAGES = 60

export function createSharedAgentId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
      : `${Date.now().toString(16)}${Math.random().toString(16).slice(2, 8)}`
  return `${prefix}_${rand}`
}

export function deriveSharedSessionTitle(messages: readonly SharedAgentMessage[]): string {
  const firstUser = messages.find((m) => m.role === 'user' && m.content.trim())
  if (!firstUser) return ''
  const line = firstUser.content.trim().split(/\r?\n/)[0]?.trim() ?? ''
  return line.length > 40 ? `${line.slice(0, 40)}…` : line
}

export function readSharedAgentSessions(): SharedAgentSessionsEnvelope | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.localStorage.getItem(SHARED_AGENT_SESSIONS_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<SharedAgentSessionsEnvelope> | null
    if (!parsed || !Array.isArray(parsed.sessions) || parsed.sessions.length === 0) return null
    const sessions = parsed.sessions
      .filter((s): s is SharedAgentSession => Boolean(s && typeof s.sessionId === 'string' && Array.isArray(s.messages)))
      .slice(0, MAX_SHARED_AGENT_SESSIONS)
      .map((s) => ({
        sessionId: s.sessionId,
        title: typeof s.title === 'string' ? s.title : '',
        ...(typeof s.customTitle === 'string' && s.customTitle.trim() ? { customTitle: s.customTitle.trim() } : {}),
        updatedAt: typeof s.updatedAt === 'number' ? s.updatedAt : Date.now(),
        messages: s.messages.slice(-MAX_SHARED_AGENT_MESSAGES),
      }))
    if (sessions.length === 0) return null
    const activeSessionId =
      typeof parsed.activeSessionId === 'string' && sessions.some((s) => s.sessionId === parsed.activeSessionId) ? parsed.activeSessionId : sessions[0].sessionId
    return { activeSessionId, sessions }
  } catch {
    return null
  }
}

export function writeSharedAgentSessions(activeSessionId: string, sessions: readonly SharedAgentSession[], options?: { silent?: boolean; source?: 'drawer' | 'pill' }): void {
  if (typeof window === 'undefined') return
  try {
    const trimmed = sessions.slice(0, MAX_SHARED_AGENT_SESSIONS).map((s) => ({
      ...s,
      messages: s.messages.slice(-MAX_SHARED_AGENT_MESSAGES),
    }))
    const payload: SharedAgentSessionsEnvelope = { activeSessionId, sessions: trimmed }
    window.localStorage.setItem(SHARED_AGENT_SESSIONS_STORAGE_KEY, JSON.stringify(payload))
    if (!options?.silent) {
      window.dispatchEvent(new CustomEvent(SHARED_AGENT_SESSIONS_EVENT, { detail: { activeSessionId, source: options?.source } }))
    }
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Append a message into the active (or specified) shared Kiki session and notify all listeners.
 */
export function appendSharedAgentMessage(message: SharedAgentMessage): SharedAgentSessionsEnvelope {
  const existing = readSharedAgentSessions()
  const targetSessionId = message.sessionId || existing?.activeSessionId || createSharedAgentId('sess')
  const normalizedMsg: SharedAgentMessage = { ...message, sessionId: targetSessionId }

  let sessions: SharedAgentSession[]
  if (!existing) {
    sessions = [
      {
        sessionId: targetSessionId,
        title: deriveSharedSessionTitle([normalizedMsg]),
        updatedAt: normalizedMsg.createdAt,
        messages: [normalizedMsg],
      },
    ]
  } else {
    const found = existing.sessions.some((s) => s.sessionId === targetSessionId)
    if (!found) {
      sessions = [
        {
          sessionId: targetSessionId,
          title: deriveSharedSessionTitle([normalizedMsg]),
          updatedAt: normalizedMsg.createdAt,
          messages: [normalizedMsg],
        },
        ...existing.sessions,
      ]
    } else {
      sessions = existing.sessions.map((s) => {
        if (s.sessionId !== targetSessionId) return s
        const nextMessages = [...s.messages, normalizedMsg].slice(-MAX_SHARED_AGENT_MESSAGES)
        return {
          ...s,
          title: s.title || deriveSharedSessionTitle(nextMessages),
          updatedAt: normalizedMsg.createdAt,
          messages: nextMessages,
        }
      })
    }
  }

  writeSharedAgentSessions(targetSessionId, sessions)
  return { activeSessionId: targetSessionId, sessions: sessions.slice(0, MAX_SHARED_AGENT_SESSIONS) }
}

/**
 * Subscribe to shared session updates from the same tab (drawer ↔ pill) or other tabs.
 */
export function subscribeSharedAgentSessions(listener: (snapshot: SharedAgentSessionsEnvelope | null, source?: 'drawer' | 'pill') => void): () => void {
  if (typeof window === 'undefined') return () => undefined
  const handleCustom = (event: Event) => {
    const source = (event as CustomEvent<{ source?: 'drawer' | 'pill' } | undefined>).detail?.source
    listener(readSharedAgentSessions(), source)
  }
  const handleStorage = (event: StorageEvent) => {
    if (event.key === SHARED_AGENT_SESSIONS_STORAGE_KEY) {
      listener(readSharedAgentSessions())
    }
  }
  window.addEventListener(SHARED_AGENT_SESSIONS_EVENT, handleCustom)
  window.addEventListener('storage', handleStorage)
  return () => {
    window.removeEventListener(SHARED_AGENT_SESSIONS_EVENT, handleCustom)
    window.removeEventListener('storage', handleStorage)
  }
}
