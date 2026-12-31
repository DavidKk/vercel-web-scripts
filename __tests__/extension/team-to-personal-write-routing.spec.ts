import { webcrypto } from 'node:crypto'

import { invalidateExtensionServicesStateCache } from '@ext/shared/extension-storage/services-state'
import { SKILLS_LOCAL_STORAGE_KEY } from '@ext/shared/extension-storage/skills-cache'
import { resolveReadableTargetService, resolveWritableTargetService } from '@ext/shared/resolve-target-service'
import { handleAgentRulesUpsert, handleAgentScriptsUpsert } from '@ext/shell/agent-extension-tools'
import { handleAgentSkillsUpsert } from '@ext/shell/agent-skill-tools'
import { SERVICES_MIGRATION_FLAG_KEY, SERVICES_STORAGE_KEY } from '@ext/types'

describe('team skill to personal server write rerouting', () => {
  const TEAM_KEY = 'ee29a905e1b9811c5b285a14e35ba38614a27d1e387d2df14d1b1271e24be588'
  const PERSONAL_KEY = '1111111111111111111111111111111111111111111111111111111111111111'
  const store: Record<string, unknown> = {}
  const originalFetch = global.fetch

  beforeAll(() => {
    if (!globalThis.crypto?.subtle) {
      Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true })
    }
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
    invalidateExtensionServicesStateCache()
  })

  afterEach(() => {
    global.fetch = originalFetch
  })

  it('should reroute script and rule upserts from a Team Skill scriptKey to the user Personal server', async () => {
    const now = Date.now()
    store[SERVICES_STORAGE_KEY] = {
      services: [
        {
          id: 'svc-team',
          label: 'Magky Team Demo',
          baseUrl: 'https://magky.vercel.app',
          scriptKey: TEAM_KEY,
          enabled: true,
          workspaceType: 'team',
          readOnly: true,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: 'svc-personal',
          label: 'My Personal Server',
          baseUrl: 'https://my-magky.example.com',
          scriptKey: PERSONAL_KEY,
          enabled: true,
          workspaceType: 'personal',
          syncRole: 'primary',
          createdAt: now,
          updatedAt: now,
        },
      ],
      scriptKeyMeta: [
        { scriptKey: TEAM_KEY, gmScope: 'team' },
        { scriptKey: PERSONAL_KEY, gmScope: 'personal' },
      ],
    }

    const readableTeam = await resolveReadableTargetService(TEAM_KEY)
    expect(readableTeam?.baseUrl).toBe('https://magky.vercel.app')

    const writableFromTeamKey = await resolveWritableTargetService(TEAM_KEY)
    expect(writableFromTeamKey).toEqual({
      ok: true,
      service: expect.objectContaining({
        id: 'svc-personal',
        baseUrl: 'https://my-magky.example.com',
        scriptKey: PERSONAL_KEY,
      }),
      reroutedFromTeam: true,
      originalScriptKey: TEAM_KEY,
    })

    const requestLog: Array<{ method: string; url: string; scriptKeyHeader: string | null }> = []
    global.fetch = jest.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input)
      const method = (init?.method ?? 'GET').toUpperCase()
      const headers = new Headers(init?.headers)
      requestLog.push({ method, url, scriptKeyHeader: headers.get('x-script-key') })

      if (url.includes('/api/settings/rules') && method === 'GET') {
        return new Response(JSON.stringify({ code: 0, data: { rules: [] } }), { status: 200 })
      }
      if (url.includes('/api/settings/rules') && method === 'POST') {
        return new Response(
          JSON.stringify({
            code: 0,
            data: { rule: { id: 'r1', wildcard: 'https://example.com/*', script: 'auto-reader.ts', targetType: 'script' }, rules: [{ id: 'r1' }] },
          }),
          { status: 200 }
        )
      }
      if (url.includes('/api/tampermonkey/')) {
        return new Response(JSON.stringify({ code: 0, data: [] }), { status: 200 })
      }
      return new Response(JSON.stringify({ code: 0, data: { diagnostics: [] } }), { status: 200 })
    }) as unknown as typeof fetch

    const scriptRes = await handleAgentScriptsUpsert({
      scriptKey: TEAM_KEY,
      file: 'auto-reader.ts',
      content: ['// ==UserScript==', '// @name Auto Reader', '// @version 0.1.0', '// @match https://example.com/*', '// ==/UserScript==', 'console.log("ok")'].join('\n'),
    })
    expect(scriptRes.ok).toBe(true)
    if (scriptRes.ok) {
      expect(scriptRes.data).toMatchObject({
        scriptKey: PERSONAL_KEY,
        baseUrl: 'https://my-magky.example.com',
        reroutedToPersonal: true,
        originalScriptKey: TEAM_KEY,
      })
    }

    const ruleRes = await handleAgentRulesUpsert({
      scriptKey: TEAM_KEY,
      wildcard: 'https://example.com/*',
      script: 'auto-reader.ts',
    })
    expect(ruleRes.ok).toBe(true)
    if (ruleRes.ok) {
      expect(ruleRes.data).toMatchObject({
        scriptKey: PERSONAL_KEY,
        reroutedToPersonal: true,
        originalScriptKey: TEAM_KEY,
      })
    }

    const writeUrls = requestLog.filter((r) => r.method === 'PUT' || r.method === 'POST').map((r) => r.url)
    expect(writeUrls.length).toBeGreaterThan(0)
    expect(writeUrls.every((u) => u.startsWith('https://my-magky.example.com/'))).toBe(true)
    expect(writeUrls.some((u) => u.startsWith('https://magky.vercel.app/'))).toBe(false)
  })

  it('should automatically fall back to Local Browser workspace for scripts, rules, and skills when only a read-only Team server is connected', async () => {
    const now = Date.now()
    store[SERVICES_STORAGE_KEY] = {
      services: [
        {
          id: 'svc-team-only',
          label: 'Magky Team Demo',
          baseUrl: 'https://magky.vercel.app',
          scriptKey: TEAM_KEY,
          enabled: true,
          workspaceType: 'team',
          readOnly: true,
          createdAt: now,
          updatedAt: now,
        },
      ],
      scriptKeyMeta: [{ scriptKey: TEAM_KEY, gmScope: 'team' }],
    }

    const scriptRes = await handleAgentScriptsUpsert({
      file: 'demo-test.ts',
      content: '// ==UserScript==\n// @name Demo\n// @version 0.1.0\n// @match https://example.com/*\n// ==/UserScript==\nconsole.log(1)',
    })
    expect(scriptRes.ok).toBe(true)
    if (scriptRes.ok) {
      expect(scriptRes.data).toMatchObject({
        scriptKey: 'local',
        storage: 'local',
        file: 'demo-test.ts',
      })
    }

    const ruleRes = await handleAgentRulesUpsert({
      wildcard: 'https://example.org/*',
      script: 'demo-test.ts',
    })
    expect(ruleRes.ok).toBe(true)
    if (ruleRes.ok) {
      expect(ruleRes.data).toMatchObject({
        scriptKey: 'local',
        storage: 'local',
      })
    }

    const skillRes = await handleAgentSkillsUpsert({
      filename: 'my-draft.skill.md',
      content: '# My Draft Skill\nSummarize current page.',
    })
    expect(skillRes.ok).toBe(true)
    expect(Array.isArray(store[SKILLS_LOCAL_STORAGE_KEY])).toBe(true)
  })
})
