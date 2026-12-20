'use client'

import React from 'react'

export interface FormRowProps {
  /** Field label rendered in the left copy column. */
  label: React.ReactNode
  /** Optional short helper description rendered directly below the label. */
  description?: React.ReactNode
  /** Optional HTML `for` attribute linking the label to its input element. */
  htmlFor?: string
  /** Optional inline badge shown next to the label (e.g. status pill). */
  badge?: React.ReactNode
  /** Optional compact icon action shown next to the label (e.g. clear cache button). */
  labelAction?: React.ReactNode
  /** Vertical alignment between left copy and right control (defaults to `center`). */
  align?: 'center' | 'start'
  /** Horizontal alignment of the right control column (`end` is ideal for switches). */
  controlAlign?: 'stretch' | 'end'
  /** Optional right-column width override (defaults to `sm:grid-cols-[minmax(0,1fr)_320px]`). */
  className?: string
  /** Form control rendered in the right column. */
  children: React.ReactNode
}

/**
 * Shared left-right settings/editor form row: title + description on the left,
 * fixed-width compact control on the right (stacks cleanly on narrow screens).
 */
export function FormRow({ label, description, htmlFor, badge, labelAction, align = 'center', controlAlign = 'stretch', className = '', children }: FormRowProps) {
  const alignClass = align === 'start' ? 'sm:items-start' : 'sm:items-center'
  const controlClass = controlAlign === 'end' ? 'flex w-full items-center justify-start sm:justify-end' : 'w-full min-w-0'

  return (
    <div className={`grid grid-cols-1 gap-2 py-3.5 sm:grid-cols-[minmax(0,1fr)_320px] sm:gap-4 ${alignClass} ${className}`}>
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-1.5 text-xs font-medium text-[var(--mm-ink-strong)]">
          {htmlFor ? <label htmlFor={htmlFor}>{label}</label> : <span>{label}</span>}
          {badge}
          {labelAction}
        </div>
        {description ? <p className="mt-0.5 text-[11px] leading-snug text-[var(--mm-ink-muted)]">{description}</p> : null}
      </div>
      <div className={controlClass}>{children}</div>
    </div>
  )
}
