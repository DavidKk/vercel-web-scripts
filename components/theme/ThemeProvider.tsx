'use client'

import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react'

import {
  applyDocumentTheme,
  detectSystemTheme,
  isThemePreference,
  readStoredThemePreference,
  themeForPreference,
  type ThemeMode,
  type ThemePreference,
  writeStoredThemePreference,
} from '@/shared/theme'

type ThemeContextValue = {
  theme: ThemeMode
  preference: ThemePreference
  ready: boolean
  setTheme: (preference: ThemePreference) => void
}

const ThemeContext = createContext<ThemeContextValue | null>(null)

interface ThemeProviderProps {
  children: ReactNode
  initialTheme?: ThemeMode
  initialPreference?: ThemePreference
}

const THEME_COOKIE_MAX_AGE = 60 * 60 * 24 * 365

function writeThemeCookies(preference: ThemePreference, theme: ThemeMode) {
  try {
    document.cookie = `magickmonkey.themePref=${preference}; path=/; max-age=${THEME_COOKIE_MAX_AGE}; samesite=lax`
    document.cookie = `magickmonkey.theme=${theme}; path=/; max-age=${THEME_COOKIE_MAX_AGE}; samesite=lax`
  } catch {
    /* Cookies are optional. */
  }
}

/**
 * Global light / dark / auto theme provider (aligned with YGGIT ThemeProvider).
 * Mirrors preference & resolved theme to cookies so SSR renders `data-theme` without an inline `<script>`.
 */
export function ThemeProvider({ children, initialTheme = 'dark', initialPreference = 'auto' }: ThemeProviderProps) {
  const [preference, setPreference] = useState<ThemePreference>(initialPreference)
  const [systemTheme, setSystemTheme] = useState<ThemeMode>(initialTheme)
  const [ready, setReady] = useState(false)
  const theme = themeForPreference(preference, systemTheme)

  useEffect(() => {
    const stored = readStoredThemePreference()
    if (stored) setPreference(stored)
    setSystemTheme(detectSystemTheme(initialTheme))
    setReady(true)

    try {
      const mq = window.matchMedia('(prefers-color-scheme: dark)')
      const onChange = () => setSystemTheme(mq.matches ? 'dark' : 'light')
      mq.addEventListener('change', onChange)
      return () => mq.removeEventListener('change', onChange)
    } catch {
      return undefined
    }
  }, [initialTheme])

  useEffect(() => {
    if (!ready) return
    applyDocumentTheme(theme)
    writeStoredThemePreference(preference)
    writeThemeCookies(preference, theme)
  }, [theme, preference, ready])

  const setTheme = useCallback(
    (next: ThemePreference) => {
      const resolved = themeForPreference(next, detectSystemTheme(initialTheme))
      setPreference(next)
      writeStoredThemePreference(next)
      writeThemeCookies(next, resolved)
      applyDocumentTheme(resolved)
    },
    [initialTheme]
  )

  useEffect(() => {
    const onThemeEvent = (e: Event) => {
      const detail = (e as CustomEvent<ThemePreference>).detail
      if (isThemePreference(detail)) {
        setTheme(detail)
      }
    }
    window.addEventListener('mm:set_theme', onThemeEvent)
    return () => window.removeEventListener('mm:set_theme', onThemeEvent)
  }, [setTheme])

  const value = useMemo(() => ({ theme, preference, ready, setTheme }), [theme, preference, ready, setTheme])

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext)
  if (!ctx) throw new Error('useTheme must be used within ThemeProvider')
  return ctx
}

export function useThemeMode(): ThemeMode {
  return useContext(ThemeContext)?.theme ?? 'dark'
}
