'use client'

import { forwardRef, type ReactNode } from 'react'
import { LuActivity, LuCheck, LuLoaderCircle, LuTriangleAlert } from 'react-icons/lu'

import { Tooltip } from '@/components/Tooltip'

import { Button, type ButtonProps } from './Button'

export type ConnectionTestState = 'idle' | 'loading' | 'success' | 'failure'

export type ConnectionTestButtonProps = Omit<ButtonProps, 'variant' | 'children'> & {
  /** Visual state of the probe button: text is shown ONLY in `idle`; other states are icon-only. */
  state: ConnectionTestState
  /** Button label displayed in `idle` state (and fallback Tooltip/aria-label). */
  label: ReactNode
  /** Optional custom icon for `idle` state (defaults to `LuActivity`). */
  idleIcon?: ReactNode
  /** Tooltip content shown while hovered. */
  tooltip?: string
  /** Optional tooltip shown specifically while `state === 'loading'`. */
  waitingTooltip?: string
}

const STATE_CLASS: Record<ConnectionTestState, string> = {
  idle: 'border-[var(--mm-border)] bg-[var(--mm-surface-2)] text-[var(--mm-ink)] hover:border-[var(--mm-border-hover)] hover:bg-[var(--mm-hover)]',
  loading: 'border-[var(--mm-border)] bg-[var(--mm-surface-2)] text-[var(--mm-accent-text)] justify-center',
  success: 'border-[var(--mm-success-border)] bg-[var(--mm-success-bg)] text-[var(--mm-success-text)] justify-center',
  failure: 'border-[var(--mm-danger-border)] bg-[var(--mm-danger-bg)] text-[var(--mm-danger-text)] justify-center',
}

/**
 * Shared connection probe/test button aligned 1:1 with YGGIT `ConnectionTestButton`:
 * - `idle`: secondary button with icon + text label
 * - `loading`: icon-only spinning loader
 * - `success`: icon-only green check (must also trigger a global success Toast via `useNotification`)
 * - `failure`: icon-only red warning (must also trigger a global error Toast via `useNotification`)
 */
export const ConnectionTestButton = forwardRef<HTMLButtonElement, ConnectionTestButtonProps>(function ConnectionTestButton(
  { state, label, idleIcon, tooltip, waitingTooltip, disabled, disabledReason, className = '', size = 'md', type = 'button', ...props },
  ref
) {
  let content: ReactNode = (
    <>
      {idleIcon ?? <LuActivity className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
      <span>{label}</span>
    </>
  )

  const baseTooltip = tooltip || (typeof label === 'string' ? label : undefined)
  let effectiveTooltip = baseTooltip
  if (state === 'loading') {
    content = <LuLoaderCircle className="h-4 w-4 shrink-0 animate-spin text-[var(--mm-accent-text)]" aria-hidden="true" />
    effectiveTooltip = waitingTooltip || baseTooltip
  } else if (state === 'success') {
    content = <LuCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
  } else if (state === 'failure') {
    content = <LuTriangleAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
  }

  const isDisabled = Boolean(disabled || state === 'loading')
  const iconOnlySize = state !== 'idle' ? (size === 'sm' ? 'w-8 px-0' : 'w-9 px-0') : ''

  const buttonEl = (
    <Button
      {...props}
      ref={ref}
      type={type}
      size={size}
      variant="secondary"
      disabled={isDisabled}
      disabledReason={disabledReason}
      aria-label={props['aria-label'] || effectiveTooltip}
      className={`${STATE_CLASS[state]} ${iconOnlySize} ${className}`}
    >
      {content}
    </Button>
  )

  if (!isDisabled && effectiveTooltip && state !== 'idle') {
    return (
      <Tooltip content={effectiveTooltip} placement="top">
        {buttonEl}
      </Tooltip>
    )
  }

  return buttonEl
})

ConnectionTestButton.displayName = 'ConnectionTestButton'
