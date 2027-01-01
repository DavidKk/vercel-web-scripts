import {
  buildHomeKikiSystemPrompt,
  destroyHomeBuiltInAiSession,
  isHomeBuiltInAiWarm,
  probeHomeBuiltInAi,
  resolveBuiltInBrowserAiLabel,
  runHomeBuiltInAiTurn,
} from '@/app/components/home/homeLocalChat'

describe('Homepage Browser Built-in AI demo detection, cold-start progress, and session reuse', () => {
  const scope = globalThis as unknown as {
    LanguageModel?: unknown
    ai?: unknown
  }

  afterEach(() => {
    destroyHomeBuiltInAiSession()
    delete scope.LanguageModel
    delete scope.ai
  })

  it('should resolve platform-appropriate built-in browser AI labels for Chrome, Windows Edge, and generic UAs', () => {
    expect(resolveBuiltInBrowserAiLabel('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/138.0.0.0 Safari/537.36 Edg/138.0.0.0')).toBe('Edge AI')
    expect(resolveBuiltInBrowserAiLabel('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/138.0.0.0 Safari/537.36')).toBe('Gemini Nano')
    expect(resolveBuiltInBrowserAiLabel('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Firefox/136.0')).toBe('Browser AI')
  })

  it('should detect Browser Built-in AI via LanguageModel or window.ai.assistant without probing external services', async () => {
    expect(await probeHomeBuiltInAi()).toBeNull()

    scope.LanguageModel = {
      availability: async () => 'available',
      create: async () => ({ prompt: async () => 'ok' }),
    }
    const primary = await probeHomeBuiltInAi()
    expect(primary?.status).toBe('available')

    delete scope.LanguageModel
    scope.ai = {
      assistant: {
        capabilities: async () => ({ available: 'after-download' }),
        create: async () => ({ prompt: async () => 'ok' }),
      },
    }
    const legacy = await probeHomeBuiltInAi()
    expect(legacy?.status).toBe('downloadable')
  })

  it('should emit cold-start preparing status on the first turn and reuse the warm session via clone on subsequent turns', async () => {
    const cloneDestroy = jest.fn()
    const baseDestroy = jest.fn()
    const createMock = jest.fn(async () => ({
      prompt: async () => 'fallback',
      clone: async () => ({
        prompt: async () => 'fallback',
        async *promptStreaming() {
          yield 'Magky is an open-source '
          yield 'TypeScript 5.9 & WebMCP workspace!'
        },
        destroy: cloneDestroy,
      }),
      destroy: baseDestroy,
    }))

    scope.LanguageModel = {
      availability: async () => 'available',
      create: createMock,
    }

    const systemPrompt = buildHomeKikiSystemPrompt('en')
    expect(isHomeBuiltInAiWarm(systemPrompt)).toBe(false)

    const firstTurnStatuses: string[] = []
    const deltas: string[] = []
    const text1 = await runHomeBuiltInAiTurn({
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: 'What is Magky?' },
      ],
      onStatusChange: (status) => firstTurnStatuses.push(status),
      onDelta: (d) => deltas.push(d),
    })

    expect(text1).toBe('Magky is an open-source TypeScript 5.9 & WebMCP workspace!')
    expect(deltas.join('')).toBe('Magky is an open-source TypeScript 5.9 & WebMCP workspace!')
    expect(firstTurnStatuses).toEqual(['preparing', 'available'])
    expect(isHomeBuiltInAiWarm(systemPrompt)).toBe(true)
    expect(createMock).toHaveBeenCalledTimes(1)
    expect(cloneDestroy).toHaveBeenCalledTimes(1)
    expect(baseDestroy).not.toHaveBeenCalled()

    // Second turn reuses warm base session immediately without cold-starting `create()` again
    const secondTurnStatuses: string[] = []
    await runHomeBuiltInAiTurn({
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: 'How to install?' },
      ],
      onStatusChange: (status) => secondTurnStatuses.push(status),
    })
    expect(createMock).toHaveBeenCalledTimes(1)
    expect(secondTurnStatuses).toEqual([])
    expect(cloneDestroy).toHaveBeenCalledTimes(2)
  })

  it('should build a grounded Magky project knowledge prompt for Kiki across locales without exceeding on-device token limits', () => {
    const prompt = buildHomeKikiSystemPrompt('zh')
    expect(prompt).toContain('Magky')
    expect(prompt).toContain('TypeScript 5.9')
    expect(prompt).toContain('WebMCP')
    expect(prompt).toContain('chrome://extensions')
    expect(prompt).toContain('docker compose up -d --build')
    expect(prompt).toContain('fallback locale: zh')
    expect(prompt).toContain('Do NOT output tool_code')
    expect(prompt.length).toBeLessThan(2800)
  })
})
