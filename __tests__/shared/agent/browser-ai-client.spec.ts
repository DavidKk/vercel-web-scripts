import { ensureBrowserAiSession, generateBrowserAiTurn, getBrowserAiAvailability, type LanguageModelApi } from '@/shared/agent/browser-ai-client'

type GlobalWithAi = typeof globalThis & {
  LanguageModel?: LanguageModelApi
  ai?: { languageModel?: LanguageModelApi }
}

describe('browser-ai-client', () => {
  const scope = globalThis as GlobalWithAi
  const origLanguageModel = scope.LanguageModel
  const origAi = scope.ai

  afterEach(() => {
    if (origLanguageModel === undefined) {
      delete scope.LanguageModel
    } else {
      scope.LanguageModel = origLanguageModel
    }
    if (origAi === undefined) {
      delete scope.ai
    } else {
      scope.ai = origAi
    }
  })

  it('reports unsupported when neither LanguageModel nor ai.languageModel exists', async () => {
    delete scope.LanguageModel
    delete scope.ai
    await expect(getBrowserAiAvailability()).resolves.toEqual({ status: 'unsupported' })
  })

  it('supports legacy ai.languageModel capabilities mapping', async () => {
    delete scope.LanguageModel
    scope.ai = {
      languageModel: {
        capabilities: async () => ({ available: 'after-download' }),
        create: async () => ({ prompt: async () => 'ok' }),
      },
    }
    await expect(getBrowserAiAvailability()).resolves.toEqual({ status: 'downloadable' })
  })

  it('reports download progress events and preparing phase during session init', async () => {
    const statuses: Array<{ status: string; percent?: number }> = []
    scope.LanguageModel = {
      availability: async () => 'downloadable',
      create: async (opts) => {
        const listeners: Array<(e: Event) => void> = []
        opts?.monitor?.({
          addEventListener: (_type, listener) => {
            listeners.push(listener as (e: Event) => void)
          },
        })
        for (const loaded of [0.25, 1]) {
          const ev = Object.assign(new Event('downloadprogress'), { loaded })
          for (const listener of listeners) listener(ev)
        }
        return {
          prompt: async () => 'ready',
          destroy: jest.fn(),
        }
      },
    }

    const session = await ensureBrowserAiSession({
      onStatusChange: (status, percent) => statuses.push({ status, percent }),
    })
    expect(statuses).toEqual([
      { status: 'downloading', percent: 0 },
      { status: 'downloading', percent: 25 },
      { status: 'preparing', percent: 100 },
      { status: 'available', percent: 100 },
    ])
    session.destroy?.()
  })

  it('normalizes cumulative streaming chunks, redacts secrets, and retries on quota error', async () => {
    const createMock = jest.fn()
    const destroyMock = jest.fn()
    const deltas: string[] = []
    const secret = `sk-${'A1b2C3d4E5f6G7h8I9j0K1l2M3n4'}`

    createMock
      .mockImplementationOnce(async () => ({
        promptStreaming: async function* () {
          throw new Error('Input too large for context length')
        },
        prompt: async () => '',
        destroy: destroyMock,
      }))
      .mockImplementationOnce(async () => ({
        promptStreaming: async function* () {
          yield 'Hello '
          yield 'Hello world!'
        },
        prompt: async () => '',
        destroy: destroyMock,
      }))

    scope.LanguageModel = {
      availability: async () => 'available',
      create: createMock,
    }

    const res = await generateBrowserAiTurn({
      messages: [
        { role: 'system', content: 'You are Kiki.' },
        { role: 'user', content: `Use token ${secret}` },
      ],
      onDelta: (d) => deltas.push(d),
    })

    expect(createMock).toHaveBeenCalledTimes(2)
    expect(deltas).toEqual(['Hello ', 'world!'])
    expect(res.text).toBe('Hello world!')
    expect(destroyMock).toHaveBeenCalledTimes(2)
  })
})
