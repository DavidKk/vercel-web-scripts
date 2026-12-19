'use client'

import type { ReactNode } from 'react'
import { LuInbox } from 'react-icons/lu'

export interface EmptyStateProps {
  /** Accessible role (defaults to `'status'`). */
  role?: 'status' | 'alert'
  /** Optional custom icon; defaults to `LuInbox` (pass `null` to omit). */
  icon?: ReactNode | null
  /** Concise primary empty-state title. */
  title: string
  /** Optional secondary explanation. */
  message?: string
  /** Optional subtle hint line below message. */
  hint?: string
  /** Optional action button(s). */
  children?: ReactNode
  /**
   * - `panel` (default): fills remaining pane area centered (`min-h-48 py-12 px-6`).
   * - `compact`: tight padding for cards, sidebar sections, or inline groups (`py-5 px-4`).
   */
  density?: 'panel' | 'compact'
  className?: string
}

/**
 * Standard NoData / EmptyState component aligned with YGGIT `EmptyState` and extension `mm-nodata`.
 */
export function EmptyState({ icon, title, message, hint, children, density = 'panel', className = '', role = 'status' }: EmptyStateProps) {
  const compact = density === 'compact'
  const resolvedIcon = icon === undefined ? <LuInbox className={compact ? 'h-5 w-5' : 'h-6 w-6'} aria-hidden="true" /> : icon

  return (
    <div role={role} className={`flex w-full items-center justify-center ${compact ? 'px-4 py-5' : 'm-auto min-h-48 flex-1 px-6 py-12'} ${className}`}>
      <div className="flex max-w-md flex-col items-center justify-center text-center">
        {resolvedIcon ? <div className="mb-2 flex items-center justify-center text-[var(--mm-ink-subtle)]">{resolvedIcon}</div> : null}
        <p className="m-0 text-xs font-medium text-[var(--mm-ink-muted)]">{title}</p>
        {message ? <p className="mt-1 mb-0 text-[11px] leading-relaxed text-[var(--mm-ink-muted)]">{message}</p> : null}
        {hint ? <p className="mt-1.5 mb-0 text-[11px] leading-relaxed text-[var(--mm-ink-subtle)]">{hint}</p> : null}
        {children ? <div className="mt-3">{children}</div> : null}
      </div>
    </div>
  )
}
