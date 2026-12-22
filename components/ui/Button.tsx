'use client'

import React from 'react'

import { Tooltip } from '@/components/Tooltip'

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger'
export type ButtonSize = 'md' | 'sm'

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant
  /** Control size aligned with Input and Select (`md` = 36px, `sm` = 32px). */
  size?: ButtonSize
  /** Required explanation shown in a Tooltip when hovering a disabled button. */
  disabledReason?: string
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary: 'border-[var(--mm-accent)] bg-[var(--mm-accent)] text-white hover:border-[var(--mm-accent-hover)] hover:bg-[var(--mm-accent-hover)]',
  secondary: 'border-[var(--mm-border)] bg-[var(--mm-surface-2)] text-[var(--mm-ink)] hover:border-[var(--mm-border-hover)] hover:bg-[var(--mm-hover)]',
  ghost: 'border-transparent bg-transparent text-[var(--mm-ink-muted)] hover:bg-[var(--mm-hover)] hover:text-[var(--mm-ink-strong)]',
  danger: 'border-[var(--mm-danger-border)] bg-[var(--mm-danger-bg)] text-[var(--mm-danger-text)] hover:opacity-90',
}

const SIZE_CLASSES: Record<ButtonSize, string> = {
  md: 'h-9 px-3.5 text-xs',
  sm: 'h-8 px-2.5 text-xs',
}

/**
 * Shared dark-mode button with box-border height strictly matching custom Input and Select.
 * When `disabled` and `disabledReason` are set, wraps in a portal Tooltip so hover always explains why.
 */
export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'primary', size = 'md', type = 'button', disabled, disabledReason, className = '', ...props },
  ref
) {
  const showDisabledTooltip = Boolean(disabled && disabledReason?.trim())
  const isFullWidth = /\bw-full\b/.test(className)
  const hasCustomPaddingX = /\b(?:!)?p[x]?-\S+/.test(className)
  const sizeClasses = hasCustomPaddingX ? SIZE_CLASSES[size].replace(/\bpx-\S+\s*/, '') : SIZE_CLASSES[size]

  const buttonEl = (
    <button
      ref={ref}
      type={type}
      disabled={disabled}
      className={`box-border inline-flex shrink-0 items-center justify-center gap-1.5 rounded-md border font-medium whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--mm-accent)] disabled:cursor-not-allowed disabled:opacity-50 ${
        showDisabledTooltip ? 'pointer-events-none' : ''
      } ${VARIANT_CLASSES[variant]} ${sizeClasses} ${className}`}
      {...props}
    />
  )

  if (showDisabledTooltip && disabledReason) {
    return (
      <Tooltip content={disabledReason} placement="top" wrapperClassName={`cursor-not-allowed ${isFullWidth ? 'w-full' : ''}`}>
        {buttonEl}
      </Tooltip>
    )
  }

  return buttonEl
})
