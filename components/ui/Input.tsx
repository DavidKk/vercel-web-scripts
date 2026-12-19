'use client'

import React from 'react'

import { Tooltip } from '@/components/Tooltip'

export interface InputProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'size'> {
  /** Control size aligned with Button and Select (`md` = 36px, `sm` = 32px). */
  size?: 'md' | 'sm'
  /** Explanation shown in a Tooltip when hovering a disabled input. */
  disabledReason?: string
}

const SIZE_CLASSES: Record<'md' | 'sm', string> = {
  md: 'h-9 px-3 text-xs',
  sm: 'h-8 px-2.5 text-xs',
}

/**
 * Shared dark-mode text input aligned to the exact same height as custom Select and Button.
 * When `disabled` and `disabledReason` are set, wraps in a portal Tooltip so hover always explains why.
 */
export const Input = React.forwardRef<HTMLInputElement, InputProps>(function Input({ size = 'md', disabled, disabledReason, className = '', ...props }, ref) {
  const showDisabledTooltip = Boolean(disabled && disabledReason?.trim())
  const inputEl = (
    <input
      ref={ref}
      disabled={disabled}
      className={`box-border w-full rounded-md border border-[var(--mm-border)] bg-[var(--mm-input-bg)] text-[var(--mm-ink)] placeholder-[var(--mm-ink-subtle)] transition-colors focus:border-[var(--mm-accent)] focus:outline-none focus:ring-1 focus:ring-[var(--mm-accent-soft)] disabled:cursor-not-allowed disabled:opacity-50 ${
        showDisabledTooltip ? 'pointer-events-none' : ''
      } ${SIZE_CLASSES[size]} ${className}`}
      {...props}
    />
  )

  if (showDisabledTooltip && disabledReason) {
    return (
      <Tooltip content={disabledReason} placement="top" wrapperClassName="w-full cursor-not-allowed">
        {inputEl}
      </Tooltip>
    )
  }

  return inputEl
})
