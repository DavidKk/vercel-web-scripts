import { DEFAULT_LOCALE, detectBrowserLocale, type Locale, type LocalePreference, readStoredLocale, readStoredLocalePreference, writeStoredLocale } from './locales'
import { MESSAGES } from './messages'
import { type MessageKey, type MessageParams, translate } from './t'

const LOCALE_CHANGED_EVENT = 'vws:locale_changed'

/**
 * Get current effective locale: explicit user preference, falling back to browser locale or English.
 */
export function currentLocale(): Locale {
  if (typeof window === 'undefined') return DEFAULT_LOCALE
  return readStoredLocale() ?? detectBrowserLocale()
}

/**
 * Get current user preference ('auto' or an explicit locale).
 */
export function currentLocalePreference(): LocalePreference {
  return readStoredLocalePreference()
}

/**
 * Translate a message key in the current effective locale.
 */
export function t(key: MessageKey, params?: MessageParams): string {
  return translate(MESSAGES[currentLocale()], key, params)
}

export const tNow = t

/**
 * Set active locale preference and notify listeners.
 */
export function setLocale(preference: LocalePreference): void {
  writeStoredLocale(preference)
  if (typeof window !== 'undefined') {
    const locale = preference === 'auto' ? detectBrowserLocale() : preference
    window.dispatchEvent(new CustomEvent(LOCALE_CHANGED_EVENT, { detail: locale }))
  }
}

/**
 * Subscribe to locale changes.
 */
export function subscribeLocale(callback: (locale: Locale) => void): () => void {
  if (typeof window === 'undefined') return () => {}

  function handleCustomEvent(e: Event): void {
    const custom = e as CustomEvent<Locale>
    if (custom.detail) {
      callback(custom.detail)
    }
  }

  function handleStorageEvent(e: StorageEvent): void {
    if (e.key === 'vws.localePref') {
      callback(currentLocale())
    }
  }

  window.addEventListener(LOCALE_CHANGED_EVENT, handleCustomEvent)
  window.addEventListener('storage', handleStorageEvent)

  return () => {
    window.removeEventListener(LOCALE_CHANGED_EVENT, handleCustomEvent)
    window.removeEventListener('storage', handleStorageEvent)
  }
}
