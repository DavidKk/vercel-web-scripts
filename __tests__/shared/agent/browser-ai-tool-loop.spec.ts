import { runUnifiedAgentLoop } from '@shared/agent/agent-loop'
import { generateBrowserAiTurn } from '@shared/agent/browser-ai-client'
import { generateBrowserLocalTurn } from '@shared/agent/browser-local-client'
import { AGENT_EXTENSION_TOOLS } from '@shared/agent/extension-tools'
import type { AgentChatMessage, AgentToolDefinition } from '@shared/agent/types'

function installMockLanguageModel(replies: string[]) {
  const capturedPrompts: Array<{ systemPrompt?: string; prompt: string }> = []
  let idx = 0

  ;(globalThis as Record<string, unknown>).LanguageModel = {
    availability: async () => 'available',
    create: async (opts?: { systemPrompt?: string }) => ({
      prompt: async (promptText: string) => {
        capturedPrompts.push({ systemPrompt: opts?.systemPrompt, prompt: promptText })
        const reply = replies[idx] ?? 'Done.'
        idx += 1
        return reply
      },
      destroy: () => {},
    }),
  }

  return capturedPrompts
}

describe('End-to-end browser-ai & browser-local L1 tool loop', () => {
  afterEach(() => {
    delete (globalThis as Record<string, unknown>).LanguageModel
  })

  it.each([
    ['A1', '切换到脚本页面', 'app_navigate', { view: 'scripts' }, { ok: true, route: 'admin.html#scripts' }, '已切换到脚本页面。'],
    ['A4a', '切换到深色模式', 'app_set_theme', { mode: 'dark' }, { ok: true, mode: 'dark' }, '已切换为深色模式。'],
    ['A5a', '列出当前标签页', 'tabs_manage', { action: 'list' }, { tabs: [{ id: 1, title: 'Editor' }] }, '当前有 1 个标签页：Editor。'],
    ['A6a', '列出我现在的脚本', 'ext_scripts_list', {}, { scripts: [] }, '当前没有脚本。'],
  ])('%s: executes %s via fenced tool_code and replies with tool result', async (_id, userText, toolName, expectedArgs, mockResult, finalReply) => {
    const toolCallReply = ['```tool_code', JSON.stringify({ name: toolName, arguments: expectedArgs }), '```'].join('\n')
    const captured = installMockLanguageModel([toolCallReply, finalReply])

    const executed: Array<{ name: string; args: Record<string, unknown> }> = []
    let finalAssistant = ''
    let finishReason = ''

    const tools = AGENT_EXTENSION_TOOLS as AgentToolDefinition[]
    await runUnifiedAgentLoop({
      messages: [
        { role: 'system', content: 'Test system prompt' },
        { role: 'user', content: userText },
      ],
      tools,
      generateTurn: (input) => generateBrowserAiTurn({ messages: input.messages, tools: input.tools, onDelta: input.onDelta, signal: input.signal }),
      executeTool: async (call, args) => {
        executed.push({ name: call.function.name, args })
        return { ok: true, result: mockResult }
      },
      onEvent: (event) => {
        if (event.type === 'assistant') finalAssistant = event.text
        if (event.type === 'done') finishReason = event.finishReason
      },
    })

    expect(executed).toEqual([{ name: toolName, args: expectedArgs }])
    expect(finalAssistant).toBe(finalReply)
    expect(finishReason).toBe('stop')
    expect(captured).toHaveLength(2)
    expect(captured[1].prompt).toContain(`Tool result (${toolName}):`)
  })

  it('S5: blocks hallucinated tool names and executes real popup_dismiss', async () => {
    installMockLanguageModel(['```tool_code\n{"name":"fake_delete","arguments":{}}\n```'])
    const pageTools: AgentToolDefinition[] = [
      {
        type: 'function',
        function: {
          name: 'vws.page.popup_dismiss',
          description: 'Dismiss active popup safely.',
          parameters: { type: 'object', properties: {} },
        },
      },
    ]

    const executed: string[] = []
    await runUnifiedAgentLoop({
      messages: [{ role: 'user', content: '帮我关闭当前弹窗' }],
      tools: pageTools,
      generateTurn: (input) => generateBrowserAiTurn({ messages: input.messages, tools: input.tools, onDelta: input.onDelta }),
      executeTool: async (call) => {
        executed.push(call.function.name)
        return { ok: true, result: { dismissed: true } }
      },
      onEvent: () => {},
    })

    expect(executed).toEqual([])
  })

  it('browser-local preserves role=tool messages and parses fenced tool_code calls', async () => {
    const sentPayloads: Array<{ messages: Array<{ role: string; content: string }> }> = []

    class FakeWorker {
      private listeners: Array<(ev: MessageEvent) => void> = []

      addEventListener(_type: string, fn: (ev: MessageEvent) => void) {
        this.listeners.push(fn)
      }

      removeEventListener(_type: string, fn: (ev: MessageEvent) => void) {
        this.listeners = this.listeners.filter((l) => l !== fn)
      }

      terminate() {}

      postMessage(msg: { type: string; requestId: string; messages?: Array<{ role: string; content: string }> }) {
        if (msg.type === 'generate') {
          sentPayloads.push({ messages: msg.messages ?? [] })
          const delta = '```tool_code\n{"name":"app_set_theme","arguments":{"mode":"light"}}\n```'
          queueMicrotask(() => {
            for (const fn of this.listeners) {
              fn({ data: { type: 'delta', requestId: msg.requestId, delta } } as MessageEvent)
              fn({ data: { type: 'done', requestId: msg.requestId } } as MessageEvent)
            }
          })
        }
      }
    }

    const messages: AgentChatMessage[] = [
      { role: 'user', content: '切回浅色模式' },
      { role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'app_set_theme', arguments: '{"mode":"dark"}' } }] },
      { role: 'tool', tool_call_id: 'c1', name: 'app_set_theme', content: '{"ok":true,"mode":"dark"}' },
    ]

    const prevWorker = (globalThis as Record<string, unknown>).Worker
    const prevWindow = (globalThis as Record<string, unknown>).window
    ;(globalThis as Record<string, unknown>).window = globalThis
    ;(globalThis as Record<string, unknown>).Worker = FakeWorker

    try {
      const res = await generateBrowserLocalTurn({
        messages,
        tools: AGENT_EXTENSION_TOOLS as AgentToolDefinition[],
        createWorker: () => new FakeWorker() as unknown as Worker,
      })

      expect(res.toolCalls).toHaveLength(1)
      expect(res.toolCalls?.[0].function.name).toBe('app_set_theme')
      expect(JSON.parse(res.toolCalls?.[0].function.arguments ?? '{}')).toEqual({ mode: 'light' })
      expect(sentPayloads[0].messages.some((m) => m.role === 'user' && m.content.includes('Tool result (app_set_theme):'))).toBe(true)
    } finally {
      if (prevWorker === undefined) delete (globalThis as Record<string, unknown>).Worker
      else (globalThis as Record<string, unknown>).Worker = prevWorker
      if (prevWindow === undefined) delete (globalThis as Record<string, unknown>).window
      else (globalThis as Record<string, unknown>).window = prevWindow
    }
  })
})
