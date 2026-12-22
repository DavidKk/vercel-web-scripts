import { buildRuleEditorWebMcpTools, buildRulesListWebMcpTools } from '@/app/settings/rules/_webmcp/rulesWebMcpTools'
import { buildRulesMcpToolsMap } from '@/services/rules/rulesMcpTools'
import type { RuleConfig } from '@/services/tampermonkey/types'

let mockRules: RuleConfig[] = []

jest.mock('@/app/actions/tampermonkey', () => ({
  getRules: jest.fn(async () => [...mockRules]),
  updateRules: jest.fn(async (next: RuleConfig[]) => {
    mockRules = [...next]
  }),
}))

describe('URL rules HTTP MCP tools', () => {
  beforeEach(() => {
    mockRules = [{ id: 'r1', wildcard: 'https://example.com/*', script: 'demo.ts' }]
  })

  it('should list, create, update, delete, and replaceAll rules', async () => {
    const tools = buildRulesMcpToolsMap()

    const listRes = (await tools.get('rules_list')!.call({})) as { ok: boolean; total: number; rules: RuleConfig[] }
    expect(listRes).toEqual({ ok: true, total: 1, rules: mockRules })

    const createRes = (await tools.get('rules_create')!.call({ wildcard: 'https://foo.test/*', script: 'foo.ts' })) as {
      ok: boolean
      rule: RuleConfig
      total: number
    }
    expect(createRes.ok).toBe(true)
    expect(createRes.total).toBe(2)

    const updateRes = (await tools.get('rules_update')!.call({ id: createRes.rule.id, script: 'bar.ts' })) as {
      ok: boolean
      rule: RuleConfig
    }
    expect(updateRes.ok).toBe(true)
    expect(updateRes.rule.script).toBe('bar.ts')
    expect(updateRes.rule.wildcard).toBe('https://foo.test/*')

    const missingRes = (await tools.get('rules_delete')!.call({ id: 'missing-id' })) as { ok: boolean }
    expect(missingRes.ok).toBe(false)

    const deleteRes = (await tools.get('rules_delete')!.call({ id: createRes.rule.id })) as { ok: boolean; total: number }
    expect(deleteRes.ok).toBe(true)
    expect(deleteRes.total).toBe(1)

    const replaceRes = (await tools.get('rules_replace_all')!.call({
      rules: [
        { id: 'x1', wildcard: 'https://a.test/*', script: 'a.ts' },
        { id: 'x2', wildcard: 'https://b.test/*', script: 'helper.skill.md' },
      ],
    })) as { ok: boolean; total: number }
    expect(replaceRes.ok).toBe(true)
    expect(replaceRes.total).toBe(2)
    expect(mockRules).toEqual([
      { id: 'x1', wildcard: 'https://a.test/*', script: 'a.ts', targetType: 'script' },
      { id: 'x2', wildcard: 'https://b.test/*', script: 'helper.skill.md', targetType: 'skill' },
    ])
  })
})

describe('URL rules WebMCP tools', () => {
  const originalFetch = global.fetch

  afterEach(() => {
    global.fetch = originalFetch
  })

  it('should expose list, create, update, delete, navigate, and editor tools', async () => {
    let uiRules: RuleConfig[] = [{ id: 'r1', wildcard: 'https://example.com/*', script: 'demo.ts' }]
    const navigated: string[] = []
    const notices: string[] = []

    const listTools = buildRulesListWebMcpTools(() => ({
      rules: uiRules,
      setRules: (next) => {
        uiRules = next
      },
      navigate: (href) => navigated.push(href),
      notifySuccess: (msg) => notices.push(msg),
      notifyError: (msg) => notices.push(`err:${msg}`),
    }))
    const byName = new Map(listTools.map((t) => [t.name, t]))

    expect(byName.get('mm_rules_list')!.execute({})).toEqual({
      ok: true,
      total: 1,
      summary: '1 rule. Add button: "添加规则" (top-right, tool: mm_rules_open_create).',
      rules: uiRules,
    })
    expect(byName.get('mm_rules_open_create')!.execute({})).toEqual({
      ok: true,
      href: '/settings/rules/new',
      nextStep: 'Page opened; NO fields are filled yet. Call mm_rule_editor_set_fields to fill them.',
    })
    expect(byName.get('mm_rules_open_create')!.execute({ wildcard: '*://example.com/*' })).toEqual({
      ok: true,
      href: '/settings/rules/new?wildcard=*%3A%2F%2Fexample.com%2F*',
      prefilledFields: ['wildcard'],
      wildcard: '*://example.com/*',
      script: undefined,
      targetType: undefined,
    })
    expect(byName.get('mm_rules_open_edit')!.execute({ id: 'r1' })).toEqual({ ok: true, href: '/settings/rules/r1' })
    expect(navigated).toEqual(['/settings/rules/new', '/settings/rules/new?wildcard=*%3A%2F%2Fexample.com%2F*', '/settings/rules/r1'])

    global.fetch = jest.fn().mockResolvedValueOnce({
      ok: true,
      status: 201,
      json: async () => ({
        code: 0,
        data: {
          rule: { id: 'r2', wildcard: 'https://new.test/*', script: 'new.ts' },
          rules: [...uiRules, { id: 'r2', wildcard: 'https://new.test/*', script: 'new.ts' }],
        },
      }),
    }) as typeof fetch

    const createRes = await byName.get('mm_rules_create')!.execute({ wildcard: 'https://new.test/*', script: 'new.ts' })
    expect((createRes as { ok: boolean }).ok).toBe(true)
    expect(uiRules).toHaveLength(2)

    let targetType: 'script' | 'skill' = 'script'
    let wildcard = ''
    let script = 'demo.ts'
    const editorTools = buildRuleEditorWebMcpTools(() => ({
      mode: 'create',
      ruleId: null,
      targetType,
      wildcard,
      script,
      availableScripts: ['demo.ts', 'other.ts'],
      availableSkills: ['site.skill.md'],
      setTargetType: (v) => {
        targetType = v
      },
      setWildcard: (v) => {
        wildcard = v
      },
      setScript: (v) => {
        script = v
      },
      submit: async () => ({ ok: true, message: 'Created' }),
      deleteCurrent: async () => ({ ok: false, message: 'nope' }),
      navigateBack: () => navigated.push('/settings/rules'),
    }))
    const editorByName = new Map(editorTools.map((t) => [t.name, t]))

    editorByName.get('mm_rule_editor_set_fields')!.execute({ targetType: 'skill', wildcard: 'https://edit.test/*', script: 'site.skill.md' })
    expect(targetType).toBe('skill')
    expect(wildcard).toBe('https://edit.test/*')
    expect(script).toBe('site.skill.md')
    expect((await editorByName.get('mm_rule_editor_submit')!.execute({})) as { ok: boolean }).toEqual({ ok: true, message: 'Created' })
    expect((await editorByName.get('mm_rule_editor_delete')!.execute({})) as { ok: boolean }).toMatchObject({ ok: false })
    expect(notices.length).toBeGreaterThan(0)
  })
})
