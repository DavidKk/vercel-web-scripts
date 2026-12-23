import { buildSkillsSystemPrompt, matchSkillsForContext } from '@/shared/skills/matcher'
import { BUILTIN_SKILLS } from '@/shared/skills/presets'
import type { SkillDescriptor } from '@/shared/skills/types'

describe('shared/skills matcher', () => {
  const biliSkill: SkillDescriptor = {
    id: 'remote:demo:bili.skill.md',
    name: 'bilibili-clean',
    description: 'Clean Bilibili player',
    compactHint: 'Use vws.bili.toggle_danmaku.',
    content: '# Steps\nCall vws.bili.toggle_danmaku.',
    source: { type: 'remote', uri: 'gist://demo/bili.skill.md', scriptKey: 'demo', filename: 'bili.skill.md' },
    triggers: {
      scope: 'page',
      matches: ['*://www.bilibili.com/video/*'],
      keywords: ['弹幕', '净化'],
      requiredTools: ['vws.bili.toggle_danmaku'],
      scripts: ['bili-helper.user.js'],
    },
    enabled: true,
  }

  const disabledSkill: SkillDescriptor = {
    ...biliSkill,
    id: 'local:off',
    name: 'disabled-skill',
    enabled: false,
  }

  const skillRules = [{ script: 'bili.skill.md', wildcard: '*://www.bilibili.com/video/*', targetType: 'skill' as const, enabled: true }]

  it('ranks URL (via RULES) + tool matched skills above alwaysInclude builtins without keyword intent matching', () => {
    const matched = matchSkillsForContext([...BUILTIN_SKILLS, disabledSkill, biliSkill], {
      url: 'https://www.bilibili.com/video/BV1xx411c7mD',
      userText: '帮我关掉弹幕',
      toolNames: ['vws.bili.toggle_danmaku'],
      maxMatched: 3,
      skillRules,
    })

    expect(matched[0]?.skill.name).toBe('bilibili-clean')
    expect(matched[0]?.reasons).toEqual(expect.arrayContaining(['url', 'tool:vws.bili.toggle_danmaku']))
    expect(matched[0]?.reasons.some((r) => r.startsWith('keyword:'))).toBe(false)
    expect(matched.some((m) => m.skill.name === 'disabled-skill')).toBe(false)

    // Keywords alone must NOT match a skill when neither RULES URL nor requiredTools match
    const keywordOnly = matchSkillsForContext([biliSkill], {
      userText: '帮我关掉弹幕 净化 bilibili-clean',
      intent: 'agent',
    })
    expect(keywordOnly).toEqual([])
  })

  it('renders both compact and full prompt variants with dependency metadata', () => {
    const matched = matchSkillsForContext([biliSkill], { url: 'https://www.bilibili.com/video/BV1', skillRules })
    const compact = buildSkillsSystemPrompt(matched, 'compact')
    expect(compact).toContain('Active Skills (compact)')
    expect(compact).toContain('bili-helper.user.js')

    const full = buildSkillsSystemPrompt(matched, 'full')
    expect(full).toContain('### Skill: bilibili-clean')
    expect(full).toContain('Related scripts: bili-helper.user.js')
    expect(full).toContain('Call vws.bili.toggle_danmaku.')
  })
})
