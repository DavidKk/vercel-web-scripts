/**
 * Background handlers for Agent Skills:
 * list, read, toggle, upsert (remote Gist or local draft), sync, and contextual URL/keyword matching.
 */

import { fetchWithServiceAuth } from '@ext/shared/extension-auth'
import { loadAllSkillRules } from '@ext/shared/extension-storage'
import { deleteLocalSkillDraft, loadMergedSkills, saveLocalSkillDraft, setSkillEnabledFlag, syncRemoteSkillsForEnabledServices } from '@ext/shared/extension-storage/skills-cache'
import { resolveWritableTargetService } from '@ext/shared/resolve-target-service'
import { formatSecretFindings, hasBlockingSecrets, maskSensitiveTokens, scanContentForSecrets } from '@shared/security/secret-rules'
import { isStrictSemverVersion } from '@shared/semver-compare'
import { isManagedSkillFilename, toManagedSkillFilename } from '@shared/skills/filenames'
import { buildSkillsSystemPrompt, matchSkillsForContext, resolveSkillInvocationPolicy, type SkillMatchIntent } from '@shared/skills/matcher'
import { parseSkillMarkdown } from '@shared/skills/parser'
import type { SkillPromptInjectionMode } from '@shared/skills/types'

export type AgentSkillToolResult = { ok: true; data?: unknown } | { ok: false; error: string }

let lastRemoteSkillSyncAt = 0

export async function handleAgentSkillsList(): Promise<AgentSkillToolResult> {
  const cachedFirst = await loadMergedSkills().catch(() => [])
  const hasCachedCustom = cachedFirst.some((s) => s.source.type !== 'builtin')
  const syncStale = Date.now() - lastRemoteSkillSyncAt > 15_000
  if (!hasCachedCustom || syncStale) {
    lastRemoteSkillSyncAt = Date.now()
    if (hasCachedCustom) {
      // Return cached custom skills immediately for sub-10ms `/` UI response while refreshing in background
      void syncRemoteSkillsForEnabledServices().catch(() => undefined)
    } else {
      await Promise.race([syncRemoteSkillsForEnabledServices().catch(() => undefined), new Promise<void>((resolve) => setTimeout(resolve, 2_500))])
    }
  }
  const skills = hasCachedCustom ? cachedFirst : await loadMergedSkills()
  const builtin = skills.filter((s) => s.source.type === 'builtin')
  const custom = skills.filter((s) => s.source.type !== 'builtin')
  const fmt = (s: (typeof skills)[number]) => `${s.name}${s.enabled ? '' : ' (disabled)'}`
  const summaryParts = [`${skills.length} skill(s) total.`]
  if (builtin.length > 0) summaryParts.push(`Built-in (${builtin.length}): ${builtin.map(fmt).join(', ')}.`)
  summaryParts.push(custom.length > 0 ? `Custom/Remote (${custom.length}): ${custom.map(fmt).join(', ')}.` : 'Custom/Remote (0): none.')
  return {
    ok: true,
    data: {
      count: skills.length,
      summary: summaryParts.join(' '),
      skills: skills.map((s) => {
        const policy = resolveSkillInvocationPolicy(s)
        return {
          id: s.id,
          name: s.name,
          description: s.description,
          version: s.version,
          sourceType: s.source.type,
          filename: s.source.filename,
          scriptKey: s.source.scriptKey,
          enabled: s.enabled,
          readOnly: Boolean(s.readOnly),
          triggers: s.triggers,
          allowManual: policy.allowManual,
          allowAgentSelect: policy.allowAgentSelect,
          autoRun: policy.autoRun,
        }
      }),
    },
  }
}

/**
 * Read a specific Skill's full Markdown source by ID or filename (including uninstalled cached remote skills for source inspection).
 * @param details Lookup query (`id` and/or `filename`)
 * @returns Matching skill descriptor with sensitive tokens masked, or an error object
 */
export async function handleAgentSkillsGet(details: { id?: string; filename?: string }): Promise<AgentSkillToolResult> {
  const skills = await loadMergedSkills({ includeUninstalled: true })
  const id = typeof details.id === 'string' ? details.id.trim() : ''
  const filename = typeof details.filename === 'string' ? details.filename.trim() : ''
  const query = id || filename
  const queryStem = query.replace(/\.skill\.md$/i, '').toLowerCase()
  const found = skills.find((s) => {
    const fn = (s.source.filename ?? '').toLowerCase()
    const fnStem = fn.replace(/\.skill\.md$/i, '')
    return (
      (id && s.id === id) ||
      (filename && s.source.filename === filename) ||
      (id && s.name === id) ||
      (query && fn === query.toLowerCase()) ||
      (queryStem && (s.name.toLowerCase() === queryStem || (fnStem && fnStem === queryStem)))
    )
  })
  if (!found) {
    return { ok: false, error: `Skill not found: ${id || filename || '(empty)'}` }
  }
  return {
    ok: true,
    data: {
      ...found,
      ...(typeof found.content === 'string' ? { content: maskSensitiveTokens(found.content) } : {}),
      ...(typeof found.body === 'string' ? { body: maskSensitiveTokens(found.body) } : {}),
    },
  }
}

export async function handleAgentSkillsToggle(details: { id?: string; enabled?: boolean }): Promise<AgentSkillToolResult> {
  const rawId = typeof details.id === 'string' ? details.id.trim() : ''
  if (!rawId || typeof details.enabled !== 'boolean') {
    return { ok: false, error: 'Missing required parameters: id and boolean enabled.' }
  }
  let targetId = rawId
  if (!rawId.startsWith('remote:') && !rawId.startsWith('local:') && !rawId.startsWith('builtin:')) {
    const skills = await loadMergedSkills().catch(() => [])
    const stem = rawId.replace(/\.skill\.md$/i, '').toLowerCase()
    const matched = skills.find((s) => {
      const fn = (s.source.filename ?? '').toLowerCase()
      const fnStem = fn.replace(/\.skill\.md$/i, '')
      return s.id === rawId || fn === rawId.toLowerCase() || (stem && (fnStem === stem || s.name.toLowerCase() === stem))
    })
    if (matched) {
      targetId = matched.id
    }
  }
  await setSkillEnabledFlag(targetId, details.enabled)
  return { ok: true, data: { id: targetId, enabled: details.enabled } }
}

/**
 * Ensure a `SKILL.md` document begins with valid YAML frontmatter (`name`, `description`, `triggers.autoRun`)
 * when an LLM omits frontmatter and starts directly with `# Heading`.
 * @param rawContent Raw markdown provided to `ext_skills_upsert`
 * @param fallbackLabel Filename or ID stem used if no heading name is found
 * @returns Normalized `SKILL.md` content guaranteed to start with `---` YAML frontmatter
 */
export function ensureSkillMarkdownFrontmatter(rawContent: string, fallbackLabel: string): string {
  const trimmed = rawContent.trimStart()
  if (trimmed.startsWith('---\n') || trimmed.startsWith('---\r\n')) {
    return rawContent
  }
  const cleanStem =
    fallbackLabel
      .replace(/^local:/i, '')
      .replace(/\.skill\.md$/i, '')
      .replace(/\.md$/i, '')
      .trim() || 'custom-skill'
  const headingMatch = /^#\s+([^\r\n]+)/m.exec(trimmed)
  const rawDescLines = trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#') && !l.startsWith('```') && !l.startsWith('---'))
  const description = (rawDescLines[0] ?? headingMatch?.[1] ?? `Agent skill ${cleanStem}`).replace(/["\r\n]/g, ' ').slice(0, 180)
  const frontmatter = ['---', `name: ${cleanStem}`, `description: "${description}"`, 'version: 1.0.0', 'triggers:', '  autoRun: ask', '---', ''].join('\n')
  return `${frontmatter}\n${trimmed}`
}

export async function handleAgentSkillsUpsert(details: {
  id?: string
  scriptKey?: string
  filename?: string
  content?: string
  target?: 'remote' | 'local'
}): Promise<AgentSkillToolResult> {
  const rawContent = typeof details.content === 'string' ? details.content : ''
  if (!rawContent.trim()) {
    return { ok: false, error: 'Skill content (SKILL.md) cannot be empty.' }
  }

  const label = details.filename?.trim() || details.id?.trim() || 'custom.skill.md'
  const content = ensureSkillMarkdownFrontmatter(rawContent, label)
  const secretFindings = scanContentForSecrets(label, content)
  if (hasBlockingSecrets(secretFindings)) {
    return {
      ok: false,
      error: `Blocked saving skill "${label}": potential plaintext secret detected.\n${formatSecretFindings(secretFindings)}`,
    }
  }

  // Local draft path (offline or explicit local)
  if (details.target === 'local') {
    const id = details.id?.trim() || `local:${Date.now().toString(36)}`
    const saved = await saveLocalSkillDraft(id, content)
    return { ok: true, data: saved }
  }

  // Default: persist to a writable Personal server (`*.skill.md`)
  const resolvedTarget = await resolveWritableTargetService(details.scriptKey)
  if (!resolvedTarget.ok) {
    if (details.target !== 'remote' && (resolvedTarget.reason === 'no_service' || resolvedTarget.reason === 'readonly_only')) {
      const id = details.id?.trim() || `local:${Date.now().toString(36)}`
      const saved = await saveLocalSkillDraft(id, content)
      const note =
        resolvedTarget.reason === 'readonly_only'
          ? 'Connected Team server is read-only; saved as local draft in this browser.'
          : 'No remote service configured; saved as local draft.'
      return { ok: true, data: { ...saved, note } }
    }
    return { ok: false, error: resolvedTarget.error }
  }
  const { service, reroutedFromTeam, originalScriptKey } = resolvedTarget

  const rawFilename = details.filename?.trim() || ''
  const filename = isManagedSkillFilename(rawFilename) ? rawFilename : toManagedSkillFilename(rawFilename || `skill-${Date.now().toString(36)}`)

  try {
    const res = await fetchWithServiceAuth(service, `/api/v1/skills/${encodeURIComponent(filename)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content }),
    })
    if (res.status === 401) {
      return { ok: false, error: `Not signed in to ${service.baseUrl}. Sign in to the web workspace first or save as a local draft.` }
    }
    if (!res.ok) {
      const text = await res.text().catch(() => res.statusText)
      return { ok: false, error: `Failed to save skill "${filename}" (HTTP ${res.status}): ${maskSensitiveTokens(text).slice(0, 300)}` }
    }

    const parsed = parseSkillMarkdown(content)
    let publishedStable = false
    if (parsed.version && isStrictSemverVersion(parsed.version)) {
      const otaRes = await fetchWithServiceAuth(service, `/api/v1/skills/${encodeURIComponent(filename)}/ota`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'publish-stable' }),
      }).catch(() => null)
      publishedStable = Boolean(otaRes?.ok)
    }

    await syncRemoteSkillsForEnabledServices().catch(() => undefined)
    return {
      ok: true,
      data: {
        scriptKey: service.scriptKey,
        filename,
        saved: true,
        publishedStable,
        target: 'remote',
        ...(reroutedFromTeam ? { reroutedToPersonal: true, originalScriptKey } : {}),
      },
    }
  } catch (error) {
    return { ok: false, error: maskSensitiveTokens(error instanceof Error ? error.message : String(error)) }
  }
}

export async function handleAgentSkillsDelete(details: { id?: string; scriptKey?: string; filename?: string }): Promise<AgentSkillToolResult> {
  const id = typeof details.id === 'string' ? details.id.trim() : ''
  if (id.startsWith('local:')) {
    const removed = await deleteLocalSkillDraft(id)
    return removed ? { ok: true, data: { id, deleted: true } } : { ok: false, error: `Local skill draft not found: ${id}` }
  }
  const filename = details.filename?.trim() || ''
  if (!isManagedSkillFilename(filename)) {
    return { ok: false, error: 'Invalid or missing remote skill filename.' }
  }
  const resolvedTarget = await resolveWritableTargetService(details.scriptKey)
  if (!resolvedTarget.ok) {
    return { ok: false, error: resolvedTarget.error }
  }
  const { service } = resolvedTarget
  try {
    const res = await fetchWithServiceAuth(service, `/api/v1/skills/${encodeURIComponent(filename)}`, {
      method: 'DELETE',
    })
    if (!res.ok) {
      return { ok: false, error: `Failed to delete remote skill "${filename}" (HTTP ${res.status}).` }
    }
    await syncRemoteSkillsForEnabledServices().catch(() => undefined)
    return { ok: true, data: { filename, deleted: true } }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}

export async function handleAgentSkillsSync(): Promise<AgentSkillToolResult> {
  const result = await syncRemoteSkillsForEnabledServices()
  const skills = await loadMergedSkills()
  return { ok: true, data: { ...result, totalCount: skills.length } }
}

export async function handleAgentSkillsMatch(details: {
  url?: string
  userText?: string
  toolNames?: string[]
  mode?: SkillPromptInjectionMode
  maxMatched?: number
  intent?: SkillMatchIntent
}): Promise<AgentSkillToolResult> {
  const [skills, skillRules] = await Promise.all([loadMergedSkills(), loadAllSkillRules()])
  const matched = matchSkillsForContext(skills, {
    url: details.url,
    userText: details.userText,
    toolNames: details.toolNames,
    maxMatched: details.maxMatched ?? 3,
    intent: details.intent ?? 'agent',
    skillRules,
  })
  const prompt = buildSkillsSystemPrompt(matched, details.mode ?? 'compact')
  return {
    ok: true,
    data: {
      prompt,
      matched: matched.map((item) => {
        const policy = resolveSkillInvocationPolicy(item.skill)
        return {
          id: item.skill.id,
          name: item.skill.name,
          description: item.skill.description,
          sourceType: item.skill.source.type,
          filename: item.skill.source.filename,
          score: item.score,
          reasons: item.reasons,
          allowManual: policy.allowManual,
          allowAgentSelect: policy.allowAgentSelect,
          autoRun: policy.autoRun,
        }
      }),
    },
  }
}
