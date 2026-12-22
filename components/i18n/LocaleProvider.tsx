'use client'

import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react'

import {
  DEFAULT_LOCALE,
  detectBrowserLocale,
  type Locale,
  LOCALE_HTML_LANG,
  localeForPreference,
  type LocalePreference,
  type MessageKey,
  type MessageParams,
  MESSAGES,
  readStoredLocale,
  translate,
  writeStoredLocale,
} from '@/shared/i18n'

type LocaleContextValue = {
  locale: Locale
  preference: LocalePreference
  ready: boolean
  setLocale: (preference: LocalePreference) => void
  t: (key: MessageKey, params?: MessageParams) => string
}

const LocaleContext = createContext<LocaleContextValue | null>(null)

interface LocaleProviderProps {
  children: ReactNode
  initialLocale?: Locale
  initialPreference?: LocalePreference
  syncDocumentLang?: boolean
}

/**
 * Locale provider component supplying translation and locale switching to React tree.
 * Aligned with yggit LocaleProvider.
 */
export function LocaleProvider(props: LocaleProviderProps): React.ReactElement {
  const { children, initialLocale, initialPreference = 'auto', syncDocumentLang = true } = props
  const [preference, setPreference] = useState<LocalePreference>(initialPreference)
  const [systemLocale, setSystemLocale] = useState<Locale>(initialLocale ?? DEFAULT_LOCALE)
  const locale = localeForPreference(preference, systemLocale)

  useEffect(() => {
    const stored = readStoredLocale()
    if (stored && initialPreference === 'auto') {
      setPreference(stored)
    }
    if (initialLocale === undefined) {
      setSystemLocale(detectBrowserLocale())
    }
    const onLanguageChange = (): void => setSystemLocale(detectBrowserLocale())
    window.addEventListener('languagechange', onLanguageChange)
    return () => window.removeEventListener('languagechange', onLanguageChange)
  }, [initialLocale, initialPreference])

  useEffect(() => {
    if (syncDocumentLang && typeof document !== 'undefined') {
      document.documentElement.lang = LOCALE_HTML_LANG[locale] || 'en'
    }
  }, [locale, syncDocumentLang])

  const handleSetLocale = useCallback((next: LocalePreference) => {
    setPreference(next)
    writeStoredLocale(next)
  }, [])

  const translateKey = useCallback((key: MessageKey, params?: MessageParams) => translate(MESSAGES[locale] || MESSAGES.en, key, params), [locale])

  const value = useMemo(
    () => ({
      locale,
      preference,
      ready: true,
      setLocale: handleSetLocale,
      t: translateKey,
    }),
    [locale, preference, handleSetLocale, translateKey]
  )

  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>
}

/**
 * Hook to access current active locale code.
 */
export function useLocaleCode(): Locale {
  return useContext(LocaleContext)?.locale ?? DEFAULT_LOCALE
}

/**
 * Hook to access full locale context.
 */
export function useLocale(): LocaleContextValue {
  const ctx = useContext(LocaleContext)
  if (!ctx) throw new Error('useLocale must be used within LocaleProvider')
  return ctx
}

/**
 * Hook providing translation function 't', falling back to default locale if outside provider.
 */
export function useT(): (key: MessageKey, params?: MessageParams) => string {
  const ctx = useContext(LocaleContext)
  const locale = ctx?.locale ?? DEFAULT_LOCALE
  return useCallback((key: MessageKey, params?: MessageParams) => translate(MESSAGES[locale] || MESSAGES.en, key, params), [locale])
}
