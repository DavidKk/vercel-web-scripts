import { buildAdminHash, buildAdminPageUrl, parseAdminHash } from '@ext/ui/admin/mm-admin-hash'
import { buildRulesHash, buildRulesPageScriptUrl, parseRulesHash } from '@ext/ui/rules/mm-rules-hash'
import { buildScriptsHash, buildScriptsPageScriptUrl, parseScriptsHashSegment } from '@ext/ui/scripts/mm-scripts-hash'

const EMPTY_SCRIPTS = { kind: 'empty' as const }
const EMPTY_RULES = { kind: 'empty' as const }

describe('admin-hash', () => {
  describe('parseAdminHash', () => {
    it('should default empty hash to servers tab', () => {
      expect(parseAdminHash('')).toEqual({ tab: 'servers', rules: EMPTY_RULES, scripts: EMPTY_SCRIPTS })
      expect(parseAdminHash('#servers')).toEqual({ tab: 'servers', rules: EMPTY_RULES, scripts: EMPTY_SCRIPTS })
      expect(parseAdminHash('#servers/')).toEqual({ tab: 'servers', rules: EMPTY_RULES, scripts: EMPTY_SCRIPTS })
      expect(parseAdminHash('#servers/svc-a')).toEqual({ tab: 'servers', serviceId: 'svc-a', rules: EMPTY_RULES, scripts: EMPTY_SCRIPTS })
      expect(parseAdminHash('#servers/my%20server')).toEqual({
        tab: 'servers',
        serviceId: 'my server',
        rules: EMPTY_RULES,
        scripts: EMPTY_SCRIPTS,
      })
    })

    it('should parse top-level admin tabs and legacy aliases', () => {
      expect(parseAdminHash('#servers')).toEqual({ tab: 'servers', rules: EMPTY_RULES, scripts: EMPTY_SCRIPTS })
      expect(parseAdminHash('#scripts')).toEqual({ tab: 'scripts', subview: 'scripts', rules: EMPTY_RULES, scripts: EMPTY_SCRIPTS })
      expect(parseAdminHash('#vault')).toEqual({ tab: 'vault', subview: 'vault', rules: EMPTY_RULES, scripts: EMPTY_SCRIPTS })
      expect(parseAdminHash('#vault/settings')).toEqual({ tab: 'vault', subview: 'settings', rules: EMPTY_RULES, scripts: EMPTY_SCRIPTS })
      expect(parseAdminHash('#vault/settings/passphrase')).toEqual({
        tab: 'vault',
        subview: 'settings',
        vaultSettingsPage: 'passphrase',
        rules: EMPTY_RULES,
        scripts: EMPTY_SCRIPTS,
      })
      expect(parseAdminHash('#vault/settings/totp')).toEqual({
        tab: 'vault',
        subview: 'settings',
        vaultSettingsPage: 'totp',
        rules: EMPTY_RULES,
        scripts: EMPTY_SCRIPTS,
      })
      expect(parseAdminHash('#vault/items')).toEqual({ tab: 'vault', subview: 'vault', rules: EMPTY_RULES, scripts: EMPTY_SCRIPTS })
      expect(buildAdminHash({ tab: 'vault', subview: 'settings' })).toBe('#vault/settings')
      expect(buildAdminHash({ tab: 'vault', subview: 'settings', vaultSettingsPage: 'passphrase' })).toBe('#vault/settings/passphrase')
      expect(parseAdminHash('#permissions')).toEqual({ tab: 'scripts', subview: 'permissions', rules: EMPTY_RULES, scripts: EMPTY_SCRIPTS })
      expect(parseAdminHash('#rules')).toEqual({ tab: 'scripts', subview: 'rules', rules: EMPTY_RULES, scripts: EMPTY_SCRIPTS })
      expect(parseAdminHash('#logs')).toEqual({ tab: 'logs', subview: 'logs', rules: EMPTY_RULES, scripts: EMPTY_SCRIPTS })
      expect(parseAdminHash('#settings')).toEqual({ tab: 'settings', subview: 'general', rules: EMPTY_RULES, scripts: EMPTY_SCRIPTS })
      expect(parseAdminHash('#settings/general')).toEqual({ tab: 'settings', subview: 'general', rules: EMPTY_RULES, scripts: EMPTY_SCRIPTS })
      expect(parseAdminHash('#general')).toEqual({ tab: 'settings', subview: 'general', rules: EMPTY_RULES, scripts: EMPTY_SCRIPTS })
      expect(parseAdminHash('#settings/logs')).toEqual({ tab: 'settings', subview: 'logs', rules: EMPTY_RULES, scripts: EMPTY_SCRIPTS })
      expect(parseAdminHash('#logs/settings')).toEqual({ tab: 'settings', subview: 'logs', rules: EMPTY_RULES, scripts: EMPTY_SCRIPTS })
      expect(buildAdminHash({ tab: 'settings', subview: 'logs' })).toBe('#settings/logs')
      expect(parseAdminHash('#agents')).toEqual({ tab: 'agents', subview: 'models', rules: EMPTY_RULES, scripts: EMPTY_SCRIPTS })
      expect(parseAdminHash('#models')).toEqual({ tab: 'agents', subview: 'models', rules: EMPTY_RULES, scripts: EMPTY_SCRIPTS })
      expect(parseAdminHash('#agents/local')).toEqual({ tab: 'agents', subview: 'models', rules: EMPTY_RULES, scripts: EMPTY_SCRIPTS })
      expect(parseAdminHash('#agents/embedding')).toEqual({ tab: 'agents', subview: 'embedding', rules: EMPTY_RULES, scripts: EMPTY_SCRIPTS })
      expect(parseAdminHash('#agents/inpage')).toEqual({ tab: 'agents', subview: 'inpage', rules: EMPTY_RULES, scripts: EMPTY_SCRIPTS })
      expect(parseAdminHash('#scripts/skills')).toEqual({ tab: 'scripts', subview: 'scripts', rules: EMPTY_RULES, scripts: EMPTY_SCRIPTS })
      expect(parseAdminHash('#skills')).toEqual({ tab: 'scripts', subview: 'scripts', rules: EMPTY_RULES, scripts: EMPTY_SCRIPTS })
      expect(parseAdminHash('#agents/skills')).toEqual({ tab: 'scripts', subview: 'scripts', rules: EMPTY_RULES, scripts: EMPTY_SCRIPTS })
      expect(buildAdminHash({ tab: 'scripts', subview: 'skills' })).toBe('#scripts')
    })

    it('should map legacy scripts/logs hash to logs tab', () => {
      expect(parseAdminHash('#scripts/logs')).toEqual({ tab: 'logs', subview: 'logs', rules: EMPTY_RULES, scripts: EMPTY_SCRIPTS })
    })

    it('should parse scripts sub-routes under scripts/ prefix', () => {
      expect(parseAdminHash('#scripts/script/key|file.ts')).toEqual({
        tab: 'scripts',
        subview: 'scripts',
        rules: EMPTY_RULES,
        scripts: { kind: 'script', scriptKey: 'key', file: 'file.ts' },
      })
    })

    it('should parse rules sub-routes under rules/ prefix', () => {
      expect(parseAdminHash('#rules/new')).toEqual({ tab: 'scripts', subview: 'rules', rules: { kind: 'new' }, scripts: EMPTY_SCRIPTS })
      expect(parseAdminHash('#rules/rule/id-1')).toEqual({ tab: 'scripts', subview: 'rules', rules: { kind: 'rule', ruleId: 'id-1' }, scripts: EMPTY_SCRIPTS })
      expect(parseAdminHash('#rules/script/key|file.ts')).toEqual({
        tab: 'scripts',
        subview: 'rules',
        rules: { kind: 'script', scriptValue: 'key|file.ts' },
        scripts: EMPTY_SCRIPTS,
      })
    })

    it('should accept legacy bare rules hashes on admin.html', () => {
      expect(parseAdminHash('#script/key|file.ts')).toEqual({
        tab: 'scripts',
        subview: 'rules',
        rules: { kind: 'script', scriptValue: 'key|file.ts' },
        scripts: EMPTY_SCRIPTS,
      })
      expect(parseAdminHash('#new')).toEqual({ tab: 'scripts', subview: 'rules', rules: { kind: 'new' }, scripts: EMPTY_SCRIPTS })
    })

    it('should fall back to servers for unknown hashes', () => {
      expect(parseAdminHash('#not-a-tab')).toEqual({ tab: 'servers', rules: EMPTY_RULES, scripts: EMPTY_SCRIPTS })
    })
  })

  describe('buildAdminHash', () => {
    it('should round-trip top-level tabs', () => {
      for (const tab of ['servers', 'scripts', 'vault', 'agents', 'logs', 'settings'] as const) {
        const hash = buildAdminHash({ tab, rules: EMPTY_RULES, scripts: EMPTY_SCRIPTS })
        expect(parseAdminHash(hash).tab).toBe(tab)
      }
    })

    it('should build logs tab hash', () => {
      expect(buildAdminHash({ tab: 'logs' })).toBe('#logs')
    })

    it('should round-trip servers sub-routes', () => {
      const hash = buildAdminHash({ tab: 'servers', serviceId: 'svc-axxx' })
      expect(hash).toBe('#servers/svc-axxx')
      expect(parseAdminHash(hash)).toEqual({ tab: 'servers', serviceId: 'svc-axxx', rules: EMPTY_RULES, scripts: EMPTY_SCRIPTS })
    })

    it('should round-trip rules sub-routes', () => {
      const routes = [{ kind: 'new' as const }, { kind: 'rule' as const, ruleId: 'rule-42' }, { kind: 'script' as const, scriptValue: 'abc|develop.ts' }]
      for (const rules of routes) {
        const hash = buildAdminHash({ tab: 'rules', rules })
        expect(parseAdminHash(hash)).toEqual({ tab: 'scripts', subview: 'rules', rules, scripts: EMPTY_SCRIPTS })
      }
    })

    it('should round-trip scripts sub-routes', () => {
      const scripts = { kind: 'script' as const, scriptKey: 'abc', file: 'develop.ts' }
      const hash = buildAdminHash({ tab: 'scripts', scripts })
      expect(parseAdminHash(hash)).toEqual({ tab: 'scripts', subview: 'scripts', rules: EMPTY_RULES, scripts })
    })
  })

  describe('buildAdminPageUrl', () => {
    it('should build extension-relative admin urls', () => {
      expect(buildAdminPageUrl({ tab: 'scripts' })).toBe('admin.html#scripts')
      expect(buildAdminPageUrl({ tab: 'vault' })).toBe('admin.html#vault')
      expect(buildAdminPageUrl({ tab: 'logs' })).toBe('admin.html#logs')
      expect(buildAdminPageUrl({ tab: 'rules', rules: { kind: 'script', scriptValue: 'k|f.ts' } })).toBe('admin.html#rules/script/k%7Cf.ts')
      expect(buildAdminPageUrl({ tab: 'scripts', scripts: { kind: 'script', scriptKey: 'k', file: 'f.ts' } })).toBe('admin.html#scripts/script/k%7Cf.ts')
    })
  })

  describe('rules hash helpers', () => {
    it('should encode script values in buildRulesPageScriptUrl', () => {
      const url = buildRulesPageScriptUrl('abc123', 'path/file.ts')
      expect(url).toBe('admin.html#rules/script/abc123%7Cpath%2Ffile.ts')
      expect(parseAdminHash(`#${url.split('#')[1]}`)).toEqual({
        tab: 'scripts',
        subview: 'rules',
        rules: { kind: 'script', scriptValue: 'abc123|path/file.ts' },
        scripts: EMPTY_SCRIPTS,
      })
    })

    it('should round-trip parseRulesHash and buildRulesHash', () => {
      const samples = [
        { input: 'new', route: { kind: 'new' as const } },
        { input: 'rule/id', route: { kind: 'rule' as const, ruleId: 'id' } },
        { input: 'script/a|b.ts', route: { kind: 'script' as const, scriptValue: 'a|b.ts' } },
      ]
      for (const sample of samples) {
        expect(parseRulesHash(`#${sample.input}`)).toEqual(sample.route)
        expect(buildRulesHash(sample.route)).toBe(sample.input === 'script/a|b.ts' ? 'script/a%7Cb.ts' : sample.input)
        expect(parseRulesHash(`#${buildRulesHash(sample.route)}`)).toEqual(sample.route)
      }
    })
  })

  describe('scripts hash helpers', () => {
    it('should encode script values in buildScriptsPageScriptUrl', () => {
      const url = buildScriptsPageScriptUrl('abc123', 'shopline-debug.ts')
      expect(url).toBe('admin.html#scripts/script/abc123%7Cshopline-debug.ts')
      expect(parseAdminHash(`#${url.split('#')[1]}`)).toEqual({
        tab: 'scripts',
        subview: 'scripts',
        rules: EMPTY_RULES,
        scripts: { kind: 'script', scriptKey: 'abc123', file: 'shopline-debug.ts' },
      })
    })

    it('should round-trip parseScriptsHashSegment and buildScriptsHash', () => {
      const route = { kind: 'script' as const, scriptKey: 'k', file: 'demo.ts' }
      expect(parseScriptsHashSegment(buildScriptsHash(route))).toEqual(route)
    })
  })
})
