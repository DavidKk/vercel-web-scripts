/**
 * Unit tests for unified multi-turn Agent Loop core.
 */

import { runUnifiedAgentLoop, type UnifiedAgentLoopEvent } from '@/shared/agent/agent-loop'
import type { AgentChatMessage } from '@/shared/agent/types'

describe('agent-loop', () => {
  it('streams multi-turn tool calls, redacts sensitive results, and finishes with assistant reply', async () => {
    const events: UnifiedAgentLoopEvent[] = []
    let turn = 0

    await runUnifiedAgentLoop({
      messages: [{ role: 'user', content: 'Update my script' }],
      tools: [
        {
          type: 'function',
          function: {
            name: 'ext_scripts_list',
            description: 'List scripts',
            parameters: { type: 'object', properties: {} },
          },
        },
      ],
      generateTurn: async ({ onDelta }) => {
        turn += 1
        if (turn === 1) {
          return {
            text: '',
            toolCalls: [
              {
                id: 'tc_1',
                type: 'function',
                function: { name: 'ext_scripts_list', arguments: '{}' },
              },
            ],
          }
        }
        onDelta('Done! ')
        onDelta('Your script is enabled.')
        return { text: 'Done! Your script is enabled.' }
      },
      executeTool: async () => ({
        ok: true,
        result: { scripts: [{ file: 'helper.user.js', enabled: true }], apiKey: 'secret-value' },
      }),
      onEvent: (event) => events.push(event),
    })

    const toolEnd = events.find((e) => e.type === 'tool_end')
    expect(toolEnd).toBeDefined()
    if (toolEnd && toolEnd.type === 'tool_end') {
      expect(toolEnd.ok).toBe(true)
      expect(toolEnd.summary).not.toContain('secret-value')
      expect(toolEnd.summary).toContain('[REDACTED_CREDENTIAL]')
    }

    const done = events.find((e) => e.type === 'done')
    expect(done).toBeDefined()
    if (done && done.type === 'done') {
      expect(done.finishReason).toBe('stop')
      expect(done.messages.some((m: AgentChatMessage) => m.role === 'tool')).toBe(true)
      expect(done.messages[done.messages.length - 1]?.content).toBe('Done! Your script is enabled.')
    }
  })

  it('nudges for a natural language summary when model stops empty after tool execution', async () => {
    const events: UnifiedAgentLoopEvent[] = []
    let turn = 0

    await runUnifiedAgentLoop({
      messages: [{ role: 'user', content: 'Check scripts' }],
      tools: [
        {
          type: 'function',
          function: { name: 'ext_scripts_list', description: 'List', parameters: { type: 'object', properties: {} } },
        },
      ],
      generateTurn: async ({ tools }) => {
        turn += 1
        if (turn === 1) {
          return {
            text: '',
            toolCalls: [{ id: 'tc_1', type: 'function', function: { name: 'ext_scripts_list', arguments: '{}' } }],
          }
        }
        if (turn === 2) {
          return { text: '' }
        }
        // On nudge turn, tools must be omitted
        expect(tools).toBeUndefined()
        return { text: 'Found 1 script.' }
      },
      executeTool: async () => ({ ok: true, result: { count: 1 } }),
      onEvent: (event) => events.push(event),
    })

    const assistant = events.filter((e) => e.type === 'assistant')
    expect(assistant.length).toBeGreaterThan(0)
    expect(events.some((e) => e.type === 'done' && e.finishReason === 'stop')).toBe(true)
  })

  it('detects repeating tool cycles and stops safely', async () => {
    const events: UnifiedAgentLoopEvent[] = []

    await runUnifiedAgentLoop({
      messages: [{ role: 'user', content: 'Loop forever' }],
      tools: [
        {
          type: 'function',
          function: { name: 'ext_scripts_list', description: 'List', parameters: { type: 'object', properties: {} } },
        },
      ],
      generateTurn: async () => ({
        text: '',
        toolCalls: [{ id: 'tc_loop', type: 'function', function: { name: 'ext_scripts_list', arguments: '{}' } }],
      }),
      executeTool: async () => ({ ok: true, result: [] }),
      onEvent: (event) => events.push(event),
    })

    expect(events.some((e) => e.type === 'error' && e.message.includes('cycle'))).toBe(true)
    expect(events.some((e) => e.type === 'done' && e.finishReason === 'cycle')).toBe(true)
  })
})
