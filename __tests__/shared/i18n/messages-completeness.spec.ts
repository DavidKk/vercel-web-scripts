import { type Locale, LOCALES } from '@shared/i18n/locales'
import { MESSAGES } from '@shared/i18n/messages'

function collectLeafEntries(node: unknown, prefix = ''): Map<string, unknown> {
  const entries = new Map<string, unknown>()
  if (node == null || typeof node !== 'object' || Array.isArray(node)) {
    entries.set(prefix, node)
    return entries
  }
  for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
    const path = prefix ? `${prefix}.${k}` : k
    if (v != null && typeof v === 'object' && !Array.isArray(v)) {
      for (const [childKey, childVal] of collectLeafEntries(v, path)) {
        entries.set(childKey, childVal)
      }
    } else {
      entries.set(path, v)
    }
  }
  return entries
}

function extractPlaceholders(value: string): string[] {
  const matches = value.match(/\{(\w+)\}/g) ?? []
  return [...new Set(matches)].sort()
}

describe('i18n message completeness (modeled after YGGIT)', () => {
  const referenceLocale: Locale = 'en'
  const referenceEntries = collectLeafEntries(MESSAGES[referenceLocale])
  const referenceKeys = [...referenceEntries.keys()].sort()

  it('all declared locales exist in MESSAGES and are not aliased to en/zh', () => {
    for (const locale of LOCALES) {
      expect(MESSAGES[locale]).toBeDefined()
      if (locale !== 'en') {
        expect(MESSAGES[locale]).not.toBe(MESSAGES.en)
      }
      if (locale !== 'zh') {
        expect(MESSAGES[locale]).not.toBe(MESSAGES.zh)
      }
    }
  })

  it.each(LOCALES)('locale "%s" has the exact same keys as "en"', (locale) => {
    const entries = collectLeafEntries(MESSAGES[locale])
    const keys = [...entries.keys()].sort()

    const missingKeys = referenceKeys.filter((k) => !entries.has(k))
    const extraKeys = keys.filter((k) => !referenceEntries.has(k))

    expect({ missingKeys, extraKeys, count: keys.length, expectedCount: referenceKeys.length }).toEqual({
      missingKeys: [],
      extraKeys: [],
      count: referenceKeys.length,
      expectedCount: referenceKeys.length,
    })
  })

  it.each(LOCALES)('locale "%s" has non-empty string values and matching placeholders for all keys', (locale) => {
    const entries = collectLeafEntries(MESSAGES[locale])
    const emptyOrInvalidKeys: string[] = []
    const placeholderMismatches: Array<{ key: string; expected: string[]; actual: string[] }> = []

    for (const key of referenceKeys) {
      const value = entries.get(key)
      if (typeof value !== 'string' || value.trim().length === 0) {
        emptyOrInvalidKeys.push(key)
        continue
      }
      const refValue = referenceEntries.get(key)
      if (typeof refValue === 'string') {
        const expectedPlaceholders = extractPlaceholders(refValue)
        const actualPlaceholders = extractPlaceholders(value)
        if (JSON.stringify(expectedPlaceholders) !== JSON.stringify(actualPlaceholders)) {
          placeholderMismatches.push({
            key,
            expected: expectedPlaceholders,
            actual: actualPlaceholders,
          })
        }
      }
    }

    expect({ emptyOrInvalidKeys, placeholderMismatches }).toEqual({
      emptyOrInvalidKeys: [],
      placeholderMismatches: [],
    })
  })

  it('primary Chinese locale "zh" has distinct localized nav and core model labels', () => {
    expect(MESSAGES.zh.nav.capabilities).toBe('能力')
    expect(MESSAGES.zh.nav.scripts).toBe('脚本')
    expect(MESSAGES.zh.models.fetchModels).toBe('拉取')
    expect(MESSAGES.zh.agents.localLlmDownloadBtn).toBe('下载')
    expect(MESSAGES.zh.models.apiKeyHint).not.toBe(MESSAGES.en.models.apiKeyHint)
  })
})
