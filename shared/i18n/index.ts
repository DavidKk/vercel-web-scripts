export { applySyncedLocale, currentLocale, currentLocalePreference, setLocale, subscribeLocale, t, tNow } from './current'
export { autoLocalize, localizeDocument } from './dom'
export {
  DEFAULT_LOCALE,
  detectBrowserLocale,
  detectSystemLocale,
  isLocale,
  isLocalePreference,
  type Locale,
  LOCALE_COOKIE_KEY,
  LOCALE_HTML_LANG,
  LOCALE_NATIVE_LABEL,
  LOCALE_STORAGE_KEY,
  localeForPreference,
  localeFromLanguageTags,
  type LocalePreference,
  LOCALES,
  readStoredLocale,
  readStoredLocalePreference,
  writeStoredLocale,
} from './locales'
export { MESSAGES, type MessageTree } from './messages'
export { formatMessage, type MessageKey, type MessageParams, translate } from './t'
