/**
 * @jest-environment jsdom
 */

import {
  appendSharedAgentMessage,
  readSharedAgentSessions,
  SHARED_AGENT_SESSIONS_STORAGE_KEY,
  subscribeSharedAgentSessions,
  writeSharedAgentSessions,
} from '@/shared/agent/shared-sessions'

describe('shared-sessions (Kiki drawer ↔ pill sync)', () => {
  beforeEach(() => {
    window.localStorage.clear()
  })

  it('appends messages into the shared active session and notifies subscribers live', () => {
    const events: Array<{ activeSessionId: string; count: number; source?: string }> = []
    const unsub = subscribeSharedAgentSessions((snapshot, source) => {
      if (!snapshot) return
      const active = snapshot.sessions.find((s) => s.sessionId === snapshot.activeSessionId)
      events.push({ activeSessionId: snapshot.activeSessionId, count: active?.messages.length ?? 0, source })
    })

    appendSharedAgentMessage({
      id: 'u-1',
      role: 'user',
      content: 'Hello Kiki',
      sessionId: 'sess_shared',
      runId: 'run_1',
      traceId: 'tr_1',
      createdAt: 100,
    })

    appendSharedAgentMessage({
      id: 'a-1',
      role: 'assistant',
      content: 'Hi! How can I help?',
      sessionId: 'sess_shared',
      runId: 'run_1',
      traceId: 'tr_1',
      durationMs: 420,
      createdAt: 200,
    })

    const stored = readSharedAgentSessions()
    expect(stored?.activeSessionId).toBe('sess_shared')
    expect(stored?.sessions[0]?.title).toBe('Hello Kiki')
    expect(stored?.sessions[0]?.messages).toHaveLength(2)
    expect(events).toEqual([
      { activeSessionId: 'sess_shared', count: 1, source: undefined },
      { activeSessionId: 'sess_shared', count: 2, source: undefined },
    ])

    writeSharedAgentSessions('sess_shared', stored!.sessions, { source: 'drawer' })
    expect(events[2]?.source).toBe('drawer')
    expect(window.localStorage.getItem(SHARED_AGENT_SESSIONS_STORAGE_KEY)).toContain('Hello Kiki')

    unsub()
  })
})
