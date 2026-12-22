'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { LuBug, LuCheck, LuEraser, LuX } from 'react-icons/lu'

import { useT } from '@/components/i18n/LocaleProvider'
import { Tooltip } from '@/components/Tooltip'

import { useDebugMenuEntries } from './registry'

const STORAGE_KEY = 'magickmonkey:debug-menu-position:v1'

type Position = { side: 'left' | 'right'; top: number }

function clampTop(top: number): number {
  return Math.max(8, Math.min(window.innerHeight - 44, top))
}

/**
 * Dev-only draggable, edge-snapping Debug floating ball (aligned with YGGIT DebugMenu).
 */
export function DebugMenu({ children }: { children?: React.ReactNode }) {
  const t = useT()
  const entries = useDebugMenuEntries()
  const [position, setPosition] = useState<Position>({ side: 'right', top: 280 })
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<{ x: number; y: number; top: number; moved: boolean } | null>(null)
  const suppressClickRef = useRef(false)

  const actions = useMemo(
    () =>
      entries.flatMap((entry) =>
        entry.actions.map((action) => ({
          ...action,
          key: `${entry.id}:${action.id}`,
        }))
      ),
    [entries]
  )
  const hasActive = actions.some((action) => action.active)

  useEffect(() => {
    let saved: Position = { side: 'right', top: window.innerHeight - 96 }
    try {
      const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as Position | null
      if (parsed && (parsed.side === 'left' || parsed.side === 'right') && Number.isFinite(parsed.top)) {
        saved = parsed
      }
    } catch {
      /* Storage is optional. */
    }
    setPosition({ ...saved, top: clampTop(saved.top) })
    const onResize = () => setPosition((current) => ({ ...current, top: clampTop(current.top) }))
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  useEffect(() => {
    if (entries.length === 0 && !children) {
      setOpen(false)
    }
  }, [entries.length, children])

  useEffect(() => {
    if (!open) return
    const onOutside = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', onOutside)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onOutside)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  if (process.env.NODE_ENV !== 'development') return null
  if (entries.length === 0 && !children) return null

  return (
    <div ref={rootRef} className="fixed z-[90]" style={{ top: position.top, [position.side]: 6 }}>
      <div className="relative">
        <Tooltip content={t('debug.hint')} placement={position.side === 'right' ? 'left' : 'right'}>
          <button
            type="button"
            aria-label={t('debug.title')}
            aria-expanded={open}
            className={`box-border flex h-9 w-9 touch-none items-center justify-center rounded-full border shadow-lg transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--mm-accent)] ${
              hasActive
                ? 'border-[var(--mm-accent)] bg-[var(--mm-accent-soft)] text-[var(--mm-accent-text)] opacity-100'
                : 'border-[var(--mm-border)] bg-[var(--mm-surface)] text-[var(--mm-ink-muted)] opacity-70 hover:border-[var(--mm-border-hover)] hover:text-[var(--mm-ink-strong)] hover:opacity-100'
            }`}
            style={{ boxShadow: 'var(--mm-shadow)' }}
            onPointerDown={(event) => {
              if (event.button !== 0) return
              suppressClickRef.current = false
              dragRef.current = { x: event.clientX, y: event.clientY, top: position.top, moved: false }
              event.currentTarget.setPointerCapture(event.pointerId)
            }}
            onPointerMove={(event) => {
              const current = dragRef.current
              if (!current) return
              if (Math.hypot(event.clientX - current.x, event.clientY - current.y) > 4) {
                current.moved = true
              }
              if (current.moved) {
                setOpen(false)
                setPosition({
                  side: event.clientX < window.innerWidth / 2 ? 'left' : 'right',
                  top: clampTop(current.top + event.clientY - current.y),
                })
              }
            }}
            onPointerUp={(event) => {
              const current = dragRef.current
              if (!current) return
              suppressClickRef.current = current.moved
              if (current.moved) {
                const next: Position = {
                  side: event.clientX < window.innerWidth / 2 ? 'left' : 'right',
                  top: clampTop(current.top + event.clientY - current.y),
                }
                setPosition(next)
                try {
                  localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
                } catch {
                  /* Storage is optional. */
                }
              }
              dragRef.current = null
              try {
                event.currentTarget.releasePointerCapture(event.pointerId)
              } catch {
                /* Capture may already be released. */
              }
            }}
            onPointerCancel={(event) => {
              dragRef.current = null
              suppressClickRef.current = true
              try {
                event.currentTarget.releasePointerCapture(event.pointerId)
              } catch {
                /* Capture may already be released. */
              }
            }}
            onClick={(event) => {
              if (suppressClickRef.current) {
                event.preventDefault()
                event.stopPropagation()
                suppressClickRef.current = false
                return
              }
              setOpen((prev) => !prev)
            }}
          >
            <LuBug className="h-4 w-4" aria-hidden="true" />
          </button>
        </Tooltip>

        {open ? (
          <div
            role="dialog"
            aria-label={t('debug.title')}
            className={`absolute flex max-h-[min(36rem,80vh)] w-64 max-w-[calc(100vw-3.5rem)] flex-col overflow-hidden rounded-lg border border-[var(--mm-border)] bg-[var(--mm-surface)] text-[var(--mm-ink)] shadow-xl ${
              position.side === 'right' ? 'right-11' : 'left-11'
            } ${position.top < 260 ? 'top-0' : 'bottom-0'}`}
            style={{ boxShadow: 'var(--mm-shadow)' }}
          >
            <div className="flex shrink-0 items-center gap-1 border-b border-[var(--mm-border)] bg-[var(--mm-surface-2)] px-2.5 py-1.5">
              <span className="min-w-0 flex-1 truncate text-[11px] font-semibold uppercase tracking-wide text-[var(--mm-ink-muted)]">{t('debug.title')}</span>
              <Tooltip content={t('debug.clearAll')} placement="top" wrapperClassName={!hasActive ? 'cursor-not-allowed' : undefined}>
                <button
                  type="button"
                  aria-label={t('debug.clearAll')}
                  disabled={!hasActive}
                  onClick={() => {
                    for (const action of actions) {
                      if (action.active && !action.disabled) action.run()
                    }
                  }}
                  className={`inline-flex h-6 w-6 items-center justify-center rounded text-[var(--mm-ink-muted)] transition-colors hover:bg-[var(--mm-hover)] hover:text-[var(--mm-ink-strong)] disabled:cursor-not-allowed disabled:opacity-40 ${
                    !hasActive ? 'pointer-events-none' : ''
                  }`}
                >
                  <LuEraser className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </Tooltip>
              <button
                type="button"
                aria-label={t('common.close')}
                onClick={() => setOpen(false)}
                className="inline-flex h-6 w-6 items-center justify-center rounded text-[var(--mm-ink-muted)] transition-colors hover:bg-[var(--mm-hover)] hover:text-[var(--mm-ink-strong)]"
              >
                <LuX className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>

            <div className="custom-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-contain p-1.5">
              <div className="flex flex-col gap-1.5">
                {entries.map((entry, entryIdx) => (
                  <div key={entry.id} className={`flex flex-col gap-0.5 ${entryIdx > 0 ? 'border-t border-[var(--mm-border-subtle)] pt-1.5' : ''}`}>
                    {entry.title ? <div className="px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[var(--mm-ink-subtle)]">{entry.title}</div> : null}
                    {entry.actions.map((action) => (
                      <button
                        key={`${entry.id}:${action.id}`}
                        type="button"
                        disabled={action.disabled}
                        aria-pressed={action.active || undefined}
                        onClick={() => {
                          if (action.disabled) return
                          if (action.closeOnRun) setOpen(false)
                          action.run()
                        }}
                        className={`flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs transition-colors hover:bg-[var(--mm-hover)] focus-visible:bg-[var(--mm-hover)] focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-45 ${
                          action.active ? 'text-[var(--mm-accent-text)] font-medium' : 'text-[var(--mm-ink)]'
                        }`}
                      >
                        <LuCheck className={`h-3.5 w-3.5 shrink-0 ${action.active ? 'opacity-100' : 'opacity-0'}`} aria-hidden="true" />
                        <span className="min-w-0 flex-1 truncate">{action.label}</span>
                      </button>
                    ))}
                    {entry.custom ? <div>{entry.custom}</div> : null}
                  </div>
                ))}
                {children}
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  )
}
