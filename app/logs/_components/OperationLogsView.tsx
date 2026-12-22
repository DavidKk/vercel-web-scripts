'use client'

import { useSearchParams } from 'next/navigation'
import { useCallback, useEffect, useState } from 'react'
import { LuChevronDown, LuChevronRight, LuCopy, LuFileOutput, LuFilterX, LuSearch, LuTrash2 } from 'react-icons/lu'

import { ConfirmDialog } from '@/components/ConfirmDialog'
import { useLocaleCode } from '@/components/i18n/LocaleProvider'
import { useNotification } from '@/components/Notification'
import { Tooltip } from '@/components/Tooltip'
import { Button, EmptyState, Input, Select, type SelectOption } from '@/components/ui'
import { usePageWebMcp } from '@/initializer/webmcp'
import { clearLocalLogs, getLocalLogStats, LOCAL_LOGS_UPDATED_EVENT, queryLocalLogs } from '@/shared/logging/localLogStore'
import { redactLogMeta } from '@/shared/logging/redact'
import { DAY_MS, DEFAULT_SERVICE_LOG_RETENTION, type LogLevel, type LogStoreStats, type UnifiedLogEntry } from '@/shared/logging/types'
import { maskSensitiveTokens } from '@/shared/security/secret-rules'

const ALL_LEVELS: LogLevel[] = ['debug', 'info', 'ok', 'warn', 'error']

function levelBadgeClass(level: LogLevel): string {
  switch (level) {
    case 'error':
      return 'bg-[var(--mm-danger-bg)] text-[var(--mm-danger-text)] border-[var(--mm-danger-border)]'
    case 'warn':
      return 'bg-[var(--mm-warning-bg)] text-[var(--mm-warning-text)] border-[var(--mm-warning-border)]'
    case 'ok':
      return 'bg-[var(--mm-success-bg)] text-[var(--mm-success-text)] border-[var(--mm-success-border)]'
    case 'info':
      return 'bg-[var(--mm-accent-soft)] text-[var(--mm-accent-text)] border-[color-mix(in_srgb,var(--mm-accent)_28%,transparent)]'
    default:
      return 'bg-[var(--mm-surface-2)] text-[var(--mm-ink-muted)] border-[var(--mm-border)]'
  }
}

function formatTime(ts: number): string {
  try {
    return new Date(ts).toLocaleString(undefined, { hour12: false, month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
  } catch {
    return String(ts)
  }
}

/**
 * Full-screen Operation Logs console (`/logs`), mirroring the extension logs flat layout:
 * top header with actions, single-row filter toolbar, sticky-header edge-to-edge log rows, and compact footer.
 */
export function OperationLogsView() {
  const locale = useLocaleCode()
  const isZh = locale === 'zh'
  const searchParams = useSearchParams()
  const { success: notifySuccess } = useNotification()

  const [entries, setEntries] = useState<UnifiedLogEntry[]>([])
  const [stats, setStats] = useState<LogStoreStats>({ count: 0, oldestAt: null, newestAt: null, retention: DEFAULT_SERVICE_LOG_RETENTION })
  const [loading, setLoading] = useState(true)
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [clearOpen, setClearOpen] = useState(false)

  const [query, setQuery] = useState(() => searchParams.get('q') ?? searchParams.get('traceId') ?? searchParams.get('runId') ?? searchParams.get('sessionId') ?? '')
  const [levelFilter, setLevelFilter] = useState<LogLevel | 'all'>(() => {
    const raw = searchParams.get('level') as LogLevel | null
    return raw && ALL_LEVELS.includes(raw) ? raw : 'all'
  })

  const loadLogs = useCallback(async () => {
    const [nextEntries, nextStats] = await Promise.all([
      queryLocalLogs({
        domain: 'service',
        levels: levelFilter === 'all' ? undefined : [levelFilter],
        query: query || undefined,
        limit: 300,
      }),
      getLocalLogStats(),
    ])
    setEntries(nextEntries)
    setStats(nextStats)
    setLoading(false)
  }, [levelFilter, query])

  useEffect(() => {
    void loadLogs()
  }, [loadLogs])

  useEffect(() => {
    const onUpdated = () => {
      void loadLogs()
    }
    window.addEventListener(LOCAL_LOGS_UPDATED_EVENT, onUpdated)
    return () => window.removeEventListener(LOCAL_LOGS_UPDATED_EVENT, onUpdated)
  }, [loadLogs])

  useEffect(() => {
    const incoming = searchParams.get('q') ?? searchParams.get('traceId') ?? searchParams.get('runId') ?? searchParams.get('sessionId')
    if (incoming !== null) setQuery(incoming)
  }, [searchParams])

  usePageWebMcp('logs-operations', () => [
    {
      name: 'mm_logs_query',
      description: 'Query local IndexedDB operation logs by sessionId, runId, traceId, level, domain, or keyword.',
      annotations: { readOnlyHint: true },
      inputSchema: {
        type: 'object',
        properties: {
          sessionId: { type: 'string' },
          runId: { type: 'string' },
          traceId: { type: 'string' },
          domain: { type: 'string', enum: ['service', 'extension'] },
          level: { type: 'string', enum: ALL_LEVELS },
          query: { type: 'string' },
          limit: { type: 'number' },
        },
        additionalProperties: false,
      },
      async execute(raw) {
        const rows = await queryLocalLogs({
          sessionId: typeof raw?.sessionId === 'string' ? raw.sessionId : undefined,
          runId: typeof raw?.runId === 'string' ? raw.runId : undefined,
          traceId: typeof raw?.traceId === 'string' ? raw.traceId : undefined,
          domain: raw?.domain === 'service' || raw?.domain === 'extension' ? raw.domain : undefined,
          levels: typeof raw?.level === 'string' && ALL_LEVELS.includes(raw.level as LogLevel) ? [raw.level as LogLevel] : undefined,
          query: typeof raw?.query === 'string' ? raw.query : undefined,
          limit: typeof raw?.limit === 'number' ? raw.limit : 50,
        })
        return {
          ok: true,
          count: rows.length,
          logs: rows.map((entry) => ({
            ...entry,
            message: maskSensitiveTokens(entry.message),
            ...(entry.meta ? { meta: redactLogMeta(entry.meta) } : {}),
          })),
        }
      },
    },
  ])

  const hasFilters = Boolean(query || levelFilter !== 'all')

  const clearFilters = () => {
    setQuery('')
    setLevelFilter('all')
  }

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(entries, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `magky-operation-logs-${Date.now()}.json`
    a.click()
    URL.revokeObjectURL(url)
  }

  const handleCopy = (value: string) => {
    void navigator.clipboard?.writeText(value).then(() => {
      notifySuccess(isZh ? '已复制' : 'Copied')
    })
  }

  const levelOptions: SelectOption<LogLevel | 'all'>[] = [
    { value: 'all', label: isZh ? '全部级别' : 'All levels' },
    ...ALL_LEVELS.map((lvl) => ({ value: lvl, label: lvl.toUpperCase() })),
  ]

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-[var(--mm-surface)]">
      {/* Content Header: Title/Desc on left; Filters | Actions on right */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-[var(--mm-border)] px-4 py-2.5">
        <div className="min-w-0 shrink-0">
          <h1 className="text-sm font-bold leading-tight text-[var(--mm-ink-strong)]">{isZh ? '操作日志' : 'Operation Logs'}</h1>
          <p className="mt-0.5 text-[11px] leading-tight text-[var(--mm-ink-muted)]">
            {isZh
              ? '本地 IndexedDB 操作记录，支持 Session / Run / Trace 反查与保留策略。'
              : 'Local IndexedDB operation records with Session / Run / Trace lookup and retention limits.'}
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
              placeholder={isZh ? '搜索消息、模块或 ID…' : 'Search message, module, or ID…'}
              className="pl-8"
            />
          </div>
          <div className="w-28 shrink-0">
            <Select size="sm" value={levelFilter} options={levelOptions} ariaLabel={isZh ? '日志级别' : 'Log level'} onChange={setLevelFilter} />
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
              <Button variant="ghost" size="sm" onClick={handleExportJson} disabled={entries.length === 0} aria-label={isZh ? '导出' : 'Export'} className="w-8 px-0">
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

      {/* Full-Height Edge-to-Edge Table */}
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        <div className="sticky top-0 z-10 grid shrink-0 grid-cols-[1.25rem_7.5rem_4.25rem_8rem_minmax(0,1fr)_4.5rem] items-center gap-2 border-b border-[var(--mm-border)] bg-[var(--mm-surface-2)] px-4 py-2 text-[11px] font-medium text-[var(--mm-ink-muted)]">
          <span />
          <span>{isZh ? '时间' : 'Time'}</span>
          <span>{isZh ? '级别' : 'Level'}</span>
          <span>{isZh ? '模块' : 'Module'}</span>
          <span>{isZh ? '消息' : 'Message'}</span>
          <span className="text-right">{isZh ? '耗时' : 'Duration'}</span>
        </div>

        {loading ? (
          <div className="space-y-2 p-4">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-8 animate-pulse rounded bg-[var(--mm-surface-2)]" />
            ))}
          </div>
        ) : entries.length === 0 ? (
          <div className="flex flex-1 items-center justify-center">
            <EmptyState
              title={isZh ? '暂无操作日志' : 'No operation logs yet'}
              hint={isZh ? '在 Kiki 侧栏或小药丸执行操作后会记录在此。' : 'Operation logs from Kiki drawer and pill runs will appear here.'}
            />
          </div>
        ) : (
          <ul className="divide-y divide-[var(--mm-border-subtle)]">
            {entries.map((entry) => {
              const expanded = expandedId === entry.id
              return (
                <li key={entry.id} className="text-xs">
                  <button
                    type="button"
                    onClick={() => setExpandedId(expanded ? null : entry.id)}
                    className="grid w-full grid-cols-[1.25rem_7.5rem_4.25rem_8rem_minmax(0,1fr)_4.5rem] items-center gap-2 px-4 py-1.5 text-left transition-colors hover:bg-[var(--mm-hover)]/50"
                  >
                    {expanded ? <LuChevronDown className="h-3.5 w-3.5 text-[var(--mm-ink-muted)]" /> : <LuChevronRight className="h-3.5 w-3.5 text-[var(--mm-ink-muted)]" />}
                    <span className="truncate font-mono text-[11px] text-[var(--mm-ink-muted)]">{formatTime(entry.createdAt)}</span>
                    <span
                      className={`inline-flex w-fit items-center rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase leading-none ${levelBadgeClass(entry.level)}`}
                    >
                      {entry.level}
                    </span>
                    <span className="truncate font-mono text-[11px] text-[var(--mm-ink-muted)]">{entry.module}</span>
                    <span className="truncate text-[var(--mm-ink-strong)]">{entry.message}</span>
                    <span className="text-right font-mono text-[11px] text-[var(--mm-ink-muted)]">{typeof entry.durationMs === 'number' ? `${entry.durationMs}ms` : '—'}</span>
                  </button>

                  {expanded ? (
                    <div className="space-y-2 border-t border-[var(--mm-border-subtle)] bg-[var(--mm-canvas)]/70 px-10 py-2.5 text-[11px]">
                      <div className="flex flex-wrap items-center gap-3 font-mono text-[var(--mm-ink-muted)]">
                        {entry.sessionId ? (
                          <button type="button" onClick={() => handleCopy(entry.sessionId!)} className="inline-flex items-center gap-1 hover:text-[var(--mm-ink-strong)]">
                            <span>session: {entry.sessionId}</span>
                            <LuCopy className="h-3 w-3" />
                          </button>
                        ) : null}
                        {entry.runId ? (
                          <button type="button" onClick={() => handleCopy(entry.runId!)} className="inline-flex items-center gap-1 hover:text-[var(--mm-ink-strong)]">
                            <span>run: {entry.runId}</span>
                            <LuCopy className="h-3 w-3" />
                          </button>
                        ) : null}
                        {entry.traceId ? (
                          <button type="button" onClick={() => handleCopy(entry.traceId!)} className="inline-flex items-center gap-1 hover:text-[var(--mm-ink-strong)]">
                            <span>trace: {entry.traceId}</span>
                            <LuCopy className="h-3 w-3" />
                          </button>
                        ) : null}
                      </div>
                      {entry.meta ? (
                        <pre className="overflow-x-auto rounded border border-[var(--mm-border)] bg-[var(--mm-surface)] p-2 font-mono text-[11px] text-[var(--mm-ink)]">
                          {JSON.stringify(entry.meta, null, 2)}
                        </pre>
                      ) : null}
                    </div>
                  ) : null}
                </li>
              )
            })}
          </ul>
        )}
      </div>

      {/* Compact Footer */}
      <div className="flex shrink-0 items-center justify-between border-t border-[var(--mm-border)] bg-[var(--mm-canvas)]/60 px-4 py-1.5 text-[11px] text-[var(--mm-ink-muted)]">
        <span>
          {isZh
            ? `${stats.count} / ${stats.retention.maxEntries} 条 · ${stats.retention.maxAgeMs > 0 ? `最多保留 ${Math.round(stats.retention.maxAgeMs / DAY_MS)} 天` : '不限时间'} · 本地 IndexedDB`
            : `${stats.count} / ${stats.retention.maxEntries} entries · ${stats.retention.maxAgeMs > 0 ? `Max ${Math.round(stats.retention.maxAgeMs / DAY_MS)}d` : 'No age limit'} · Local IndexedDB`}
        </span>
        {stats.oldestAt ? (
          <span>
            {isZh ? '最早' : 'Oldest'}: {formatTime(stats.oldestAt)}
          </span>
        ) : null}
      </div>

      <ConfirmDialog
        open={clearOpen}
        title={isZh ? '清空操作日志？' : 'Clear operation logs?'}
        message={
          isZh
            ? '将删除浏览器 IndexedDB 中的全部操作日志（不影响任务日志与插件日志）。'
            : 'This removes all operation logs from browser IndexedDB (Agent traces and extension logs are unaffected).'
        }
        buttons={[
          { label: isZh ? '取消' : 'Cancel', value: 'cancel' },
          { label: isZh ? '清空' : 'Clear', value: 'confirm', variant: 'primary' },
        ]}
        onClose={(value) => {
          setClearOpen(false)
          if (value === 'confirm') {
            void clearLocalLogs().then(() => {
              notifySuccess(isZh ? '已清空操作日志' : 'Operation logs cleared')
              void loadLogs()
            })
          }
        }}
      />
    </div>
  )
}
