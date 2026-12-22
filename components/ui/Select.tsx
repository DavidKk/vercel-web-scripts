'use client'

import React, { useEffect, useMemo, useRef, useState } from 'react'
import { FiCheck, FiChevronDown, FiPlus, FiRefreshCw, FiSearch } from 'react-icons/fi'

import { Tooltip } from '@/components/Tooltip'

import { ScrollArea } from './ScrollArea'

export interface SelectOption<T extends string = string> {
  value: T
  label: string
  description?: string
  badge?: string
  badgeTone?: 'success' | 'warning' | 'neutral'
  /** Render a subtle horizontal divider above this option (used for grouped menus). */
  divider?: boolean
  /** Render a small non-selectable group header above this option. */
  groupLabel?: string
}

export interface SelectProps<T extends string = string> {
  value: T
  options: SelectOption<T>[]
  onChange: (value: T) => void
  placeholder?: string
  disabled?: boolean
  /** Explanation shown in a Tooltip when hovering a disabled select. */
  disabledReason?: string
  size?: 'md' | 'sm'
  className?: string
  ariaLabel?: string
  /** Show a search input inside the dropdown popover. */
  searchable?: boolean
  searchPlaceholder?: string
  emptyText?: string
  /** Optional refresh button integrated inside the dropdown header. */
  onRefresh?: () => void
  refreshing?: boolean
  refreshLabel?: string
  /** Optional create action pinned at the bottom of the dropdown popover. */
  onCreateAction?: () => void
  createActionLabel?: string
  createActionBusy?: boolean
}

const SIZE_CLASSES: Record<'md' | 'sm', string> = {
  md: 'h-9 px-3 text-xs',
  sm: 'h-8 px-2.5 text-xs',
}

/**
 * Custom dropdown select (replaces native `<select>`) with exact height parity to Input and Button,
 * custom ScrollArea, optional search filtering, and optional integrated refresh action.
 */
export function Select<T extends string = string>({
  value,
  options,
  onChange,
  placeholder = 'Select...',
  disabled = false,
  disabledReason,
  size = 'md',
  className = '',
  ariaLabel,
  searchable = false,
  searchPlaceholder = 'Search...',
  emptyText = 'No matches',
  onRefresh,
  refreshing = false,
  refreshLabel = 'Refresh',
  onCreateAction,
  createActionLabel = 'Create',
  createActionBusy = false,
}: SelectProps<T>) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const rootRef = useRef<HTMLDivElement>(null)
  const searchInputRef = useRef<HTMLInputElement>(null)
  const selected = options.find((opt) => opt.value === value)
  const showDisabledTooltip = Boolean(disabled && disabledReason?.trim())

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return options
    return options.filter((opt) => opt.label.toLowerCase().includes(q) || opt.value.toLowerCase().includes(q) || (opt.description?.toLowerCase().includes(q) ?? false))
  }, [options, query])

  useEffect(() => {
    if (!open) {
      setQuery('')
      return
    }
    if (searchable) {
      window.setTimeout(() => searchInputRef.current?.focus(), 0)
    }
    const handlePointerDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [open, searchable])

  const triggerEl = (
    <button
      type="button"
      disabled={disabled}
      aria-haspopup="listbox"
      aria-expanded={open}
      aria-label={ariaLabel}
      onClick={() => setOpen((prev) => !prev)}
      className={`box-border flex w-full items-center justify-between gap-2 rounded-md border bg-[var(--mm-input-bg)] text-left transition-colors focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 ${
        showDisabledTooltip ? 'pointer-events-none' : ''
      } ${open ? 'border-[var(--mm-accent)] ring-1 ring-[var(--mm-accent-soft)]' : 'border-[var(--mm-border)] hover:border-[var(--mm-border-hover)]'} ${SIZE_CLASSES[size]}`}
    >
      <span className={`truncate ${selected ? 'text-[var(--mm-ink)]' : 'text-[var(--mm-ink-subtle)]'}`}>{selected?.label ?? placeholder}</span>
      <FiChevronDown
        className={`h-3.5 w-3.5 shrink-0 text-[var(--mm-ink-muted)] transition-transform ${open ? 'rotate-180 text-[var(--mm-accent-text)]' : ''}`}
        aria-hidden="true"
      />
    </button>
  )

  return (
    <div ref={rootRef} className={`relative w-full ${className}`}>
      {showDisabledTooltip && disabledReason ? (
        <Tooltip content={disabledReason} placement="top" wrapperClassName="w-full cursor-not-allowed">
          {triggerEl}
        </Tooltip>
      ) : (
        triggerEl
      )}

      {open && !disabled ? (
        <div className="absolute left-0 right-0 top-full z-50 mt-1 overflow-hidden rounded-md border border-[var(--mm-border)] bg-[var(--mm-surface)] shadow-xl">
          {searchable || onRefresh ? (
            <div className="flex items-center gap-1.5 border-b border-[var(--mm-border-subtle)] bg-[var(--mm-surface-2)]/60 p-1.5">
              {searchable ? (
                <div className="relative flex-1 min-w-0">
                  <FiSearch className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--mm-ink-subtle)]" aria-hidden="true" />
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={searchPlaceholder}
                    className="box-border h-8 w-full rounded border border-[var(--mm-border)] bg-[var(--mm-input-bg)] pl-8 pr-2.5 text-xs text-[var(--mm-ink)] placeholder-[var(--mm-ink-subtle)] focus:border-[var(--mm-accent)] focus:outline-none"
                  />
                </div>
              ) : (
                <span className="flex-1 px-1.5 text-[11px] text-[var(--mm-ink-muted)]">{ariaLabel || placeholder}</span>
              )}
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
                    className={`box-border inline-flex h-8 w-8 shrink-0 items-center justify-center rounded border border-[var(--mm-border)] bg-[var(--mm-input-bg)] text-[var(--mm-ink-muted)] transition-colors hover:border-[var(--mm-border-hover)] hover:text-[var(--mm-ink-strong)] disabled:cursor-not-allowed disabled:opacity-50 ${
                      refreshing ? 'pointer-events-none' : ''
                    }`}
                  >
                    <FiRefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
                  </button>
                </Tooltip>
              ) : null}
            </div>
          ) : null}

          <ScrollArea scrollClassName="max-h-60 p-1" reserveGutter={false}>
            {filteredOptions.length === 0 ? (
              <div className="px-3 py-4 text-center text-xs text-[var(--mm-ink-subtle)]">{emptyText}</div>
            ) : (
              <ul role="listbox" className="space-y-0.5">
                {filteredOptions.map((opt) => {
                  const isSelected = opt.value === value
                  return (
                    <React.Fragment key={opt.value}>
                      {opt.divider ? <li role="separator" className="my-1 border-t border-[var(--mm-border-subtle)]" /> : null}
                      {opt.groupLabel ? (
                        <li role="presentation" className="px-2.5 pb-1 pt-1.5 text-[10px] font-semibold uppercase tracking-wide text-[var(--mm-ink-subtle)]">
                          {opt.groupLabel}
                        </li>
                      ) : null}
                      <li role="option" aria-selected={isSelected}>
                        <button
                          type="button"
                          onClick={() => {
                            onChange(opt.value)
                            setOpen(false)
                          }}
                          className={`flex w-full items-center justify-between gap-2 rounded px-2.5 py-2 text-left text-xs transition-colors ${
                            isSelected ? 'bg-[var(--mm-accent-soft)] text-[var(--mm-accent-text)]' : 'text-[var(--mm-ink)] hover:bg-[var(--mm-hover)]'
                          }`}
                        >
                          <span className="min-w-0 flex-1">
                            <span className="flex items-center gap-1.5 min-w-0">
                              <span className="truncate font-medium">{opt.label}</span>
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
                            {opt.description ? <span className="block truncate text-[10px] text-[var(--mm-ink-muted)] mt-0.5">{opt.description}</span> : null}
                          </span>
                          {isSelected ? <FiCheck className="h-3.5 w-3.5 shrink-0 text-[var(--mm-accent-text)]" aria-hidden="true" /> : null}
                        </button>
                      </li>
                    </React.Fragment>
                  )
                })}
              </ul>
            )}
          </ScrollArea>

          {onCreateAction ? (
            <div className="border-t border-[var(--mm-border-subtle)] bg-[var(--mm-surface-2)]/50 p-1">
              <button
                type="button"
                disabled={createActionBusy}
                onClick={(e) => {
                  e.stopPropagation()
                  setOpen(false)
                  onCreateAction()
                }}
                className="flex w-full items-center gap-2 rounded px-2.5 py-2 text-left text-xs font-medium text-[var(--mm-accent-text)] transition-colors hover:bg-[var(--mm-accent-soft)] disabled:cursor-not-allowed disabled:opacity-50"
              >
                <FiPlus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">{createActionLabel}</span>
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
