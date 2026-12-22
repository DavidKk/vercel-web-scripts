'use client'

import React, { useEffect, useMemo, useRef, useState } from 'react'
import { FiCheck, FiChevronDown, FiGitBranch, FiRefreshCw } from 'react-icons/fi'

import { Tooltip } from '@/components/Tooltip'

import { ScrollArea } from './ScrollArea'

export interface ComboboxOption {
  value: string
  label: string
  badge?: string
  badgeTone?: 'success' | 'warning' | 'neutral'
}

export interface ComboboxProps {
  value: string
  options: ComboboxOption[]
  onChange: (value: string) => void
  placeholder?: string
  disabled?: boolean
  /** Explanation shown in a Tooltip when hovering a disabled combobox. */
  disabledReason?: string
  size?: 'md' | 'sm'
  className?: string
  ariaLabel?: string
  emptyText?: string
  /** Optional header label above the suggestion list. */
  suggestionsLabel?: string
  /** Optional label for the "use custom value" row when input does not match an existing option. */
  createHintLabel?: (value: string) => string
  /** Optional refresh button integrated inside the suggestion popover header. */
  onRefresh?: () => void
  refreshing?: boolean
  refreshLabel?: string
  /** Optional inline action rendered inside the control box before the chevron (e.g. Fetch or Download). */
  trailingSlot?: React.ReactNode
  /** Optional download/loading progress percentage (0-100) rendered as a sleek bottom progress bar. */
  progressPercent?: number | null
}

const SIZE_CLASSES: Record<'md' | 'sm', string> = {
  md: 'h-9 text-xs',
  sm: 'h-8 text-xs',
}

/**
 * Free-text input with a custom suggestion dropdown (`ScrollArea`, exact height parity to `Input`/`Select`,
 * and `disabledReason` hover tooltip support). Ideal for fields like Git branch selection/creation.
 */
export function Combobox({
  value,
  options,
  onChange,
  placeholder,
  disabled = false,
  disabledReason,
  size = 'md',
  className = '',
  ariaLabel,
  emptyText = 'No suggestions',
  suggestionsLabel,
  createHintLabel,
  onRefresh,
  refreshing = false,
  refreshLabel = 'Refresh',
  trailingSlot,
  progressPercent = null,
}: ComboboxProps) {
  const [open, setOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!open) return
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', handleOutside)
    document.addEventListener('keydown', handleKey)
    return () => {
      document.removeEventListener('mousedown', handleOutside)
      document.removeEventListener('keydown', handleKey)
    }
  }, [open])

  const trimmed = value.trim()

  const filteredOptions = useMemo(() => {
    const q = trimmed.toLowerCase()
    if (!q) return options
    return options.filter((opt) => opt.label.toLowerCase().includes(q) || opt.value.toLowerCase().includes(q))
  }, [options, trimmed])

  const exactMatchExists = useMemo(() => options.some((opt) => opt.value === trimmed), [options, trimmed])

  const control = (
    <div
      className={`relative box-border flex w-full items-center overflow-hidden rounded-md border bg-[var(--mm-input-bg)] transition-colors ${SIZE_CLASSES[size]} ${
        open ? 'border-[var(--mm-accent)]' : 'border-[var(--mm-border)] hover:border-[var(--mm-border-hover)]'
      } ${disabled ? 'opacity-50 cursor-not-allowed pointer-events-none' : ''}`}
    >
      <input
        ref={inputRef}
        type="text"
        value={value}
        disabled={disabled}
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-autocomplete="list"
        placeholder={placeholder}
        onFocus={() => {
          if (!disabled) setOpen(true)
        }}
        onChange={(e) => {
          onChange(e.target.value)
          if (!open && !disabled) setOpen(true)
        }}
        className="h-full min-w-0 flex-1 bg-transparent pl-3 pr-1.5 text-xs text-[var(--mm-ink)] placeholder-[var(--mm-ink-subtle)] focus:outline-none disabled:cursor-not-allowed"
      />
      <div className="flex h-full shrink-0 items-center gap-0.5 pr-1">
        <button
          type="button"
          tabIndex={-1}
          disabled={disabled}
          aria-label="Toggle suggestions"
          onClick={() => {
            if (disabled) return
            setOpen((prev) => {
              const next = !prev
              if (next) inputRef.current?.focus()
              return next
            })
          }}
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-[var(--mm-ink-muted)] transition-colors hover:bg-[var(--mm-hover)] hover:text-[var(--mm-ink-strong)] focus:outline-none"
        >
          <FiChevronDown className={`h-3.5 w-3.5 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
        </button>
        {trailingSlot ? (
          <>
            <span className="mx-0.5 h-3.5 w-px shrink-0 bg-[var(--mm-border)]" aria-hidden="true" />
            {trailingSlot}
          </>
        ) : null}
      </div>
      {typeof progressPercent === 'number' ? (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px] bg-[var(--mm-surface-2)]" aria-hidden="true">
          <div className="h-full bg-emerald-500 transition-[width] duration-200 ease-out" style={{ width: `${Math.max(0, Math.min(100, Math.round(progressPercent)))}%` }} />
        </div>
      ) : null}
    </div>
  )

  return (
    <div ref={containerRef} className={`relative w-full ${className}`}>
      {disabled && disabledReason ? (
        <Tooltip content={disabledReason} placement="top" wrapperClassName="w-full cursor-not-allowed">
          {control}
        </Tooltip>
      ) : (
        control
      )}

      {open && !disabled ? (
        <div
          className="absolute z-50 mt-1 w-full overflow-hidden rounded-md border border-[var(--mm-border)] bg-[var(--mm-surface)] shadow-xl"
          style={{ boxShadow: 'var(--mm-shadow)' }}
        >
          {suggestionsLabel || onRefresh ? (
            <div className="flex items-center justify-between gap-2 border-b border-[var(--mm-border-subtle)] bg-[var(--mm-surface-2)]/60 px-2.5 py-1.5">
              <span className="truncate text-[11px] text-[var(--mm-ink-muted)]">{suggestionsLabel || ''}</span>
              {onRefresh ? (
                <Tooltip content={refreshLabel} placement="top">
                  <button
                    type="button"
                    disabled={refreshing}
                    aria-label={refreshLabel}
                    onClick={(e) => {
                      e.stopPropagation()
                      onRefresh()
                    }}
                    className={`box-border inline-flex h-6 w-6 shrink-0 items-center justify-center rounded border border-[var(--mm-border)] bg-[var(--mm-input-bg)] text-[var(--mm-ink-muted)] transition-colors hover:border-[var(--mm-border-hover)] hover:text-[var(--mm-ink-strong)] disabled:cursor-not-allowed disabled:opacity-50 ${
                      refreshing ? 'pointer-events-none' : ''
                    }`}
                  >
                    <FiRefreshCw className={`h-3 w-3 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
                  </button>
                </Tooltip>
              ) : null}
            </div>
          ) : null}

          <ScrollArea scrollClassName="max-h-56 p-1" reserveGutter={false}>
            {filteredOptions.length === 0 ? (
              <div className="px-3 py-3 text-center text-xs text-[var(--mm-ink-subtle)]">{emptyText}</div>
            ) : (
              <ul role="listbox" className="space-y-0.5">
                {filteredOptions.map((opt) => {
                  const isSelected = opt.value === value
                  return (
                    <li key={opt.value} role="option" aria-selected={isSelected}>
                      <button
                        type="button"
                        onClick={() => {
                          onChange(opt.value)
                          setOpen(false)
                        }}
                        className={`flex w-full items-center justify-between gap-2 rounded px-2.5 py-1.5 text-left text-xs transition-colors ${
                          isSelected ? 'bg-[var(--mm-accent-soft)] text-[var(--mm-accent-text)]' : 'text-[var(--mm-ink)] hover:bg-[var(--mm-hover)]'
                        }`}
                      >
                        <span className="flex min-w-0 flex-1 items-center gap-1.5">
                          <span className="truncate font-mono">{opt.label}</span>
                          {opt.badge ? (
                            <span
                              className="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium leading-none"
                              style={{
                                backgroundColor:
                                  opt.badgeTone === 'warning' ? 'var(--mm-warning-bg)' : opt.badgeTone === 'success' ? 'var(--mm-success-bg)' : 'var(--mm-surface-2)',
                                color: opt.badgeTone === 'warning' ? 'var(--mm-warning-text)' : opt.badgeTone === 'success' ? 'var(--mm-success-text)' : 'var(--mm-ink-muted)',
                              }}
                            >
                              {opt.badge}
                            </span>
                          ) : null}
                        </span>
                        {isSelected ? <FiCheck className="h-3.5 w-3.5 shrink-0 text-[var(--mm-accent-text)]" aria-hidden="true" /> : null}
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
          </ScrollArea>

          {trimmed && !exactMatchExists && createHintLabel ? (
            <div className="border-t border-[var(--mm-border-subtle)] bg-[var(--mm-surface-2)]/50 p-1">
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-xs text-[var(--mm-accent-text)] transition-colors hover:bg-[var(--mm-accent-soft)]"
              >
                <FiGitBranch className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">{createHintLabel(trimmed)}</span>
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

export interface ComboboxActionButtonProps {
  icon: React.ReactNode
  label: React.ReactNode
  disabled?: boolean
  onClick: () => void
  ariaLabel?: string
}

/**
 * Shared inline action button rendered inside `Combobox.trailingSlot` (e.g. Fetch Models / Download).
 * Enforces identical height, padding, hover background, and unified dark ink color across all uses.
 */
export function ComboboxActionButton({ icon, label, disabled = false, onClick, ariaLabel }: ComboboxActionButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={ariaLabel}
      className="inline-flex h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded bg-transparent px-2 text-[11px] font-medium text-[var(--mm-ink)] transition-colors hover:bg-[var(--mm-hover)] disabled:cursor-not-allowed disabled:opacity-50"
    >
      {icon}
      <span>{label}</span>
    </button>
  )
}
