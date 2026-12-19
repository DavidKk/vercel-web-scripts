'use client'

import { useEffect, useRef, useState } from 'react'
import { IoCheckmark, IoGlobeOutline } from 'react-icons/io5'

import { useLocale } from '@/components/i18n/LocaleProvider'
import { ScrollArea } from '@/components/ui'
import { detectBrowserLocale, LOCALE_NATIVE_LABEL, type LocalePreference, LOCALES } from '@/shared/i18n'

interface LocaleSwitcherProps {
  compact?: boolean
  className?: string
}

/**
 * Compact header language switcher (`auto` + native language labels), aligned with YGGIT LocaleSwitcher.
 */
export function LocaleSwitcher({ compact = false, className = '' }: LocaleSwitcherProps) {
  const { locale, preference, ready, setLocale, t } = useLocale()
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

  const browserLocale = preference === 'auto' ? locale : detectBrowserLocale()
  const browserLabel = LOCALE_NATIVE_LABEL[browserLocale] || LOCALE_NATIVE_LABEL.en
  const activeLabel = LOCALE_NATIVE_LABEL[locale] || LOCALE_NATIVE_LABEL.en

  const options: Array<{ value: LocalePreference; label: string }> = [
    { value: 'auto', label: `${t('locale.auto')} (${browserLabel})` },
    ...LOCALES.map((code) => ({ value: code, label: LOCALE_NATIVE_LABEL[code] })),
  ]

  return (
    <div ref={rootRef} className={`relative inline-flex ${!ready ? 'invisible' : ''} ${className}`}>
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-label={t('locale.switch')}
        aria-haspopup="menu"
        aria-expanded={open}
        title={activeLabel}
        className={`box-border inline-flex h-8 items-center justify-center rounded-md text-xs font-medium text-[var(--mm-ink-muted)] transition-colors hover:bg-[var(--mm-hover)] hover:text-[var(--mm-ink-strong)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--mm-accent)] ${
          compact ? 'w-8 px-0' : 'gap-1.5 px-2.5'
        }`}
      >
        <IoGlobeOutline className="h-4 w-4 shrink-0" aria-hidden="true" />
        {compact ? null : <span className="whitespace-nowrap">{activeLabel}</span>}
      </button>

      {open ? (
        <div
          role="menu"
          aria-label={t('locale.switch')}
          className="absolute right-0 top-full z-50 mt-1.5 min-w-[188px] overflow-hidden rounded-md border border-[var(--mm-border)] bg-[var(--mm-surface)] shadow-xl"
        >
          <ScrollArea className="max-h-64 p-1">
            {options.map((opt, idx) => {
              const selected = preference === opt.value
              return (
                <div key={opt.value}>
                  {idx === 1 ? <div className="mx-1.5 my-1 h-px bg-[var(--mm-border-subtle)]" /> : null}
                  <button
                    type="button"
                    role="menuitemradio"
                    aria-checked={selected}
                    onClick={() => {
                      setLocale(opt.value)
                      setOpen(false)
                    }}
                    className={`flex w-full items-center justify-between gap-2 rounded px-2.5 py-1.5 text-left text-xs transition-colors ${
                      selected ? 'bg-[var(--mm-accent-soft)] text-[var(--mm-accent-text)] font-medium' : 'text-[var(--mm-ink)] hover:bg-[var(--mm-hover)]'
                    }`}
                  >
                    <span className="truncate">{opt.label}</span>
                    {selected ? <IoCheckmark className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> : null}
                  </button>
                </div>
              )
            })}
          </ScrollArea>
        </div>
      ) : null}
    </div>
  )
}
