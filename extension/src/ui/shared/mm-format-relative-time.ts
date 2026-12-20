import { currentLocale, LOCALE_HTML_LANG, t } from '@shared/i18n'

/**
 * Compact relative/absolute label for script updated timestamps in extension UI.
 * @param updatedAtMs Epoch milliseconds
 * @returns Human-readable label or em dash when missing
 */
export function formatScriptUpdatedAt(updatedAtMs?: number): string {
  if (typeof updatedAtMs !== 'number' || !Number.isFinite(updatedAtMs) || updatedAtMs <= 0) {
    return '—'
  }

  const date = new Date(updatedAtMs)
  if (Number.isNaN(date.getTime())) {
    return '—'
  }

  const diffMs = Date.now() - updatedAtMs
  if (diffMs < 60_000) {
    return t('common.justNow')
  }
  if (diffMs < 3_600_000) {
    return t('common.minutesAgo', { n: Math.floor(diffMs / 60_000) })
  }
  if (diffMs < 86_400_000) {
    return t('common.hoursAgo', { n: Math.floor(diffMs / 3_600_000) })
  }
  if (diffMs < 7 * 86_400_000) {
    return t('common.daysAgo', { n: Math.floor(diffMs / 86_400_000) })
  }

  const now = new Date()
  const locale = LOCALE_HTML_LANG[currentLocale()] ?? undefined
  return date.toLocaleString(locale, {
    month: 'short',
    day: 'numeric',
    ...(date.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}),
    hour: '2-digit',
    minute: '2-digit',
  })
}
