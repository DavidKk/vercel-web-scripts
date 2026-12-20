/**
 * Client-side IndexedDB local log store for Magky Service (`domain: 'service'`).
 *
 * - Zero external dependencies, zero Turso write overhead.
 * - Supports configurable retention (`maxAgeMs` + `maxEntries`) with automatic pruning.
 * - Gracefully degrades to an in-memory ring buffer if IndexedDB is unavailable (SSR / private mode).
 * - Team editions can swap in a remote `LogSink` (e.g. Axiom / Loki) behind the same API shape.
 */

import { redactLogMeta, redactLogString } from './redact'
import {
  DEFAULT_SERVICE_LOG_RETENTION,
  estimateLogEntryBytes,
  type LogDomain,
  type LogLevel,
  type LogPruneResult,
  type LogQueryParams,
  type LogRetentionConfig,
  type LogStoreStats,
  normalizeLogRetentionConfig,
  type UnifiedLogEntry,
} from './types'

export const LOGS_DB_NAME = 'magky-logs'
export const LOGS_DB_VERSION = 2
export const LOGS_STORE = 'logs'
export const AGENT_TRACES_STORE = 'agent_traces'
export const SETTINGS_STORE = 'settings'
const RETENTION_KEY = 'retention'
const PRUNE_EVERY_N_WRITES = 20
const PRUNE_INTERVAL_MS = 60_000
const MEMORY_FALLBACK_MAX = 200
export const LOCAL_LOGS_UPDATED_EVENT = 'magky:local_logs_updated'

let dbPromise: Promise<IDBDatabase | null> | null = null
let writesSincePrune = 0
let lastPruneAt = 0
let memoryFallback: UnifiedLogEntry[] = []
let memoryRetention: LogRetentionConfig = { ...DEFAULT_SERVICE_LOG_RETENTION }

function hasIndexedDb(): boolean {
  return typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined'
}

function makeLogId(): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function' ? crypto.randomUUID().replace(/-/g, '').slice(0, 10) : Math.random().toString(16).slice(2, 12)
  return `log_${Date.now().toString(36)}_${rand}`
}

function emitLogsUpdated(): void {
  if (typeof window === 'undefined') return
  try {
    window.dispatchEvent(new CustomEvent(LOCAL_LOGS_UPDATED_EVENT))
  } catch {
    // Ignore
  }
}

/**
 * Open the shared `magky-logs` IndexedDB (hosts both `logs` and `agent_traces` stores).
 */
export function openLogsDb(): Promise<IDBDatabase | null> {
  if (!hasIndexedDb()) return Promise.resolve(null)
  if (dbPromise) return dbPromise

  dbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const req = window.indexedDB.open(LOGS_DB_NAME, LOGS_DB_VERSION)
      req.onupgradeneeded = () => {
        const db = req.result
        if (!db.objectStoreNames.contains(LOGS_STORE)) {
          const store = db.createObjectStore(LOGS_STORE, { keyPath: 'id' })
          store.createIndex('by_createdAt', 'createdAt', { unique: false })
          store.createIndex('by_sessionId', 'sessionId', { unique: false })
          store.createIndex('by_runId', 'runId', { unique: false })
          store.createIndex('by_traceId', 'traceId', { unique: false })
          store.createIndex('by_level', 'level', { unique: false })
          store.createIndex('by_domain', 'domain', { unique: false })
        }
        if (!db.objectStoreNames.contains(AGENT_TRACES_STORE)) {
          const traceStore = db.createObjectStore(AGENT_TRACES_STORE, { keyPath: 'id' })
          traceStore.createIndex('by_timestamp', 'timestamp', { unique: false })
          traceStore.createIndex('by_sessionId', 'sessionId', { unique: false })
          traceStore.createIndex('by_runId', 'runId', { unique: false })
          traceStore.createIndex('by_traceId', 'traceId', { unique: false })
          traceStore.createIndex('by_status', 'status', { unique: false })
          traceStore.createIndex('by_source', 'source', { unique: false })
        }
        if (!db.objectStoreNames.contains(SETTINGS_STORE)) {
          db.createObjectStore(SETTINGS_STORE, { keyPath: 'key' })
        }
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => resolve(null)
      req.onblocked = () => resolve(null)
    } catch {
      resolve(null)
    }
  })

  return dbPromise
}

const openDb = openLogsDb

function enforceEntrySize(entry: UnifiedLogEntry, maxEntryBytes: number | undefined): UnifiedLogEntry {
  if (!maxEntryBytes || maxEntryBytes <= 0) return entry
  if (estimateLogEntryBytes(entry) <= maxEntryBytes) return entry
  const trimmedMsg = entry.message.length > 512 ? `${entry.message.slice(0, 512)}…[truncated]` : entry.message
  const compact: UnifiedLogEntry = {
    ...entry,
    message: trimmedMsg,
    ...(entry.meta ? { meta: { truncated: true, reason: `exceeded ${maxEntryBytes} bytes` } } : {}),
  }
  return compact
}

function sanitizeEntry(input: Omit<UnifiedLogEntry, 'id' | 'createdAt' | 'domain'> & { id?: string; createdAt?: number; domain?: LogDomain }): UnifiedLogEntry {
  const entry: UnifiedLogEntry = {
    id: input.id || makeLogId(),
    domain: input.domain ?? 'service',
    level: input.level,
    module: (input.module || 'app').trim().slice(0, 64),
    message: redactLogString(input.message || ''),
    createdAt: typeof input.createdAt === 'number' ? input.createdAt : Date.now(),
    ...(input.sessionId ? { sessionId: input.sessionId.trim().slice(0, 80) } : {}),
    ...(input.runId ? { runId: input.runId.trim().slice(0, 80) } : {}),
    ...(input.traceId ? { traceId: input.traceId.trim().slice(0, 80) } : {}),
    ...(typeof input.durationMs === 'number' && Number.isFinite(input.durationMs) ? { durationMs: Math.max(0, Math.round(input.durationMs)) } : {}),
    ...(input.meta ? { meta: redactLogMeta(input.meta) } : {}),
  }
  return enforceEntrySize(entry, memoryRetention.maxEntryBytes)
}

function pruneMemory(retention: LogRetentionConfig): LogPruneResult {
  const before = memoryFallback.length
  const cutoff = retention.maxAgeMs > 0 ? Date.now() - retention.maxAgeMs : 0
  let next = cutoff > 0 ? memoryFallback.filter((e) => e.createdAt >= cutoff) : [...memoryFallback]
  next.sort((a, b) => a.createdAt - b.createdAt)
  if (next.length > retention.maxEntries) {
    next = next.slice(-retention.maxEntries)
  }
  if (retention.maxTotalBytes && retention.maxTotalBytes > 0) {
    let totalBytes = 0
    const kept: UnifiedLogEntry[] = []
    for (let i = next.length - 1; i >= 0; i--) {
      const size = estimateLogEntryBytes(next[i])
      if (kept.length > 0 && totalBytes + size > retention.maxTotalBytes) break
      totalBytes += size
      kept.push(next[i])
    }
    next = kept.reverse()
  }
  memoryFallback = next.slice(-Math.min(MEMORY_FALLBACK_MAX, retention.maxEntries))
  return { deletedCount: Math.max(0, before - memoryFallback.length), remainingCount: memoryFallback.length }
}

/**
 * Pure matching helper shared by IndexedDB & memory fallback queries.
 */
export function matchesLogQuery(entry: UnifiedLogEntry, params: LogQueryParams): boolean {
  if (params.domain && entry.domain !== params.domain) return false
  if (params.levels && params.levels.length > 0 && !params.levels.includes(entry.level)) return false
  if (params.module && !entry.module.toLowerCase().includes(params.module.trim().toLowerCase())) return false
  if (params.sessionId && (entry.sessionId ?? '') !== params.sessionId.trim()) return false
  if (params.runId && (entry.runId ?? '') !== params.runId.trim()) return false
  if (params.traceId && (entry.traceId ?? '') !== params.traceId.trim()) return false
  if (typeof params.sinceMs === 'number' && entry.createdAt < params.sinceMs) return false
  if (params.query && params.query.trim()) {
    const q = params.query.trim().toLowerCase()
    const hay =
      `${entry.module}\n${entry.message}\n${entry.sessionId ?? ''}\n${entry.runId ?? ''}\n${entry.traceId ?? ''}\n${entry.meta ? JSON.stringify(entry.meta) : ''}`.toLowerCase()
    if (!hay.includes(q)) return false
  }
  return true
}

export async function getLocalLogRetention(): Promise<LogRetentionConfig> {
  const db = await openDb()
  if (!db) return { ...memoryRetention }

  return new Promise<LogRetentionConfig>((resolve) => {
    try {
      const tx = db.transaction(SETTINGS_STORE, 'readonly')
      const req = tx.objectStore(SETTINGS_STORE).get(RETENTION_KEY)
      req.onsuccess = () => {
        const rec = req.result as { value?: Partial<LogRetentionConfig> } | undefined
        resolve(normalizeLogRetentionConfig(rec?.value, DEFAULT_SERVICE_LOG_RETENTION))
      }
      req.onerror = () => resolve({ ...DEFAULT_SERVICE_LOG_RETENTION })
    } catch {
      resolve({ ...DEFAULT_SERVICE_LOG_RETENTION })
    }
  })
}

export async function pruneLocalLogs(retentionOverride?: LogRetentionConfig): Promise<LogPruneResult> {
  const retention = normalizeLogRetentionConfig(retentionOverride ?? (await getLocalLogRetention()), DEFAULT_SERVICE_LOG_RETENTION)
  const db = await openDb()
  if (!db) {
    return pruneMemory(retention)
  }

  return new Promise<LogPruneResult>((resolve) => {
    try {
      const tx = db.transaction(LOGS_STORE, 'readwrite')
      const store = tx.objectStore(LOGS_STORE)
      const index = store.index('by_createdAt')
      const cutoff = retention.maxAgeMs > 0 ? Date.now() - retention.maxAgeMs : 0
      const maxTotalBytes = retention.maxTotalBytes && retention.maxTotalBytes > 0 ? retention.maxTotalBytes : 0
      let deletedCount = 0
      let keptCount = 0
      let keptBytes = 0

      // Walk newest -> oldest so age, count, and total-byte caps are all enforced in one pass.
      const cursorReq = index.openCursor(null, 'prev')
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result
        if (!cursor) return
        const entry = cursor.value as UnifiedLogEntry
        const size = maxTotalBytes > 0 ? estimateLogEntryBytes(entry) : 0
        const expired = cutoff > 0 && entry.createdAt < cutoff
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

      tx.oncomplete = () => {
        lastPruneAt = Date.now()
        writesSincePrune = 0
        const countTx = db.transaction(LOGS_STORE, 'readonly')
        const cReq = countTx.objectStore(LOGS_STORE).count()
        cReq.onsuccess = () => resolve({ deletedCount, remainingCount: cReq.result })
        cReq.onerror = () => resolve({ deletedCount, remainingCount: 0 })
      }
      tx.onerror = () => resolve({ deletedCount: 0, remainingCount: 0 })
    } catch {
      resolve({ deletedCount: 0, remainingCount: 0 })
    }
  })
}

export async function setLocalLogRetention(next: Partial<LogRetentionConfig>): Promise<{ retention: LogRetentionConfig; pruneResult: LogPruneResult }> {
  const retention = normalizeLogRetentionConfig(next, DEFAULT_SERVICE_LOG_RETENTION)
  memoryRetention = { ...retention }
  const db = await openDb()
  if (db) {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(SETTINGS_STORE, 'readwrite')
        tx.objectStore(SETTINGS_STORE).put({ key: RETENTION_KEY, value: retention })
        tx.oncomplete = () => resolve()
        tx.onerror = () => resolve()
      } catch {
        resolve()
      }
    })
  }
  const pruneResult = await pruneLocalLogs(retention)
  emitLogsUpdated()
  return { retention, pruneResult }
}

/**
 * Append a redacted local log entry (fire-and-forget safe; never throws).
 */
export function recordLocalLog(input: Omit<UnifiedLogEntry, 'id' | 'createdAt' | 'domain'> & { id?: string; createdAt?: number; domain?: LogDomain; level: LogLevel }): void {
  const entry = sanitizeEntry(input)
  void (async () => {
    const db = await openDb()
    if (!db) {
      memoryFallback.push(entry)
      pruneMemory(memoryRetention)
      emitLogsUpdated()
      return
    }
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(LOGS_STORE, 'readwrite')
        tx.objectStore(LOGS_STORE).put(entry)
        tx.oncomplete = () => resolve()
        tx.onerror = () => resolve()
      } catch {
        resolve()
      }
    })
    writesSincePrune += 1
    if (writesSincePrune >= PRUNE_EVERY_N_WRITES || Date.now() - lastPruneAt >= PRUNE_INTERVAL_MS) {
      await pruneLocalLogs()
    }
    emitLogsUpdated()
  })().catch(() => {
    // Never interrupt caller flow on logging errors
  })
}

export async function queryLocalLogs(params: LogQueryParams = {}): Promise<UnifiedLogEntry[]> {
  const limit = Math.max(1, Math.min(500, params.limit ?? 200))
  const db = await openDb()
  if (!db) {
    return [...memoryFallback]
      .sort((a, b) => b.createdAt - a.createdAt)
      .filter((entry) => matchesLogQuery(entry, params))
      .slice(0, limit)
  }

  return new Promise<UnifiedLogEntry[]>((resolve) => {
    try {
      const tx = db.transaction(LOGS_STORE, 'readonly')
      const store = tx.objectStore(LOGS_STORE)
      const results: UnifiedLogEntry[] = []

      // Use exact ID indexes when filtering by a single correlation ID for fast lookup.
      let req: IDBRequest<IDBCursorWithValue | null>
      if (params.runId?.trim()) {
        req = store.index('by_runId').openCursor(IDBKeyRange.only(params.runId.trim()), 'prev')
      } else if (params.traceId?.trim()) {
        req = store.index('by_traceId').openCursor(IDBKeyRange.only(params.traceId.trim()), 'prev')
      } else if (params.sessionId?.trim()) {
        req = store.index('by_sessionId').openCursor(IDBKeyRange.only(params.sessionId.trim()), 'prev')
      } else {
        req = store.index('by_createdAt').openCursor(null, 'prev')
      }

      req.onsuccess = () => {
        const cursor = req.result
        if (!cursor || results.length >= limit) {
          resolve(results.sort((a, b) => b.createdAt - a.createdAt))
          return
        }
        const entry = cursor.value as UnifiedLogEntry
        if (matchesLogQuery(entry, params)) {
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

export async function getLocalLogStats(): Promise<LogStoreStats> {
  const retention = await getLocalLogRetention()
  const db = await openDb()
  if (!db) {
    const sorted = [...memoryFallback].sort((a, b) => a.createdAt - b.createdAt)
    return {
      count: sorted.length,
      oldestAt: sorted[0]?.createdAt ?? null,
      newestAt: sorted[sorted.length - 1]?.createdAt ?? null,
      retention,
    }
  }

  return new Promise<LogStoreStats>((resolve) => {
    try {
      const tx = db.transaction(LOGS_STORE, 'readonly')
      const store = tx.objectStore(LOGS_STORE)
      const index = store.index('by_createdAt')
      let count = 0
      let oldestAt: number | null = null
      let newestAt: number | null = null

      const countReq = store.count()
      countReq.onsuccess = () => {
        count = countReq.result
      }
      const firstReq = index.openCursor(null, 'next')
      firstReq.onsuccess = () => {
        if (firstReq.result) oldestAt = (firstReq.result.value as UnifiedLogEntry).createdAt
      }
      const lastReq = index.openCursor(null, 'prev')
      lastReq.onsuccess = () => {
        if (lastReq.result) newestAt = (lastReq.result.value as UnifiedLogEntry).createdAt
      }
      tx.oncomplete = () => resolve({ count, oldestAt, newestAt, retention })
      tx.onerror = () => resolve({ count: 0, oldestAt: null, newestAt: null, retention })
    } catch {
      resolve({ count: 0, oldestAt: null, newestAt: null, retention })
    }
  })
}

export async function clearLocalLogs(): Promise<void> {
  memoryFallback = []
  const db = await openDb()
  if (db) {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(LOGS_STORE, 'readwrite')
        tx.objectStore(LOGS_STORE).clear()
        tx.oncomplete = () => resolve()
        tx.onerror = () => resolve()
      } catch {
        resolve()
      }
    })
  }
  emitLogsUpdated()
}
