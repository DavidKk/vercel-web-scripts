/**
 * Lightweight, zero-dependency SKILL.md frontmatter parser (aligned with Yggdrasil).
 * Supports scalar values, inline JSON/YAML arrays, nested `triggers:` blocks, and `- item` lists.
 */

import type { ParsedSkillMd, SkillAutoRunMode, SkillExecutionScope, SkillTriggerSpec } from './types'

function stripQuotes(value: string): string {
  const trimmed = value.trim()
  if ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'"))) {
    return trimmed.slice(1, -1)
  }
  return trimmed
}

function parseInlineArray(raw: string): string[] {
  const inner = raw.trim().slice(1, -1).trim()
  if (!inner) return []
  return inner
    .split(',')
    .map((item) => stripQuotes(item))
    .filter(Boolean)
}

function parseBool(value: unknown): boolean | undefined {
  if (typeof value === 'boolean') return value
  if (typeof value === 'string') {
    const lower = value.trim().toLowerCase()
    if (lower === 'true') return true
    if (lower === 'false') return false
  }
  return undefined
}

function parseAutoRun(value: unknown): SkillAutoRunMode | undefined {
  if (typeof value !== 'string') return undefined
  const lower = value.trim().toLowerCase()
  if (lower === 'off' || lower === 'ask' || lower === 'silent') {
    return lower
  }
  return undefined
}

function asStringArray(value: unknown): string[] | undefined {
  if (Array.isArray(value)) {
    const list = value.map((item) => String(item).trim()).filter(Boolean)
    return list.length > 0 ? list : undefined
  }
  if (typeof value === 'string' && value.trim()) {
    return value
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  }
  return undefined
}

/**
 * Parse a simple YAML frontmatter block into a nested JS object.
 */
function parseFrontmatterYaml(block: string): Record<string, unknown> {
  const root: Record<string, unknown> = {}
  const lines = block.replace(/\r\n/g, '\n').split('\n')
  let currentSection: Record<string, unknown> | null = null
  let currentListTarget: { container: Record<string, unknown>; key: string; items: string[] } | null = null

  const flushList = (): void => {
    if (currentListTarget) {
      currentListTarget.container[currentListTarget.key] = currentListTarget.items
      currentListTarget = null
    }
  }

  for (const rawLine of lines) {
    if (!rawLine.trim() || rawLine.trim().startsWith('#')) {
      continue
    }

    const indent = rawLine.length - rawLine.trimStart().length
    const trimmed = rawLine.trim()

    // List item (`- value`)
    if (trimmed.startsWith('- ')) {
      if (currentListTarget) {
        currentListTarget.items.push(stripQuotes(trimmed.slice(2)))
      }
      continue
    }

    const colonIdx = trimmed.indexOf(':')
    if (colonIdx <= 0) {
      continue
    }

    flushList()

    const key = trimmed.slice(0, colonIdx).trim()
    const rawValue = trimmed.slice(colonIdx + 1).trim()
    const target = indent > 0 && currentSection ? currentSection : root

    if (indent === 0) {
      currentSection = null
    }

    if (!rawValue) {
      // Nested section or upcoming list
      if (indent === 0 && key === 'triggers') {
        const section: Record<string, unknown> = {}
        root[key] = section
        currentSection = section
      } else {
        currentListTarget = { container: target, key, items: [] }
      }
      continue
    }

    if (rawValue.startsWith('[') && rawValue.endsWith(']')) {
      target[key] = parseInlineArray(rawValue)
    } else if (rawValue.toLowerCase() === 'true') {
      target[key] = true
    } else if (rawValue.toLowerCase() === 'false') {
      target[key] = false
    } else {
      target[key] = stripQuotes(rawValue)
    }
  }

  flushList()
  return root
}

/**
 * Parse a SKILL.md document into structured metadata, triggers, and markdown body.
 * @param markdown Raw SKILL.md text
 */
export function parseSkillMarkdown(markdown: string): ParsedSkillMd {
  const normalized = (markdown ?? '').replace(/\r\n/g, '\n')
  const match = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(normalized)

  if (!match) {
    const firstHeading = /^#\s+(.+)$/m.exec(normalized)?.[1]?.trim() ?? 'Untitled Skill'
    return {
      name: firstHeading,
      description: '',
      body: normalized.trim(),
      metadata: {},
    }
  }

  const metadata = parseFrontmatterYaml(match[1] ?? '')
  const body = (match[2] ?? '').trim()

  const rawTriggers = metadata.triggers && typeof metadata.triggers === 'object' && !Array.isArray(metadata.triggers) ? (metadata.triggers as Record<string, unknown>) : undefined
  let triggers: SkillTriggerSpec | undefined
  if (rawTriggers) {
    const scopeRaw = typeof rawTriggers.scope === 'string' ? rawTriggers.scope.trim().toLowerCase() : undefined
    const scope: SkillExecutionScope | undefined = scopeRaw === 'page' || scopeRaw === 'global' ? scopeRaw : undefined
    triggers = {
      ...(scope ? { scope } : {}),
      ...(asStringArray(rawTriggers.matches) ? { matches: asStringArray(rawTriggers.matches) } : {}),
      ...(asStringArray(rawTriggers.keywords) ? { keywords: asStringArray(rawTriggers.keywords) } : {}),
      ...(asStringArray(rawTriggers.requiredTools) ? { requiredTools: asStringArray(rawTriggers.requiredTools) } : {}),
      ...(asStringArray(rawTriggers.scripts) ? { scripts: asStringArray(rawTriggers.scripts) } : {}),
      ...(asStringArray(rawTriggers.mcpServers) ? { mcpServers: asStringArray(rawTriggers.mcpServers) } : {}),
      ...(parseBool(rawTriggers.alwaysInclude) !== undefined ? { alwaysInclude: parseBool(rawTriggers.alwaysInclude) } : {}),
      ...(parseBool(rawTriggers.allowManual) !== undefined ? { allowManual: parseBool(rawTriggers.allowManual) } : {}),
      ...(parseBool(rawTriggers.allowAgentSelect) !== undefined ? { allowAgentSelect: parseBool(rawTriggers.allowAgentSelect) } : {}),
      ...(parseAutoRun(rawTriggers.autoRun) !== undefined ? { autoRun: parseAutoRun(rawTriggers.autoRun) } : {}),
    }
  }

  return {
    name: typeof metadata.name === 'string' && metadata.name.trim() ? metadata.name.trim() : 'Untitled Skill',
    description: typeof metadata.description === 'string' ? metadata.description.trim() : '',
    ...(typeof metadata.version === 'string' && metadata.version.trim() ? { version: metadata.version.trim() } : {}),
    ...(typeof metadata.compactHint === 'string' && metadata.compactHint.trim() ? { compactHint: metadata.compactHint.trim() } : {}),
    body,
    ...(triggers ? { triggers } : {}),
    metadata,
  }
}

/**
 * Serialize a Skill descriptor back into canonical SKILL.md format.
 */
export function buildSkillMarkdown(input: { name: string; description: string; version?: string; compactHint?: string; triggers?: SkillTriggerSpec; body: string }): string {
  const lines: string[] = ['---', `name: ${input.name.trim()}`]
  if (input.description.trim()) {
    lines.push(`description: ${input.description.trim()}`)
  }
  if (input.version?.trim()) {
    lines.push(`version: ${input.version.trim()}`)
  }
  if (input.compactHint?.trim()) {
    lines.push(`compactHint: ${input.compactHint.trim()}`)
  }

  const t = input.triggers
  const hasTriggerContent = Boolean(
    t &&
    (t.scope ||
      t.matches?.length ||
      t.keywords?.length ||
      t.requiredTools?.length ||
      t.scripts?.length ||
      t.mcpServers?.length ||
      t.alwaysInclude ||
      t.allowManual !== undefined ||
      t.allowAgentSelect !== undefined ||
      t.autoRun !== undefined)
  )
  if (t && hasTriggerContent) {
    lines.push('triggers:')
    if (t.scope) lines.push(`  scope: ${t.scope}`)
    if (t.alwaysInclude) lines.push('  alwaysInclude: true')
    if (t.allowManual !== undefined) lines.push(`  allowManual: ${t.allowManual}`)
    if (t.allowAgentSelect !== undefined) lines.push(`  allowAgentSelect: ${t.allowAgentSelect}`)
    if (t.autoRun !== undefined) lines.push(`  autoRun: ${t.autoRun}`)
    const writeList = (key: string, items?: string[]): void => {
      if (!items || items.length === 0) return
      lines.push(`  ${key}:`)
      for (const item of items) {
        lines.push(`    - ${JSON.stringify(item)}`)
      }
    }
    writeList('matches', t.matches)
    writeList('keywords', t.keywords)
    writeList('requiredTools', t.requiredTools)
    writeList('scripts', t.scripts)
    writeList('mcpServers', t.mcpServers)
  }

  lines.push('---', '', input.body.trim(), '')
  return lines.join('\n')
}
