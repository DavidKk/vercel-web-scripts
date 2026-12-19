'use client'

import { useEffect, useRef, useState } from 'react'
import { IoCheckmark, IoMoonOutline, IoSunnyOutline } from 'react-icons/io5'
import { LuMonitor } from 'react-icons/lu'

import { useT } from '@/components/i18n/LocaleProvider'
import { useTheme } from '@/components/theme/ThemeProvider'
import type { ThemePreference } from '@/shared/theme'

interface ThemeSwitcherProps {
  compact?: boolean
  className?: string
}

/**
 * Compact header theme switcher (`auto` / `light` / `dark`), aligned with YGGIT ThemeSwitcher.
 */
export function ThemeSwitcher({ compact = false, className = '' }: ThemeSwitcherProps) {
  const t = useT()
  const { theme, preference, ready, setTheme } = useTheme()
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onPointerDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  const TriggerIcon = preference === 'auto' ? LuMonitor : theme === 'light' ? IoSunnyOutline : IoMoonOutline
  const options: Array<{ value: ThemePreference; label: string; Icon: typeof LuMonitor }> = [
    { value: 'auto', label: t('theme.auto'), Icon: LuMonitor },
    { value: 'light', label: t('theme.light'), Icon: IoSunnyOutline },
    { value: 'dark', label: t('theme.dark'), Icon: IoMoonOutline },
  ]
  const currentLabel = preference === 'auto' ? t('theme.auto') : theme === 'light' ? t('theme.light') : t('theme.dark')

  return (
    <div ref={rootRef} className={`relative inline-flex ${!ready ? 'invisible' : ''} ${className}`}>
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-label={t('theme.switch')}
        aria-haspopup="menu"
        aria-expanded={open}
        title={currentLabel}
        className={`box-border inline-flex h-8 items-center justify-center rounded-md text-xs font-medium text-[var(--mm-ink-muted)] transition-colors hover:bg-[var(--mm-hover)] hover:text-[var(--mm-ink-strong)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--mm-accent)] ${
          compact ? 'w-8 px-0' : 'gap-1.5 px-2.5'
        }`}
      >
        <TriggerIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
        {compact ? null : <span className="whitespace-nowrap">{currentLabel}</span>}
      </button>

      {open ? (
        <div
          role="menu"
          aria-label={t('theme.switch')}
          className="absolute right-0 top-full z-50 mt-1.5 min-w-[144px] rounded-md border border-[var(--mm-border)] bg-[var(--mm-surface)] p-1 shadow-xl"
        >
          {options.map((opt) => {
            const selected = preference === opt.value
            return (
              <button
                key={opt.value}
                type="button"
                role="menuitemradio"
                aria-checked={selected}
                onClick={() => {
                  setTheme(opt.value)
                  setOpen(false)
                }}
                className={`flex w-full items-center justify-between gap-2 rounded px-2.5 py-1.5 text-left text-xs transition-colors ${
                  selected ? 'bg-[var(--mm-accent-soft)] text-[var(--mm-accent-text)] font-medium' : 'text-[var(--mm-ink)] hover:bg-[var(--mm-hover)]'
                }`}
              >
                <span className="inline-flex items-center gap-2">
                  <opt.Icon className="h-3.5 w-3.5 shrink-0 opacity-85" aria-hidden="true" />
                  <span>{opt.label}</span>
                </span>
                {selected ? <IoCheckmark className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> : null}
              </button>
            )
          })}
        </div>
      ) : null}
    </div>
  )
}
