'use client'

import { Tooltip } from '@/components/Tooltip'

export interface SwitchProps {
  checked: boolean
  onChange: (checked: boolean) => void
  disabled?: boolean
  /** Explanation shown in a Tooltip when hovering a disabled switch. */
  disabledReason?: string
  ariaLabel?: string
  size?: 'md' | 'sm'
  className?: string
}

/**
 * Custom toggle switch primitive (semantic `--mm-*` theme variables + `disabledReason` hover tooltip).
 */
export function Switch({ checked, onChange, disabled = false, disabledReason, ariaLabel, size = 'md', className = '' }: SwitchProps) {
  const isSm = size === 'sm'
  const trackSize = isSm ? 'h-5 w-9' : 'h-6 w-11'
  const thumbSize = isSm ? 'h-4 w-4' : 'h-5 w-5'
  const thumbTranslate = checked ? (isSm ? 'translate-x-4' : 'translate-x-5') : 'translate-x-0.5'

  const button = (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={() => {
        if (!disabled) onChange(!checked)
      }}
      className={`relative inline-flex shrink-0 items-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--mm-accent)]/40 disabled:cursor-not-allowed disabled:opacity-50 ${trackSize} ${
        checked ? 'border-[var(--mm-accent)] bg-[var(--mm-accent)]' : 'border-[var(--mm-border)] bg-[var(--mm-surface-2)] hover:border-[var(--mm-border-hover)]'
      } ${disabled && disabledReason ? 'pointer-events-none' : ''} ${className}`}
    >
      <span className={`pointer-events-none inline-block transform rounded-full bg-white shadow-sm transition-transform ${thumbSize} ${thumbTranslate}`} />
    </button>
  )

  if (disabled && disabledReason) {
    return (
      <Tooltip content={disabledReason} placement="top" wrapperClassName="inline-flex cursor-not-allowed">
        {button}
      </Tooltip>
    )
  }

  return button
}
