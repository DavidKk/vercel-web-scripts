/**
 * @jest-environment jsdom
 */

import {
  applyDocumentTheme,
  currentTheme,
  currentThemePreference,
  detectSystemTheme,
  initTheme,
  isThemeMode,
  isThemePreference,
  readStoredThemePreference,
  setTheme,
  subscribeTheme,
  THEME_STORAGE_KEY,
  themeForPreference,
  themeIconSvg,
  writeStoredThemePreference,
} from '../../shared/theme'

describe('shared/theme', () => {
  beforeEach(() => {
    localStorage.clear()
    document.documentElement.removeAttribute('data-theme')
    document.documentElement.classList.remove('dark')
    document.documentElement.style.colorScheme = ''
    setTheme('auto')
  })

  afterEach(() => {
    localStorage.clear()
    document.documentElement.removeAttribute('data-theme')
    document.documentElement.classList.remove('dark')
    document.documentElement.style.colorScheme = ''
  })

  it('validates theme mode and preference predicates', () => {
    expect(isThemeMode('light')).toBe(true)
    expect(isThemeMode('dark')).toBe(true)
    expect(isThemeMode('auto')).toBe(false)
    expect(isThemeMode('invalid')).toBe(false)

    expect(isThemePreference('auto')).toBe(true)
    expect(isThemePreference('light')).toBe(true)
    expect(isThemePreference('dark')).toBe(true)
    expect(isThemePreference('other')).toBe(false)
  })

  it('detects system theme or uses fallback', () => {
    const theme = detectSystemTheme()
    expect(['light', 'dark']).toContain(theme)
  })

  it('resolves theme for preference', () => {
    expect(themeForPreference('light', 'dark')).toBe('light')
    expect(themeForPreference('dark', 'light')).toBe('dark')
    expect(themeForPreference('auto', 'dark')).toBe('dark')
    expect(themeForPreference('auto', 'light')).toBe('light')
  })

  it('applies theme attributes to document element', () => {
    const el = document.createElement('div')
    applyDocumentTheme('dark', el)
    expect(el.getAttribute('data-theme')).toBe('dark')
    expect(el.classList.contains('dark')).toBe(true)
    expect(el.style.colorScheme).toBe('dark')

    applyDocumentTheme('light', el)
    expect(el.getAttribute('data-theme')).toBe('light')
    expect(el.classList.contains('dark')).toBe(false)
    expect(el.style.colorScheme).toBe('light')
  })

  it('reads and writes stored theme preference', () => {
    expect(readStoredThemePreference()).toBe('auto')
    writeStoredThemePreference('dark')
    expect(readStoredThemePreference()).toBe('dark')
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark')
  })

  it('sets theme preference and notifies subscribers', () => {
    const listener = jest.fn()
    const unsubscribe = subscribeTheme(listener)

    setTheme('dark')
    expect(currentThemePreference()).toBe('dark')
    expect(currentTheme()).toBe('dark')
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark')
    expect(document.documentElement.classList.contains('dark')).toBe(true)
    expect(listener).toHaveBeenCalledWith('dark', 'dark')

    setTheme('light')
    expect(currentThemePreference()).toBe('light')
    expect(currentTheme()).toBe('light')
    expect(document.documentElement.getAttribute('data-theme')).toBe('light')
    expect(document.documentElement.classList.contains('dark')).toBe(false)

    unsubscribe()
    setTheme('dark')
    expect(listener).toHaveBeenCalledTimes(2)
  })

  it('initializes theme from stored preference', () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'dark')
    const cleanup = initTheme()
    expect(currentThemePreference()).toBe('dark')
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark')
    cleanup()
  })

  it('returns valid icon SVG for each preference', () => {
    const sun = themeIconSvg('light')
    const moon = themeIconSvg('dark')
    const monitor = themeIconSvg('auto')
    expect(sun).toContain('<svg')
    expect(moon).toContain('<svg')
    expect(monitor).toContain('<svg')
  })
})
