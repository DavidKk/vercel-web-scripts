import { filterManualSkills, matchSkillsForContext, resolveSkillInvocationPolicy } from '@/shared/skills/matcher'
import { buildSkillMarkdown, parseSkillMarkdown } from '@/shared/skills/parser'
import type { SkillDescriptor } from '@/shared/skills/types'

function makeSkill(overrides: Partial<SkillDescriptor>): SkillDescriptor {
  return {
    id: overrides.id ?? 'skill-1',
    name: overrides.name ?? 'demo-skill',
    description: overrides.description ?? 'Demo skill',
    source: overrides.source ?? { type: 'remote', uri: 'git://demo.skill.md', filename: 'demo.skill.md' },
    content: overrides.content ?? '# Demo',
    enabled: overrides.enabled ?? true,
    triggers: overrides.triggers,
  }
}

describe('skill invocation policy & parser', () => {
  it('round-trips allowManual, allowAgentSelect, and autoRun without hidden downgrades', () => {
    const md = buildSkillMarkdown({
      name: 'bili-auto',
      description: 'Auto adjust Bilibili player',
      triggers: {
        matches: ['https://www.bilibili.com/video/*'],
        allowManual: true,
        allowAgentSelect: false,
        autoRun: 'silent',
      },
      body: 'Switch to widescreen.',
    })

    const parsed = parseSkillMarkdown(md)
    expect(parsed.triggers?.allowManual).toBe(true)
    expect(parsed.triggers?.allowAgentSelect).toBe(false)
    expect(parsed.triggers?.autoRun).toBe('silent')
  })

  it('defaults omitted policy fields to manual=true, agent=true, autoRun=off', () => {
    const policy = resolveSkillInvocationPolicy(makeSkill({}))
    expect(policy).toEqual({ allowManual: true, allowAgentSelect: true, autoRun: 'off' })
  })

  it('respects configured autoRun mode directly with no downgrade', () => {
    const silentSkill = makeSkill({
      id: 'silent',
      name: 'silent-skill',
      triggers: { matches: ['https://example.com/*'], autoRun: 'silent' },
    })
    const askSkill = makeSkill({
      id: 'ask',
      name: 'ask-skill',
      triggers: { matches: ['https://example.com/*'], autoRun: 'ask' },
    })
    expect(resolveSkillInvocationPolicy(silentSkill).autoRun).toBe('silent')
    expect(resolveSkillInvocationPolicy(askSkill).autoRun).toBe('ask')
  })

  it('filters skills by intent (agent / manual / auto) and matches URLs exclusively via RULES', () => {
    const manualOnly = makeSkill({
      id: 'manual-only',
      name: 'manual-only',
      source: { type: 'remote', uri: 'git://manual-only.skill.md', filename: 'manual-only.skill.md' },
      triggers: { matches: ['https://ignored-yaml.example.com/*'], allowManual: true, allowAgentSelect: false, autoRun: 'off' },
    })
    const agentOnly = makeSkill({
      id: 'agent-only',
      name: 'agent-only',
      source: { type: 'remote', uri: 'git://agent-only.skill.md', filename: 'agent-only.skill.md' },
      triggers: { allowManual: false, allowAgentSelect: true, autoRun: 'off' },
    })
    const autoSilent = makeSkill({
      id: 'auto-silent',
      name: 'auto-silent',
      source: { type: 'remote', uri: 'git://auto-silent.skill.md', filename: 'auto-silent.skill.md' },
      triggers: { matches: ['https://ignored-yaml.example.com/*'], keywords: ['auto'], allowManual: true, allowAgentSelect: true, autoRun: 'silent' },
    })

    const all = [manualOnly, agentOnly, autoSilent]
    const skillRules = [
      { script: 'manual-only.skill.md', wildcard: 'https://example.com/*', targetType: 'skill' as const, enabled: true },
      { script: 'agent-only.skill.md', wildcard: 'https://example.com/*', targetType: 'skill' as const, enabled: true },
      { script: 'auto-silent.skill.md', wildcard: 'https://example.com/*', targetType: 'skill' as const, enabled: true },
    ]

    // YAML triggers.matches are ignored — only RULES trigger URL matching
    expect(matchSkillsForContext(all, { url: 'https://ignored-yaml.example.com/page', intent: 'agent', skillRules })).toEqual([])
    expect(matchSkillsForContext(all, { url: 'https://example.com/page', intent: 'agent', skillRules }).map((m) => m.skill.id)).toEqual(['agent-only', 'auto-silent'])
    expect(filterManualSkills(all).map((s) => s.id)).toEqual(['auto-silent', 'manual-only'])
    // Auto intent requires RULES URL match (keywords alone do not trigger auto-run)
    expect(matchSkillsForContext(all, { userText: 'auto', intent: 'auto', skillRules })).toEqual([])
    expect(matchSkillsForContext(all, { url: 'https://example.com/page', intent: 'auto', skillRules }).map((m) => m.skill.id)).toEqual(['auto-silent'])
  })
})
