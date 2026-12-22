'use client'

import React from 'react'
import { FiCheck } from 'react-icons/fi'

import { Tooltip } from '@/components/Tooltip'

export interface CheckboxProps {
  checked: boolean
  onChange: (checked: boolean) => void
  label?: React.ReactNode
  disabled?: boolean
  /** Explanation shown in a Tooltip when hovering a disabled checkbox. */
  disabledReason?: string
  className?: string
}

/**
 * Custom dark-mode checkbox (replaces native `<input type="checkbox">`).
 * When `disabled` and `disabledReason` are set, wraps in a portal Tooltip so hover always explains why.
 */
export function Checkbox({ checked, onChange, label, disabled = false, disabledReason, className = '' }: CheckboxProps) {
  const showDisabledTooltip = Boolean(disabled && disabledReason?.trim())
  const el = (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`inline-flex items-center gap-2 text-xs text-[var(--mm-ink)] select-none transition-colors hover:text-[var(--mm-ink-strong)] disabled:cursor-not-allowed disabled:opacity-50 ${
        showDisabledTooltip ? 'pointer-events-none' : ''
      } ${className}`}
    >
      <span
        className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors ${
          checked ? 'border-[var(--mm-accent)] bg-[var(--mm-accent)] text-white' : 'border-[var(--mm-border-hover)] bg-[var(--mm-input-bg)]'
        }`}
      >
        {checked ? <FiCheck className="h-3 w-3 stroke-[3]" aria-hidden="true" /> : null}
      </span>
      {label ? <span>{label}</span> : null}
    </button>
  )

  if (showDisabledTooltip && disabledReason) {
    return (
      <Tooltip content={disabledReason} placement="top" wrapperClassName="cursor-not-allowed">
        {el}
      </Tooltip>
    )
  }

  return el
}
