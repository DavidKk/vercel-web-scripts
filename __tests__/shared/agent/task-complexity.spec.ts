import { classifyTaskComplexity, findRecommendedUpgradeModel, isCompactAgentProvider, shouldSuggestModelUpgrade } from '@shared/agent/task-complexity'

describe('task-complexity', () => {
  it('identifies compact on-device providers', () => {
    expect(isCompactAgentProvider('browser-ai')).toBe(true)
    expect(isCompactAgentProvider('browser-local')).toBe(true)
    expect(isCompactAgentProvider('deepseek')).toBe(false)
    expect(isCompactAgentProvider('openai')).toBe(false)
    expect(isCompactAgentProvider(null)).toBe(false)
  })

  it('classifies simple single-step prompts as simple', () => {
    expect(classifyTaskComplexity('把页面切到深色主题')).toMatchObject({ level: 'simple', recommendUpgrade: false })
    expect(classifyTaskComplexity('列出当前窗口打开的标签页')).toMatchObject({ level: 'simple', recommendUpgrade: false })
    expect(classifyTaskComplexity('Close the popup')).toMatchObject({ level: 'simple', recommendUpgrade: false })
  })

  it('classifies chained / conditional prompts as multi_step', () => {
    expect(classifyTaskComplexity('查看当前窗口标签页，如果有 localhost:7272 就切过去，没有就新建打开')).toMatchObject({
      level: 'multi_step',
      recommendUpgrade: true,
    })
    expect(classifyTaskComplexity('列出我现在的脚本，把第一个脚本的状态告诉我')).toMatchObject({
      level: 'multi_step',
      recommendUpgrade: true,
    })
    expect(classifyTaskComplexity('First open the rules panel, then switch to dark theme')).toMatchObject({
      level: 'multi_step',
      recommendUpgrade: true,
    })
  })

  it('classifies script/code authoring and analysis prompts as complex', () => {
    expect(classifyTaskComplexity('帮我写一个监控视频播放 15 分钟后自动点赞的脚本加 Skill')).toMatchObject({
      level: 'complex',
      recommendUpgrade: true,
    })
    expect(classifyTaskComplexity('Create a userscript that watches DOM mutations and logs errors')).toMatchObject({
      level: 'complex',
      recommendUpgrade: true,
    })
    expect(classifyTaskComplexity('帮我做一下这个页面的架构设计和性能根因分析')).toMatchObject({
      level: 'complex',
      recommendUpgrade: true,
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

  it('suggests upgrade only when compact model + non-simple task + usable candidate exist', () => {
    const candidates = [
      { provider: 'browser-ai', model: 'gemini-nano' },
      { provider: 'deepseek', model: 'deepseek-chat', hasCredentials: true },
    ]
    expect(shouldSuggestModelUpgrade({ prompt: '切换深色主题', currentProvider: 'browser-ai', candidates })).toBeNull()
    expect(shouldSuggestModelUpgrade({ prompt: '帮我写一个脚本', currentProvider: 'deepseek', candidates })).toBeNull()
    const suggestion = shouldSuggestModelUpgrade({ prompt: '帮我写一个脚本', currentProvider: 'browser-ai', candidates })
    expect(suggestion?.assessment.level).toBe('complex')
    expect(suggestion?.targetModel.provider).toBe('deepseek')
  })
})
