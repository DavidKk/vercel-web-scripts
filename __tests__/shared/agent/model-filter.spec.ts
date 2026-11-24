import { filterAllowedModels, getModelFilterConflicts, isModelAllowed } from '@/shared/agent/model-filter'

describe('model-filter', () => {
  it('should allow all models when no filter is specified', () => {
    expect(isModelAllowed('gpt-4o')).toBe(true)
    expect(isModelAllowed('deepseek-chat')).toBe(true)
    expect(filterAllowedModels(['gpt-4o', 'claude-3-5-sonnet'])).toEqual(['gpt-4o', 'claude-3-5-sonnet'])
  })

  it('should block models matching blacklist entries', () => {
    const filter = {
      blacklist: ['o1-preview', 'deprecated'],
    }

    expect(isModelAllowed('gpt-4o', filter)).toBe(true)
    expect(isModelAllowed('o1-preview', filter)).toBe(false)
    expect(isModelAllowed('gpt-3.5-turbo-deprecated', filter)).toBe(false)
  })

  it('should allow only models matching whitelist entries', () => {
    const filter = {
      whitelist: ['deepseek', 'gpt-4o'],
    }

    expect(isModelAllowed('deepseek-chat', filter)).toBe(true)
    expect(isModelAllowed('deepseek-reasoner', filter)).toBe(true)
    expect(isModelAllowed('gpt-4o', filter)).toBe(true)
    expect(isModelAllowed('claude-3-5-sonnet', filter)).toBe(false)
  })

  it('should prioritize blacklist when conflicting with whitelist', () => {
    const filter = {
      whitelist: ['deepseek'],
      blacklist: ['deepseek-reasoner'],
    }

    expect(isModelAllowed('deepseek-chat', filter)).toBe(true)
    expect(isModelAllowed('deepseek-reasoner', filter)).toBe(false)
  })

  it('should detect conflicts between whitelist and blacklist', () => {
    const filterWithConflict = {
      whitelist: ['gpt-4o', 'deepseek-chat', 'claude-3-5-sonnet'],
      blacklist: ['deepseek-chat', 'o1-preview'],
    }

    const conflicts = getModelFilterConflicts(filterWithConflict)
    expect(conflicts).toEqual(['deepseek-chat'])

    const filterNoConflict = {
      whitelist: ['gpt-4o'],
      blacklist: ['o1-preview'],
    }
    expect(getModelFilterConflicts(filterNoConflict)).toEqual([])
  })
})
