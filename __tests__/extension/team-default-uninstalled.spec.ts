import { buildPageBootstrapConfig, loadScriptInstalledMapForScriptKey, scriptKeyListCacheStorageKey, setScriptInstalled } from '@ext/shared/extension-storage'
import { invalidateExtensionServicesStateCache } from '@ext/shared/extension-storage/services-state'
import { loadCachedRemoteSkills, SKILLS_CACHE_STORAGE_PREFIX } from '@ext/shared/extension-storage/skills-cache'
import { handleAgentSkillsGet } from '@ext/shell/agent-skill-tools'
import { SERVICES_MIGRATION_FLAG_KEY, SERVICES_STORAGE_KEY } from '@ext/types'

describe('team and official demo default-uninstalled policy', () => {
  const TEAM_KEY = 'ee29a905e1b9811c5b285a14e35ba38614a27d1e387d2df14d1b1271e24be588'
  const PERSONAL_KEY = '1111111111111111111111111111111111111111111111111111111111111111'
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
    }
  })

  beforeEach(() => {
    for (const k of Object.keys(store)) {
      delete store[k]
    }
    store[SERVICES_MIGRATION_FLAG_KEY] = 1
    store[SERVICES_STORAGE_KEY] = {
      services: [
        {
          id: 'svc-team',
          label: 'Official Demo Workspace',
          baseUrl: 'https://magky.vercel.app',
          scriptKey: TEAM_KEY,
          enabled: true,
          workspaceType: 'team',
          readOnly: true,
          createdAt: 1,
          updatedAt: 1,
        },
        {
          id: 'svc-personal',
          label: 'My Personal Server',
          baseUrl: 'https://personal.example.com',
          scriptKey: PERSONAL_KEY,
          enabled: true,
          workspaceType: 'personal',
          readOnly: false,
          createdAt: 2,
          updatedAt: 2,
        },
      ],
      activeServiceId: 'svc-team',
      scriptKeyMeta: [],
    }
    store[scriptKeyListCacheStorageKey(TEAM_KEY)] = {
      scope: `https://magky.vercel.app|${TEAM_KEY}`,
      gistUpdatedAt: 100,
      scripts: [{ file: 'smart-table-toolkit.ts', name: 'Smart Table Toolkit', contentHash: 'h1' }],
    }
    store[scriptKeyListCacheStorageKey(PERSONAL_KEY)] = {
      scope: `https://personal.example.com|${PERSONAL_KEY}`,
      gistUpdatedAt: 100,
      scripts: [{ file: 'my-own-helper.ts', name: 'My Own Helper', contentHash: 'h2' }],
    }
    store[`${SKILLS_CACHE_STORAGE_PREFIX}${TEAM_KEY}`] = {
      syncedAt: 100,
      gistUpdatedAt: 100,
      skills: [
        {
          filename: 'table-data-exporter.skill.md',
          name: 'table-data-exporter',
          description: 'Export clean HTML tables',
          content: '---\nname: table-data-exporter\ndescription: Export clean HTML tables\n---\n\nExport tables cleanly.',
        },
      ],
    }
    store[`${SKILLS_CACHE_STORAGE_PREFIX}${PERSONAL_KEY}`] = {
      syncedAt: 100,
      gistUpdatedAt: 100,
      skills: [
        {
          filename: 'my-personal.skill.md',
          name: 'my-personal',
          description: 'Personal skill',
          content: '---\nname: my-personal\ndescription: Personal skill\n---\n\nPersonal body.',
        },
      ],
    }
    invalidateExtensionServicesStateCache()
  })

  it('should default team scripts to uninstalled while keeping personal scripts installed by default', async () => {
    const teamInstalled = await loadScriptInstalledMapForScriptKey(TEAM_KEY, ['smart-table-toolkit.ts'])
    const personalInstalled = await loadScriptInstalledMapForScriptKey(PERSONAL_KEY, ['my-own-helper.ts'])

    expect(teamInstalled.get('smart-table-toolkit.ts')).toBe(false)
    expect(personalInstalled.get('my-own-helper.ts')).toBe(true)

    const bootstrap = await buildPageBootstrapConfig('0.3.0')
    const teamEntry = bootstrap?.scriptKeys.find((e) => e.scriptKey === TEAM_KEY)
    const personalEntry = bootstrap?.scriptKeys.find((e) => e.scriptKey === PERSONAL_KEY)
    expect(teamEntry?.enabledScripts['smart-table-toolkit.ts']).toBe(false)
    expect(personalEntry?.enabledScripts['my-own-helper.ts']).toBe(true)
  })

  it('should activate team scripts and skills only after explicit install and allow read-only source preview before install', async () => {
    // Before install: team skill is excluded from active runtime skills, but visible to Capabilities list and Source Viewer
    const activeSkillsBefore = await loadCachedRemoteSkills()
    expect(activeSkillsBefore.map((s) => s.source.filename)).toEqual(['my-personal.skill.md'])

    const uiListedSkillsBefore = await loadCachedRemoteSkills({ includeUninstalled: true })
    expect(uiListedSkillsBefore.map((s) => s.source.filename).sort()).toEqual(['my-personal.skill.md', 'table-data-exporter.skill.md'])

    const previewRes = await handleAgentSkillsGet({ filename: 'table-data-exporter.skill.md' })
    expect(previewRes.ok).toBe(true)
    if (previewRes.ok) {
      expect((previewRes.data as { content?: string })?.content).toContain('Export tables cleanly.')
    }

    // Explicit opt-in install on Team script + Team skill
    await setScriptInstalled(TEAM_KEY, 'smart-table-toolkit.ts', true)
    await setScriptInstalled(TEAM_KEY, 'table-data-exporter.skill.md', true)

    const bootstrapAfterInstall = await buildPageBootstrapConfig('0.3.0')
    const teamEntryAfterInstall = bootstrapAfterInstall?.scriptKeys.find((e) => e.scriptKey === TEAM_KEY)
    expect(teamEntryAfterInstall?.enabledScripts['smart-table-toolkit.ts']).toBe(true)

    const activeSkillsAfterInstall = await loadCachedRemoteSkills()
    expect(activeSkillsAfterInstall.map((s) => s.source.filename).sort()).toEqual(['my-personal.skill.md', 'table-data-exporter.skill.md'])

    // Explicit uninstall returns both back to inactive
    await setScriptInstalled(TEAM_KEY, 'smart-table-toolkit.ts', false, 'h1')
    await setScriptInstalled(TEAM_KEY, 'table-data-exporter.skill.md', false)

    const bootstrapAfterUninstall = await buildPageBootstrapConfig('0.3.0')
    const teamEntryAfterUninstall = bootstrapAfterUninstall?.scriptKeys.find((e) => e.scriptKey === TEAM_KEY)
    expect(teamEntryAfterUninstall?.enabledScripts['smart-table-toolkit.ts']).toBe(false)
    expect((await loadCachedRemoteSkills()).map((s) => s.source.filename)).toEqual(['my-personal.skill.md'])
  })
})
