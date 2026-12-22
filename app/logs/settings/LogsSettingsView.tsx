'use client'

import { useEffect, useState } from 'react'
import { LuRotateCcw, LuSave } from 'react-icons/lu'

import { useLocaleCode } from '@/components/i18n/LocaleProvider'
import { useNotification } from '@/components/Notification'
import { Button, Select, type SelectOption } from '@/components/ui'
import { getAgentTraceRetention, setAgentTraceRetention } from '@/shared/logging/agentTraceStore'
import { getLocalLogRetention, setLocalLogRetention } from '@/shared/logging/localLogStore'
import {
  DAY_MS,
  DEFAULT_AGENT_TRACE_RETENTION,
  DEFAULT_SERVICE_LOG_RETENTION,
  formatLogBytes,
  KB_BYTES,
  MB_BYTES,
  RETENTION_MAX_ENTRY_BYTES_OPTIONS,
  RETENTION_MAX_TOTAL_BYTES_OPTIONS,
} from '@/shared/logging/types'

const MAX_AGE_CHOICES: Array<{ labelZh: string; labelEn: string; value: number }> = [
  { labelZh: '1 天', labelEn: '1 day', value: 1 * DAY_MS },
  { labelZh: '3 天', labelEn: '3 days', value: 3 * DAY_MS },
  { labelZh: '7 天', labelEn: '7 days', value: 7 * DAY_MS },
  { labelZh: '14 天', labelEn: '14 days', value: 14 * DAY_MS },
  { labelZh: '30 天', labelEn: '30 days', value: 30 * DAY_MS },
  { labelZh: '不限时间', labelEn: 'No age limit', value: 0 },
]

function SettingRow({ title, desc, control }: { title: string; desc: string; control: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-3 py-3.5 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <div className="text-xs font-medium text-[var(--mm-ink-strong)]">{title}</div>
        <p className="mt-0.5 text-[11px] text-[var(--mm-ink-muted)]">{desc}</p>
      </div>
      <div className="w-full shrink-0 sm:w-44">{control}</div>
    </div>
  )
}

/**
 * Service logs settings subpage (`/logs/settings`):
 * single unified card with grouped sections (`操作日志` / `任务日志`),
 * and unified Reset + Save buttons in the card footer.
 */
export function LogsSettingsView() {
  const locale = useLocaleCode()
  const isZh = locale === 'zh'
  const { success: notifySuccess, error: notifyError } = useNotification()

  const [logMaxAgeMs, setLogMaxAgeMs] = useState<number>(DEFAULT_SERVICE_LOG_RETENTION.maxAgeMs)
  const [logMaxTotalBytes, setLogMaxTotalBytes] = useState<number>(DEFAULT_SERVICE_LOG_RETENTION.maxTotalBytes ?? 10 * MB_BYTES)
  const [logMaxEntryBytes, setLogMaxEntryBytes] = useState<number>(DEFAULT_SERVICE_LOG_RETENTION.maxEntryBytes ?? 32 * KB_BYTES)

  const [traceMaxAgeMs, setTraceMaxAgeMs] = useState<number>(DEFAULT_AGENT_TRACE_RETENTION.maxAgeMs)
  const [traceMaxTotalBytes, setTraceMaxTotalBytes] = useState<number>(DEFAULT_AGENT_TRACE_RETENTION.maxTotalBytes ?? 20 * MB_BYTES)
  const [traceMaxEntryBytes, setTraceMaxEntryBytes] = useState<number>(DEFAULT_AGENT_TRACE_RETENTION.maxEntryBytes ?? 64 * KB_BYTES)

  const [busy, setBusy] = useState(false)

  useEffect(() => {
    void Promise.all([getLocalLogRetention(), getAgentTraceRetention()]).then(([logRet, traceRet]) => {
      setLogMaxAgeMs(logRet.maxAgeMs)
      setLogMaxTotalBytes(logRet.maxTotalBytes ?? DEFAULT_SERVICE_LOG_RETENTION.maxTotalBytes ?? 10 * MB_BYTES)
      setLogMaxEntryBytes(logRet.maxEntryBytes ?? DEFAULT_SERVICE_LOG_RETENTION.maxEntryBytes ?? 32 * KB_BYTES)
      setTraceMaxAgeMs(traceRet.maxAgeMs)
      setTraceMaxTotalBytes(traceRet.maxTotalBytes ?? DEFAULT_AGENT_TRACE_RETENTION.maxTotalBytes ?? 20 * MB_BYTES)
      setTraceMaxEntryBytes(traceRet.maxEntryBytes ?? DEFAULT_AGENT_TRACE_RETENTION.maxEntryBytes ?? 64 * KB_BYTES)
    })
  }, [])

  const ageOptions: SelectOption<string>[] = MAX_AGE_CHOICES.map((opt) => ({
    value: String(opt.value),
    label: isZh ? opt.labelZh : opt.labelEn,
  }))
  const totalBytesOptions: SelectOption<string>[] = RETENTION_MAX_TOTAL_BYTES_OPTIONS.map((val) => ({
    value: String(val),
    label: formatLogBytes(val),
  }))
  const entryBytesOptions: SelectOption<string>[] = RETENTION_MAX_ENTRY_BYTES_OPTIONS.map((val) => ({
    value: String(val),
    label: formatLogBytes(val),
  }))

  const handleSave = async () => {
    setBusy(true)
    try {
      const [logRes, traceRes] = await Promise.all([
        setLocalLogRetention({
          maxAgeMs: logMaxAgeMs,
          maxTotalBytes: logMaxTotalBytes,
          maxEntryBytes: logMaxEntryBytes,
        }),
        setAgentTraceRetention({
          maxAgeMs: traceMaxAgeMs,
          maxTotalBytes: traceMaxTotalBytes,
          maxEntryBytes: traceMaxEntryBytes,
        }),
      ])
      const deleted = logRes.pruneResult.deletedCount + traceRes.pruneResult.deletedCount
      notifySuccess(isZh ? `已保存日志配置${deleted > 0 ? `，已清理 ${deleted} 条` : ''}` : `Saved log settings${deleted > 0 ? `, pruned ${deleted}` : ''}`)
    } catch (err) {
      notifyError(err instanceof Error ? err.message : 'Failed to save log settings')
    } finally {
      setBusy(false)
    }
  }

  const handleReset = async () => {
    const nextLogAge = DEFAULT_SERVICE_LOG_RETENTION.maxAgeMs
    const nextLogTotal = DEFAULT_SERVICE_LOG_RETENTION.maxTotalBytes ?? 10 * MB_BYTES
    const nextLogEntry = DEFAULT_SERVICE_LOG_RETENTION.maxEntryBytes ?? 32 * KB_BYTES
    const nextTraceAge = DEFAULT_AGENT_TRACE_RETENTION.maxAgeMs
    const nextTraceTotal = DEFAULT_AGENT_TRACE_RETENTION.maxTotalBytes ?? 20 * MB_BYTES
    const nextTraceEntry = DEFAULT_AGENT_TRACE_RETENTION.maxEntryBytes ?? 64 * KB_BYTES

    setLogMaxAgeMs(nextLogAge)
    setLogMaxTotalBytes(nextLogTotal)
    setLogMaxEntryBytes(nextLogEntry)
    setTraceMaxAgeMs(nextTraceAge)
    setTraceMaxTotalBytes(nextTraceTotal)
    setTraceMaxEntryBytes(nextTraceEntry)

    setBusy(true)
    try {
      const [logRes, traceRes] = await Promise.all([
        setLocalLogRetention({ maxAgeMs: nextLogAge, maxTotalBytes: nextLogTotal, maxEntryBytes: nextLogEntry }),
        setAgentTraceRetention({ maxAgeMs: nextTraceAge, maxTotalBytes: nextTraceTotal, maxEntryBytes: nextTraceEntry }),
      ])
      const deleted = logRes.pruneResult.deletedCount + traceRes.pruneResult.deletedCount
      notifySuccess(isZh ? `已恢复默认配置${deleted > 0 ? `，已清理 ${deleted} 条` : ''}` : `Restored defaults${deleted > 0 ? `, pruned ${deleted}` : ''}`)
    } catch (err) {
      notifyError(err instanceof Error ? err.message : 'Failed to reset log settings')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-[var(--mm-surface)]">
      {/* Content Header */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-[var(--mm-border)] px-4 py-2.5">
        <div className="min-w-0">
          <h1 className="text-sm font-bold leading-tight text-[var(--mm-ink-strong)]">{isZh ? '日志配置' : 'Log Settings'}</h1>
          <p className="mt-0.5 text-[11px] leading-tight text-[var(--mm-ink-muted)]">
            {isZh ? '按保留时间、总容量上限和单条大小上限控制本地 IndexedDB 存储。' : 'Control local IndexedDB storage by retention age, total capacity, and per-entry size cap.'}
          </p>
        </div>
      </div>

      {/* Single Unified Card (matching RuleEditorForm / settings cards) */}
      <div className="min-h-0 flex-1 overflow-y-auto bg-[var(--mm-canvas)] p-4">
        <section className="max-w-5xl rounded-lg border border-[var(--mm-border)] bg-[var(--mm-surface)] p-5">
          <div className="mb-4 border-b border-[var(--mm-border-subtle)] pb-3">
            <h2 className="text-xs font-bold text-[var(--mm-ink-strong)]">{isZh ? '存储与保留策略' : 'Storage & Retention'}</h2>
            <p className="mt-0.5 text-[11px] text-[var(--mm-ink-muted)]">
              {isZh
                ? '分别控制操作日志与任务日志在本地 IndexedDB 中的保留时长、总容量与单条上限，保存后立即执行清理。'
                : 'Control retention duration, total capacity, and per-entry size caps for Operation Logs and Agent Logs in local IndexedDB. Saving immediately prunes excess records.'}
            </p>
          </div>
          <div className="divide-y divide-[var(--mm-border-subtle)]">
            {/* Group 1: Operation Logs */}
            <div className="pb-1 pt-0 text-[11px] font-semibold uppercase tracking-wide text-[var(--mm-ink-muted)]">{isZh ? '操作日志' : 'Operation Logs'}</div>
            <SettingRow
              title={isZh ? '最大保留时间' : 'Max retention age'}
              desc={isZh ? '超过该时间的历史操作日志将被自动清理。' : 'Operation logs older than this duration are pruned automatically.'}
              control={
                <Select
                  value={String(logMaxAgeMs)}
                  options={ageOptions}
                  ariaLabel={isZh ? '操作日志最大保留时间' : 'Operation logs max age'}
                  onChange={(v) => setLogMaxAgeMs(Number(v))}
                />
              }
            />
            <SettingRow
              title={isZh ? '最大总容量' : 'Max total capacity'}
              desc={isZh ? '累计序列化体积超过该上限时，优先淘汰最早的记录。' : 'Oldest entries are evicted when total serialized size exceeds this cap.'}
              control={
                <Select
                  value={String(logMaxTotalBytes)}
                  options={totalBytesOptions}
                  ariaLabel={isZh ? '操作日志最大总容量' : 'Operation logs max total capacity'}
                  onChange={(v) => setLogMaxTotalBytes(Number(v))}
                />
              }
            />
            <SettingRow
              title={isZh ? '单条最大大小' : 'Max entry size'}
              desc={isZh ? '防止异常大日志占满存储，超出时自动截断详情。' : 'Prevents oversized payloads from filling storage by truncating details.'}
              control={
                <Select
                  value={String(logMaxEntryBytes)}
                  options={entryBytesOptions}
                  ariaLabel={isZh ? '操作日志单条最大大小' : 'Operation logs max entry size'}
                  onChange={(v) => setLogMaxEntryBytes(Number(v))}
                />
              }
            />

            {/* Group 2: Agent Logs */}
            <div className="pb-1 pt-5 text-[11px] font-semibold uppercase tracking-wide text-[var(--mm-ink-muted)]">{isZh ? '任务日志' : 'Agent Logs'}</div>
            <SettingRow
              title={isZh ? '最大保留时间' : 'Max retention age'}
              desc={isZh ? '超过该时间的 Kiki 任务执行记录将被自动清理。' : 'Agent traces older than this duration are pruned automatically.'}
              control={
                <Select
                  value={String(traceMaxAgeMs)}
                  options={ageOptions}
                  ariaLabel={isZh ? '任务日志最大保留时间' : 'Agent logs max age'}
                  onChange={(v) => setTraceMaxAgeMs(Number(v))}
                />
              }
            />
            <SettingRow
              title={isZh ? '最大总容量' : 'Max total capacity'}
              desc={isZh ? '累计序列化体积超过该上限时，优先淘汰最早的任务记录。' : 'Oldest traces are evicted when total serialized size exceeds this cap.'}
              control={
                <Select
                  value={String(traceMaxTotalBytes)}
                  options={totalBytesOptions}
                  ariaLabel={isZh ? '任务日志最大总容量' : 'Agent logs max total capacity'}
                  onChange={(v) => setTraceMaxTotalBytes(Number(v))}
                />
              }
            />
            <SettingRow
              title={isZh ? '单条最大大小' : 'Max entry size'}
              desc={isZh ? '限制单次任务记录大小，避免超长工具输出撑爆存储。' : 'Caps individual trace size so large tool outputs cannot bloat storage.'}
              control={
                <Select
                  value={String(traceMaxEntryBytes)}
                  options={entryBytesOptions}
                  ariaLabel={isZh ? '任务日志单条最大大小' : 'Agent logs max entry size'}
                  onChange={(v) => setTraceMaxEntryBytes(Number(v))}
                />
              }
            />

            {/* Unified Footer */}
            <div className="flex items-center justify-end gap-2.5 pt-4">
              <Button variant="secondary" disabled={busy} onClick={() => void handleReset()}>
                <LuRotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{isZh ? '恢复默认' : 'Reset'}</span>
              </Button>
              <Button variant="primary" disabled={busy} onClick={() => void handleSave()}>
                <LuSave className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{isZh ? '保存' : 'Save'}</span>
              </Button>
            </div>
          </div>
        </section>
      </div>
    </div>
  )
}
