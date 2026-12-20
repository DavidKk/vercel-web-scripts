'use client'

import { useSearchParams } from 'next/navigation'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { LuCircleCheck, LuCircleX, LuCopy, LuFileOutput, LuFilterX, LuSearch, LuTrash2 } from 'react-icons/lu'

import { ConfirmDialog } from '@/components/ConfirmDialog'
import { useLocaleCode } from '@/components/i18n/LocaleProvider'
import { useNotification } from '@/components/Notification'
import { Tooltip } from '@/components/Tooltip'
import { Button, EmptyState, Input, Select, type SelectOption } from '@/components/ui'
import { usePageWebMcp } from '@/initializer/webmcp'
import { AGENT_TRACES_UPDATED_EVENT, clearAgentTraces, getAgentTraceStats, queryAgentTraces } from '@/shared/logging/agentTraceStore'
import { redactLogMeta } from '@/shared/logging/redact'
import { type AgentRunTrace, type AgentTraceStatus, DAY_MS, DEFAULT_AGENT_TRACE_RETENTION, type LogStoreStats } from '@/shared/logging/types'
import { maskSensitiveTokens } from '@/shared/security/secret-rules'

function formatTime(ts: number): string {
  try {
    return new Date(ts).toLocaleString(undefined, { hour12: false, month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
  } catch {
    return String(ts)
  }
}

function sourceLabel(source: AgentRunTrace['source'], isZh: boolean): string {
  switch (source) {
    case 'service-drawer':
      return isZh ? '服务侧栏' : 'Service Drawer'
    case 'service-pill':
      return isZh ? '服务药丸' : 'Service Pill'
    case 'extension-pill':
      return isZh ? '插件药丸' : 'Extension Pill'
    case 'extension-sidepanel':
      return isZh ? '插件侧栏' : 'Extension Sidepanel'
  }
}

/**
 * Full-screen Agent Logs console (`/logs/agent`), matching the extension logs flat layout:
 * top header with actions, single-row filter toolbar, edge-to-edge split master-detail pane, and compact footer.
 */
export function AgentLogsView() {
  const locale = useLocaleCode()
  const isZh = locale === 'zh'
  const searchParams = useSearchParams()
  const { success: notifySuccess } = useNotification()

  const [traces, setTraces] = useState<AgentRunTrace[]>([])
  const [stats, setStats] = useState<LogStoreStats>({ count: 0, oldestAt: null, newestAt: null, retention: DEFAULT_AGENT_TRACE_RETENTION })
  const [loading, setLoading] = useState(true)
  const [selectedId, setSelectedId] = useState<string | null>(() => searchParams.get('id'))
  const [clearOpen, setClearOpen] = useState(false)

  const [query, setQuery] = useState(() => searchParams.get('q') ?? searchParams.get('traceId') ?? searchParams.get('runId') ?? searchParams.get('sessionId') ?? '')
  const [statusFilter, setStatusFilter] = useState<'all' | AgentTraceStatus>(() => {
    const raw = searchParams.get('status')
    return raw === 'success' || raw === 'error' ? raw : 'all'
  })

  const loadTraces = useCallback(async () => {
    const [nextTraces, nextStats] = await Promise.all([
      queryAgentTraces({
        domain: 'service',
        status: statusFilter === 'all' ? undefined : statusFilter,
        query: query || undefined,
        limit: 200,
      }),
      getAgentTraceStats(),
    ])
    setTraces(nextTraces)
    setStats(nextStats)
    setLoading(false)
  }, [query, statusFilter])

  useEffect(() => {
    void loadTraces()
  }, [loadTraces])

  useEffect(() => {
    const onUpdated = () => {
      void loadTraces()
    }
    window.addEventListener(AGENT_TRACES_UPDATED_EVENT, onUpdated)
    return () => window.removeEventListener(AGENT_TRACES_UPDATED_EVENT, onUpdated)
  }, [loadTraces])

  useEffect(() => {
    const incoming = searchParams.get('q') ?? searchParams.get('traceId') ?? searchParams.get('runId') ?? searchParams.get('sessionId')
    const id = searchParams.get('id')
    if (incoming !== null) setQuery(incoming)
    if (id !== null) setSelectedId(id)
  }, [searchParams])

  const selectedTrace = useMemo(() => {
    if (!selectedId) return traces[0] ?? null
    return traces.find((t) => t.id === selectedId || t.traceId === selectedId || t.runId === selectedId) ?? traces[0] ?? null
  }, [selectedId, traces])

  usePageWebMcp('logs-agent', () => [
    {
      name: 'mm_agent_logs_query',
      description: 'Query local Agent run logs (task traces) by sessionId, runId, traceId, status, domain, or keyword.',
      annotations: { readOnlyHint: true },
      inputSchema: {
        type: 'object',
        properties: {
          sessionId: { type: 'string' },
          runId: { type: 'string' },
          traceId: { type: 'string' },
          domain: { type: 'string', enum: ['service', 'extension'] },
          status: { type: 'string', enum: ['success', 'error'] },
          query: { type: 'string' },
          limit: { type: 'number' },
        },
        additionalProperties: false,
      },
      async execute(raw) {
        const rows = await queryAgentTraces({
          sessionId: typeof raw?.sessionId === 'string' ? raw.sessionId : undefined,
          runId: typeof raw?.runId === 'string' ? raw.runId : undefined,
          traceId: typeof raw?.traceId === 'string' ? raw.traceId : undefined,
          domain: raw?.domain === 'service' || raw?.domain === 'extension' ? raw.domain : undefined,
          status: raw?.status === 'success' || raw?.status === 'error' ? raw.status : undefined,
          query: typeof raw?.query === 'string' ? raw.query : undefined,
          limit: typeof raw?.limit === 'number' ? raw.limit : 30,
        })
        return {
          ok: true,
          count: rows.length,
          traces: rows.map((trace) => ({
            ...trace,
            userPrompt: maskSensitiveTokens(trace.userPrompt),
            ...(trace.visibleContent !== undefined ? { visibleContent: maskSensitiveTokens(trace.visibleContent) } : {}),
            ...(trace.error !== undefined ? { error: maskSensitiveTokens(trace.error) } : {}),
            toolExecutions: trace.toolExecutions.map((tool) => ({
              ...tool,
              ...(tool.args ? { args: redactLogMeta(tool.args) } : {}),
              ...(tool.outputPreview !== undefined ? { outputPreview: maskSensitiveTokens(tool.outputPreview) } : {}),
            })),
          })),
        }
      },
    },
  ])

  const hasFilters = Boolean(query || statusFilter !== 'all')

  const clearFilters = () => {
    setQuery('')
    setStatusFilter('all')
  }

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(traces, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `magky-agent-logs-${Date.now()}.json`
    a.click()
    URL.revokeObjectURL(url)
  }

  const handleCopy = (value: string) => {
    void navigator.clipboard?.writeText(value).then(() => {
      notifySuccess(isZh ? '已复制' : 'Copied')
    })
  }

  const statusOptions: SelectOption<'all' | AgentTraceStatus>[] = [
    { value: 'all', label: isZh ? '全部状态' : 'All status' },
    { value: 'success', label: isZh ? '成功' : 'Success' },
    { value: 'error', label: isZh ? '失败' : 'Error' },
  ]

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-[var(--mm-surface)]">
      {/* Content Header: Title/Desc on left; Filters | Actions on right */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-[var(--mm-border)] px-4 py-2.5">
        <div className="min-w-0 shrink-0">
          <h1 className="text-sm font-bold leading-tight text-[var(--mm-ink-strong)]">{isZh ? '任务日志' : 'Agent Logs'}</h1>
          <p className="mt-0.5 text-[11px] leading-tight text-[var(--mm-ink-muted)]">
            {isZh ? '结构化 Kiki 任务执行链路（指令、工具调用、耗时与回复）。' : 'Structured Kiki task traces (prompt, tool calls, duration, and output).'}
          </p>
        </div>

        <div className="flex min-w-0 flex-wrap items-center justify-end gap-2">
          {/* Filters */}
          <div className="relative w-56 sm:w-64">
            <LuSearch className="pointer-events-none absolute left-2.5 top-1/2 z-10 h-3.5 w-3.5 -translate-y-1/2 text-[var(--mm-ink-muted)]" aria-hidden="true" />
            <Input
              type="text"
              size="sm"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={isZh ? '搜索指令、模型、工具或 ID…' : 'Search prompt, model, tool, or ID…'}
              className="pl-8"
            />
          </div>
          <div className="w-28 shrink-0">
            <Select size="sm" value={statusFilter} options={statusOptions} ariaLabel={isZh ? '任务状态' : 'Run status'} onChange={setStatusFilter} />
          </div>
          <Tooltip content={isZh ? '清空所有筛选' : 'Clear all filters'} placement="bottom">
            <Button variant="ghost" size="sm" onClick={clearFilters} disabled={!hasFilters} aria-label={isZh ? '清空所有筛选' : 'Clear all filters'} className="w-8 px-0">
              <LuFilterX className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          </Tooltip>

          {/* Divider */}
          <span className="mx-0.5 h-5 w-px shrink-0 bg-[var(--mm-border)]" aria-hidden="true" />

          {/* Actions */}
          <div className="flex shrink-0 items-center gap-1">
            <Tooltip content={isZh ? '导出' : 'Export'} placement="bottom">
              <Button variant="ghost" size="sm" onClick={handleExportJson} disabled={traces.length === 0} aria-label={isZh ? '导出' : 'Export'} className="w-8 px-0">
                <LuFileOutput className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            </Tooltip>
            <Tooltip content={isZh ? '清空' : 'Clear'} placement="bottom">
              <Button variant="ghost" size="sm" onClick={() => setClearOpen(true)} aria-label={isZh ? '清空' : 'Clear'} className="w-8 px-0 hover:text-[var(--mm-danger-text)]">
                <LuTrash2 className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            </Tooltip>
          </div>
        </div>
      </div>

      {/* Full-Height Edge-to-Edge Split View (always two-column) */}
      <div className="grid min-h-0 flex-1 overflow-hidden lg:grid-cols-[minmax(300px,380px)_minmax(0,1fr)]">
        <div className="flex min-h-0 flex-col overflow-y-auto border-b border-[var(--mm-border)] lg:border-b-0 lg:border-r">
          {loading ? (
            <div className="space-y-2 p-4">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-12 animate-pulse rounded bg-[var(--mm-surface-2)]" />
              ))}
            </div>
          ) : traces.length === 0 ? (
            <EmptyState density="compact" icon={null} title={isZh ? '暂无 Agent 任务日志' : 'No Agent run traces yet'} className="min-h-0 flex-1" />
          ) : (
            <ul className="divide-y divide-[var(--mm-border-subtle)]">
              {traces.map((tr) => {
                const active = selectedTrace?.id === tr.id
                return (
                  <li key={tr.id}>
                    <button
                      type="button"
                      onClick={() => setSelectedId(tr.id)}
                      className={`w-full space-y-1 px-4 py-2.5 text-left text-xs transition-colors ${active ? 'bg-[var(--mm-accent-soft)]/70' : 'hover:bg-[var(--mm-hover)]/50'}`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-1.5">
                          {tr.status === 'success' ? (
                            <LuCircleCheck className="h-3.5 w-3.5 shrink-0 text-[var(--mm-success-text)]" aria-hidden="true" />
                          ) : (
                            <LuCircleX className="h-3.5 w-3.5 shrink-0 text-[var(--mm-danger-text)]" aria-hidden="true" />
                          )}
                          <span className="truncate font-mono text-[11px] text-[var(--mm-ink-muted)]">{formatTime(tr.timestamp)}</span>
                          <span
                            className={`shrink-0 rounded border px-1 py-0.5 text-[10px] leading-none ${
                              tr.domain === 'extension'
                                ? 'border-[#8b5cf6]/30 bg-[#8b5cf6]/10 text-[#7c3aed] dark:text-[#c4b5fd]'
                                : 'border-[var(--mm-border)] bg-[var(--mm-surface-2)] text-[var(--mm-ink)]'
                            }`}
                          >
                            {sourceLabel(tr.source, isZh)}
                          </span>
                        </div>
                        <span className="shrink-0 font-mono text-[10px] text-[var(--mm-ink-muted)]">{tr.durationMs}ms</span>
                      </div>
                      <p className="truncate font-medium text-[var(--mm-ink-strong)]">{tr.userPrompt || '(empty prompt)'}</p>
                      <div className="flex items-center gap-2 text-[10px] text-[var(--mm-ink-muted)]">
                        {tr.model ? <span className="truncate font-mono">{tr.model}</span> : null}
                        <span>
                          {tr.toolExecutions.length} {isZh ? '次工具调用' : 'tool call(s)'}
                        </span>
                      </div>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>

        <div className="flex min-h-0 flex-col overflow-y-auto">
          {selectedTrace ? (
            <div className="space-y-4 p-4 text-xs">
              <div className="flex flex-wrap items-center gap-2 border-b border-[var(--mm-border-subtle)] pb-2.5">
                <span
                  className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-semibold ${
                    selectedTrace.status === 'success'
                      ? 'border-[var(--mm-success-border)] bg-[var(--mm-success-bg)] text-[var(--mm-success-text)]'
                      : 'border-[var(--mm-danger-border)] bg-[var(--mm-danger-bg)] text-[var(--mm-danger-text)]'
                  }`}
                >
                  {selectedTrace.status === 'success' ? (isZh ? '成功' : 'Success') : isZh ? '失败' : 'Error'}
                </span>
                <span className="text-[var(--mm-ink-muted)]">{sourceLabel(selectedTrace.source, isZh)}</span>
                {selectedTrace.model ? <span className="font-mono text-[11px] text-[var(--mm-ink-muted)]">{selectedTrace.model}</span> : null}
                <span className="font-mono text-[11px] text-[var(--mm-ink-muted)]">{selectedTrace.durationMs}ms</span>
              </div>

              <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] text-[var(--mm-ink-muted)]">
                {selectedTrace.sessionId ? (
                  <button type="button" onClick={() => handleCopy(selectedTrace.sessionId!)} className="inline-flex items-center gap-1 hover:text-[var(--mm-ink-strong)]">
                    <span>session: {selectedTrace.sessionId}</span>
                    <LuCopy className="h-3 w-3" />
                  </button>
                ) : null}
                {selectedTrace.runId ? (
                  <button type="button" onClick={() => handleCopy(selectedTrace.runId!)} className="inline-flex items-center gap-1 hover:text-[var(--mm-ink-strong)]">
                    <span>run: {selectedTrace.runId}</span>
                    <LuCopy className="h-3 w-3" />
                  </button>
                ) : null}
                {selectedTrace.traceId ? (
                  <button type="button" onClick={() => handleCopy(selectedTrace.traceId!)} className="inline-flex items-center gap-1 hover:text-[var(--mm-ink-strong)]">
                    <span>trace: {selectedTrace.traceId}</span>
                    <LuCopy className="h-3 w-3" />
                  </button>
                ) : null}
              </div>

              <div className="space-y-1">
                <h3 className="text-[11px] font-semibold uppercase tracking-wide text-[var(--mm-ink-muted)]">{isZh ? '用户指令' : 'User Prompt'}</h3>
                <div className="whitespace-pre-wrap rounded border border-[var(--mm-border)] bg-[var(--mm-canvas)] p-2.5 text-[var(--mm-ink-strong)]">
                  {selectedTrace.userPrompt || '—'}
                </div>
              </div>

              <div className="space-y-1.5">
                <h3 className="text-[11px] font-semibold uppercase tracking-wide text-[var(--mm-ink-muted)]">
                  {isZh ? `工具调用 (${selectedTrace.toolExecutions.length})` : `Tool Executions (${selectedTrace.toolExecutions.length})`}
                </h3>
                {selectedTrace.toolExecutions.length === 0 ? (
                  <p className="text-[11px] text-[var(--mm-ink-muted)]">{isZh ? '本次任务未调用工具。' : 'No tools invoked during this run.'}</p>
                ) : (
                  <div className="space-y-1.5">
                    {selectedTrace.toolExecutions.map((exec, idx) => (
                      <div key={`${exec.name}-${idx}`} className="space-y-1 rounded border border-[var(--mm-border)] bg-[var(--mm-canvas)] p-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 font-mono font-medium text-[var(--mm-ink-strong)]">
                            <span className={`h-2 w-2 rounded-full ${exec.ok ? 'bg-[var(--mm-success-text)]' : 'bg-[var(--mm-danger-text)]'}`} />
                            {exec.name}
                          </span>
                          <span className="font-mono text-[10px] text-[var(--mm-ink-muted)]">{exec.durationMs}ms</span>
                        </div>
                        {exec.args ? (
                          <pre className="overflow-x-auto rounded bg-[var(--mm-surface)] p-1.5 font-mono text-[10px] text-[var(--mm-ink)]">
                            {JSON.stringify(exec.args, null, 2)}
                          </pre>
                        ) : null}
                        {exec.outputPreview ? (
                          <pre className="overflow-x-auto rounded bg-[var(--mm-surface)] p-1.5 font-mono text-[10px] text-[var(--mm-ink-muted)]">{exec.outputPreview}</pre>
                        ) : null}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {selectedTrace.error ? (
                <div className="space-y-1">
                  <h3 className="text-[11px] font-semibold uppercase tracking-wide text-[var(--mm-danger-text)]">{isZh ? '错误信息' : 'Error'}</h3>
                  <div className="whitespace-pre-wrap rounded border border-[var(--mm-danger-border)] bg-[var(--mm-danger-bg)] p-2.5 font-mono text-[11px] text-[var(--mm-danger-text)]">
                    {selectedTrace.error}
                  </div>
                </div>
              ) : null}

              {selectedTrace.visibleContent ? (
                <div className="space-y-1">
                  <h3 className="text-[11px] font-semibold uppercase tracking-wide text-[var(--mm-ink-muted)]">{isZh ? '最终回复' : 'Final Reply'}</h3>
                  <div className="whitespace-pre-wrap rounded border border-[var(--mm-border)] bg-[var(--mm-canvas)] p-2.5 text-[var(--mm-ink)]">
                    {selectedTrace.visibleContent}
                  </div>
                </div>
              ) : null}
            </div>
          ) : (
            <EmptyState
              title={isZh ? '暂无 Agent 任务日志' : 'No Agent run traces yet'}
              hint={isZh ? '在 Kiki 侧栏或小药丸发起任务后，会在此记录完整的执行链路。' : 'Complete a run in Kiki drawer or pill to inspect its full trace here.'}
            />
          )}
        </div>
      </div>

      {/* Compact Footer */}
      <div className="flex shrink-0 items-center justify-between border-t border-[var(--mm-border)] bg-[var(--mm-canvas)]/60 px-4 py-1.5 text-[11px] text-[var(--mm-ink-muted)]">
        <span>
          {isZh
            ? `${stats.count} / ${stats.retention.maxEntries} 条 · ${stats.retention.maxAgeMs > 0 ? `最多保留 ${Math.round(stats.retention.maxAgeMs / DAY_MS)} 天` : '不限时间'} · 本地 IndexedDB`
            : `${stats.count} / ${stats.retention.maxEntries} traces · ${stats.retention.maxAgeMs > 0 ? `Max ${Math.round(stats.retention.maxAgeMs / DAY_MS)}d` : 'No age limit'} · Local IndexedDB`}
        </span>
        {stats.oldestAt ? (
          <span>
            {isZh ? '最早' : 'Oldest'}: {formatTime(stats.oldestAt)}
          </span>
        ) : null}
      </div>

      <ConfirmDialog
        open={clearOpen}
        title={isZh ? '清空 Agent 任务日志？' : 'Clear Agent run logs?'}
        message={
          isZh ? '将删除浏览器 IndexedDB 中的全部 Agent 任务日志（不影响操作日志）。' : 'This removes all Agent run traces from browser IndexedDB (operation logs are unaffected).'
        }
        buttons={[
          { label: isZh ? '取消' : 'Cancel', value: 'cancel' },
          { label: isZh ? '清空' : 'Clear', value: 'confirm', variant: 'primary' },
        ]}
        onClose={(value) => {
          setClearOpen(false)
          if (value === 'confirm') {
            void clearAgentTraces().then(() => {
              setSelectedId(null)
              notifySuccess(isZh ? '已清空任务日志' : 'Agent run logs cleared')
              void loadTraces()
            })
          }
        }}
      />
    </div>
  )
}
