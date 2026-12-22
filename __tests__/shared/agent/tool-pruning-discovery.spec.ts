import { buildCapabilityRetrievalText } from '@shared/agent/capability-bm25'
import { executeMagkyDiscoverTools, MAGKY_DISCOVER_TOOL_DEFINITION, MAGKY_DISCOVER_TOOL_NAME } from '@shared/agent/tool-discovery'
import { buildRecentUserContextText, compactToolDefinition, selectActiveToolsAsync } from '@shared/agent/tool-pruning'
import type { AgentChatMessage, AgentToolDefinition } from '@shared/agent/types'

function makeDummyTool(name: string, description: string): AgentToolDefinition {
  return {
    type: 'function',
    function: {
      name,
      description,
      parameters: {
        type: 'object',
        properties: {
          value: { type: 'string', description: 'A'.repeat(200) },
        },
      },
    },
  }
}

describe('YGGIT-aligned tool pruning & discovery (100+ tools / oversized descriptions)', () => {
  it('caps oversized tool descriptions during retrieval text building and tool compaction', () => {
    const hugeDesc = 'X'.repeat(1_500)
    const retrievalText = buildCapabilityRetrievalText({ id: 't1', kind: 'tool', name: 'mcp_huge', description: hugeDesc })
    expect(retrievalText.length).toBeLessThan(400)

    const compacted = compactToolDefinition(makeDummyTool('mcp_huge', hugeDesc))
    expect(compacted.function.description?.length).toBeLessThanOrEqual(220)
    const paramDesc = (compacted.function.parameters as { properties: { value: { description: string } } }).properties.value.description || ''
    expect(paramDesc.length).toBeLessThanOrEqual(80)
  })

  it('passes through small catalogs (<=24 tools) for L2 models without pruning', async () => {
    const pool = [MAGKY_DISCOVER_TOOL_DEFINITION, makeDummyTool('alpha', 'Alpha action'), makeDummyTool('beta', 'Beta action')]
    const res = await selectActiveToolsAsync({ query: 'alpha', availableTools: pool, isCompactModel: false })
    expect(res.pruned).toBe(false)
    expect(res.tools).toHaveLength(3)
  })

  it('prunes 100-tool MCP catalogs down to budget while keeping anchors, pinned, discovered, and matched tools', async () => {
    const pool: AgentToolDefinition[] = [
      MAGKY_DISCOVER_TOOL_DEFINITION,
      makeDummyTool('mm_nav_goto', 'Navigate pages'),
      makeDummyTool('pinned_skill_tool', 'Linked by matched skill'),
      makeDummyTool('discovered_hidden_tool', 'Previously discovered tool'),
      makeDummyTool('invoice_pdf_exporter', 'Export monthly billing invoice PDF report'),
    ]
    for (let i = 0; i < 95; i += 1) {
      pool.push(makeDummyTool(`mcp_noise_tool_${i}`, `Generic unrelated filler operation number ${i}`))
    }

    const res = await selectActiveToolsAsync({
      query: 'export billing invoice pdf',
      availableTools: pool,
      isCompactModel: false,
      pinnedToolNames: new Set(['pinned_skill_tool']),
      discoveredToolNames: new Set(['discovered_hidden_tool']),
    })

    expect(res.pruned).toBe(true)
    expect(res.tools.length).toBeLessThanOrEqual(24)
    const names = new Set(res.tools.map((t) => t.function.name))
    expect(names.has(MAGKY_DISCOVER_TOOL_NAME)).toBe(true)
    expect(names.has('mm_nav_goto')).toBe(true)
    expect(names.has('pinned_skill_tool')).toBe(true)
    expect(names.has('discovered_hidden_tool')).toBe(true)
    expect(names.has('invoice_pdf_exporter')).toBe(true)
  })

  it('discovers buried tools out of 100 via executeMagkyDiscoverTools', () => {
    const pool: AgentToolDefinition[] = [
      MAGKY_DISCOVER_TOOL_DEFINITION,
      makeDummyTool('jira_create_sprint_ticket', 'Create a sprint ticket in Jira'),
      ...Array.from({ length: 99 }, (_, i) => makeDummyTool(`other_tool_${i}`, `Unrelated helper ${i}`)),
    ]

    const discovered = executeMagkyDiscoverTools({ query: 'jira sprint ticket', limit: 5 }, pool)
    expect(discovered.ok).toBe(true)
    if (discovered.ok) {
      expect(discovered.discoveredToolNames).toContain('jira_create_sprint_ticket')
      expect(discovered.tools[0].signature).toContain('jira_create_sprint_ticket(')
    }
  })

  it('inherits recent user messages while ignoring bloated tool JSON outputs', () => {
    const history: AgentChatMessage[] = [
      { role: 'user', content: '查一下昨天的报错日志' },
      { role: 'tool', tool_call_id: 'c1', name: 'mm_logs_query', content: '{"noise":"branch stash invoice"}' },
    ]
    const ctx = buildRecentUserContextText(history)
    expect(ctx).toContain('查一下昨天的报错日志')
    expect(ctx).not.toContain('invoice')
  })
})
