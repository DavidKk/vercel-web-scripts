import { classifyTaskComplexity, findRecommendedUpgradeModel, isCompactAgentProvider, shouldSuggestModelUpgrade } from '@shared/agent/task-complexity'

describe('task-complexity (keyword-free)', () => {
  it('identifies compact on-device providers', () => {
    expect(isCompactAgentProvider('browser-ai')).toBe(true)
    expect(isCompactAgentProvider('browser-local')).toBe(true)
    expect(isCompactAgentProvider('deepseek')).toBe(false)
    expect(isCompactAgentProvider('openai')).toBe(false)
    expect(isCompactAgentProvider(null)).toBe(false)
  })

  it('never classifies user intent via keywords or regex heuristics', () => {
    expect(classifyTaskComplexity('把页面切到深色主题')).toEqual({ level: 'simple', reasons: [], recommendUpgrade: false })
    expect(classifyTaskComplexity('查看当前窗口标签页，如果有 localhost:7272 就切过去，没有就新建打开')).toEqual({
      level: 'simple',
      reasons: [],
      recommendUpgrade: false,
    })
    expect(classifyTaskComplexity('帮我写一个监控视频播放 15 分钟后自动点赞的脚本加 Skill')).toEqual({
      level: 'simple',
      reasons: [],
      recommendUpgrade: false,
    })
    expect(classifyTaskComplexity('Create a userscript that watches DOM mutations and logs errors')).toEqual({
      level: 'simple',
      reasons: [],
      recommendUpgrade: false,
    })
  })

  it('selects only usable non-compact upgrade candidates', () => {
    const candidates = [
      { provider: 'browser-ai', model: 'gemini-nano' },
      { provider: 'browser-local', model: 'qwen-0.5b' },
      { provider: 'openai', model: 'gpt-4o-mini', hasCredentials: false },
      { provider: 'deepseek', model: 'deepseek-chat', enabled: false },
      { provider: 'anthropic', model: 'claude-3-5-sonnet', enabled: true, hasCredentials: true },
    ]
    expect(findRecommendedUpgradeModel(candidates)?.provider).toBe('anthropic')
  })

  it('returns null from shouldSuggestModelUpgrade when keyword intent detection is disabled', () => {
    const candidates = [
      { provider: 'browser-ai', model: 'gemini-nano' },
      { provider: 'deepseek', model: 'deepseek-chat', hasCredentials: true },
    ]
    expect(shouldSuggestModelUpgrade({ prompt: '切换深色主题', currentProvider: 'browser-ai', candidates })).toBeNull()
    expect(shouldSuggestModelUpgrade({ prompt: '帮我写一个脚本', currentProvider: 'browser-ai', candidates })).toBeNull()
    expect(shouldSuggestModelUpgrade({ prompt: '帮我写一个脚本', currentProvider: 'deepseek', candidates })).toBeNull()
  })
})
