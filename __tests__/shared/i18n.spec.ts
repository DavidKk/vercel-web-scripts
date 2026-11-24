/**
 * @jest-environment jsdom
 */

import {
  currentLocalePreference,
  DEFAULT_LOCALE,
  formatMessage,
  isLocale,
  isLocalePreference,
  LOCALES,
  readStoredLocale,
  readStoredLocalePreference,
  translate,
  writeStoredLocale,
} from '@/shared/i18n'
import { en } from '@/shared/i18n/messages/en'
import { zh } from '@/shared/i18n/messages/zh'

describe('shared/i18n', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  afterEach(() => {
    localStorage.clear()
  })

  it('validates locales and preferences', () => {
    expect(LOCALES).toContain('en')
    expect(LOCALES).toContain('zh')
    expect(DEFAULT_LOCALE).toBe('en')

    expect(isLocale('en')).toBe(true)
    expect(isLocale('zh')).toBe(true)
    expect(isLocale('invalid')).toBe(false)

    expect(isLocalePreference('auto')).toBe(true)
    expect(isLocalePreference('en')).toBe(true)
    expect(isLocalePreference('invalid')).toBe(false)
  })

  it('formats templates with parameters', () => {
    expect(formatMessage('Hello {name}!', { name: 'World' })).toBe('Hello World!')
    expect(formatMessage('No params')).toBe('No params')
  })

  it('translates nested keys correctly', () => {
    expect(translate(en, 'common.close')).toBe('Collapse')
    expect(translate(zh, 'common.close')).toBe('收起')
    expect(translate(en, 'agent.barAria')).toBe('MagickMonkey Agent Assistant')
    expect(translate(zh, 'agent.barAria')).toBe('MagickMonkey 智能助手')
    expect(translate(en, 'nav.servers')).toBe('Servers')
    expect(translate(zh, 'nav.servers')).toBe('服务')
    expect(translate(en, 'locale.label')).toBe('Language')
    expect(translate(zh, 'locale.label')).toBe('语言')
  })

  it('stores and reads locale preferences', () => {
    expect(readStoredLocale()).toBeNull()
    expect(readStoredLocalePreference()).toBe('auto')
    expect(currentLocalePreference()).toBe('auto')

    writeStoredLocale('zh')
    expect(readStoredLocale()).toBe('zh')
    expect(readStoredLocalePreference()).toBe('zh')
    expect(currentLocalePreference()).toBe('zh')

    writeStoredLocale('auto')
    expect(readStoredLocale()).toBeNull()
    expect(readStoredLocalePreference()).toBe('auto')
  })

  it('falls back to English when translation is missing in another language', () => {
    const incompleteZh = {
      common: {
        save: '保存',
      },
    } as any

    expect(translate(incompleteZh, 'common.save')).toBe('保存')
    // Missing key should fall back to en.common.delete ('Delete')
    expect(translate(incompleteZh, 'common.delete')).toBe('Delete')
  })

  it('translates models panel keys in both en and zh', () => {
    expect(translate(en, 'models.title')).toBe('Model Channels')
    expect(translate(zh, 'models.title')).toBe('模型接入渠道 (Model Channels)')
    expect(translate(en, 'models.testConnection')).toBe('Test Connection')
    expect(translate(zh, 'models.testConnection')).toBe('测试连接')
  })
})
