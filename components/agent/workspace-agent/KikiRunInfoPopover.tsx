'use client'

import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { LuClipboard, LuClipboardCheck, LuCpu, LuHash, LuScrollText } from 'react-icons/lu'

import { Tooltip } from '@/components/Tooltip'

import { copyAgentText } from './telemetry'

export interface KikiRunInfoPopoverProps {
  sessionId?: string
  runId?: string
  traceId?: string
  isZh?: boolean
  side?: 'top' | 'bottom'
}

/**
 * Click-triggered telemetry ID popover (`Session ID`, `Run ID`, `Trace ID`),
 * modeled after YGGIT `AgentRunInfoPopover`, with one-click copy per ID.
 */
export function KikiRunInfoPopover({ sessionId, runId, traceId, isZh = false, side = 'top' }: KikiRunInfoPopoverProps) {
  const [open, setOpen] = useState(false)
  const [copiedKey, setCopiedKey] = useState<string | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const handleOutside = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', handleOutside)
    document.addEventListener('keydown', handleEsc, true)
    return () => {
      document.removeEventListener('mousedown', handleOutside)
      document.removeEventListener('keydown', handleEsc, true)
    }
  }, [open])

  const rows = [
    ...(sessionId ? [{ key: 'session', label: 'Session ID', value: sessionId, param: 'sessionId' }] : []),
    ...(runId ? [{ key: 'run', label: 'Run ID', value: runId, param: 'runId' }] : []),
    ...(traceId ? [{ key: 'trace', label: 'Trace ID', value: traceId, param: 'traceId' }] : []),
  ]

  if (rows.length === 0) return null

  const triggerLabel = isZh ? '会话 / 运行 / 追踪 ID' : 'Session / Run / Trace IDs'

  return (
    <div ref={rootRef} className="relative inline-flex">
      <Tooltip content={triggerLabel} placement={side}>
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          aria-label={triggerLabel}
          aria-expanded={open}
          className={`inline-flex h-5 w-5 items-center justify-center rounded transition-colors ${
            open ? 'bg-[var(--mm-accent-soft)] text-[var(--mm-accent-text)]' : 'text-[var(--mm-ink-muted)] hover:bg-[var(--mm-hover)] hover:text-[var(--mm-ink-strong)]'
          }`}
        >
          <LuHash className="h-3 w-3" aria-hidden="true" />
        </button>
      </Tooltip>

      {open ? (
        <div
          className={`absolute left-0 z-50 w-[264px] rounded-lg border border-[var(--mm-border)] bg-[var(--mm-surface)] p-1.5 text-xs shadow-[var(--mm-shadow)] ${
            side === 'top' ? 'bottom-full mb-1.5' : 'top-full mt-1.5'
          }`}
        >
          <div className="space-y-0.5">
            {rows.map((row) => {
              const isCopied = copiedKey === row.key
              return (
                <div key={row.key} className="flex items-center justify-between gap-2 rounded-md px-2 py-1 hover:bg-[var(--mm-hover)]/70 transition-colors">
                  <div className="flex min-w-0 flex-1 items-baseline gap-1.5">
                    <span className="shrink-0 whitespace-nowrap text-[10px] font-medium text-[var(--mm-ink-muted)]">{row.label}:</span>
                    <span className="truncate font-mono text-[10px] text-[var(--mm-ink-strong)] select-text" title={row.value}>
                      {row.value}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-0.5">
                    <Tooltip content={isZh ? '查看操作日志' : 'View operation logs'} placement="top">
                      <Link
                        href={`/logs?${row.param}=${encodeURIComponent(row.value)}`}
                        onClick={() => setOpen(false)}
                        aria-label={`${isZh ? '查看操作日志' : 'View operation logs'} ${row.label}`}
                        className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-[var(--mm-ink-muted)] transition-colors hover:bg-[var(--mm-surface-2)] hover:text-[var(--mm-ink-strong)]"
                      >
                        <LuScrollText className="h-3 w-3" aria-hidden="true" />
                      </Link>
                    </Tooltip>
                    <Tooltip content={isZh ? '查看任务日志' : 'View Agent logs'} placement="top">
                      <Link
                        href={`/logs/agent?${row.param}=${encodeURIComponent(row.value)}`}
                        onClick={() => setOpen(false)}
                        aria-label={`${isZh ? '查看任务日志' : 'View Agent logs'} ${row.label}`}
                        className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-[var(--mm-ink-muted)] transition-colors hover:bg-[var(--mm-surface-2)] hover:text-[var(--mm-ink-strong)]"
                      >
                        <LuCpu className="h-3 w-3" aria-hidden="true" />
                      </Link>
                    </Tooltip>
                    <Tooltip content={isCopied ? (isZh ? '已复制' : 'Copied') : isZh ? '复制 ID' : 'Copy ID'} placement="top">
                      <button
                        type="button"
                        onClick={() => {
                          void copyAgentText(row.value)
                          setCopiedKey(row.key)
                          window.setTimeout(() => setCopiedKey((curr) => (curr === row.key ? null : curr)), 1600)
                        }}
                        aria-label={`${isZh ? '复制' : 'Copy'} ${row.label}`}
                        className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-[var(--mm-ink-muted)] transition-colors hover:bg-[var(--mm-surface-2)] hover:text-[var(--mm-ink-strong)]"
                      >
                        {isCopied ? (
                          <LuClipboardCheck className="h-3 w-3 text-[var(--mm-success-text)]" aria-hidden="true" />
                        ) : (
                          <LuClipboard className="h-3 w-3" aria-hidden="true" />
                        )}
                      </button>
                    </Tooltip>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      ) : null}
    </div>
  )
}
