import { rankCapabilitiesWithBm25 } from '@shared/agent/capability-bm25'
import type { CapabilityItem } from '@shared/agent/capability-retrieval-types'
import { AGENT_EXTENSION_TOOLS } from '@shared/agent/extension-tools'
import { lookupToolCatalogEntry } from '@shared/agent/tool-catalog'
import { createToolCodeStreamFilter, formatCompactToolSignature, parseToolCodeCalls } from '@shared/agent/tool-code-parser'
import type { AgentToolDefinition } from '@shared/agent/types'

describe('tool-code-parser (on-device L1 tool calling)', () => {
  it('extracts valid fenced tool_code calls and strips the block from visible text', () => {
    const raw = ['好的，这就切换。', '```tool_code', '{"name":"app_navigate","arguments":{"view":"logs"}}', '```'].join('\n')
    const allowed = new Set(['app_navigate', 'app_set_theme'])
    const parsed = parseToolCodeCalls(raw, allowed)

    expect(parsed.text).toBe('好的，这就切换。')
    expect(parsed.toolCalls).toHaveLength(1)
    expect(parsed.toolCalls[0].function.name).toBe('app_navigate')
    expect(JSON.parse(parsed.toolCalls[0].function.arguments)).toEqual({ view: 'logs' })
  })

  it('rejects hallucinated or disallowed tool names and strips raw JSON from visible text', () => {
    const raw = '```tool_code\n{"name":"invented_delete_all","arguments":{}}\n```'
    const parsed = parseToolCodeCalls(raw, new Set(['app_navigate']))

    expect(parsed.toolCalls).toEqual([])
    expect(parsed.rejectedToolNames).toEqual(['invented_delete_all'])
    expect(parsed.text).toBe('')
  })

  it('normalizes dotted and double-underscore tool names against allowedToolNames', () => {
    const dottedRaw = '```tool_code\n{"name":"vws.page.dom_find","arguments":{"selector":"button"}}\n```'
    const matchedEscaped = parseToolCodeCalls(dottedRaw, new Set(['vws__page__dom_find']))
    expect(matchedEscaped.rejectedToolNames).toEqual([])
    expect(matchedEscaped.toolCalls).toHaveLength(1)
    expect(matchedEscaped.toolCalls[0].function.name).toBe('vws__page__dom_find')

    const escapedRaw = '```tool_code\n{"name":"vws__page__dom_find","arguments":{"selector":"button"}}\n```'
    const matchedDotted = parseToolCodeCalls(escapedRaw, new Set(['vws.page.dom_find']))
    expect(matchedDotted.rejectedToolNames).toEqual([])
    expect(matchedDotted.toolCalls).toHaveLength(1)
    expect(matchedDotted.toolCalls[0].function.name).toBe('vws.page.dom_find')
  })

  it('supports JSON array of multiple tool calls and leaves malformed JSON untouched', () => {
    const multi = '```tool_code\n[{"name":"app_set_theme","arguments":{"mode":"dark"}},{"name":"app_navigate","arguments":{"view":"scripts"}}]\n```'
    const parsedMulti = parseToolCodeCalls(multi, new Set(['app_set_theme', 'app_navigate']))
    expect(parsedMulti.toolCalls.map((c) => c.function.name)).toEqual(['app_set_theme', 'app_navigate'])
    expect(parsedMulti.text).toBe('')

    const broken = '```tool_code\n{not json}\n```'
    const parsedBroken = parseToolCodeCalls(broken, new Set(['app_navigate']))
    expect(parsedBroken.toolCalls).toEqual([])
    expect(parsedBroken.text).toBe(broken)
  })

  it('formats compact tool signatures with required flags and enum choices', () => {
    const navTool = AGENT_EXTENSION_TOOLS.find((t) => t.function.name === 'app_navigate') as AgentToolDefinition
    expect(formatCompactToolSignature(navTool)).toBe(
      'app_navigate(view*: "servers"|"scripts"|"skills"|"permissions"|"rules"|"models"|"embedding"|"inpage"|"logs"|"agent_logs"|"settings")'
    )

    const listTool = AGENT_EXTENSION_TOOLS.find((t) => t.function.name === 'ext_scripts_list') as AgentToolDefinition
    expect(formatCompactToolSignature(listTool)).toBe('ext_scripts_list()')
  })

  it('strips fenced tool_code blocks across streaming chunks without hiding prose or normal code blocks', () => {
    const out: string[] = []
    const filter = createToolCodeStreamFilter((d) => out.push(d))
    const chunks = ['先切换', '。`', '``to', 'ol_code\n{"name":"app_navigate","arguments":{"view":"scripts"}}\n`', '``\n完成！```js\n1+1\n```']
    for (const c of chunks) filter.push(c)
    filter.flush()
    expect(out.join('')).toBe('先切换。完成！```js\n1+1\n```')

    const singleLineOut: string[] = []
    const singleLineFilter = createToolCodeStreamFilter((d) => singleLineOut.push(d))
    singleLineFilter.push('```tool_code {"name":"app_navigate","arguments":{"view":"logs"}}```已切换')
    singleLineFilter.flush()
    expect(singleLineOut.join('')).toBe('已切换')
  })

  it('retrieves expected L1 extension tools in BM25 top 6 for all baseline Chinese test prompts (A1-A7b)', () => {
    const items: CapabilityItem[] = AGENT_EXTENSION_TOOLS.map((t) => ({ t, cat: lookupToolCatalogEntry(t.function.name) }))
      .filter(({ cat }) => !cat || cat.tier === 'L1')
      .map(({ t, cat }) => ({
        id: `tool:${t.function.name}`,
        kind: 'tool',
        name: t.function.name,
        description: t.function.description,
        ...(cat ? { aliases: metaAliases(cat.aliases), detail: `${cat.priority} ${cat.tier}` } : {}),
      }))

    const cases: Array<[string, string]> = [
      ['切换到脚本页面', 'app_navigate'],
      ['打开日志页', 'app_navigate'],
      ['查看 Agent 日志', 'app_navigate'],
      ['去模型配置页面', 'app_navigate'],
      ['打开规则页', 'app_navigate'],
      ['打开技能列表', 'app_navigate'],
      ['切换到深色模式', 'app_set_theme'],
      ['主题改回跟随系统', 'app_set_theme'],
      ['列出当前窗口打开的标签页', 'tabs_manage'],
      ['新标签页打开 http://localhost:7272/editor', 'tabs_manage'],
      ['列出我现在的脚本', 'ext_scripts_list'],
      ['列出我现在的技能', 'ext_skills_list'],
      ['帮我新增一个服务', 'app_navigate'],
      ['帮我添加一个新的 Agent 模型渠道', 'app_navigate'],
    ]

    for (const [query, expected] of cases) {
      const ranked = rankCapabilitiesWithBm25(query, items)
      const rank = ranked.findIndex((r) => r.item.name === expected) + 1
      expect({ query, expected, inTop6: rank >= 1 && rank <= 6 && ranked[rank - 1].bm25 > 0, rank, score: ranked[rank - 1]?.bm25 ?? 0 }).toEqual(
        expect.objectContaining({ query, expected, inTop6: true })
      )
    }
  })
})

function metaAliases(aliases: string[]): string[] {
  return aliases
}
