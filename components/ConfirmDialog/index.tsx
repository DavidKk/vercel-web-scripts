'use client'

import type { ReactNode } from 'react'

/**
 * Generic confirmation dialog (dark theme).
 * Supports custom message and multiple action buttons.
 */

export interface ConfirmDialogButton {
  /** Button label */
  label: string
  /** Value passed to onClose when this button is clicked */
  value: string
  /** Optional variant: primary (accent) or default */
  variant?: 'primary' | 'default'
}

export interface ConfirmDialogProps {
  /** Whether the dialog is open */
  open: boolean
  /** Called with the button value, or null if cancelled (e.g. overlay click) */
  onClose: (value: string | null) => void
  /** Optional title */
  title?: string
  /** Message content (plain text or ReactNode) */
  message: ReactNode
  /** Action buttons (e.g. Overwrite, Resolve conflict, Cancel) */
  buttons: ConfirmDialogButton[]
  /** Optional class name for the modal panel */
  className?: string
  /** Button size: 'sm' for compact (e.g. when many buttons), 'md' default */
  buttonSize?: 'sm' | 'md'
}

/**
 * Modal confirmation dialog with multiple buttons.
 * Uses semantic `--mm-*` tokens so both light and dark themes render cleanly.
 */
export function ConfirmDialog({ open, onClose, title, message, buttons, className = '', buttonSize = 'md' }: ConfirmDialogProps) {
  if (!open) return null

  const handleOverlayClick = (e: React.MouseEvent) => {
    if (e.target === e.currentTarget) onClose(null)
  }

  const isSm = buttonSize === 'sm'
  const btnBase = isSm
    ? 'box-border inline-flex h-7 items-center justify-center rounded-md border px-2.5 text-xs transition-colors'
    : 'box-border inline-flex h-8 items-center justify-center rounded-md border px-3 text-xs font-medium transition-colors'
  const btnPrimary = btnBase + ' border-[var(--mm-accent)] bg-[var(--mm-accent)] text-white hover:bg-[var(--mm-accent-hover)]'
  const btnDefault = btnBase + ' border-[var(--mm-border)] bg-[var(--mm-surface-2)] text-[var(--mm-ink)] hover:bg-[var(--mm-hover)]'

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center"
      style={{ backgroundColor: 'var(--mm-overlay)' }}
      onClick={handleOverlayClick}
      role="dialog"
      aria-modal="true"
      aria-labelledby={title ? 'confirm-dialog-title' : undefined}
    >
      <div
        className={`mx-4 w-full max-w-lg rounded-lg border border-[var(--mm-border)] bg-[var(--mm-surface)] text-[var(--mm-ink)] ${className}`}
        style={{ boxShadow: 'var(--mm-shadow)' }}
        onClick={(e) => e.stopPropagation()}
      >
        {title && (
          <div id="confirm-dialog-title" className="border-b border-[var(--mm-border-subtle)] px-4 py-3 text-sm font-semibold text-[var(--mm-ink-strong)]">
            {title}
          </div>
        )}
        <div className="px-4 py-4 text-[13px] leading-relaxed text-[var(--mm-ink)]">{message}</div>
        <div className={`flex flex-wrap items-center justify-end border-t border-[var(--mm-border-subtle)] px-4 py-3 ${isSm ? 'gap-1.5' : 'gap-2'}`}>
          {buttons.map((btn) => (
            <button key={btn.value} type="button" onClick={() => onClose(btn.value)} className={btn.variant === 'primary' ? btnPrimary : btnDefault}>
              {btn.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
