/**
 * Unified local logging types shared between Magky Service (`domain: 'service'`, IndexedDB)
 * and Magky Chrome Extension (`domain: 'extension'`, local extension log store).
 */

export type LogDomain = 'service' | 'extension'

export type LogLevel = 'debug' | 'info' | 'ok' | 'warn' | 'error'

export interface UnifiedLogEntry {
  id: string
  /** Explicitly separates service logs from extension logs. */
  domain: LogDomain
  level: LogLevel
  /** Subsystem tag, e.g. `agent-drawer`, `agent-pill`, `webmcp`, `editor`, `inject`, `gm-xhr`. */
  module: string
  /** Concise human-readable summary (redacted before persistence). */
  message: string
  createdAt: number
  sessionId?: string
  runId?: string
  traceId?: string
  durationMs?: number
  meta?: Record<string, unknown>
}

export interface LogRetentionConfig {
  /** Maximum age in ms. `0` disables age-based expiry. */
  maxAgeMs: number
  /** Maximum number of entries to retain (safety ceiling alongside `maxTotalBytes`). */
  maxEntries: number
  /** Maximum total serialized byte budget across stored entries (e.g. 10 MB). */
  maxTotalBytes?: number
  /** Maximum serialized byte budget for a single entry (e.g. 32 KB). */
  maxEntryBytes?: number
}

export interface LogQueryParams {
  domain?: LogDomain
  levels?: LogLevel[]
  module?: string
  sessionId?: string
  runId?: string
  traceId?: string
  query?: string
  sinceMs?: number
  limit?: number
}

export interface LogStoreStats {
  count: number
  oldestAt: number | null
  newestAt: number | null
  retention: LogRetentionConfig
}

export interface LogPruneResult {
  deletedCount: number
  remainingCount: number
}

export const DAY_MS = 24 * 60 * 60 * 1000
export const KB_BYTES = 1024
export const MB_BYTES = 1024 * 1024

export const DEFAULT_SERVICE_LOG_RETENTION: LogRetentionConfig = {
  maxAgeMs: 7 * DAY_MS,
  maxEntries: 2000,
  maxTotalBytes: 10 * MB_BYTES,
  maxEntryBytes: 32 * KB_BYTES,
}

export const DEFAULT_EXTENSION_LOG_RETENTION: LogRetentionConfig = {
  maxAgeMs: 3 * DAY_MS,
  maxEntries: 1000,
  maxTotalBytes: 5 * MB_BYTES,
  maxEntryBytes: 16 * KB_BYTES,
}

export const DEFAULT_AGENT_TRACE_RETENTION: LogRetentionConfig = {
  maxAgeMs: 7 * DAY_MS,
  maxEntries: 500,
  maxTotalBytes: 20 * MB_BYTES,
  maxEntryBytes: 64 * KB_BYTES,
}

export const RETENTION_MAX_TOTAL_BYTES_OPTIONS = [2 * MB_BYTES, 5 * MB_BYTES, 10 * MB_BYTES, 20 * MB_BYTES, 50 * MB_BYTES] as const

export const RETENTION_MAX_ENTRY_BYTES_OPTIONS = [8 * KB_BYTES, 16 * KB_BYTES, 32 * KB_BYTES, 64 * KB_BYTES, 128 * KB_BYTES, 256 * KB_BYTES] as const

/**
 * Format byte count into a compact human-readable label (e.g. `10 MB`, `32 KB`).
 */
export function formatLogBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  if (bytes >= MB_BYTES) {
    const val = bytes / MB_BYTES
    return `${val >= 10 || Number.isInteger(val) ? Math.round(val) : val.toFixed(1)} MB`
  }
  if (bytes >= KB_BYTES) {
    return `${Math.round(bytes / KB_BYTES)} KB`
  }
  return `${Math.round(bytes)} B`
}

/**
 * Estimate UTF-8 serialized byte length of a log entry.
 */
export function estimateLogEntryBytes(entry: unknown): number {
  try {
    const json = JSON.stringify(entry)
    if (!json) return 0
    return typeof TextEncoder !== 'undefined' ? new TextEncoder().encode(json).length : json.length
  } catch {
    return 0
  }
}

export type AgentTraceSource = 'service-drawer' | 'service-pill' | 'extension-pill' | 'extension-sidepanel'

export type AgentTraceStatus = 'success' | 'error'

export interface AgentTraceToolExecution {
  name: string
  args?: Record<string, unknown>
  ok: boolean
  outputPreview?: string
  durationMs: number
}

/**
 * Structured record for a single Agent run (separate from flat Operation Logs),
 * aligned with YGGIT's `/dev/agent-logs` (`agent_traces` store).
 */
export interface AgentRunTrace {
  id: string
  domain: LogDomain
  source: AgentTraceSource
  status: AgentTraceStatus
  timestamp: number
  durationMs: number
  sessionId?: string
  runId?: string
  traceId?: string
  provider?: string
  model?: string
  pathname?: string
  userPrompt: string
  matchedSkills: string[]
  toolNames: string[]
  toolExecutions: AgentTraceToolExecution[]
  visibleContent?: string
  error?: string
}

export interface AgentTraceQueryParams {
  domain?: LogDomain
  source?: AgentTraceSource
  status?: AgentTraceStatus
  sessionId?: string
  runId?: string
  traceId?: string
  query?: string
  limit?: number
}

export const AGENT_TRACE_MAX_ENTRIES_OPTIONS = [100, 200, 500, 1000, 2000] as const

export const SERVICE_RETENTION_MAX_AGE_OPTIONS = [
  { labelKey: 'logs.age1d', value: 1 * DAY_MS },
  { labelKey: 'logs.age3d', value: 3 * DAY_MS },
  { labelKey: 'logs.age7d', value: 7 * DAY_MS },
  { labelKey: 'logs.age14d', value: 14 * DAY_MS },
  { labelKey: 'logs.age30d', value: 30 * DAY_MS },
  { labelKey: 'logs.ageUnlimited', value: 0 },
] as const

export const RETENTION_MAX_ENTRIES_OPTIONS = [500, 1000, 2000, 5000, 10000] as const

/**
 * Normalize and clamp a user-provided retention config.
 */
export function normalizeLogRetentionConfig(
  input: Partial<LogRetentionConfig> | null | undefined,
  defaults: LogRetentionConfig = DEFAULT_SERVICE_LOG_RETENTION,
  bounds?: { minEntries?: number; maxEntries?: number; maxAgeMs?: number }
): LogRetentionConfig {
  const minEntries = bounds?.minEntries ?? 100
  const maxEntriesBound = bounds?.maxEntries ?? 20_000
  const maxAgeBound = bounds?.maxAgeMs ?? 90 * DAY_MS

  const rawAge = typeof input?.maxAgeMs === 'number' && Number.isFinite(input.maxAgeMs) ? input.maxAgeMs : defaults.maxAgeMs
  const maxAgeMs = rawAge <= 0 ? 0 : Math.min(Math.round(rawAge), maxAgeBound)

  const rawEntries = typeof input?.maxEntries === 'number' && Number.isFinite(input.maxEntries) ? input.maxEntries : defaults.maxEntries
  const maxEntries = Math.max(minEntries, Math.min(maxEntriesBound, Math.round(rawEntries)))

  const rawTotal = typeof input?.maxTotalBytes === 'number' && Number.isFinite(input.maxTotalBytes) ? input.maxTotalBytes : defaults.maxTotalBytes
  const maxTotalBytes = typeof rawTotal === 'number' ? Math.max(256 * KB_BYTES, Math.min(200 * MB_BYTES, Math.round(rawTotal))) : undefined

  const rawSingle = typeof input?.maxEntryBytes === 'number' && Number.isFinite(input.maxEntryBytes) ? input.maxEntryBytes : defaults.maxEntryBytes
  const maxEntryBytes = typeof rawSingle === 'number' ? Math.max(2 * KB_BYTES, Math.min(1 * MB_BYTES, Math.round(rawSingle))) : undefined

  return {
    maxAgeMs,
    maxEntries,
    ...(maxTotalBytes !== undefined ? { maxTotalBytes } : {}),
    ...(maxEntryBytes !== undefined ? { maxEntryBytes } : {}),
  }
}
