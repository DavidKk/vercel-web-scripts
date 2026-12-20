import {
  clearAgentTraces,
  getAgentTraceRetention,
  getAgentTraceStats,
  matchesAgentTraceQuery,
  pruneAgentTraces,
  queryAgentTraces,
  recordAgentTrace,
  setAgentTraceRetention,
} from '@/shared/logging/agentTraceStore'
import { type AgentRunTrace, DAY_MS, DEFAULT_AGENT_TRACE_RETENTION } from '@/shared/logging/types'

describe('shared/logging/agentTraceStore', () => {
  beforeEach(async () => {
    await clearAgentTraces()
    await setAgentTraceRetention({ ...DEFAULT_AGENT_TRACE_RETENTION })
  })

  it('matches traces by domain, source, status, correlation IDs, tool name, and keyword', () => {
    const sample: AgentRunTrace = {
      id: 'tr_1',
      domain: 'service',
      source: 'service-drawer',
      status: 'success',
      timestamp: Date.now(),
      durationMs: 420,
      sessionId: 'sess_1',
      runId: 'run_1',
      traceId: 'trace_1',
      model: 'gpt-4o-mini',
      userPrompt: 'Open rules page',
      matchedSkills: ['nav-helper'],
      toolNames: ['mm_nav_goto'],
      toolExecutions: [{ name: 'mm_nav_goto', args: { path: '/settings/rules' }, ok: true, durationMs: 12 }],
      visibleContent: 'Opened rules page.',
    }

    expect(matchesAgentTraceQuery(sample, { domain: 'service', source: 'service-drawer', status: 'success', traceId: 'trace_1', query: 'mm_nav_goto' })).toBe(true)
    expect(matchesAgentTraceQuery(sample, { status: 'error' })).toBe(false)
    expect(matchesAgentTraceQuery(sample, { domain: 'extension' })).toBe(false)
    expect(matchesAgentTraceQuery(sample, { query: 'gpt-4o' })).toBe(true)
  })

  it('records, redacts sensitive values, queries, and clears traces via memory fallback', async () => {
    recordAgentTrace({
      domain: 'service',
      source: 'service-drawer',
      status: 'success',
      durationMs: 300,
      sessionId: 'sess_a',
      runId: 'run_a',
      traceId: 'trace_a',
      userPrompt: 'Use Bearer my_secret_token_value',
      matchedSkills: [],
      toolNames: ['mm_test'],
      toolExecutions: [{ name: 'mm_test', args: { apiKey: 'secret-1', path: '/ok' }, ok: true, outputPreview: 'sk-abcdefghijkl12345', durationMs: 5 }],
      visibleContent: 'Done',
    })
    await new Promise((r) => setTimeout(r, 15))

    const rows = await queryAgentTraces({ traceId: 'trace_a' })
    expect(rows).toHaveLength(1)
    expect(rows[0].userPrompt).toBe('Use Bearer [MASKED_TOKEN]')
    expect(rows[0].toolExecutions[0].args).toEqual({ apiKey: '[MASKED_CREDENTIAL]', path: '/ok' })
    expect(rows[0].toolExecutions[0].outputPreview).toBe('[MASKED_API_KEY]')

    expect((await getAgentTraceStats()).count).toBe(1)
    await clearAgentTraces()
    expect((await getAgentTraceStats()).count).toBe(0)
  })

  it('prunes expired traces by maxAgeMs and excess traces by maxEntries', async () => {
    const now = Date.now()
    recordAgentTrace({
      domain: 'service',
      source: 'service-pill',
      status: 'success',
      timestamp: now - 5 * DAY_MS,
      durationMs: 100,
      userPrompt: 'stale-run',
      matchedSkills: [],
      toolNames: [],
      toolExecutions: [],
    })
    for (let i = 0; i < 55; i++) {
      recordAgentTrace({
        domain: 'service',
        source: 'service-pill',
        status: 'success',
        timestamp: now - (100 - i) * 10,
        durationMs: 100,
        userPrompt: `run-${i}`,
        matchedSkills: [],
        toolNames: [],
        toolExecutions: [],
      })
    }
    await new Promise((r) => setTimeout(r, 20))

    const updated = await setAgentTraceRetention({ maxAgeMs: 1 * DAY_MS, maxEntries: 200 })
    expect(updated.pruneResult.deletedCount).toBe(1)
    expect(updated.pruneResult.remainingCount).toBe(55)
    expect(await getAgentTraceRetention()).toMatchObject({ maxAgeMs: 1 * DAY_MS, maxEntries: 200 })

    const pruned = await pruneAgentTraces({ maxAgeMs: 0, maxEntries: 50 })
    expect(pruned.deletedCount).toBe(5)
    expect(pruned.remainingCount).toBe(50)
    const remaining = await queryAgentTraces()
    expect(remaining[0].userPrompt).toBe('run-54')
  })
})
