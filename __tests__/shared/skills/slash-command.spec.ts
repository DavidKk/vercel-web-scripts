import { buildManualSlashSkillPrompt, filterSlashSkillCandidates, resolveDirectSlashSkillSubmission, type SlashSkillCandidate } from '@shared/skills/slash-command'

const SKILLS: SlashSkillCandidate[] = [
  {
    id: 'builtin://magickmonkey-webmcp',
    name: 'magickmonkey-webmcp',
    description: 'Discover WebMCP page tools',
    sourceType: 'builtin',
    enabled: true,
    allowManual: true,
  },
  {
    id: 'remote:701d358d:video-auto-like.skill.md',
    name: 'video-auto-like',
    description: 'Automatically appreciate videos watched beyond 15 minutes',
    sourceType: 'remote',
    enabled: true,
    allowManual: true,
  },
  {
    id: 'local:disabled-helper.skill.md',
    name: 'disabled-helper',
    description: 'Disabled draft skill',
    sourceType: 'local',
    enabled: false,
    allowManual: true,
  },
]

describe('slash-command skill filtering and direct submission parsing', () => {
  it('should rank enabled custom/remote generated skills ahead of built-in skills and omit disabled skills', () => {
    const all = filterSlashSkillCandidates(SKILLS, '')
    expect(all.map((s) => s.name)).toEqual(['video-auto-like', 'magickmonkey-webmcp'])

    const filtered = filterSlashSkillCandidates(SKILLS, 'video')
    expect(filtered.map((s) => s.name)).toEqual(['video-auto-like'])
  })

  it('should resolve direct /skill-name submissions with or without trailing user instructions', () => {
    const bare = resolveDirectSlashSkillSubmission('/video-auto-like', SKILLS)
    expect(bare?.skill.name).toBe('video-auto-like')
    expect(bare?.trailingPrompt).toBe('')

    const withArgs = resolveDirectSlashSkillSubmission('/video-auto-like 阈值改成 10 分钟', SKILLS)
    expect(withArgs?.skill.id).toBe('remote:701d358d:video-auto-like.skill.md')
    expect(withArgs?.trailingPrompt).toBe('阈值改成 10 分钟')

    expect(resolveDirectSlashSkillSubmission('/disabled-helper', SKILLS)).toBeNull()
    expect(resolveDirectSlashSkillSubmission('normal chat message', SKILLS)).toBeNull()
  })

  it('should build localized manual execution prompts referencing the current page URL', () => {
    const zhDefault = buildManualSlashSkillPrompt('video-auto-like', '', 'https://www.bilibili.com/video/BV1L3UGzPEMa/', true)
    expect(zhDefault).toContain('video-auto-like')
    expect(zhDefault).toContain('https://www.bilibili.com/video/BV1L3UGzPEMa/')

    const enCustom = buildManualSlashSkillPrompt('video-auto-like', 'use 5 min threshold', 'https://example.com/watch', false)
    expect(enCustom).toContain('use 5 min threshold')
  })
})
