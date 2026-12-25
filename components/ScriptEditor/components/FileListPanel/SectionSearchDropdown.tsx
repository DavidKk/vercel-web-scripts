'use client'

import { type CSSProperties, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { FiX } from 'react-icons/fi'
import { VscSearch } from 'react-icons/vsc'

import { useT } from '@/components/i18n/LocaleProvider'
import { Tooltip } from '@/components/Tooltip'

import { isMacOS } from './utils'

const VIEWPORT_PADDING = 8
const PANEL_WIDTH = 196
const PANEL_ESTIMATED_HEIGHT = 36

export interface SectionSearchDropdownProps {
  /** Current filter query for this section */
  value: string
  /** Update the filter query */
  onChange: (value: string) => void
  /** Accessible label & tooltip prefix */
  label: string
  /** Input placeholder */
  placeholder: string
  /** Notifies parent when the floating dropdown opens or closes (used to pin hover toolbar) */
  onOpenChange?: (open: boolean) => void
  /** Increment to imperatively open and focus this dropdown (e.g. from Cmd+F / Ctrl+F) */
  openRequestSeq?: number
  /** Move selection down (+1) or up (-1) among matching files while searching */
  onNavigate?: (delta: 1 | -1) => void
  /** Confirm the current selection when pressing Enter in the search input */
  onConfirm?: () => void
}

/**
 * Portaled search dropdown modeled after YGGIT `GitSearchDropdown` + `GitFindBox`.
 * Renders into `document.body` so opening search never alters the sidebar DOM layout.
 */
export function SectionSearchDropdown({ value, onChange, label, placeholder, onOpenChange, openRequestSeq = 0, onNavigate, onConfirm }: SectionSearchDropdownProps) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const [mounted, setMounted] = useState(false)
  const [panelStyle, setPanelStyle] = useState<CSSProperties>({ visibility: 'hidden' })
  const openRef = useRef(false)
  const onOpenChangeRef = useRef(onOpenChange)
  onOpenChangeRef.current = onOpenChange

  const anchorRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const lastOpenSeqRef = useRef(openRequestSeq)
  const dialogId = useId()

  const setOpenState = useCallback((next: boolean) => {
    openRef.current = next
    setOpen(next)
    onOpenChangeRef.current?.(next)
  }, [])

  useEffect(() => {
    setMounted(true)
  }, [])

  useEffect(() => {
    if (openRequestSeq !== lastOpenSeqRef.current) {
      lastOpenSeqRef.current = openRequestSeq
      setOpenState(true)
      window.requestAnimationFrame(() => {
        inputRef.current?.focus({ preventScroll: true })
        inputRef.current?.select()
      })
    }
  }, [openRequestSeq, setOpenState])

  useLayoutEffect(() => {
    if (!open) {
      setPanelStyle({ visibility: 'hidden' })
      return
    }

    function updatePosition() {
      const anchor = anchorRef.current
      if (!anchor) return
      const rect = anchor.getBoundingClientRect()
      if (rect.width <= 0 || rect.height <= 0) return

      const measuredHeight = Math.max(panelRef.current?.offsetHeight ?? PANEL_ESTIMATED_HEIGHT, PANEL_ESTIMATED_HEIGHT)
      const measuredWidth = Math.min(panelRef.current?.offsetWidth ?? PANEL_WIDTH, window.innerWidth - VIEWPORT_PADDING * 2)
      const spaceRight = window.innerWidth - rect.right - VIEWPORT_PADDING

      // Prefer opening to the right of the section header so filenames below stay unobstructed.
      if (spaceRight >= measuredWidth + 10) {
        const centeredTop = rect.top + rect.height / 2
        const clampedTop = Math.max(VIEWPORT_PADDING + measuredHeight / 2, Math.min(centeredTop, window.innerHeight - VIEWPORT_PADDING - measuredHeight / 2))
        setPanelStyle({
          position: 'fixed',
          left: rect.right + 10,
          top: clampedTop,
          transform: 'translateY(-50%)',
          visibility: 'visible',
        })
        return
      }

      // Fallback: open above the header row when there is not enough room on the right.
      const left = Math.max(VIEWPORT_PADDING, Math.min(rect.right - measuredWidth, window.innerWidth - VIEWPORT_PADDING - measuredWidth))
      const openAbove = rect.top - VIEWPORT_PADDING >= measuredHeight + 6
      setPanelStyle({
        position: 'fixed',
        left,
        top: openAbove ? rect.top - 6 : rect.bottom + 6,
        transform: openAbove ? 'translateY(-100%)' : undefined,
        visibility: 'visible',
      })
    }

    updatePosition()
    const frameOne = window.requestAnimationFrame(() => {
      updatePosition()
      window.requestAnimationFrame(updatePosition)
    })

    const resizeObserver = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updatePosition) : null
    if (anchorRef.current) resizeObserver?.observe(anchorRef.current)
    if (panelRef.current) resizeObserver?.observe(panelRef.current)

    window.addEventListener('scroll', updatePosition, true)
    window.addEventListener('resize', updatePosition)
    return () => {
      window.cancelAnimationFrame(frameOne)
      resizeObserver?.disconnect()
      window.removeEventListener('scroll', updatePosition, true)
      window.removeEventListener('resize', updatePosition)
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    const focusInput = () => {
      const el = inputRef.current
      if (el && document.activeElement !== el) {
        el.focus({ preventScroll: true })
        el.select()
      }
    }
    focusInput()
    const t1 = window.setTimeout(focusInput, 0)
    const t2 = window.setTimeout(focusInput, 50)
    const frame = window.requestAnimationFrame(focusInput)
    return () => {
      window.clearTimeout(t1)
      window.clearTimeout(t2)
      window.cancelAnimationFrame(frame)
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    const onOutside = (event: MouseEvent) => {
      const target = event.target as Node
      if (anchorRef.current?.contains(target) || panelRef.current?.contains(target)) return
      setOpenState(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      setOpenState(false)
      anchorRef.current?.focus()
    }
    document.addEventListener('mousedown', onOutside)
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('mousedown', onOutside)
      document.removeEventListener('keydown', onKey, true)
    }
  }, [open, setOpenState])

  const active = open || value.trim().length > 0
  const shortcutHint = isMacOS() ? '⌘F' : 'Ctrl+F'
  const tooltipText = `${label} (${shortcutHint})`

  const triggerBtn = (
    <button
      ref={anchorRef}
      type="button"
      aria-label={label}
      aria-expanded={open}
      aria-haspopup="dialog"
      aria-controls={open ? dialogId : undefined}
      aria-pressed={active || undefined}
      onMouseDown={(event) => {
        if (!openRef.current) event.preventDefault()
      }}
      onClick={(event) => {
        event.stopPropagation()
        setOpenState(!openRef.current)
      }}
      className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded transition-colors ${
        active ? 'bg-[var(--mm-accent-soft)] text-[var(--mm-accent-text)]' : 'text-[var(--mm-ink-subtle)] hover:bg-[var(--mm-border-hover)] hover:text-[var(--mm-ink-strong)]'
      }`}
    >
      <VscSearch className="w-3 h-3" aria-hidden="true" />
    </button>
  )

  const panel =
    open && mounted
      ? createPortal(
          <div
            ref={panelRef}
            id={dialogId}
            role="search"
            aria-label={label}
            data-section-search-dropdown=""
            style={{ ...panelStyle, boxShadow: 'var(--mm-shadow)' }}
            className="z-[95] w-[196px] max-w-[calc(100vw-16px)] rounded-lg border border-[var(--mm-border)] bg-[var(--mm-surface)]/95 p-1 backdrop-blur-md select-none"
            onMouseDown={(event) => event.stopPropagation()}
            onPointerDown={(event) => event.stopPropagation()}
          >
            <div className="flex h-7 items-center gap-1.5 rounded-md border border-[var(--mm-border)] bg-[var(--mm-input-bg)] px-2 transition-colors focus-within:border-[var(--mm-accent)]">
              <VscSearch className="w-3 h-3 shrink-0 text-[var(--mm-ink-subtle)] pointer-events-none" aria-hidden="true" />
              <input
                ref={inputRef}
                type="text"
                autoFocus
                value={value}
                placeholder={placeholder}
                aria-label={label}
                onChange={(e) => onChange(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowDown') {
                    e.preventDefault()
                    e.stopPropagation()
                    onNavigate?.(1)
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault()
                    e.stopPropagation()
                    onNavigate?.(-1)
                  } else if (e.key === 'Enter') {
                    e.preventDefault()
                    e.stopPropagation()
                    onConfirm?.()
                    setOpenState(false)
                  } else if (e.key === 'Escape') {
                    e.preventDefault()
                    e.stopPropagation()
                    setOpenState(false)
                    anchorRef.current?.focus()
                  }
                }}
                className="min-w-0 flex-1 bg-transparent text-xs text-[var(--mm-ink)] placeholder-[var(--mm-ink-subtle)] outline-none"
              />
              {value ? (
                <button
                  type="button"
                  aria-label={t('editor.clearSearch')}
                  title={t('editor.clearSearch')}
                  onClick={(e) => {
                    e.preventDefault()
                    e.stopPropagation()
                    onChange('')
                    inputRef.current?.focus({ preventScroll: true })
                  }}
                  className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-[var(--mm-ink-subtle)] hover:bg-[var(--mm-hover)] hover:text-[var(--mm-ink-strong)] transition-colors"
                >
                  <FiX className="w-3 h-3" aria-hidden="true" />
                </button>
              ) : null}
            </div>
          </div>,
          document.body
        )
      : null

  return (
    <>
      {active ? (
        triggerBtn
      ) : (
        <Tooltip content={tooltipText} placement="bottom" wrapperClassName="inline-flex items-center">
          {triggerBtn}
        </Tooltip>
      )}
      {panel}
    </>
  )
}
