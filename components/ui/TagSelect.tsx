'use client'

import { useEffect, useRef, useState } from 'react'
import { FiCheck, FiChevronDown, FiX } from 'react-icons/fi'

import { Tooltip } from '@/components/Tooltip'

import { ScrollArea } from './ScrollArea'

export interface TagSelectOption<T extends string = string> {
  value: T
  label: string
}

export interface TagSelectProps<T extends string = string> {
  value: T[]
  options: TagSelectOption<T>[]
  onChange: (next: T[]) => void
  placeholder?: string
  disabled?: boolean
  /** Explanation shown in a Tooltip when hovering a disabled TagSelect. */
  disabledReason?: string
  ariaLabel?: string
  className?: string
  mono?: boolean
}

/**
 * Multi-select tag picker form control (semantic `--mm-*` theme variables, `<ScrollArea>`,
 * removable tag chips, and `disabledReason` hover tooltip support).
 */
export function TagSelect<T extends string = string>({
  value,
  options,
  onChange,
  placeholder = 'Select...',
  disabled = false,
  disabledReason,
  ariaLabel,
  className = '',
  mono = false,
}: TagSelectProps<T>) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onOutside = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onOutside)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onOutside)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  function toggleValue(target: T) {
    if (disabled) return
    if (value.includes(target)) {
      onChange(value.filter((v) => v !== target))
    } else {
      onChange([...value, target])
    }
  }

  const labelByValue = new Map(options.map((o) => [o.value, o.label]))

  const trigger = (
    <div
      role="combobox"
      tabIndex={disabled ? -1 : 0}
      aria-expanded={open}
      aria-haspopup="listbox"
      aria-label={ariaLabel}
      aria-disabled={disabled || undefined}
      onClick={() => {
        if (!disabled) setOpen((prev) => !prev)
      }}
      onKeyDown={(e) => {
        if (disabled) return
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          setOpen((prev) => !prev)
        }
      }}
      className={`box-border flex min-h-9 w-full items-center gap-1.5 rounded-md border bg-[var(--mm-input-bg)] px-2 py-1 text-xs transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--mm-accent)] ${
        open ? 'border-[var(--mm-accent)]' : 'border-[var(--mm-border)] hover:border-[var(--mm-border-hover)]'
      } ${disabled ? 'cursor-not-allowed opacity-50 pointer-events-none' : 'cursor-pointer'}`}
    >
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
        {value.length === 0 ? (
          <span className="px-1 text-[var(--mm-ink-subtle)]">{placeholder}</span>
        ) : (
          value.map((item) => (
            <span
              key={item}
              className={`inline-flex max-w-full items-center gap-1 rounded bg-[var(--mm-accent-soft)] px-1.5 py-0.5 text-[11px] font-medium leading-tight text-[var(--mm-accent-text)] ${
                mono ? 'font-mono' : ''
              }`}
            >
              <span className="truncate">{labelByValue.get(item) ?? item}</span>
              {!disabled ? (
                <button
                  type="button"
                  aria-label={`Remove ${labelByValue.get(item) ?? item}`}
                  onClick={(e) => {
                    e.stopPropagation()
                    toggleValue(item)
                  }}
                  className="inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-sm hover:bg-[var(--mm-accent)]/20"
                >
                  <FiX className="h-2.5 w-2.5" aria-hidden="true" />
                </button>
              ) : null}
            </span>
          ))
        )}
      </div>
      <FiChevronDown className={`mr-1 h-3.5 w-3.5 shrink-0 text-[var(--mm-ink-muted)] transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
    </div>
  )

  return (
    <div ref={rootRef} className={`relative w-full ${className}`}>
      {disabled && disabledReason ? (
        <Tooltip content={disabledReason} placement="top" wrapperClassName="w-full cursor-not-allowed">
          {trigger}
        </Tooltip>
      ) : (
        trigger
      )}

      {open && !disabled ? (
        <div
          className="absolute z-50 mt-1 w-full overflow-hidden rounded-md border border-[var(--mm-border)] bg-[var(--mm-surface)] shadow-xl"
          style={{ boxShadow: 'var(--mm-shadow)' }}
        >
          <ScrollArea scrollClassName="max-h-56 p-1" reserveGutter={false}>
            <ul role="listbox" aria-multiselectable="true" className="space-y-0.5">
              {options.map((opt) => {
                const selected = value.includes(opt.value)
                return (
                  <li key={opt.value} role="option" aria-selected={selected}>
                    <button
                      type="button"
                      onClick={() => toggleValue(opt.value)}
                      className={`flex w-full items-center justify-between gap-2 rounded px-2.5 py-1.5 text-left text-xs transition-colors ${
                        selected ? 'bg-[var(--mm-accent-soft)] text-[var(--mm-accent-text)]' : 'text-[var(--mm-ink)] hover:bg-[var(--mm-hover)]'
                      }`}
                    >
                      <span className={`truncate ${mono ? 'font-mono' : ''}`}>{opt.label}</span>
                      {selected ? <FiCheck className="h-3.5 w-3.5 shrink-0 text-[var(--mm-accent-text)]" aria-hidden="true" /> : null}
                    </button>
                  </li>
                )
              })}
            </ul>
          </ScrollArea>
        </div>
      ) : null}
    </div>
  )
}
