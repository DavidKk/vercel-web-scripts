/**
 * Extension-side thin cache, device-local enabled toggles, and optional local draft store
 * for Skills. The backing Gist / server (`*.skill.md`) remains the Single Source of Truth.
 */

import { isManagedSkillFilename } from '@shared/skills/filenames'
import { parseSkillMarkdown } from '@shared/skills/parser'
import { BUILTIN_SKILLS } from '@shared/skills/presets'
import type { SkillDescriptor, SkillTriggerSpec } from '@shared/skills/types'

import { fetchWithServiceAuth } from '../extension-auth'
import { ensureExtensionServicesState } from './services-state'

export const SKILLS_CACHE_STORAGE_PREFIX = 'vws_skills_cache:'
export const SKILLS_LOCAL_STORAGE_KEY = 'vws.agent.skills.local.v1'
export const SKILLS_ENABLED_STORAGE_KEY = 'vws.agent.skills.enabled.v1'

interface CachedRemoteSkillEntry {
  filename: string
  name: string
  description: string
  version?: string
  compactHint?: string
  triggers?: SkillTriggerSpec
  content: string
}

interface SkillsCacheEnvelope {
  scope: string
  gistUpdatedAt: number
  syncedAt: number
  skills: CachedRemoteSkillEntry[]
}

interface StoredLocalSkill {
  id: string
  content: string
  updatedAt: number
}

function skillsCacheKey(scriptKey: string): string {
  return `${SKILLS_CACHE_STORAGE_PREFIX}${scriptKey.trim()}`
}

/**
 * Read the device-local enabled map (`skillId -> boolean`) from `chrome.storage.local`.
 * @returns Map of skill IDs to explicit enabled/disabled booleans
 */
export async function readSkillEnabledMap(): Promise<Record<string, boolean>> {
  try {
    const data = await chrome.storage.local.get(SKILLS_ENABLED_STORAGE_KEY)
    const raw = data?.[SKILLS_ENABLED_STORAGE_KEY]
    return raw && typeof raw === 'object' ? (raw as Record<string, boolean>) : {}
  } catch {
    return {}
  }
}

async function readEnabledMap(): Promise<Record<string, boolean>> {
  return readSkillEnabledMap()
}

/**
 * Set device-local enabled state for a Skill ID (builtin, remote, or local).
 */
export async function setSkillEnabledFlag(skillId: string, enabled: boolean): Promise<void> {
  const map = await readEnabledMap()
  map[skillId] = enabled
  await chrome.storage.local.set({ [SKILLS_ENABLED_STORAGE_KEY]: map })
}

/**
 * Load all local draft Skills stored inside `chrome.storage.local`.
 */
export async function loadLocalSkillDrafts(): Promise<SkillDescriptor[]> {
  try {
    const data = await chrome.storage.local.get(SKILLS_LOCAL_STORAGE_KEY)
    const raw = data?.[SKILLS_LOCAL_STORAGE_KEY]
    const list = Array.isArray(raw) ? (raw as StoredLocalSkill[]) : []
    const enabledMap = await readEnabledMap()
    return list
      .filter((item) => item && typeof item.id === 'string' && typeof item.content === 'string')
      .map((item) => {
        const parsed = parseSkillMarkdown(item.content)
        return {
          id: item.id,
          name: parsed.name,
          description: parsed.description,
          version: parsed.version,
          compactHint: parsed.compactHint,
          triggers: parsed.triggers,
          content: item.content,
          body: parsed.body,
          source: { type: 'local' as const, uri: `local://${item.id}` },
          enabled: enabledMap[item.id] !== false,
          updatedAt: item.updatedAt,
        }
      })
  } catch {
    return []
  }
}

/**
 * Create or update a local Skill draft in `chrome.storage.local`.
 */
export async function saveLocalSkillDraft(id: string, content: string): Promise<SkillDescriptor> {
  const data = await chrome.storage.local.get(SKILLS_LOCAL_STORAGE_KEY)
  const raw = data?.[SKILLS_LOCAL_STORAGE_KEY]
  const list: StoredLocalSkill[] = Array.isArray(raw) ? [...(raw as StoredLocalSkill[])] : []
  const now = Date.now()
  const idx = list.findIndex((item) => item.id === id)
  const record: StoredLocalSkill = { id, content, updatedAt: now }
  if (idx >= 0) {
    list[idx] = record
  } else {
    list.unshift(record)
  }
  await chrome.storage.local.set({ [SKILLS_LOCAL_STORAGE_KEY]: list })
  const parsed = parseSkillMarkdown(content)
  return {
    id,
    name: parsed.name,
    description: parsed.description,
    version: parsed.version,
    compactHint: parsed.compactHint,
    triggers: parsed.triggers,
    content,
    body: parsed.body,
    source: { type: 'local', uri: `local://${id}` },
    enabled: true,
    updatedAt: now,
  }
}

/**
 * Delete a local Skill draft by ID.
 */
export async function deleteLocalSkillDraft(id: string): Promise<boolean> {
  const data = await chrome.storage.local.get(SKILLS_LOCAL_STORAGE_KEY)
  const raw = data?.[SKILLS_LOCAL_STORAGE_KEY]
  const list: StoredLocalSkill[] = Array.isArray(raw) ? (raw as StoredLocalSkill[]) : []
  const next = list.filter((item) => item.id !== id)
  if (next.length === list.length) {
    return false
  }
  await chrome.storage.local.set({ [SKILLS_LOCAL_STORAGE_KEY]: next })
  return true
}

/**
 * Load cached remote Skills across all enabled scriptKeys.
 */
export async function loadCachedRemoteSkills(): Promise<SkillDescriptor[]> {
  const state = await ensureExtensionServicesState()
  const enabledServices = state.services.filter((s) => s.enabled !== false && s.scriptKey.trim())
  const seenScriptKeys = new Set<string>()
  const enabledMap = await readEnabledMap()
  const out: SkillDescriptor[] = []

  for (const service of enabledServices) {
    const scriptKey = service.scriptKey.trim()
    if (seenScriptKeys.has(scriptKey)) continue
    seenScriptKeys.add(scriptKey)

    const key = skillsCacheKey(scriptKey)
    const data = await chrome.storage.local.get(key)
    const envelope = data?.[key] as SkillsCacheEnvelope | undefined
    if (!envelope || !Array.isArray(envelope.skills)) continue

    const baseUrl = service.baseUrl.trim().replace(/\/+$/, '')
    for (const entry of envelope.skills) {
      if (!entry || !isManagedSkillFilename(entry.filename)) continue
      const parsed = parseSkillMarkdown(entry.content || '')
      const id = `remote:${scriptKey}:${entry.filename}`
      out.push({
        id,
        name: entry.name || parsed.name,
        description: entry.description || parsed.description,
        version: entry.version || parsed.version,
        compactHint: entry.compactHint || parsed.compactHint,
        triggers: entry.triggers || parsed.triggers,
        content: entry.content || '',
        body: parsed.body,
        source: {
          type: 'remote',
          uri: `gist://${scriptKey}/${entry.filename}`,
          scriptKey,
          filename: entry.filename,
          baseUrl,
        },
        enabled: enabledMap[id] !== false,
        updatedAt: envelope.gistUpdatedAt || envelope.syncedAt,
      })
    }
  }

  return out
}

/**
 * Load merged Skills in precedence order: `remote` (edge Gist cache) → `local` drafts → `builtin`.
 * Applies device-local enabled toggles so each browser can independently enable/disable Skills.
 */
export async function loadMergedSkills(): Promise<SkillDescriptor[]> {
  const [remote, local, enabledMap] = await Promise.all([loadCachedRemoteSkills(), loadLocalSkillDrafts(), readEnabledMap()])
  const builtins: SkillDescriptor[] = BUILTIN_SKILLS.map((skill) => ({
    ...skill,
    enabled: enabledMap[skill.id] !== false,
  }))
  return [...remote, ...local, ...builtins]
}

/**
 * Sync remote `*.skill.md` files from all enabled MagickMonkey servers into `chrome.storage.local`.
 */
export async function syncRemoteSkillsForEnabledServices(): Promise<{
  syncedCount: number
  errors: string[]
}> {
  const state = await ensureExtensionServicesState()
  const enabledServices = state.services.filter((s) => s.enabled !== false && s.baseUrl.trim() && s.scriptKey.trim())
  const seenScriptKeys = new Set<string>()
  let syncedCount = 0
  const errors: string[] = []

  for (const service of enabledServices) {
    const scriptKey = service.scriptKey.trim()
    if (seenScriptKeys.has(scriptKey)) continue
    seenScriptKeys.add(scriptKey)

    const baseUrl = service.baseUrl.trim().replace(/\/+$/, '')
    try {
      const res = await fetchWithServiceAuth(service, '/api/v1/skills?includeContent=true', {
        method: 'GET',
      })
      if (res.status === 401) {
        errors.push(`${service.label || scriptKey}: Not signed in to ${baseUrl}.`)
        continue
      }
      if (!res.ok) {
        errors.push(`${service.label || scriptKey}: HTTP ${res.status}`)
        continue
      }
      const body = (await res.json()) as {
        data?: {
          files?: CachedRemoteSkillEntry[]
          gistUpdatedAt?: number
        }
      }
      const files = Array.isArray(body.data?.files) ? body.data.files : []
      const envelope: SkillsCacheEnvelope = {
        scope: `${baseUrl}|${scriptKey}`,
        gistUpdatedAt: Number(body.data?.gistUpdatedAt) || Date.now(),
        syncedAt: Date.now(),
        skills: files.filter((f) => f && isManagedSkillFilename(f.filename)),
      }
      await chrome.storage.local.set({ [skillsCacheKey(scriptKey)]: envelope })
      syncedCount += envelope.skills.length
    } catch (error) {
      errors.push(`${service.label || scriptKey}: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  return { syncedCount, errors }
}
