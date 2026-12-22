/**
 * Shared theme management module for MagickMonkey extension and web interfaces.
 * Supports light, dark, and auto (system preference) modes with real-time synchronization.
 */

export type ThemeMode = 'light' | 'dark'
export type ThemePreference = 'light' | 'dark' | 'auto'

export const THEME_STORAGE_KEY = 'magickmonkey.themePref'
export const THEMES: ThemeMode[] = ['light', 'dark']
export const THEME_PREFERENCES: ThemePreference[] = ['auto', 'light', 'dark']

export const THEME_ICONS_SVG = {
  sun: '<svg class="mm-theme-icon" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>',
  moon: '<svg class="mm-theme-icon" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>',
  monitor:
    '<svg class="mm-theme-icon" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="3" width="20" height="14" rx="2" ry="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg>',
} as const

export function themeIconSvg(preference: ThemePreference): string {
  if (preference === 'light') return THEME_ICONS_SVG.sun
  if (preference === 'dark') return THEME_ICONS_SVG.moon
  return THEME_ICONS_SVG.monitor
}

export function isThemeMode(val: unknown): val is ThemeMode {
  return val === 'light' || val === 'dark'
}

export function isThemePreference(val: unknown): val is ThemePreference {
  return val === 'auto' || isThemeMode(val)
}

/**
 * Detect user operating system / browser preferred color scheme.
 */
export function detectSystemTheme(fallback: ThemeMode = 'light'): ThemeMode {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return fallback
  }
  try {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  } catch {
    return fallback
  }
}

/**
 * Resolve effective theme mode given preference and system theme.
 */
export function themeForPreference(preference: ThemePreference, systemTheme: ThemeMode = detectSystemTheme()): ThemeMode {
  return preference === 'auto' ? systemTheme : preference
}

/**
 * Apply theme attributes and classes to document root element.
 */
export function applyDocumentTheme(theme: ThemeMode, root: HTMLElement = document.documentElement): void {
  if (!root) return
  root.setAttribute('data-theme', theme)
  root.classList.toggle('dark', theme === 'dark')
  root.style.colorScheme = theme
}

/**
 * Read stored theme preference from localStorage.
 */
export function readStoredThemePreference(): ThemePreference {
  if (typeof window === 'undefined') return 'auto'
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY)
    if (isThemePreference(raw)) {
      return raw
    }
  } catch {
    // LocalStorage blocked
  }
  return 'auto'
}

/**
 * Write theme preference to localStorage and chrome.storage.local (if available).
 */
export function writeStoredThemePreference(preference: ThemePreference): void {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, preference)
    } catch {
      // LocalStorage blocked
    }
  }
  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    try {
      void chrome.storage.local.set({ [THEME_STORAGE_KEY]: preference })
    } catch {
      // Chrome storage unavailable
    }
  }
}

let activePreference: ThemePreference = 'auto'
let activeTheme: ThemeMode = 'light'
const subscribers = new Set<(theme: ThemeMode, pref: ThemePreference) => void>()

/**
 * Get current active resolved theme ('light' | 'dark').
 */
export function currentTheme(): ThemeMode {
  return activeTheme
}

/**
 * Get current user theme preference ('auto' | 'light' | 'dark').
 */
export function currentThemePreference(): ThemePreference {
  return activePreference
}

/**
 * Subscribe to theme changes.
 * @returns Unsubscribe function
 */
export function subscribeTheme(listener: (theme: ThemeMode, pref: ThemePreference) => void): () => void {
  subscribers.add(listener)
  return () => {
    subscribers.delete(listener)
  }
}

function notifySubscribers(): void {
  for (const sub of subscribers) {
    try {
      sub(activeTheme, activePreference)
    } catch {
      // Ignore subscriber errors
    }
  }
}

/**
 * Set and persist theme preference, updating document DOM immediately.
 */
export function setTheme(preference: ThemePreference): void {
  activePreference = preference
  writeStoredThemePreference(preference)
  const resolved = themeForPreference(preference, detectSystemTheme())
  activeTheme = resolved
  if (typeof document !== 'undefined') {
    applyDocumentTheme(resolved)
  }
  notifySubscribers()
}

/**
 * Initialize theme listener and apply saved preference to document.
 * Listens for system theme changes and chrome storage sync.
 * @returns Cleanup function
 */
export function initTheme(): () => void {
  activePreference = readStoredThemePreference()
  activeTheme = themeForPreference(activePreference, detectSystemTheme())

  if (typeof document !== 'undefined') {
    applyDocumentTheme(activeTheme)
  }

  // Also query chrome.storage.local asynchronously in case it has newer preference
  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    chrome.storage.local
      .get(THEME_STORAGE_KEY)
      .then((data) => {
        const stored = data[THEME_STORAGE_KEY]
        if (isThemePreference(stored) && stored !== activePreference) {
          activePreference = stored
          activeTheme = themeForPreference(stored, detectSystemTheme())
          if (typeof document !== 'undefined') {
            applyDocumentTheme(activeTheme)
          }
          notifySubscribers()
        }
      })
      .catch(() => undefined)
  }

  // 1. Listen for system dark/light changes
  let mediaQuery: MediaQueryList | undefined
  const onMediaChange = () => {
    if (activePreference === 'auto') {
      activeTheme = detectSystemTheme()
      if (typeof document !== 'undefined') {
        applyDocumentTheme(activeTheme)
      }
      notifySubscribers()
    }
  }

  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    try {
      mediaQuery = window.matchMedia('(prefers-color-scheme: dark)')
      mediaQuery.addEventListener('change', onMediaChange)
    } catch {
      // MatchMedia listener not supported
    }
  }

  // 2. Listen for chrome storage changes from other extension windows/popups
  const onStorageChange = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
    if (area === 'local' && changes[THEME_STORAGE_KEY]) {
      const next = changes[THEME_STORAGE_KEY].newValue
      if (isThemePreference(next) && next !== activePreference) {
        activePreference = next
        activeTheme = themeForPreference(next, detectSystemTheme())
        if (typeof document !== 'undefined') {
          applyDocumentTheme(activeTheme)
        }
        notifySubscribers()
      }
    }
  }

  if (typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
    chrome.storage.onChanged.addListener(onStorageChange)
  }

  return () => {
    if (mediaQuery) {
      mediaQuery.removeEventListener('change', onMediaChange)
    }
    if (typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
      chrome.storage.onChanged.removeListener(onStorageChange)
    }
  }
}
