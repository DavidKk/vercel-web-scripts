import { redactLogMeta, redactLogString } from '@shared/logging/redact'
import {
  type AgentRunTrace,
  type AgentTraceToolExecution,
  DEFAULT_AGENT_TRACE_RETENTION,
  estimateLogEntryBytes,
  type LogPruneResult,
  type LogRetentionConfig,
  normalizeLogRetentionConfig,
} from '@shared/logging/types'

export const EXTENSION_AGENT_TRACES_KEY = 'vws_extension_agent_traces'
export const EXTENSION_AGENT_TRACE_RETENTION_KEY = 'vws_extension_agent_trace_retention'

let tracesBuffer: AgentRunTrace[] = []
let retentionConfig: LogRetentionConfig = { ...DEFAULT_AGENT_TRACE_RETENTION }
let hydratePromise: Promise<void> | undefined

function makeId(): string {
  return `ext_tr_${Date.now().toString(36)}_${Math.random().toString(16).slice(2, 8)}`
}

function pruneInPlace(list: AgentRunTrace[], retention: LogRetentionConfig, now = Date.now()): number {
  const before = list.length
  if (before === 0) return 0
  if (retention.maxAgeMs > 0) {
    const cutoff = now - retention.maxAgeMs
    const kept = list.filter((item) => item.timestamp >= cutoff)
    if (kept.length !== list.length) {
      list.splice(0, list.length, ...kept)
    }
  }
  list.sort((a, b) => a.timestamp - b.timestamp)
  if (list.length > retention.maxEntries) {
    list.splice(0, list.length - retention.maxEntries)
  }
  if (retention.maxTotalBytes && retention.maxTotalBytes > 0) {
    let totalBytes = 0
    let dropBefore = 0
    for (let i = list.length - 1; i >= 0; i--) {
      const size = estimateLogEntryBytes(list[i])
      if (i < list.length - 1 && totalBytes + size > retention.maxTotalBytes) {
        dropBefore = i + 1
        break
      }
      totalBytes += size
    }
    if (dropBefore > 0) {
      list.splice(0, dropBefore)
    }
  }
  return Math.max(0, before - list.length)
}

function sanitizeExec(exec: AgentTraceToolExecution): AgentTraceToolExecution {
  return {
    name: (exec.name || 'tool').trim().slice(0, 80),
    ok: Boolean(exec.ok),
    durationMs: Number.isFinite(exec.durationMs) ? Math.max(0, Math.round(exec.durationMs)) : 0,
    ...(exec.args ? { args: redactLogMeta(exec.args) } : {}),
    ...(exec.outputPreview !== undefined ? { outputPreview: redactLogString(exec.outputPreview) } : {}),
  }
}

function sanitizeTrace(input: Omit<AgentRunTrace, 'id' | 'timestamp'> & { id?: string; timestamp?: number }): AgentRunTrace {
  const entry: AgentRunTrace = {
    id: input.id || makeId(),
    domain: 'extension',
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
    toolExecutions: (input.toolExecutions ?? []).slice(0, 60).map(sanitizeExec),
    ...(input.visibleContent !== undefined ? { visibleContent: redactLogString(input.visibleContent) } : {}),
    ...(input.error !== undefined ? { error: redactLogString(input.error) } : {}),
  }
  if (retentionConfig.maxEntryBytes && retentionConfig.maxEntryBytes > 0 && estimateLogEntryBytes(entry) > retentionConfig.maxEntryBytes) {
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
  return entry
}

async function persistTraces(): Promise<void> {
  if (typeof chrome === 'undefined' || !chrome.storage?.local) return
  try {
    await chrome.storage.local.set({ [EXTENSION_AGENT_TRACES_KEY]: tracesBuffer.slice() })
  } catch {
    // ignore storage write errors
  }
}

export async function initExtensionAgentLogStore(): Promise<void> {
  if (hydratePromise) return hydratePromise
  hydratePromise = (async () => {
    if (typeof chrome === 'undefined' || !chrome.storage?.local) return
    try {
      const data = await chrome.storage.local.get([EXTENSION_AGENT_TRACES_KEY, EXTENSION_AGENT_TRACE_RETENTION_KEY])
      const storedRet = data[EXTENSION_AGENT_TRACE_RETENTION_KEY] as Partial<LogRetentionConfig> | undefined
      if (storedRet && typeof storedRet === 'object') {
        retentionConfig = normalizeLogRetentionConfig(storedRet, DEFAULT_AGENT_TRACE_RETENTION, { minEntries: 50, maxEntries: 5000 })
      }
      const storedTraces = data[EXTENSION_AGENT_TRACES_KEY]
      if (Array.isArray(storedTraces)) {
        tracesBuffer = (storedTraces as AgentRunTrace[]).slice()
        pruneInPlace(tracesBuffer, retentionConfig)
      }
    } catch {
      // ignore hydration errors
    }
  })()
  return hydratePromise
}

export function appendExtensionAgentTrace(input: Omit<AgentRunTrace, 'id' | 'timestamp'> & { id?: string; timestamp?: number }): AgentRunTrace {
  const entry = sanitizeTrace(input)
  tracesBuffer.push(entry)
  pruneInPlace(tracesBuffer, retentionConfig)
  void persistTraces()
  return entry
}

export function getExtensionAgentTraces(): AgentRunTrace[] {
  return [...tracesBuffer].sort((a, b) => b.timestamp - a.timestamp)
}

export function clearExtensionAgentTraces(): void {
  tracesBuffer = []
  void persistTraces()
}

export function getExtensionAgentTraceRetention(): LogRetentionConfig {
  return { ...retentionConfig }
}

export async function setExtensionAgentTraceRetention(next: Partial<LogRetentionConfig>): Promise<{ retention: LogRetentionConfig } & LogPruneResult> {
  retentionConfig = normalizeLogRetentionConfig(next, DEFAULT_AGENT_TRACE_RETENTION, { minEntries: 50, maxEntries: 5000 })
  const deletedCount = pruneInPlace(tracesBuffer, retentionConfig)
  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    try {
      await chrome.storage.local.set({ [EXTENSION_AGENT_TRACE_RETENTION_KEY]: retentionConfig })
    } catch {
      // ignore storage write errors
    }
  }
  if (deletedCount > 0) {
    await persistTraces()
  }
  return {
    retention: { ...retentionConfig },
    deletedCount,
    remainingCount: tracesBuffer.length,
  }
}
