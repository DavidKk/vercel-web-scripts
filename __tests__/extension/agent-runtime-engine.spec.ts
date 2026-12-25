import { attachAgentRuntimeSyncPort, configureAgentRuntimeEngineForTests, getActiveBackgroundAgentRun } from '@ext/shell/agent-runtime-engine'
import { loadAgentSessionStore } from '@ext/ui/sidepanel/agent-session-storage'
import { buildAgentWakeDisplayTitle, buildAgentWakeExecutionPrompt, type PendingAgentWakeRecord } from '@shared/agent/agent-wake'
import { AGENT_RUNTIME_SYNC_PORT, type AgentRuntimeServerEvent } from '@shared/agent/runtime-sync'
import { AgentRuntimeSyncClient } from '@shared/agent/runtime-sync-client'
import type { AgentChatMessage } from '@shared/agent/types'

interface MockPortPair {
  clientPort: chrome.runtime.Port
  serverPort: chrome.runtime.Port
  disconnectClient: () => void
}

function createMockPortPair(name: string, senderTab?: { id: number; url: string }): MockPortPair {
  const clientListeners = new Set<(msg: unknown) => void>()
  const serverListeners = new Set<(msg: unknown) => void>()
  const clientDisconnectListeners = new Set<() => void>()
  const serverDisconnectListeners = new Set<() => void>()
  let disconnected = false

  const disconnectBoth = (): void => {
    if (disconnected) return
    disconnected = true
    for (const fn of Array.from(serverDisconnectListeners)) fn()
    for (const fn of Array.from(clientDisconnectListeners)) fn()
  }

  const clientPort = {
    name,
    postMessage: (msg: unknown) => {
      if (disconnected) throw new Error('Port disconnected')
      for (const fn of Array.from(serverListeners)) fn(msg)
    },
    disconnect: disconnectBoth,
    onMessage: {
      addListener: (fn: (msg: unknown) => void) => clientListeners.add(fn),
      removeListener: (fn: (msg: unknown) => void) => clientListeners.delete(fn),
    },
    onDisconnect: {
      addListener: (fn: () => void) => clientDisconnectListeners.add(fn),
      removeListener: (fn: () => void) => clientDisconnectListeners.delete(fn),
    },
  } as unknown as chrome.runtime.Port

  const serverPort = {
    name,
    sender: senderTab ? { tab: { id: senderTab.id, url: senderTab.url } } : {},
    postMessage: (msg: unknown) => {
      if (disconnected) throw new Error('Port disconnected')
      for (const fn of Array.from(clientListeners)) fn(msg)
    },
    disconnect: disconnectBoth,
    onMessage: {
      addListener: (fn: (msg: unknown) => void) => serverListeners.add(fn),
      removeListener: (fn: (msg: unknown) => void) => serverListeners.delete(fn),
    },
    onDisconnect: {
      addListener: (fn: () => void) => serverDisconnectListeners.add(fn),
      removeListener: (fn: () => void) => serverDisconnectListeners.delete(fn),
    },
  } as unknown as chrome.runtime.Port

  return {
    clientPort,
    serverPort,
    disconnectClient: disconnectBoth,
  }
}

async function waitForCondition(predicate: () => boolean, timeoutMs = 2_000): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (predicate()) return
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  throw new Error('Timed out waiting for condition')
}

describe('background AgentRuntimeEngine and multi-view runtime sync', () => {
  let storageMap: Record<string, unknown>

  beforeEach(async () => {
    storageMap = {}
    const chromeMock = {
      runtime: {
        id: 'test-extension-id',
        lastError: undefined,
        getPlatformInfo: (cb?: (info: unknown) => void) => cb?.({ os: 'mac' }),
        connect: jest.fn(({ name }: { name: string }) => {
          const pair = createMockPortPair(name, { id: 42, url: 'https://www.acfun.cn/v/ac48655326' })
          if (name === AGENT_RUNTIME_SYNC_PORT) {
            attachAgentRuntimeSyncPort(pair.serverPort)
          }
          return pair.clientPort
        }),
      },
      storage: {
        local: {
          get: jest.fn(async (keys?: string | string[] | null) => {
            if (!keys) return { ...storageMap }
            const keyList = Array.isArray(keys) ? keys : [keys]
            const out: Record<string, unknown> = {}
            for (const k of keyList) {
              if (k in storageMap) out[k] = storageMap[k]
            }
            return out
          }),
          set: jest.fn(async (items: Record<string, unknown>) => {
            Object.assign(storageMap, items)
          }),
          remove: jest.fn(async (keys: string | string[]) => {
            const list = Array.isArray(keys) ? keys : [keys]
            for (const k of list) delete storageMap[k]
          }),
        },
      },
      tabs: {
        query: jest.fn(async () => [{ id: 42, url: 'https://www.acfun.cn/v/ac48655326', active: true }]),
        sendMessage: jest.fn(async () => ({ ok: true, result: 'ok', logs: [] })),
      },
    }
    ;(globalThis as unknown as { chrome: unknown }).chrome = chromeMock
    await configureAgentRuntimeEngineForTests({
      listTabWebMcpTools: async () => ({ tools: [] }),
    })
  })

  afterEach(async () => {
    await configureAgentRuntimeEngineForTests(null)
  })

  it('should persist clean displayText while sending executionPrompt to the model', async () => {
    let capturedLlmMessages: AgentChatMessage[] = []
    await configureAgentRuntimeEngineForTests({
      listTabWebMcpTools: async () => ({ tools: [] }),
      generateTurn: async ({ messages, onDelta }) => {
        capturedLlmMessages = messages
        onDelta('Materialized standalone AcFun adapter script.')
        return { text: 'Materialized standalone AcFun adapter script.' }
      },
    })

    const wake: PendingAgentWakeRecord = {
      wakeId: 'wake_acfun_1',
      key: 'video-auto-like:www.acfun.cn',
      host: 'www.acfun.cn',
      url: 'https://www.acfun.cn/v/ac48655326',
      skill: 'remote:abc:video-auto-like.skill.md',
      reason: 'unadapted_video_page_with_like_control',
      intentMode: 'materialize',
      mode: 'ask',
      createdAt: Date.now(),
    }

    const displayText = buildAgentWakeDisplayTitle(wake, true, wake.url)
    const executionPrompt = buildAgentWakeExecutionPrompt(wake, wake.url)

    expect(displayText).toBe('⚡ 为 www.acfun.cn 生成「video-auto-like」专属脚本')
    expect(executionPrompt).toContain('[Probe Wake — Pattern 3 Materialize Standalone Site Adapter]')

    const pillClient = new AgentRuntimeSyncClient()
    let finishedEvent: Extract<AgentRuntimeServerEvent, { type: 'run_finished' }> | null = null
    pillClient.subscribe((ev) => {
      if (ev.type === 'run_finished') {
        finishedEvent = ev
      }
    })

    pillClient.sendCommand({
      type: 'start_run',
      displayText,
      executionPrompt,
      explicitSkillId: wake.skill,
      tabId: 42,
      tabUrl: wake.url,
      source: 'extension-pill',
    })

    await waitForCondition(() => finishedEvent !== null)

    const savedStore = await loadAgentSessionStore()
    expect(savedStore.sessions).toHaveLength(1)
    const savedSession = savedStore.sessions[0]!
    expect(savedSession.title).toBe(displayText)
    expect(savedSession.messages[0]).toMatchObject({
      kind: 'user',
      text: displayText,
    })
    expect(savedSession.messages[1]).toMatchObject({
      kind: 'assistant',
      text: 'Materialized standalone AcFun adapter script.',
    })

    const userMsgSentToModel = capturedLlmMessages.find((m) => m.role === 'user')
    expect(userMsgSentToModel?.content).toContain('[Probe Wake — Pattern 3 Materialize Standalone Site Adapter]')
    expect(userMsgSentToModel?.content).not.toBe(displayText)

    pillClient.destroy()
  })

  it('should keep background run alive when view ports disconnect mid-run and hydrate newly connected port with live snapshot', async () => {
    let releaseTurn!: () => void
    const turnGate = new Promise<void>((resolve) => {
      releaseTurn = resolve
    })

    await configureAgentRuntimeEngineForTests({
      listTabWebMcpTools: async () => ({ tools: [] }),
      generateTurn: async ({ onDelta, signal }) => {
        onDelta('Inspecting AcFun player DOM...')
        await turnGate
        if (signal?.aborted) {
          throw new DOMException('Aborted', 'AbortError')
        }
        onDelta(' Done!')
        return { text: 'Inspecting AcFun player DOM... Done!' }
      },
    })

    const pillClient = new AgentRuntimeSyncClient()
    pillClient.subscribe(() => undefined)
    pillClient.sendCommand({
      type: 'start_run',
      displayText: '适配当前视频页',
      tabId: 42,
      tabUrl: 'https://www.acfun.cn/v/ac48655326',
    })

    await waitForCondition(() => getActiveBackgroundAgentRun()?.streamingAssistantText === 'Inspecting AcFun player DOM...')

    // Open Side Panel mid-run: it must hydrate immediately with user message, thinking steps, and partial stream!
    const sidepanelClient = new AgentRuntimeSyncClient()
    sidepanelClient.subscribe(() => undefined)
    await waitForCondition(() => sidepanelClient.getState().hydrated && sidepanelClient.getState().activeRun !== null)

    const midRunState = sidepanelClient.getState()
    expect(midRunState.activeMessages).toHaveLength(1)
    expect(midRunState.activeMessages[0]).toMatchObject({ kind: 'user', text: '适配当前视频页' })
    expect(midRunState.activeRun?.streamingAssistantText).toBe('Inspecting AcFun player DOM...')
    expect(midRunState.activeRun?.thinkingSteps.length).toBeGreaterThan(0)

    // User closes Side Panel AND Pill disconnects mid-run: background run MUST NOT abort!
    sidepanelClient.destroy()
    pillClient.destroy()
    expect(getActiveBackgroundAgentRun()).not.toBeNull()

    // Let background turn finish while zero UI views are open
    releaseTurn()
    await waitForCondition(() => getActiveBackgroundAgentRun() === null)

    // Final assistant reply must be persisted cleanly in session storage
    const savedStore = await loadAgentSessionStore()
    expect(savedStore.sessions[0]?.messages).toHaveLength(2)
    expect(savedStore.sessions[0]?.messages[1]).toMatchObject({
      kind: 'assistant',
      text: 'Inspecting AcFun player DOM... Done!',
    })
  })

  it('should abort in-flight run immediately when stop_run command is received', async () => {
    await configureAgentRuntimeEngineForTests({
      listTabWebMcpTools: async () => ({ tools: [] }),
      generateTurn: async ({ onDelta, signal }) => {
        onDelta('Partial streaming text')
        await new Promise<void>((_, reject) => {
          signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true })
        })
        return { text: 'unreachable' }
      },
    })

    const sidepanelClient = new AgentRuntimeSyncClient()
    let finishedOutcome = ''
    sidepanelClient.subscribe((ev) => {
      if (ev.type === 'run_finished') {
        finishedOutcome = ev.outcome
      }
    })

    sidepanelClient.sendCommand({
      type: 'start_run',
      displayText: '生成脚本',
      tabId: 42,
      tabUrl: 'https://www.acfun.cn/v/ac48655326',
    })

    await waitForCondition(() => getActiveBackgroundAgentRun()?.streamingAssistantText === 'Partial streaming text')

    sidepanelClient.sendCommand({ type: 'stop_run' })
    await waitForCondition(() => finishedOutcome === 'stopped')
    expect(getActiveBackgroundAgentRun()).toBeNull()

    sidepanelClient.destroy()
  })

  it('should synchronize tool approval across connected view ports', async () => {
    let round = 0
    const upsertSpy = jest.fn(async () => ({ ok: true, result: { saved: true } }))

    await configureAgentRuntimeEngineForTests({
      listTabWebMcpTools: async () => ({ tools: [] }),
      executeExtensionTool: upsertSpy,
      generateTurn: async () => {
        round += 1
        if (round === 1) {
          return {
            text: '',
            toolCalls: [
              {
                id: 'call_upsert_1',
                type: 'function',
                function: {
                  name: 'ext_scripts_upsert',
                  arguments: JSON.stringify({ file: 'acfun-auto-like.ts', content: '// @version 0.1.0' }),
                },
              },
            ],
          }
        }
        return { text: 'Saved acfun-auto-like.ts after approval.' }
      },
    })

    const pillClient = new AgentRuntimeSyncClient()
    const sidepanelClient = new AgentRuntimeSyncClient()
    pillClient.subscribe(() => undefined)
    sidepanelClient.subscribe(() => undefined)

    pillClient.sendCommand({
      type: 'start_run',
      displayText: '保存适配脚本',
      allowAll: false,
      tabId: 42,
      tabUrl: 'https://www.acfun.cn/v/ac48655326',
    })

    await waitForCondition(() => sidepanelClient.getState().activeRun?.status === 'waiting_approval')
    const pending = sidepanelClient.getState().activeRun?.pendingApproval
    expect(pending?.tool).toBe('ext_scripts_upsert')

    // Approve from Side Panel even though run was started from Pill
    sidepanelClient.sendCommand({
      type: 'resolve_approval',
      approvalId: pending!.approvalId,
      approved: true,
    })

    await waitForCondition(() => getActiveBackgroundAgentRun() === null)
    expect(upsertSpy).toHaveBeenCalledTimes(1)

    const savedStore = await loadAgentSessionStore()
    expect(savedStore.sessions[0]?.messages[1]).toMatchObject({
      kind: 'assistant',
      text: 'Saved acfun-auto-like.ts after approval.',
    })

    pillClient.destroy()
    sidepanelClient.destroy()
  })
})
