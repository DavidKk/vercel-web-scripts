import {
  AUTO_SYSTEM_PROMPT_ID,
  COMPACT_SYSTEM_PROMPT_BODY,
  isSmallModelConfig,
  PRESET_COMPACT_PROMPT_ID,
  PRESET_STANDARD_PROMPT_ID,
  resolveDefaultSystemPromptContent,
  resolveEffectivePromptMode,
  STANDARD_SYSTEM_PROMPT_BODY,
} from '@/shared/agent/system-prompt'

describe('system-prompt presets', () => {
  it('treats browser-resident and compact model IDs as small models by default', () => {
    expect(isSmallModelConfig({ provider: 'browser-ai', model: 'gemini-nano' })).toBe(true)
    expect(isSmallModelConfig({ provider: 'browser-local', model: 'qwen3.5-0.8b-q4' })).toBe(true)
    expect(isSmallModelConfig({ provider: 'openai', model: 'gpt-4o-mini' })).toBe(true)
    expect(isSmallModelConfig({ provider: 'openai', model: 'gpt-4o' })).toBe(false)
    expect(isSmallModelConfig({ provider: 'openai', model: 'gpt-4o', isSmallModel: true })).toBe(true)
    expect(isSmallModelConfig({ provider: 'browser-ai', model: 'gemini-nano', isSmallModel: false })).toBe(false)
  })

  it('honors explicit preset pins over auto detection', () => {
    expect(resolveEffectivePromptMode({ provider: 'browser-ai', systemPromptId: AUTO_SYSTEM_PROMPT_ID })).toBe('compact')
    expect(resolveEffectivePromptMode({ provider: 'openai', model: 'gpt-4o', systemPromptId: AUTO_SYSTEM_PROMPT_ID })).toBe('standard')
    expect(
      resolveEffectivePromptMode({
        provider: 'magpie',
        model: 'cline/cline-free/nemotron-3.5-super-vl',
        isSmallModel: true,
        systemPromptId: AUTO_SYSTEM_PROMPT_ID,
      })
    ).toBe('standard')
    expect(resolveEffectivePromptMode({ provider: 'openai', model: 'gpt-4o', systemPromptId: PRESET_COMPACT_PROMPT_ID })).toBe('compact')
    expect(resolveEffectivePromptMode({ provider: 'browser-local', systemPromptId: PRESET_STANDARD_PROMPT_ID })).toBe('standard')
  })

  it('returns the corresponding built-in prompt body', () => {
    expect(resolveDefaultSystemPromptContent({ provider: 'browser-ai' })).toBe(COMPACT_SYSTEM_PROMPT_BODY)
    expect(resolveDefaultSystemPromptContent({ provider: 'deepseek', model: 'deepseek-chat' })).toBe(STANDARD_SYSTEM_PROMPT_BODY)
  })
})
