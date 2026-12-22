/**
 * Background handlers for Agent Skills:
 * list, read, toggle, upsert (remote Gist or local draft), sync, and contextual URL/keyword matching.
 */

import { ensureExtensionServicesState, loadAllSkillRules } from '@ext/shared/extension-storage'
import { deleteLocalSkillDraft, loadMergedSkills, saveLocalSkillDraft, setSkillEnabledFlag, syncRemoteSkillsForEnabledServices } from '@ext/shared/extension-storage/skills-cache'
import { formatSecretFindings, hasBlockingSecrets, maskSensitiveTokens, scanContentForSecrets } from '@shared/security/secret-rules'
import { isManagedSkillFilename, toManagedSkillFilename } from '@shared/skills/filenames'
import { buildSkillsSystemPrompt, matchSkillsForContext, resolveSkillInvocationPolicy, type SkillMatchIntent } from '@shared/skills/matcher'
import type { SkillPromptInjectionMode } from '@shared/skills/types'

export type AgentSkillToolResult = { ok: true; data?: unknown } | { ok: false; error: string }

async function resolveTargetService(scriptKey?: string): Promise<{ baseUrl: string; scriptKey: string } | null> {
  const state = await ensureExtensionServicesState()
  const enabled = state.services.filter((s) => s.enabled !== false && s.baseUrl.trim() && s.scriptKey.trim())
  if (enabled.length === 0) return null
  const normalized = scriptKey?.trim()
  const found = normalized ? enabled.find((s) => s.scriptKey.trim() === normalized) : enabled[0]
  if (!found) return null
  return {
    baseUrl: found.baseUrl.trim().replace(/\/+$/, ''),
    scriptKey: found.scriptKey.trim(),
  }
}

export async function handleAgentSkillsList(): Promise<AgentSkillToolResult> {
  const skills = await loadMergedSkills()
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

export async function handleAgentSkillsGet(details: { id?: string; filename?: string }): Promise<AgentSkillToolResult> {
  const skills = await loadMergedSkills()
  const id = typeof details.id === 'string' ? details.id.trim() : ''
  const filename = typeof details.filename === 'string' ? details.filename.trim() : ''
  const found = skills.find((s) => (id && s.id === id) || (filename && s.source.filename === filename) || (id && s.name === id))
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
  const id = typeof details.id === 'string' ? details.id.trim() : ''
  if (!id || typeof details.enabled !== 'boolean') {
    return { ok: false, error: 'Missing required parameters: id and boolean enabled.' }
  }
  await setSkillEnabledFlag(id, details.enabled)
  return { ok: true, data: { id, enabled: details.enabled } }
}

export async function handleAgentSkillsUpsert(details: {
  id?: string
  scriptKey?: string
  filename?: string
  content?: string
  target?: 'remote' | 'local'
}): Promise<AgentSkillToolResult> {
  const content = typeof details.content === 'string' ? details.content : ''
  if (!content.trim()) {
    return { ok: false, error: 'Skill content (SKILL.md) cannot be empty.' }
  }

  const label = details.filename?.trim() || details.id?.trim() || 'SKILL.md'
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

  // Default: persist to server/edge Gist (`*.skill.md`)
  const service = await resolveTargetService(details.scriptKey)
  if (!service) {
    // Graceful fallback to local draft when no service is connected
    const id = details.id?.trim() || `local:${Date.now().toString(36)}`
    const saved = await saveLocalSkillDraft(id, content)
    return { ok: true, data: { ...saved, note: 'No remote service configured; saved as local draft.' } }
  }

  const rawFilename = details.filename?.trim() || ''
  const filename = isManagedSkillFilename(rawFilename) ? rawFilename : toManagedSkillFilename(rawFilename || `skill-${Date.now().toString(36)}`)

  try {
    const res = await fetch(`${service.baseUrl}/api/v1/skills/${encodeURIComponent(filename)}`, {
      method: 'PUT',
      credentials: 'include',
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

    await syncRemoteSkillsForEnabledServices().catch(() => undefined)
    return { ok: true, data: { scriptKey: service.scriptKey, filename, saved: true, target: 'remote' } }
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
  const service = await resolveTargetService(details.scriptKey)
  if (!service) {
    return { ok: false, error: 'No enabled service configured.' }
  }
  try {
    const res = await fetch(`${service.baseUrl}/api/v1/skills/${encodeURIComponent(filename)}`, {
      method: 'DELETE',
      credentials: 'include',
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
