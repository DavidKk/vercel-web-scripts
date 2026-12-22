import { isManagedSkillFilename, toManagedSkillFilename } from '@/shared/skills/filenames'
import { buildSkillMarkdown, parseSkillMarkdown } from '@/shared/skills/parser'

describe('shared/skills parser & filenames', () => {
  it('validates and normalizes managed .skill.md filenames', () => {
    expect(isManagedSkillFilename('bilibili-clean.skill.md')).toBe(true)
    expect(isManagedSkillFilename('foo.user.js')).toBe(false)
    expect(isManagedSkillFilename('../evil.skill.md')).toBe(false)
    expect(isManagedSkillFilename('.skill.md')).toBe(false)
    expect(toManagedSkillFilename('Bilibili Clean!')).toBe('bilibili-clean.skill.md')
  })

  it('parses frontmatter with browser triggers and round-trips cleanly', () => {
    const raw = `---
name: bilibili-clean
description: Clean Bilibili player UI
version: 1.2.0
compactHint: Use vws.bili.* first.
triggers:
  scope: page
  alwaysInclude: false
  matches:
    - "*://www.bilibili.com/video/*"
  keywords:
    - 弹幕
    - 净化
  requiredTools:
    - vws.bili.toggle_danmaku
  scripts:
    - bili-helper.user.js
  mcpServers:
    - notion
---

# Steps
1. Call toggle_danmaku.
`
    const parsed = parseSkillMarkdown(raw)
    expect(parsed.name).toBe('bilibili-clean')
    expect(parsed.version).toBe('1.2.0')
    expect(parsed.triggers?.matches).toEqual(['*://www.bilibili.com/video/*'])
    expect(parsed.triggers?.scripts).toEqual(['bili-helper.user.js'])
    expect(parsed.triggers?.mcpServers).toEqual(['notion'])
    expect(parsed.body).toContain('Call toggle_danmaku.')

    const serialized = buildSkillMarkdown({
      name: parsed.name,
      description: parsed.description,
      version: parsed.version,
      compactHint: parsed.compactHint,
      triggers: parsed.triggers,
      body: parsed.body,
    })
    const reparsed = parseSkillMarkdown(serialized)
    expect(reparsed.name).toBe('bilibili-clean')
    expect(reparsed.triggers?.matches).toEqual(['*://www.bilibili.com/video/*'])
    expect(reparsed.triggers?.scripts).toEqual(['bili-helper.user.js'])
  })
})
