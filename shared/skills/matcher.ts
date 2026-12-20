/**
 * Contextual Skill matcher & prompt builder.
 * Ranks Skills by URL `@match` patterns, keyword hits, required tool overlap, and `alwaysInclude`,
 * then injects either compact hints (in-page pill / small models) or full SKILL.md bodies (Sidepanel).
 */

import { matchUrlPattern } from '@shared/url-pattern-match'

import { parseSkillMarkdown } from './parser'
import type { SkillAutoRunMode, SkillDescriptor, SkillPromptInjectionMode, SkillTriggerSpec } from './types'

export type SkillMatchIntent = 'agent' | 'manual' | 'auto'

export interface ResolvedSkillInvocationPolicy {
  allowManual: boolean
  allowAgentSelect: boolean
  autoRun: SkillAutoRunMode
}

export interface SkillUrlRuleEntry {
  script?: string
  wildcard?: string
  targetType?: 'script' | 'skill'
  enabled?: boolean
}

export interface SkillMatchContext {
  url?: string
  userText?: string
  toolNames?: string[]
  maxMatched?: number
  /** Defaults to `'agent'` (passive selection during chat). */
  intent?: SkillMatchIntent
  /** Authoritative `RULES` rows (`targetType === 'skill'`). Skills match URLs exclusively via RULES. */
  skillRules?: readonly SkillUrlRuleEntry[]
}

export interface MatchedSkillResult {
  skill: SkillDescriptor
  score: number
  reasons: string[]
}

function getEffectiveTriggers(skill: SkillDescriptor): SkillTriggerSpec | undefined {
  if (skill.triggers) return skill.triggers
  if (skill.content) return parseSkillMarkdown(skill.content).triggers
  return undefined
}

function getSkillBody(skill: SkillDescriptor): string {
  if (skill.body?.trim()) return skill.body.trim()
  return parseSkillMarkdown(skill.content).body
}

/**
 * Resolve effective invocation policy for a Skill (respects configured values directly with no downgrade).
 */
export function resolveSkillInvocationPolicy(skill: SkillDescriptor): ResolvedSkillInvocationPolicy {
  const triggers = getEffectiveTriggers(skill)
  const autoRun: SkillAutoRunMode = triggers?.autoRun === 'ask' || triggers?.autoRun === 'silent' ? triggers.autoRun : 'off'
  return {
    allowManual: triggers?.allowManual !== false,
    allowAgentSelect: triggers?.allowAgentSelect !== false,
    autoRun,
  }
}

/**
 * List enabled Skills that allow explicit `/` selection, filtered by query text.
 */
export function filterManualSkills(skills: SkillDescriptor[], query = ''): SkillDescriptor[] {
  const q = query.trim().toLowerCase()
  return skills
    .filter((skill) => {
      if (!skill.enabled) return false
      if (!resolveSkillInvocationPolicy(skill).allowManual) return false
      if (!q) return true
      const triggers = getEffectiveTriggers(skill)
      return skill.name.toLowerCase().includes(q) || skill.description.toLowerCase().includes(q) || (triggers?.keywords ?? []).some((kw) => kw.toLowerCase().includes(q))
    })
    .sort((a, b) => a.name.localeCompare(b.name))
}

/**
 * Score and return matching enabled Skills for the current tab URL, user request, and available tools.
 * @param skills Available Skill descriptors
 * @param context Active matching context
 */
export function matchSkillsForContext(skills: SkillDescriptor[], context: SkillMatchContext): MatchedSkillResult[] {
  const maxMatched = context.maxMatched ?? 3
  const url = context.url?.trim() || ''
  const queryLower = (context.userText ?? '').toLowerCase()
  const toolSet = new Set((context.toolNames ?? []).map((name) => name.toLowerCase()))

  const scored: MatchedSkillResult[] = []

  for (const skill of skills) {
    if (!skill.enabled) continue

    const intent = context.intent ?? 'agent'
    const policy = resolveSkillInvocationPolicy(skill)
    if (intent === 'agent' && !policy.allowAgentSelect) continue
    if (intent === 'manual' && !policy.allowManual) continue
    if (intent === 'auto' && policy.autoRun === 'off') continue

    const triggers = getEffectiveTriggers(skill)
    let score = 0
    const reasons: string[] = []

    // 1. Always-include baseline Skills (e.g. concise core workflow meta-Skill)
    if (triggers?.alwaysInclude) {
      score += 5
      reasons.push('alwaysInclude')
    }

    // 2. URL matching for Skills uses `RULES` (`targetType === 'skill'`) exclusively — never `triggers.matches`
    if (url && context.skillRules?.length) {
      const skillFile = skill.source.filename?.trim() || ''
      const skillName = skill.name.trim()
      const urlMatched = context.skillRules.some((rule) => {
        if (rule.enabled === false || !rule.wildcard) return false
        const target = rule.script?.trim() || ''
        if (!target) return false
        const isSkillTarget = rule.targetType === 'skill' || /\.skill\.md$/i.test(target)
        if (!isSkillTarget) return false
        if (target !== skillFile && target !== skillName) return false
        try {
          return matchUrlPattern(rule.wildcard, url)
        } catch {
          return false
        }
      })
      if (urlMatched) {
        score += 50
        reasons.push('url')
      }
    }

    // 3. Keyword overlap against user prompt
    if (queryLower && triggers?.keywords?.length) {
      for (const kw of triggers.keywords) {
        const needle = kw.trim().toLowerCase()
        if (needle && queryLower.includes(needle)) {
          score += 12
          reasons.push(`keyword:${kw}`)
        }
      }
    }

    // 4. Skill name / description token match against user prompt
    if (queryLower) {
      const nameLower = skill.name.toLowerCase()
      if (nameLower && queryLower.includes(nameLower)) {
        score += 15
        reasons.push('name')
      }
    }

    // 5. Required tool availability overlap
    if (toolSet.size > 0 && triggers?.requiredTools?.length) {
      for (const reqTool of triggers.requiredTools) {
        if (toolSet.has(reqTool.toLowerCase())) {
          score += 10
          reasons.push(`tool:${reqTool}`)
        }
      }
    }

    if (intent === 'auto' && !reasons.includes('url')) {
      continue
    }

    if (score > 0) {
      scored.push({ skill, score, reasons })
    }
  }

  return scored.sort((a, b) => b.score - a.score || a.skill.name.localeCompare(b.skill.name)).slice(0, maxMatched)
}

/**
 * Format matched Skills into a concise system prompt appendix.
 * @param matched Ranked matched Skills
 * @param mode `compact` for In-Page Pill / short turns, `full` for Sidepanel / complex tasks
 */
export function buildSkillsSystemPrompt(matched: MatchedSkillResult[], mode: SkillPromptInjectionMode = 'full'): string {
  if (matched.length === 0) {
    return ''
  }

  if (mode === 'compact') {
    const lines = matched.map(({ skill }) => {
      const triggers = getEffectiveTriggers(skill)
      const hint = skill.compactHint?.trim() || skill.description.trim() || getSkillBody(skill).slice(0, 200)
      const deps: string[] = []
      if (triggers?.scripts?.length) deps.push(`scripts: ${triggers.scripts.join(', ')}`)
      if (triggers?.requiredTools?.length) deps.push(`tools: ${triggers.requiredTools.join(', ')}`)
      if (triggers?.mcpServers?.length) deps.push(`mcp: ${triggers.mcpServers.join(', ')}`)
      return `- **${skill.name}**: ${hint}${deps.length ? ` (${deps.join('; ')})` : ''}`
    })
    return ['Active Skills (compact):', ...lines].join('\n')
  }

  const sections = matched.map(({ skill }) => {
    const triggers = getEffectiveTriggers(skill)
    const depLines: string[] = []
    if (triggers?.scripts?.length) depLines.push(`Related scripts: ${triggers.scripts.join(', ')}`)
    if (triggers?.requiredTools?.length) depLines.push(`Expected tools: ${triggers.requiredTools.join(', ')}`)
    if (triggers?.mcpServers?.length) depLines.push(`MCP servers: ${triggers.mcpServers.join(', ')}`)
    const header = `### Skill: ${skill.name}${skill.version ? ` (v${skill.version})` : ''}`
    return [header, skill.description, depLines.length ? depLines.join('\n') : '', getSkillBody(skill)].filter(Boolean).join('\n\n')
  })

  return ['Active Skills for this task (follow these workflows when relevant):', ...sections].join('\n\n')
}
