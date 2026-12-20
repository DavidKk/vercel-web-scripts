/**
 * Client-side IndexedDB store for structured Agent run logs (`agent_traces`),
 * sharing the `magky-logs` database with Operation Logs (`logs`) — modeled after YGGIT.
 *
 * - Keeps rich per-run execution traces separate from flat operation logs.
 * - Cross-correlated via `sessionId`, `runId`, and `traceId`.
 * - Redacts sensitive tokens/keys before persistence.
 * - Supports configurable retention (`maxAgeMs` + `maxEntries`) and memory fallback.
 */

import { AGENT_TRACES_STORE, openLogsDb, SETTINGS_STORE } from './localLogStore'
import { redactLogMeta, redactLogString } from './redact'
import {
  type AgentRunTrace,
  type AgentTraceQueryParams,
  type AgentTraceToolExecution,
  DEFAULT_AGENT_TRACE_RETENTION,
  estimateLogEntryBytes,
  type LogPruneResult,
  type LogRetentionConfig,
  type LogStoreStats,
  normalizeLogRetentionConfig,
} from './types'

const TRACE_RETENTION_KEY = 'agent_trace_retention'
const PRUNE_EVERY_N_WRITES = 10
const PRUNE_INTERVAL_MS = 60_000
const MEMORY_FALLBACK_MAX = 200
export const AGENT_TRACES_UPDATED_EVENT = 'magky:agent_traces_updated'

let writesSincePrune = 0
let lastPruneAt = 0
let memoryTraces: AgentRunTrace[] = []
let memoryRetention: LogRetentionConfig = { ...DEFAULT_AGENT_TRACE_RETENTION }

function makeTraceId(): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function' ? crypto.randomUUID().replace(/-/g, '').slice(0, 10) : Math.random().toString(16).slice(2, 12)
  return `tr_${Date.now().toString(36)}_${rand}`
}

function emitTracesUpdated(): void {
  if (typeof window === 'undefined') return
  try {
    window.dispatchEvent(new CustomEvent(AGENT_TRACES_UPDATED_EVENT))
  } catch {
    // Ignore
  }
}

function sanitizeToolExecution(exec: AgentTraceToolExecution): AgentTraceToolExecution {
  return {
    name: (exec.name || 'tool').trim().slice(0, 80),
    ok: Boolean(exec.ok),
    durationMs: Number.isFinite(exec.durationMs) ? Math.max(0, Math.round(exec.durationMs)) : 0,
    ...(exec.args ? { args: redactLogMeta(exec.args) } : {}),
    ...(exec.outputPreview !== undefined ? { outputPreview: redactLogString(exec.outputPreview) } : {}),
  }
}

function enforceTraceSize(entry: AgentRunTrace, maxEntryBytes: number | undefined): AgentRunTrace {
  if (!maxEntryBytes || maxEntryBytes <= 0) return entry
  if (estimateLogEntryBytes(entry) <= maxEntryBytes) return entry
  return {
    ...entry,
    userPrompt: entry.userPrompt.slice(0, 512),
    visibleContent: entry.visibleContent ? `${entry.visibleContent.slice(0, 512)}…[truncated]` : undefined,
    error: entry.error ? `${entry.error.slice(0, 512)}…[truncated]` : undefined,
    toolExecutions: entry.toolExecutions.slice(0, 20).map((exec) => ({
      name: exec.name,
      ok: exec.ok,
      durationMs: exec.durationMs,
      outputPreview: exec.outputPreview ? `${exec.outputPreview.slice(0, 160)}…[truncated]` : undefined,
    })),
  }
}

function sanitizeTrace(input: Omit<AgentRunTrace, 'id' | 'timestamp'> & { id?: string; timestamp?: number }): AgentRunTrace {
  const entry: AgentRunTrace = {
    id: input.id || makeTraceId(),
    domain: input.domain,
    source: input.source,
    status: input.status,
    timestamp: typeof input.timestamp === 'number' ? input.timestamp : Date.now(),
    durationMs: Number.isFinite(input.durationMs) ? Math.max(0, Math.round(input.durationMs)) : 0,
    ...(input.sessionId ? { sessionId: input.sessionId.trim().slice(0, 80) } : {}),
    ...(input.runId ? { runId: input.runId.trim().slice(0, 80) } : {}),
    ...(input.traceId ? { traceId: input.traceId.trim().slice(0, 80) } : {}),
    ...(input.provider ? { provider: input.provider.trim().slice(0, 64) } : {}),
    ...(input.model ? { model: input.model.trim().slice(0, 120) } : {}),
    ...(input.pathname ? { pathname: input.pathname.trim().slice(0, 200) } : {}),
    userPrompt: redactLogString(input.userPrompt || ''),
    matchedSkills: (input.matchedSkills ?? []).slice(0, 20).map((s) => s.trim().slice(0, 80)),
    toolNames: (input.toolNames ?? []).slice(0, 50).map((s) => s.trim().slice(0, 80)),
    toolExecutions: (input.toolExecutions ?? []).slice(0, 60).map(sanitizeToolExecution),
    ...(input.visibleContent !== undefined ? { visibleContent: redactLogString(input.visibleContent) } : {}),
    ...(input.error !== undefined ? { error: redactLogString(input.error) } : {}),
  }
  return enforceTraceSize(entry, memoryRetention.maxEntryBytes)
}

function pruneMemory(retention: LogRetentionConfig): LogPruneResult {
  const before = memoryTraces.length
  const cutoff = retention.maxAgeMs > 0 ? Date.now() - retention.maxAgeMs : 0
  let next = cutoff > 0 ? memoryTraces.filter((e) => e.timestamp >= cutoff) : [...memoryTraces]
  next.sort((a, b) => a.timestamp - b.timestamp)
  if (next.length > retention.maxEntries) {
    next = next.slice(-retention.maxEntries)
  }
  if (retention.maxTotalBytes && retention.maxTotalBytes > 0) {
    let totalBytes = 0
    const kept: AgentRunTrace[] = []
    for (let i = next.length - 1; i >= 0; i--) {
      const size = estimateLogEntryBytes(next[i])
      if (kept.length > 0 && totalBytes + size > retention.maxTotalBytes) break
      totalBytes += size
      kept.push(next[i])
    }
    next = kept.reverse()
  }
  memoryTraces = next.slice(-Math.min(MEMORY_FALLBACK_MAX, retention.maxEntries))
  return { deletedCount: Math.max(0, before - memoryTraces.length), remainingCount: memoryTraces.length }
}

/**
 * Pure predicate matching an `AgentRunTrace` against query filters.
 */
export function matchesAgentTraceQuery(entry: AgentRunTrace, params: AgentTraceQueryParams): boolean {
  if (params.domain && entry.domain !== params.domain) return false
  if (params.source && entry.source !== params.source) return false
  if (params.status && entry.status !== params.status) return false
  if (params.sessionId?.trim() && entry.sessionId !== params.sessionId.trim()) return false
  if (params.runId?.trim() && entry.runId !== params.runId.trim()) return false
  if (params.traceId?.trim() && entry.traceId !== params.traceId.trim()) return false
  if (params.query?.trim()) {
    const q = params.query.trim().toLowerCase()
    const hay = [
      entry.userPrompt,
      entry.model ?? '',
      entry.provider ?? '',
      entry.sessionId ?? '',
      entry.runId ?? '',
      entry.traceId ?? '',
      entry.error ?? '',
      entry.visibleContent ?? '',
      ...entry.toolNames,
      ...entry.matchedSkills,
    ]
      .join(' ')
      .toLowerCase()
    if (!hay.includes(q)) return false
  }
  return true
}

export async function getAgentTraceRetention(): Promise<LogRetentionConfig> {
  const db = await openLogsDb()
  if (!db) return { ...memoryRetention }

  return new Promise<LogRetentionConfig>((resolve) => {
    try {
      const tx = db.transaction(SETTINGS_STORE, 'readonly')
      const req = tx.objectStore(SETTINGS_STORE).get(TRACE_RETENTION_KEY)
      req.onsuccess = () => {
        const raw = req.result as { key: string; value?: Partial<LogRetentionConfig> } | undefined
        const normalized = normalizeLogRetentionConfig(raw?.value, DEFAULT_AGENT_TRACE_RETENTION, { minEntries: 50, maxEntries: 5000 })
        memoryRetention = normalized
        resolve(normalized)
      }
      req.onerror = () => resolve({ ...memoryRetention })
    } catch {
      resolve({ ...memoryRetention })
    }
  })
}

export async function pruneAgentTraces(override?: LogRetentionConfig): Promise<LogPruneResult> {
  const retention = override ? normalizeLogRetentionConfig(override, DEFAULT_AGENT_TRACE_RETENTION, { minEntries: 50, maxEntries: 5000 }) : await getAgentTraceRetention()
  lastPruneAt = Date.now()
  writesSincePrune = 0

  const db = await openLogsDb()
  if (!db) return pruneMemory(retention)

  return new Promise<LogPruneResult>((resolve) => {
    try {
      const tx = db.transaction(AGENT_TRACES_STORE, 'readwrite')
      const store = tx.objectStore(AGENT_TRACES_STORE)
      const index = store.index('by_timestamp')
      const cutoff = retention.maxAgeMs > 0 ? Date.now() - retention.maxAgeMs : 0
      const maxTotalBytes = retention.maxTotalBytes && retention.maxTotalBytes > 0 ? retention.maxTotalBytes : 0
      let deletedCount = 0
      let keptCount = 0
      let keptBytes = 0

      const req = index.openCursor(null, 'prev')
      req.onsuccess = () => {
        const cursor = req.result
        if (!cursor) {
          tx.oncomplete = () => resolve({ deletedCount, remainingCount: keptCount })
          return
        }
        const entry = cursor.value as AgentRunTrace
        const size = maxTotalBytes > 0 ? estimateLogEntryBytes(entry) : 0
        const expired = cutoff > 0 && entry.timestamp < cutoff
        const overCount = keptCount >= retention.maxEntries
        const overBytes = maxTotalBytes > 0 && keptCount > 0 && keptBytes + size > maxTotalBytes
        if (expired || overCount || overBytes) {
          cursor.delete()
          deletedCount += 1
        } else {
          keptCount += 1
          keptBytes += size
        }
        cursor.continue()
      }
      req.onerror = () => resolve({ deletedCount: 0, remainingCount: 0 })
      tx.onerror = () => resolve({ deletedCount: 0, remainingCount: 0 })
    } catch {
      resolve({ deletedCount: 0, remainingCount: 0 })
    }
  })
}

export async function setAgentTraceRetention(next: Partial<LogRetentionConfig>): Promise<{ retention: LogRetentionConfig; pruneResult: LogPruneResult }> {
  const normalized = normalizeLogRetentionConfig(next, DEFAULT_AGENT_TRACE_RETENTION, { minEntries: 50, maxEntries: 5000 })
  memoryRetention = normalized
  const db = await openLogsDb()
  if (db) {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(SETTINGS_STORE, 'readwrite')
        tx.objectStore(SETTINGS_STORE).put({ key: TRACE_RETENTION_KEY, value: normalized })
        tx.oncomplete = () => resolve()
        tx.onerror = () => resolve()
      } catch {
        resolve()
      }
    })
  }
  const pruneResult = await pruneAgentTraces(normalized)
  emitTracesUpdated()
  return { retention: normalized, pruneResult }
}

/**
 * Persist a structured Agent run trace without blocking UI interactions.
 */
export function recordAgentTrace(input: Omit<AgentRunTrace, 'id' | 'timestamp'> & { id?: string; timestamp?: number }): void {
  const entry = sanitizeTrace(input)
  void (async () => {
    const db = await openLogsDb()
    if (!db) {
      memoryTraces.push(entry)
      pruneMemory(memoryRetention)
      emitTracesUpdated()
      return
    }
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(AGENT_TRACES_STORE, 'readwrite')
        tx.objectStore(AGENT_TRACES_STORE).put(entry)
        tx.oncomplete = () => resolve()
        tx.onerror = () => resolve()
      } catch {
        resolve()
      }
    })
    writesSincePrune += 1
    if (writesSincePrune >= PRUNE_EVERY_N_WRITES || Date.now() - lastPruneAt >= PRUNE_INTERVAL_MS) {
      await pruneAgentTraces()
    }
    emitTracesUpdated()
  })().catch(() => {
    // Never interrupt caller flow on logging errors
  })
}

export async function queryAgentTraces(params: AgentTraceQueryParams = {}): Promise<AgentRunTrace[]> {
  const limit = Math.max(1, Math.min(300, params.limit ?? 100))
  const db = await openLogsDb()
  if (!db) {
    return [...memoryTraces]
      .sort((a, b) => b.timestamp - a.timestamp)
      .filter((entry) => matchesAgentTraceQuery(entry, params))
      .slice(0, limit)
  }

  return new Promise<AgentRunTrace[]>((resolve) => {
    try {
      const tx = db.transaction(AGENT_TRACES_STORE, 'readonly')
      const store = tx.objectStore(AGENT_TRACES_STORE)
      const results: AgentRunTrace[] = []

      let req: IDBRequest<IDBCursorWithValue | null>
      if (params.runId?.trim()) {
        req = store.index('by_runId').openCursor(IDBKeyRange.only(params.runId.trim()), 'prev')
      } else if (params.traceId?.trim()) {
        req = store.index('by_traceId').openCursor(IDBKeyRange.only(params.traceId.trim()), 'prev')
      } else if (params.sessionId?.trim()) {
        req = store.index('by_sessionId').openCursor(IDBKeyRange.only(params.sessionId.trim()), 'prev')
      } else {
        req = store.index('by_timestamp').openCursor(null, 'prev')
      }

      req.onsuccess = () => {
        const cursor = req.result
        if (!cursor || results.length >= limit) {
          resolve(results.sort((a, b) => b.timestamp - a.timestamp))
          return
        }
        const entry = cursor.value as AgentRunTrace
        if (matchesAgentTraceQuery(entry, params)) {
          results.push(entry)
        }
        cursor.continue()
      }
      req.onerror = () => resolve([])
    } catch {
      resolve([])
    }
  })
}

export async function getAgentTraceStats(): Promise<LogStoreStats> {
  const retention = await getAgentTraceRetention()
  const db = await openLogsDb()
  if (!db) {
    const sorted = [...memoryTraces].sort((a, b) => a.timestamp - b.timestamp)
    return {
      count: sorted.length,
      oldestAt: sorted[0]?.timestamp ?? null,
      newestAt: sorted[sorted.length - 1]?.timestamp ?? null,
      retention,
    }
  }

  return new Promise<LogStoreStats>((resolve) => {
    try {
      const tx = db.transaction(AGENT_TRACES_STORE, 'readonly')
      const store = tx.objectStore(AGENT_TRACES_STORE)
      const index = store.index('by_timestamp')
      let count = 0
      let oldestAt: number | null = null
      let newestAt: number | null = null

      const countReq = store.count()
      countReq.onsuccess = () => {
        count = countReq.result
      }
      const firstReq = index.openCursor(null, 'next')
      firstReq.onsuccess = () => {
        if (firstReq.result) oldestAt = (firstReq.result.value as AgentRunTrace).timestamp
      }
      const lastReq = index.openCursor(null, 'prev')
      lastReq.onsuccess = () => {
        if (lastReq.result) newestAt = (lastReq.result.value as AgentRunTrace).timestamp
      }
      tx.oncomplete = () => resolve({ count, oldestAt, newestAt, retention })
      tx.onerror = () => resolve({ count: 0, oldestAt: null, newestAt: null, retention })
    } catch {
      resolve({ count: 0, oldestAt: null, newestAt: null, retention })
    }
  })
}

export async function clearAgentTraces(): Promise<void> {
  memoryTraces = []
  const db = await openLogsDb()
  if (db) {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(AGENT_TRACES_STORE, 'readwrite')
        tx.objectStore(AGENT_TRACES_STORE).clear()
        tx.oncomplete = () => resolve()
        tx.onerror = () => resolve()
      } catch {
        resolve()
      }
    })
  }
  emitTracesUpdated()
}
