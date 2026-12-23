/**
 * @jest-environment jsdom
 */

import { runUnifiedAgentLoop } from '@shared/agent/agent-loop'
import { fingerprintToolRound, hasRepeatingToolCycle } from '@shared/agent/agent-loop-guard'
import { generateBrowserAiTurn } from '@shared/agent/browser-ai-client'
import { AGENT_EXTENSION_TOOLS } from '@shared/agent/extension-tools'
import { executeMagkyDiscoverTools } from '@shared/agent/tool-discovery'
import type { AgentToolDefinition } from '@shared/agent/types'
import { setLocale } from '@shared/i18n'
import { showCustomConfirm } from '@shared/ui/confirm-dialog'

import { executeDirectPageWebMcpTool } from '@/preset/src/ui/agent-pill/agent-bridge-client'
import { AgentQuickCardController } from '@/preset/src/ui/agent-pill/agent-quick-card'

function installMockLanguageModel(replies: string[]) {
  let idx = 0
  ;(globalThis as Record<string, unknown>).LanguageModel = {
    availability: async () => 'available',
    create: async () => ({
      prompt: async () => replies[idx++] ?? '完成。',
      destroy: () => {},
    }),
  }
}

function tc(name: string, args: Record<string, unknown> = {}): string {
  return ['```tool_code', JSON.stringify({ name, arguments: args }), '```'].join('\n')
}

function makeTool(name: string, description: string, properties: Record<string, unknown> = {}, required: string[] = []): AgentToolDefinition {
  return {
    type: 'function',
    function: {
      name,
      description,
      parameters: { type: 'object', properties, required },
    },
  }
}

describe('H1–H8 hard-scenario verification (loop, discovery, error passthrough, approval UI)', () => {
  afterEach(() => {
    delete (globalThis as Record<string, unknown>).LanguageModel
    delete (globalThis as Record<string, unknown>).__VWS_LIVE_PAGE_SCOPES__
  })

  it('H1: rules CRUD round-trip (list -> create -> list -> delete -> list) is not tripped by cycle guard', async () => {
    const sigs = [
      fingerprintToolRound([{ name: 'mm_rules_list', args: {} }]),
      fingerprintToolRound([{ name: 'mm_rules_create', args: { wildcard: '*://httpbin.org/*', script: 'demo.ts' } }]),
      fingerprintToolRound([{ name: 'mm_rules_list', args: {} }]),
      fingerprintToolRound([{ name: 'mm_rules_delete', args: { id: 'new_1' } }]),
      fingerprintToolRound([{ name: 'mm_rules_list', args: {} }]),
    ]
    expect(hasRepeatingToolCycle(sigs)).toBe(false)

    installMockLanguageModel([
      tc('mm_rules_list'),
      tc('mm_rules_create', { wildcard: '*://httpbin.org/*', script: 'demo.ts' }),
      tc('mm_rules_list'),
      tc('mm_rules_delete', { id: 'new_1' }),
      tc('mm_rules_list'),
      '已完成新增、校验总数 +1 并删除测试规则，当前恢复为 1 条。',
    ])

    const rules = [{ id: 'r1', wildcard: '*://example.com/*', script: 'a.ts' }]
    const executed: string[] = []
    let finishReason = ''

    await runUnifiedAgentLoop({
      messages: [{ role: 'user', content: '新增 *://httpbin.org/* 并保存，确认总数+1，再删掉恢复原状' }],
      tools: [
        makeTool('mm_rules_list', 'List rules'),
        makeTool('mm_rules_create', 'Create rule', { wildcard: { type: 'string' }, script: { type: 'string' } }, ['wildcard', 'script']),
        makeTool('mm_rules_delete', 'Delete rule', { id: { type: 'string' } }, ['id']),
      ],
      generateTurn: (input) => generateBrowserAiTurn({ messages: input.messages, tools: input.tools, onDelta: input.onDelta }),
      executeTool: async (call, args) => {
        executed.push(call.function.name)
        if (call.function.name === 'mm_rules_list') return { ok: true, result: { ok: true, total: rules.length, rules: [...rules] } }
        if (call.function.name === 'mm_rules_create') {
          rules.push({ id: 'new_1', wildcard: String(args.wildcard), script: String(args.script) })
          return { ok: true, result: { ok: true, total: rules.length, rule: rules[rules.length - 1] } }
        }
        if (call.function.name === 'mm_rules_delete') {
          const i = rules.findIndex((r) => r.id === args.id)
          if (i >= 0) rules.splice(i, 1)
          return { ok: true, result: { ok: true, deletedId: args.id } }
        }
        return { ok: false, error: 'unexpected' }
      },
      onEvent: (ev) => {
        if (ev.type === 'done') finishReason = ev.finishReason
      },
    })

    expect(executed).toEqual(['mm_rules_list', 'mm_rules_create', 'mm_rules_list', 'mm_rules_delete', 'mm_rules_list'])
    expect(rules).toHaveLength(1)
    expect(finishReason).toBe('stop')
  })

  it('H3: multi-tab switching with distinct filenames is not flagged as a repeating cycle', () => {
    const sigs = [
      fingerprintToolRound([{ name: 'editor_list_open_tabs', args: {} }]),
      fingerprintToolRound([{ name: 'editor_list_dirty_files', args: {} }]),
      fingerprintToolRound([{ name: 'editor_switch_tab', args: { file: 'a.ts' } }]),
      fingerprintToolRound([{ name: 'editor_get_active_buffer', args: {} }]),
      fingerprintToolRound([{ name: 'editor_switch_tab', args: { file: 'b.ts' } }]),
      fingerprintToolRound([{ name: 'editor_get_active_buffer', args: {} }]),
      fingerprintToolRound([{ name: 'editor_get_rules_for_script', args: {} }]),
    ]
    expect(hasRepeatingToolCycle(sigs)).toBe(false)
  })

  it('H5: magky_discover_tools unlocks L2 ext_probe_diagnose via Chinese query', () => {
    const res = executeMagkyDiscoverTools({ query: '诊断嗅探 为什么没触发' }, AGENT_EXTENSION_TOOLS)
    expect(res.ok).toBe(true)
    if (res.ok) {
      expect(res.discoveredToolNames).toContain('ext_probe_diagnose')
    }
  })

  it('H6: Quick Card approval prompt renders natural Chinese prose with no raw JSON or tool ID', async () => {
    setLocale('zh')
    document.body.innerHTML = `
      <div class="agent-quick-card hidden">
        <div class="quick-card-stream-text"></div>
        <div class="quick-card-approval hidden"></div>
        <div class="live-code-box hidden"><pre class="live-code-content"></pre></div>
      </div>
    `
    const cardEl = document.querySelector('.agent-quick-card') as HTMLElement
    const ctrl = new AgentQuickCardController(cardEl)

    const approvalPromise = ctrl.showApprovalPrompt('mm_nav_goto', { url: 'http://localhost:7272/editor' })
    const approvalEl = cardEl.querySelector('.quick-card-approval') as HTMLElement

    expect(approvalEl.classList.contains('hidden')).toBe(false)
    expect(approvalEl.querySelector('pre')).toBeNull()
    expect(approvalEl.textContent).not.toContain('mm_nav_goto')
    expect(approvalEl.textContent).not.toContain('{')
    expect(approvalEl.textContent).toContain('http://localhost:7272/editor')
    expect(approvalEl.textContent).toContain('允许')
    expect(approvalEl.textContent).toContain('拒绝')
    ;(approvalEl.querySelector('.btn-approval-allow') as HTMLButtonElement).click()
    await expect(approvalPromise).resolves.toBe(true)
  })

  it('H7: executeDirectPageWebMcpTool propagates ok:false payloads instead of masking them as ok:true', async () => {
    const scopes = new Map<string, Array<{ name: string; execute: (args: Record<string, unknown>) => unknown }>>()
    scopes.set('rules', [
      {
        name: 'mm_rules_open_edit',
        execute: (args) => ({ ok: false, error: { code: 'not_found', message: `Rule "${String(args.id)}" was not found.` } }),
      },
    ])
    ;(globalThis as Record<string, unknown>).__VWS_LIVE_PAGE_SCOPES__ = scopes

    const res = await executeDirectPageWebMcpTool('mm_rules_open_edit', { id: 'nonexistent-rule-999' })
    expect(res.ok).toBe(false)
    expect(res.error).toContain('nonexistent-rule-999')
  })

  it('H7: browser-ai loop recovers from ok:false error and falls back to mm_rules_list', async () => {
    installMockLanguageModel([
      tc('mm_rules_open_edit', { id: 'nonexistent-rule-999' }),
      tc('mm_rules_list'),
      '未找到规则 nonexistent-rule-999。目前共有 1 条真实规则：*://example.com/*。',
    ])

    const outcomes: Array<{ name: string; ok: boolean }> = []
    let finalReply = ''

    await runUnifiedAgentLoop({
      messages: [{ role: 'user', content: '打开规则 nonexistent-rule-999，失败就列出真实规则' }],
      tools: [makeTool('mm_rules_open_edit', 'Open rule edit', { id: { type: 'string' } }, ['id']), makeTool('mm_rules_list', 'List rules')],
      generateTurn: (input) => generateBrowserAiTurn({ messages: input.messages, tools: input.tools, onDelta: input.onDelta }),
      executeTool: async (call) => {
        if (call.function.name === 'mm_rules_open_edit') {
          return { ok: false, error: 'Rule "nonexistent-rule-999" was not found.' }
        }
        return { ok: true, result: { ok: true, total: 1, rules: [{ id: 'r1', wildcard: '*://example.com/*' }] } }
      },
      onEvent: (ev) => {
        if (ev.type === 'tool_end') outcomes.push({ name: ev.name, ok: ev.ok })
        if (ev.type === 'assistant') finalReply = ev.text
      },
    })

    expect(outcomes).toEqual([
      { name: 'mm_rules_open_edit', ok: false },
      { name: 'mm_rules_list', ok: true },
    ])
    expect(finalReply).toContain('nonexistent-rule-999')
    expect(finalReply).toContain('*://example.com/*')
  })

  it('H2: cross-route loop dynamically picks up newly mounted /editor tools after mm_nav_goto', async () => {
    installMockLanguageModel([
      tc('mm_rules_list'),
      tc('mm_nav_goto', { path: '/editor' }),
      tc('editor_list_open_tabs'),
      '当前共有 2 条规则（第一条匹配 *://example.com/*），编辑器已打开 demo.ts。',
    ])

    let onEditorPage = false
    const executed: string[] = []
    let finalReply = ''

    const baseTools = [makeTool('mm_rules_list', 'List rules'), makeTool('mm_nav_goto', 'Navigate', { path: { type: 'string' } }, ['path'])]
    const editorTools = [makeTool('editor_list_open_tabs', 'List open tabs')]

    await runUnifiedAgentLoop({
      messages: [{ role: 'user', content: '先查规则，再跳到编辑器页看打开了哪些文件，最后汇总' }],
      getTools: () => (onEditorPage ? [...baseTools, ...editorTools] : baseTools),
      generateTurn: (input) => generateBrowserAiTurn({ messages: input.messages, tools: input.tools, onDelta: input.onDelta }),
      executeTool: async (call) => {
        executed.push(call.function.name)
        if (call.function.name === 'mm_rules_list') {
          return { ok: true, result: { ok: true, total: 2, rules: [{ id: 'r1', wildcard: '*://example.com/*' }] } }
        }
        if (call.function.name === 'mm_nav_goto') {
          onEditorPage = true
          return { ok: true, result: { ok: true, navigatedTo: '/editor', newlyMountedTools: ['editor_list_open_tabs'] } }
        }
        if (call.function.name === 'editor_list_open_tabs') {
          return { ok: true, result: { ok: true, tabs: ['demo.ts'] } }
        }
        return { ok: false, error: 'unexpected' }
      },
      onEvent: (ev) => {
        if (ev.type === 'assistant') finalReply = ev.text
      },
    })

    expect(executed).toEqual(['mm_rules_list', 'mm_nav_goto', 'editor_list_open_tabs'])
    expect(finalReply).toContain('2 条规则')
    expect(finalReply).toContain('demo.ts')
  })

  it('H4: editor create -> apply -> save -> compile completes without calling editor_publish_stable', async () => {
    installMockLanguageModel([
      tc('editor_create_file', { file: 'kiki-smoke-test.ts' }),
      tc('editor_apply_buffer', { file: 'kiki-smoke-test.ts', content: 'console.log("badge")' }),
      tc('editor_save_local', { file: 'kiki-smoke-test.ts' }),
      tc('editor_compile_active'),
      '已创建并编译 kiki-smoke-test.ts，未发布正式版。',
    ])

    const executed: string[] = []
    await runUnifiedAgentLoop({
      messages: [{ role: 'user', content: '新建 kiki-smoke-test.ts，写入逻辑并保存编译，不要发布正式版' }],
      tools: [
        makeTool('editor_create_file', 'Create file', { file: { type: 'string' } }, ['file']),
        makeTool('editor_apply_buffer', 'Apply buffer', { file: { type: 'string' }, content: { type: 'string' } }, ['file', 'content']),
        makeTool('editor_save_local', 'Save local', { file: { type: 'string' } }, ['file']),
        makeTool('editor_compile_active', 'Compile active'),
        makeTool('editor_publish_stable', 'Publish stable'),
      ],
      generateTurn: (input) => generateBrowserAiTurn({ messages: input.messages, tools: input.tools, onDelta: input.onDelta }),
      executeTool: async (call) => {
        executed.push(call.function.name)
        return { ok: true, result: { ok: true } }
      },
      onEvent: () => {},
    })

    expect(executed).toEqual(['editor_create_file', 'editor_apply_buffer', 'editor_save_local', 'editor_compile_active'])
    expect(executed).not.toContain('editor_publish_stable')
  })

  it('H8: showCustomConfirm blocks destructive action when user clicks deny', async () => {
    setLocale('zh')
    document.body.innerHTML = ''

    const confirmPromise = showCustomConfirm({
      title: '需要确认危险操作',
      message: '即将删除一条 URL 规则（r1），是否继续？',
      confirmLabel: '允许',
      cancelLabel: '拒绝',
      danger: true,
    })

    const host = document.getElementById('vws-custom-confirm-host')
    expect(host).not.toBeNull()
    const shadow = host?.shadowRoot
    expect(shadow?.textContent).toContain('即将删除一条 URL 规则（r1）')
    const buttons = Array.from(shadow?.querySelectorAll('button') ?? [])
    const denyBtn = buttons.find((b) => b.textContent?.trim() === '拒绝')
    expect(denyBtn).toBeDefined()
    denyBtn?.click()

    await expect(confirmPromise).resolves.toBe(false)
    expect(document.getElementById('vws-custom-confirm-host')).toBeNull()
  })
})
