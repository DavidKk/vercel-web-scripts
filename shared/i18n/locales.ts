/**
 * Supported UI locales and storage keys, aligned with yggit i18n design.
 */

export const LOCALES = ['en', 'zh', 'cht', 'ja', 'fr', 'de', 'es', 'ru', 'pt-BR', 'ko'] as const

export type Locale = (typeof LOCALES)[number]

export const DEFAULT_LOCALE: Locale = 'en'

/** 'auto' follows browser/system language; otherwise explicit user selection */
export type LocalePreference = Locale | 'auto'

export const LOCALE_STORAGE_KEY = 'vws.localePref'
export const LOCALE_COOKIE_KEY = LOCALE_STORAGE_KEY

/** Native language labels for settings selectors (never translated) */
export const LOCALE_NATIVE_LABEL: Record<Locale, string> = {
  en: 'English',
  zh: '简体中文',
  cht: '繁體中文',
  ja: '日本語',
  fr: 'Français',
  de: 'Deutsch',
  es: 'Español',
  ru: 'Русский',
  'pt-BR': 'Português (Brasil)',
  ko: '한국어',
}

export const LOCALE_HTML_LANG: Record<Locale, string> = {
  en: 'en',
  zh: 'zh-CN',
  cht: 'zh-TW',
  ja: 'ja',
  fr: 'fr',
  de: 'de',
  es: 'es',
  ru: 'ru',
  'pt-BR': 'pt-BR',
  ko: 'ko',
}

export function isLocale(value: unknown): value is Locale {
  return typeof value === 'string' && (LOCALES as readonly string[]).includes(value)
}

export function isLocalePreference(value: unknown): value is LocalePreference {
  return value === 'auto' || isLocale(value)
}

/** Parse from Accept-Language or navigator tags; defaults to 'en' */
export function localeFromLanguageTags(tags: readonly string[]): Locale {
  for (const raw of tags) {
    const lang = String(raw || '')
      .toLowerCase()
      .replace('_', '-')
    if (lang === 'zh-tw' || lang === 'zh-hk' || lang === 'zh-hant' || lang === 'cht') return 'cht'
    if (lang.startsWith('zh')) return 'zh'
    if (lang.startsWith('ja')) return 'ja'
    if (lang.startsWith('ko')) return 'ko'
    if (lang.startsWith('fr')) return 'fr'
    if (lang.startsWith('de')) return 'de'
    if (lang.startsWith('es')) return 'es'
    if (lang.startsWith('ru')) return 'ru'
    if (lang.startsWith('pt')) return 'pt-BR'
    if (lang.startsWith('en')) return 'en'
  }
  return DEFAULT_LOCALE
}

/** Detect browser/system locale */
export function detectBrowserLocale(): Locale {
  if (typeof navigator === 'undefined') return DEFAULT_LOCALE
  return localeFromLanguageTags([navigator.language, ...(navigator.languages ?? [])])
}

export const detectSystemLocale = detectBrowserLocale

export function localeForPreference(preference: LocalePreference, systemLocale: Locale): Locale {
  return preference === 'auto' ? systemLocale : preference
}

/** Read explicit user selection from localStorage */
export function readStoredLocale(): Locale | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.localStorage.getItem(LOCALE_STORAGE_KEY)
    return isLocale(raw) ? raw : null
  } catch {
    return null
  }
}

/** Read stored preference ('auto' or explicit locale) */
export function readStoredLocalePreference(): LocalePreference {
  if (typeof window === 'undefined') return 'auto'
  try {
    const raw = window.localStorage.getItem(LOCALE_STORAGE_KEY)
    return isLocalePreference(raw) ? raw : 'auto'
  } catch {
    return 'auto'
  }
}

/** Write explicit user selection to localStorage and cookie */
export function writeStoredLocale(preference: LocalePreference): void {
  if (typeof window !== 'undefined') {
    try {
      if (preference === 'auto') {
        window.localStorage.removeItem(LOCALE_STORAGE_KEY)
        document.cookie = `${LOCALE_COOKIE_KEY}=; path=/; max-age=0`
      } else {
        window.localStorage.setItem(LOCALE_STORAGE_KEY, preference)
        document.cookie = `${LOCALE_COOKIE_KEY}=${preference}; path=/; max-age=${60 * 60 * 24 * 365}`
      }
    } catch {
      // Ignore quota errors
    }
  }
  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    try {
      void chrome.storage.local.set({ [LOCALE_STORAGE_KEY]: preference })
    } catch {
      // Ignore
    }
  }
}
