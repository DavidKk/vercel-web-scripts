import vm from 'node:vm'

import { GM_STORAGE_PREFIX } from '@ext/bridge/constants'
import { buildPageBootstrapConfig, loadLocalRulesForEnabledScriptKeys, loadScriptKeyScriptsGroupsFromCache } from '@ext/shared/extension-storage'
import { invalidateExtensionServicesStateCache } from '@ext/shared/extension-storage/services-state'
import { LOCAL_WORKSPACE_BASE_URL, LOCAL_WORKSPACE_GM_SCOPE, LOCAL_WORKSPACE_SCRIPT_KEY } from '@ext/shared/local-workspace'
import { handleAgentRulesDelete, handleAgentRulesUpsert, handleAgentScriptsDelete, handleAgentScriptsGet, handleAgentScriptsUpsert } from '@ext/shell/agent-extension-tools'
import { SERVICES_MIGRATION_FLAG_KEY, SERVICES_STORAGE_KEY } from '@ext/types'
import { REMOTE_SCRIPT_CACHE_KEY } from '@shared/launcher-constants'
import { compileLocalUserscriptsBundle, stripTypeScriptTypes } from '@shared/scripts/local-userscript-compiler'

describe('local browser workspace and TypeScript userscript compiler', () => {
  const store: Record<string, unknown> = {}

  beforeAll(() => {
    ;(globalThis as unknown as { chrome: unknown }).chrome = {
      storage: {
        local: {
          get: jest.fn(async (keys?: string | string[] | null) => {
            if (keys == null) return { ...store }
            if (typeof keys === 'string') return { [keys]: store[keys] }
            const out: Record<string, unknown> = {}
            for (const k of keys) out[k] = store[k]
            return out
          }),
          set: jest.fn(async (patch: Record<string, unknown>) => {
            Object.assign(store, patch)
          }),
          remove: jest.fn(async (keys: string | string[]) => {
            const list = Array.isArray(keys) ? keys : [keys]
            for (const k of list) delete store[k]
          }),
        },
        onChanged: {
          addListener: jest.fn(),
        },
      },
      tabs: {
        query: jest.fn(async () => []),
      },
      action: {
        setBadgeText: jest.fn(async () => undefined),
        setBadgeBackgroundColor: jest.fn(async () => undefined),
      },
    }
  })

  beforeEach(() => {
    for (const k of Object.keys(store)) {
      delete store[k]
    }
    store[SERVICES_MIGRATION_FLAG_KEY] = 1
    store[SERVICES_STORAGE_KEY] = {
      services: [],
      scriptKeyMeta: [],
    }
    invalidateExtensionServicesStateCache()
  })

  it('should strip TypeScript annotations, interfaces, generics, and assertions into valid JavaScript', () => {
    const tsSource = [
      'import type { SomeType } from "./unused";',
      'export interface TableStats {',
      '  rows: number;',
      '  label?: string;',
      '}',
      'type SortDir = "asc" | "desc";',
      '',
      'export function inspectTables<T extends HTMLElement>(selector: string, limit?: number): TableStats[] {',
      '  const nodes = Array.from(document.querySelectorAll<T>(selector));',
      '  const dir: SortDir = limit && limit > 0 ? "asc" : "desc";',
      '  const cache = new Map<string, TableStats>();',
      '  return nodes.slice(0, limit ?? 5).map((el: T, idx: number): TableStats => {',
      '    const title = `${(el as HTMLElement).tagName.toLowerCase()}-${dir}-${idx}`;',
      '    const stat: TableStats = { rows: el!.children.length, label: title };',
      '    cache.set(title, stat);',
      '    return cache.get(title)! as unknown as TableStats;',
      '  });',
      '}',
      'export {};',
    ].join('\n')

    const stripped = stripTypeScriptTypes(tsSource)
    expect(() => new vm.Script(stripped)).not.toThrow()
    expect(stripped).not.toContain('interface TableStats')
    expect(stripped).not.toContain('type SortDir')
    expect(stripped).not.toContain('export ')

    const { bundleCode, bundleHash } = compileLocalUserscriptsBundle({
      'table-helper.ts': {
        content: `// ==UserScript==\n// @name Table Helper\n// @match *://*.example.com/*\n// ==/UserScript==\n${tsSource}`,
        updatedAt: 1700000000000,
      },
    })
    expect(bundleHash).toHaveLength(16)
    expect(bundleCode).toContain('// table-helper.ts')
    expect(() => new vm.Script(bundleCode)).not.toThrow()
  })

  it('should persist, read, bootstrap, and delete local scripts and URL rules with zero remote servers configured', async () => {
    const saveRes = await handleAgentScriptsUpsert({
      file: 'clean-reader.ts',
      content: [
        '// ==UserScript==',
        '// @name         Clean Reader Local',
        '// @version      0.2.0',
        '// @description  Local reading helper',
        '// @match        *://*.developer.mozilla.org/*',
        '// ==/UserScript==',
        'const root: HTMLElement | null = document.querySelector<HTMLElement>("main");',
        'if (root) root.dataset.mmClean = "1";',
      ].join('\n'),
    })

    expect(saveRes.ok).toBe(true)
    if (saveRes.ok) {
      expect(saveRes.data).toMatchObject({
        scriptKey: LOCAL_WORKSPACE_SCRIPT_KEY,
        storage: 'local',
        file: 'clean-reader.ts',
        version: '0.2.0',
      })
    }

    const getRes = await handleAgentScriptsGet({ file: 'clean-reader.ts' })
    expect(getRes.ok).toBe(true)
    if (getRes.ok) {
      expect((getRes.data as { content?: string })?.content).toContain('Clean Reader Local')
    }

    // Bootstrap works even with 0 remote servers configured
    const bootstrap = await buildPageBootstrapConfig('0.3.0')
    expect(bootstrap).not.toBeNull()
    const localEntry = bootstrap?.scriptKeys.find((e) => e.scriptKey === LOCAL_WORKSPACE_SCRIPT_KEY)
    expect(localEntry).toMatchObject({
      scriptKey: LOCAL_WORKSPACE_SCRIPT_KEY,
      baseUrl: LOCAL_WORKSPACE_BASE_URL,
      gmScope: LOCAL_WORKSPACE_GM_SCOPE,
      enabledScripts: { 'clean-reader.ts': true },
    })

    // Compiled bundle is written to `vws_gm_Local_vws_remote_script_cache` and parses cleanly as JS
    const compiledInGm = store[`${GM_STORAGE_PREFIX}${LOCAL_WORKSPACE_GM_SCOPE}_${REMOTE_SCRIPT_CACHE_KEY}`] as string
    expect(typeof compiledInGm).toBe('string')
    expect(compiledInGm).toContain('// clean-reader.ts')
    expect(() => new vm.Script(compiledInGm)).not.toThrow()

    // `@match` rule was auto-seeded into local rules and can be augmented/deleted
    const addRuleRes = await handleAgentRulesUpsert({
      wildcard: 'https://example.com/*',
      script: 'clean-reader.ts',
    })
    expect(addRuleRes.ok).toBe(true)
    const allLocalRules = await loadLocalRulesForEnabledScriptKeys()
    expect(allLocalRules.map((r) => r.wildcard).sort()).toEqual(['*://*.developer.mozilla.org/*', 'https://example.com/*'])

    const delRuleRes = await handleAgentRulesDelete({
      wildcard: 'https://example.com/*',
      script: 'clean-reader.ts',
    })
    expect(delRuleRes.ok).toBe(true)

    const groups = await loadScriptKeyScriptsGroupsFromCache()
    expect(groups[0]?.scriptKey).toBe(LOCAL_WORKSPACE_SCRIPT_KEY)
    expect(groups[0]?.scripts.map((s) => s.file)).toEqual(['clean-reader.ts'])

    const delScriptRes = await handleAgentScriptsDelete({ file: 'clean-reader.ts' })
    expect(delScriptRes.ok).toBe(true)
    expect(await buildPageBootstrapConfig('0.3.0')).toBeNull()
  })
})
