import {
  buildScriptKeyBootstrapEntriesFromState,
  buildScriptKeyGroupMetaFromState,
  incognitoScriptEnabledStorageKey,
  isScriptKeyDefaultInstalled,
  parseScriptEnabledStorageKey,
  parseScriptInstalledStorageKey,
  resolveScriptEnabledFlag,
  resolveScriptInstalledFlag,
  scriptEnabledStorageKey,
  scriptInstalledStorageKey,
  scriptKeyListCacheStorageKey,
  scriptKeyRulesStorageKey,
} from '@ext/shared/extension-multi-service-pure'
import { getGmScopeForScriptKey, resolveActiveServiceForUi } from '@ext/shared/extension-services'
import type { ExtensionServicesState, ServiceProfile } from '@ext/types'

function makeService(partial: Partial<ServiceProfile> & Pick<ServiceProfile, 'id' | 'baseUrl' | 'scriptKey'>): ServiceProfile {
  const now = Date.now()
  return {
    label: partial.label ?? 'svc',
    enabled: partial.enabled ?? true,
    developMode: partial.developMode,
    createdAt: now,
    updatedAt: now,
    ...partial,
  }
}

describe('extension-storage pure helpers', () => {
  describe('storage key helpers', () => {
    it('should build scriptKey-scoped storage keys', () => {
      expect(scriptKeyRulesStorageKey('abc')).toBe('vws_scriptkey_rules:abc')
      expect(scriptKeyListCacheStorageKey('abc')).toBe('vws_scriptkey_script_list_cache:abc')
      expect(scriptEnabledStorageKey('abc', 'foo.js')).toBe('vws_script_enabled:abc:foo.js')
      expect(incognitoScriptEnabledStorageKey('abc', 'foo.js')).toBe('vws_incognito_script_enabled:abc:foo.js')
      expect(scriptInstalledStorageKey('abc', 'foo.js')).toBe('vws_script_installed:abc:foo.js')
    })
  })

  describe('resolveScriptInstalledFlag', () => {
    it('should default to installed when unset and defaultInstalled is omitted', () => {
      expect(resolveScriptInstalledFlag(undefined)).toBe(true)
      expect(resolveScriptInstalledFlag(true)).toBe(true)
      expect(resolveScriptInstalledFlag(false)).toBe(false)
    })

    it('should default to uninstalled when unset and defaultInstalled is false', () => {
      expect(resolveScriptInstalledFlag(undefined, false)).toBe(false)
      expect(resolveScriptInstalledFlag(true, false)).toBe(true)
      expect(resolveScriptInstalledFlag(false, false)).toBe(false)
    })
  })

  describe('isScriptKeyDefaultInstalled', () => {
    it('should default to true for personal workspaces and false for team or read-only workspaces', () => {
      const services: ServiceProfile[] = [
        makeService({
          id: 'personal-1',
          baseUrl: 'https://my-magky.example.com',
          scriptKey: '1111111111111111111111111111111111111111111111111111111111111111',
          workspaceType: 'personal',
          readOnly: false,
        }),
        makeService({
          id: 'team-1',
          baseUrl: 'https://team-magky.example.com',
          scriptKey: '2222222222222222222222222222222222222222222222222222222222222222',
          workspaceType: 'team',
          readOnly: true,
        }),
        makeService({
          id: 'demo-1',
          baseUrl: 'https://magky.vercel.app',
          scriptKey: 'ee29a905e1b9811c5b285a14e35ba38614a27d1e387d2df14d1b1271e24be588',
        }),
      ]

      expect(isScriptKeyDefaultInstalled('1111111111111111111111111111111111111111111111111111111111111111', services)).toBe(true)
      expect(isScriptKeyDefaultInstalled('2222222222222222222222222222222222222222222222222222222222222222', services)).toBe(false)
      expect(isScriptKeyDefaultInstalled('ee29a905e1b9811c5b285a14e35ba38614a27d1e387d2df14d1b1271e24be588', services)).toBe(false)
    })
  })

  describe('parseScriptInstalledStorageKey', () => {
    it('should parse scoped script and skill installed keys', () => {
      expect(parseScriptInstalledStorageKey('vws_script_installed:key-a:demo.js')).toEqual({
        scriptKey: 'key-a',
        file: 'demo.js',
      })
      expect(parseScriptInstalledStorageKey('vws_script_installed:key-a:table-helper.skill.md')).toEqual({
        scriptKey: 'key-a',
        file: 'table-helper.skill.md',
      })
    })

    it('should reject invalid script filenames', () => {
      expect(parseScriptInstalledStorageKey('vws_script_installed:key-a:not-a-script')).toBeNull()
    })
  })

  describe('resolveScriptEnabledFlag', () => {
    it('should lazy-fork incognito reads from normal keys', () => {
      expect(
        resolveScriptEnabledFlag({
          incognito: true,
          incognitoValue: undefined,
          scopedValue: false,
          legacyValue: true,
        })
      ).toBe(false)
      expect(
        resolveScriptEnabledFlag({
          incognito: true,
          incognitoValue: true,
          scopedValue: false,
          legacyValue: false,
        })
      ).toBe(true)
    })
  })

  describe('parseScriptEnabledStorageKey', () => {
    it('should parse scoped script enabled keys', () => {
      expect(parseScriptEnabledStorageKey('vws_script_enabled:key-a:demo.js')).toEqual({
        scriptKey: 'key-a',
        file: 'demo.js',
        incognito: false,
      })
    })

    it('should parse incognito fork keys', () => {
      expect(parseScriptEnabledStorageKey('vws_incognito_script_enabled:key-a:demo.js')).toEqual({
        scriptKey: 'key-a',
        file: 'demo.js',
        incognito: true,
      })
    })

    it('should parse legacy unscoped keys', () => {
      expect(parseScriptEnabledStorageKey('vws_script_enabled:demo.js')).toEqual({
        scriptKey: null,
        file: 'demo.js',
        incognito: false,
      })
    })

    it('should reject invalid script filenames', () => {
      expect(parseScriptEnabledStorageKey('vws_script_enabled:key-a:not-a-script')).toBeNull()
    })
  })

  describe('buildScriptKeyGroupMetaFromState', () => {
    it('should dedupe scriptKeys and mark inactive groups when all services disabled', () => {
      const state: ExtensionServicesState = {
        services: [
          makeService({ id: '1', label: 'Prod', baseUrl: 'https://prod.com', scriptKey: 'key-a', enabled: false }),
          makeService({ id: '2', label: 'Local', baseUrl: 'https://local.com', scriptKey: 'key-a', enabled: false }),
          makeService({ id: '3', label: 'Other', baseUrl: 'https://other.com', scriptKey: 'key-b', enabled: true }),
        ],
        scriptKeyMeta: [],
      }

      const groups = buildScriptKeyGroupMetaFromState(state)
      expect(groups.map((g) => g.scriptKey)).toEqual(['key-a', 'key-b'])
      expect(groups[0]?.active).toBe(false)
      expect(groups[0]?.serviceLabels).toEqual(['Prod', 'Local'])
      expect(groups[0]?.primaryServiceLabel).toBe('Prod')
      expect(groups[1]?.editorBaseUrl).toBe('https://other.com')
    })

    it('should pick primaryServiceLabel from first enabled service in list order', () => {
      const state: ExtensionServicesState = {
        services: [
          makeService({ id: '1', label: 'Prod', baseUrl: 'https://prod.com', scriptKey: 'key-a', enabled: true }),
          makeService({ id: '2', label: 'Local', baseUrl: 'https://local.com', scriptKey: 'key-a', enabled: true }),
        ],
        scriptKeyMeta: [],
      }

      const groups = buildScriptKeyGroupMetaFromState(state)
      expect(groups[0]?.primaryServiceLabel).toBe('Prod')
      expect(groups[0]?.editorBaseUrl).toBe('https://prod.com')
    })
  })

  describe('resolveActiveServiceForUi', () => {
    it('should skip disabled active selection and use first enabled row', () => {
      const state: ExtensionServicesState = {
        services: [
          makeService({ id: 'local', label: 'Local', baseUrl: 'http://localhost:3000', scriptKey: 'key-a', enabled: false }),
          makeService({ id: 'prod', label: 'Prod', baseUrl: 'https://prod.com', scriptKey: 'key-a', enabled: true }),
        ],
        activeServiceId: 'local',
        scriptKeyMeta: [],
      }
      expect(resolveActiveServiceForUi(state)?.id).toBe('prod')
    })
  })

  describe('buildScriptKeyBootstrapEntriesFromState', () => {
    it('should use next enabled row when first same scriptKey service is disabled', () => {
      const state: ExtensionServicesState = {
        services: [
          makeService({ id: '1', label: 'Local', baseUrl: 'http://localhost:3000', scriptKey: 'key-a', enabled: false }),
          makeService({ id: '2', label: 'Prod', baseUrl: 'https://prod.com', scriptKey: 'key-a', enabled: true }),
        ],
        scriptKeyMeta: [],
      }
      const entries = buildScriptKeyBootstrapEntriesFromState(state, {
        'key-a': { files: [], enabledByFile: {} },
      })
      expect(entries[0]?.baseUrl).toBe('https://prod.com')
    })

    it('should build one bootstrap entry per enabled scriptKey using OTA representative', () => {
      const state: ExtensionServicesState = {
        services: [
          makeService({ id: '1', label: 'A', baseUrl: 'https://prod.com', scriptKey: 'key-a', enabled: true }),
          makeService({ id: '2', label: 'B', baseUrl: 'https://local.com', scriptKey: 'key-a', enabled: true }),
          makeService({ id: '3', label: 'C', baseUrl: 'https://other.com', scriptKey: 'key-b', enabled: true }),
        ],
        scriptKeyMeta: [{ scriptKey: 'key-b', gmScope: 'PkgB' }],
      }

      const entries = buildScriptKeyBootstrapEntriesFromState(state, {
        'key-a': { files: ['a.js'], enabledByFile: { 'a.js': true } },
        'key-b': { files: ['b.ts'], enabledByFile: { 'b.ts': false } },
      })

      expect(entries).toHaveLength(2)
      expect(entries[0]?.baseUrl).toBe('https://prod.com')
      expect(entries[0]?.enabledScripts).toEqual({ 'a.js': true })
      expect(entries[1]?.gmScope).toBe('PkgB')
      expect(entries[1]?.enabledScripts).toEqual({ 'b.ts': false })
    })
  })

  describe('getGmScopeForScriptKey', () => {
    it('should default gmScope from service label when meta missing', () => {
      expect(getGmScopeForScriptKey('key-a', [], 'Client A')).toBe('Client_A')
    })
  })
})
