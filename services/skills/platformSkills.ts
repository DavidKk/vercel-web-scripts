/**
 * Platform / Control Skills service (`/settings/skills`).
 *
 * Distinct from workspace Page/Script Skills (`*.skill.md` in `/editor`):
 * - Built-in presets are read-only docs sourced from `public/docs/*.md` (plus the two-tier authoring guide).
 * - Custom platform skills are persisted in Turso `user_settings` under `key = 'platform_skills'`.
 */

import type { Client } from '@libsql/client'
import { randomUUID } from 'crypto'
import { readFile } from 'fs/promises'
import path from 'path'

import { getGlobalUserSetting, resolvePrimaryAdminUserId, setGlobalUserSetting } from '@/services/turso/userSettings'

export const PLATFORM_SKILLS_SETTING_KEY = 'platform_skills'
export const PLATFORM_SKILL_OVERRIDES_SETTING_KEY = 'platform_skill_overrides'

export type PlatformSkillCategory = 'authoring' | 'scripts' | 'ui' | 'extension' | 'service' | 'custom'

export interface PlatformSkill {
  id: string
  name: string
  description: string
  category: PlatformSkillCategory
  content: string
  enabled: boolean
  builtIn: boolean
  sourceLabel: string
  updatedAt: number
}

interface PresetDef {
  id: string
  name: string
  description: string
  category: PlatformSkillCategory
  sourceLabel: string
  docPath?: string
  inlineContent?: string
}

const SKILL_AUTHORING_GUIDE_MD = `---
name: skill-authoring-guide
description: Guide distinguishing Platform Skills (/settings/skills) from Page/Script Skills (/editor *.skill.md).
version: 1.0.0
---

# How to Author Skills in Magky

Magky separates **two distinct kinds of Skills**:

## 1. Platform / Control Skills (\`/settings/skills\`)
- **Purpose**: Teach Agents how to control the Magky server, Chrome extension, URL rules, and how to author Scripts/Skills.
- **Examples**: Script authoring rules, UI token standards, extension WebMCP APIs, HTTP MCP tools, service ops playbooks.
- **Storage**: Built-in presets (read-only, sourced from \`public/docs/*.md\`) + custom skills saved in Turso \`user_settings\`.

## 2. Page / Script Skills (\`/editor\`, \`*.skill.md\`)
- **Purpose**: Cooperate with a **specific target webpage and userscript** so an Agent can assist users on that site.
- **Format**: Markdown with YAML frontmatter (\`name\`, \`description\`, \`version\`, \`triggers\`, \`compactHint\`).
- **Storage**: Versioned in your workspace Git repository under \`skills/*.skill.md\`.

## Frontmatter template for \`*.skill.md\`

\`\`\`markdown
---
name: example-site-helper
description: Guide for automating repetitive actions on example.com.
version: 1.0.0
triggers:
  - example.com
  - automate example
---

# Example Site Helper

1. Inspect the page state via registered WebMCP tools first.
2. Perform only the minimal action requested by the user.
3. Verify the result before reporting completion.
\`\`\`
`

const PRESET_DEFS: readonly PresetDef[] = [
  {
    id: 'preset-skill-authoring',
    name: 'Skill Authoring Guide',
    description: 'How to author Skills and distinguish Platform Skills (/settings/skills) from Page/Script Skills (/editor).',
    category: 'authoring',
    sourceLabel: 'Built-in guide',
    inlineContent: SKILL_AUTHORING_GUIDE_MD,
  },
  {
    id: 'preset-scripts-authoring',
    name: 'Scripts Authoring & Plugin APIs',
    description: 'Complete guide for authoring Magky userscripts, create-vs-update workflow, version management, runtime APIs, and MCP integration.',
    category: 'scripts',
    sourceLabel: 'public/docs/scripts-ai-skill.md',
    docPath: 'public/docs/scripts-ai-skill.md',
  },
  {
    id: 'preset-scripts-ui',
    name: 'UI Capabilities & Design Tokens',
    description: 'Overlay UI specs aligned with preset tokens, custom components, notifications, and command palette.',
    category: 'ui',
    sourceLabel: 'public/docs/scripts-ui-skill.md',
    docPath: 'public/docs/scripts-ui-skill.md',
  },
  {
    id: 'preset-extension-webmcp',
    name: 'Extension & Page WebMCP APIs',
    description: 'How scripts expose page WebMCP tools (GME_registerWebMcpTool) for the extension Agent.',
    category: 'extension',
    sourceLabel: 'public/docs/gme-webmcp-skill.md',
    docPath: 'public/docs/gme-webmcp-skill.md',
  },
  {
    id: 'preset-editor-lib',
    name: 'Shared Code Editor OTA (editor-lib)',
    description: 'How to consume the shared CodeMirror 6 editor module via GME_ensureEditorLib().',
    category: 'extension',
    sourceLabel: 'public/docs/editor-lib-skill.md',
    docPath: 'public/docs/editor-lib-skill.md',
  },
]

const PRESET_IDS = new Set(PRESET_DEFS.map((p) => p.id))

export function isPresetPlatformSkillId(id: string): boolean {
  return PRESET_IDS.has(id)
}

export function isValidPlatformSkillCategory(value: unknown): value is PlatformSkillCategory {
  return value === 'authoring' || value === 'scripts' || value === 'ui' || value === 'extension' || value === 'service' || value === 'custom'
}

async function loadPresetSkills(): Promise<PlatformSkill[]> {
  return Promise.all(
    PRESET_DEFS.map(async (def) => {
      let content = def.inlineContent ?? ''
      if (def.docPath) {
        try {
          content = await readFile(path.join(process.cwd(), def.docPath), 'utf8')
        } catch {
          content = `# ${def.name}\n\nDocument file \`${def.docPath}\` could not be loaded on this server.`
        }
      }
      return {
        id: def.id,
        name: def.name,
        description: def.description,
        category: def.category,
        content,
        enabled: true,
        builtIn: true,
        sourceLabel: def.sourceLabel,
        updatedAt: 0,
      }
    })
  )
}

function normalizeCustomSkill(raw: unknown): PlatformSkill | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const id = typeof r.id === 'string' ? r.id.trim() : ''
  const name = typeof r.name === 'string' ? r.name.trim() : ''
  if (!id || !name || isPresetPlatformSkillId(id)) return null
  return {
    id,
    name,
    description: typeof r.description === 'string' ? r.description.trim() : '',
    category: isValidPlatformSkillCategory(r.category) ? r.category : 'custom',
    content: typeof r.content === 'string' ? r.content : '',
    enabled: r.enabled !== false,
    builtIn: false,
    sourceLabel: 'Custom',
    updatedAt: typeof r.updatedAt === 'number' ? r.updatedAt : Date.now(),
  }
}

export async function listCustomPlatformSkills(db?: Client): Promise<PlatformSkill[]> {
  const stored = await getGlobalUserSetting<unknown>(PLATFORM_SKILLS_SETTING_KEY, db)
  if (!Array.isArray(stored)) return []
  return stored.map(normalizeCustomSkill).filter((s): s is PlatformSkill => s !== null)
}

async function saveCustomPlatformSkills(skills: PlatformSkill[], actorUserId?: string, db?: Client): Promise<void> {
  const userId = actorUserId || (await resolvePrimaryAdminUserId(db))
  if (!userId) {
    throw new Error('No active user available to store platform skills.')
  }
  await setGlobalUserSetting(userId, PLATFORM_SKILLS_SETTING_KEY, skills, db)
}

interface PresetOverride {
  name?: string
  description?: string
  category?: PlatformSkillCategory
  content?: string
  enabled?: boolean
  updatedAt: number
}

async function loadPresetOverrides(db?: Client): Promise<Record<string, PresetOverride>> {
  const stored = await getGlobalUserSetting<unknown>(PLATFORM_SKILL_OVERRIDES_SETTING_KEY, db).catch(() => null)
  if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return {}
  return stored as Record<string, PresetOverride>
}

async function savePresetOverrides(overrides: Record<string, PresetOverride>, actorUserId?: string, db?: Client): Promise<void> {
  const userId = actorUserId || (await resolvePrimaryAdminUserId(db))
  if (!userId) {
    throw new Error('No active user available to store platform skill overrides.')
  }
  await setGlobalUserSetting(userId, PLATFORM_SKILL_OVERRIDES_SETTING_KEY, overrides, db)
}

/**
 * List all platform skills (built-in presets merged with any DB overrides, followed by custom skills).
 */
export async function listPlatformSkills(db?: Client): Promise<PlatformSkill[]> {
  const [presets, overrides, customs] = await Promise.all([loadPresetSkills(), loadPresetOverrides(db), listCustomPlatformSkills(db).catch(() => [])])
  const mergedPresets = presets.map((preset) => {
    const ov = overrides[preset.id]
    if (!ov) return preset
    return {
      ...preset,
      ...(typeof ov.name === 'string' && ov.name.trim() ? { name: ov.name.trim() } : {}),
      ...(typeof ov.description === 'string' ? { description: ov.description.trim() } : {}),
      ...(ov.category && isValidPlatformSkillCategory(ov.category) ? { category: ov.category } : {}),
      ...(typeof ov.content === 'string' ? { content: ov.content } : {}),
      ...(typeof ov.enabled === 'boolean' ? { enabled: ov.enabled } : {}),
      updatedAt: typeof ov.updatedAt === 'number' ? ov.updatedAt : preset.updatedAt,
    }
  })
  return [...mergedPresets, ...customs]
}

export async function getPlatformSkillById(id: string, db?: Client): Promise<PlatformSkill | null> {
  const all = await listPlatformSkills(db)
  return all.find((s) => s.id === id) ?? null
}

export interface PlatformSkillInput {
  name: string
  description?: string
  category?: PlatformSkillCategory
  content: string
  enabled?: boolean
}

export async function createCustomPlatformSkill(input: PlatformSkillInput, actorUserId?: string, db?: Client): Promise<PlatformSkill> {
  const name = input.name.trim()
  const content = input.content ?? ''
  if (!name) {
    throw new Error('Skill name is required.')
  }
  if (!content.trim()) {
    throw new Error('Skill markdown content is required.')
  }
  const existing = await listCustomPlatformSkills(db)
  const created: PlatformSkill = {
    id: `custom-${randomUUID()}`,
    name,
    description: input.description?.trim() ?? '',
    category: isValidPlatformSkillCategory(input.category) ? input.category : 'custom',
    content,
    enabled: input.enabled !== false,
    builtIn: false,
    sourceLabel: 'Custom',
    updatedAt: Date.now(),
  }
  await saveCustomPlatformSkills([...existing, created], actorUserId, db)
  return created
}

export async function updateCustomPlatformSkill(id: string, patch: Partial<PlatformSkillInput>, actorUserId?: string, db?: Client): Promise<PlatformSkill> {
  if (isPresetPlatformSkillId(id)) {
    const preset = (await loadPresetSkills()).find((p) => p.id === id)
    if (!preset) {
      throw new Error('Preset platform skill not found.')
    }
    const overrides = await loadPresetOverrides(db)
    const prev = overrides[id]
    const nextName = patch.name !== undefined ? patch.name.trim() : (prev?.name ?? preset.name)
    const nextContent = patch.content !== undefined ? patch.content : (prev?.content ?? preset.content)
    if (!nextName) {
      throw new Error('Skill name is required.')
    }
    if (!nextContent.trim()) {
      throw new Error('Skill markdown content is required.')
    }
    const updatedOverride: PresetOverride = {
      name: nextName,
      description: patch.description !== undefined ? patch.description.trim() : (prev?.description ?? preset.description),
      category: patch.category !== undefined && isValidPlatformSkillCategory(patch.category) ? patch.category : (prev?.category ?? preset.category),
      content: nextContent,
      enabled: patch.enabled !== undefined ? patch.enabled : (prev?.enabled ?? preset.enabled),
      updatedAt: Date.now(),
    }
    await savePresetOverrides({ ...overrides, [id]: updatedOverride }, actorUserId, db)
    return {
      ...preset,
      name: updatedOverride.name!,
      description: updatedOverride.description!,
      category: updatedOverride.category!,
      content: updatedOverride.content!,
      enabled: updatedOverride.enabled!,
      updatedAt: updatedOverride.updatedAt,
    }
  }
  const existing = await listCustomPlatformSkills(db)
  const idx = existing.findIndex((s) => s.id === id)
  if (idx < 0) {
    throw new Error('Custom platform skill not found.')
  }
  const current = existing[idx]
  const nextName = patch.name !== undefined ? patch.name.trim() : current.name
  const nextContent = patch.content !== undefined ? patch.content : current.content
  if (!nextName) {
    throw new Error('Skill name is required.')
  }
  if (!nextContent.trim()) {
    throw new Error('Skill markdown content is required.')
  }
  const updated: PlatformSkill = {
    ...current,
    name: nextName,
    description: patch.description !== undefined ? patch.description.trim() : current.description,
    category: patch.category !== undefined && isValidPlatformSkillCategory(patch.category) ? patch.category : current.category,
    content: nextContent,
    enabled: patch.enabled !== undefined ? patch.enabled : current.enabled,
    updatedAt: Date.now(),
  }
  const nextList = existing.map((s, i) => (i === idx ? updated : s))
  await saveCustomPlatformSkills(nextList, actorUserId, db)
  return updated
}

export async function deleteCustomPlatformSkill(id: string, actorUserId?: string, db?: Client): Promise<void> {
  if (isPresetPlatformSkillId(id)) {
    throw new Error('Built-in preset skills cannot be deleted.')
  }
  const existing = await listCustomPlatformSkills(db)
  const nextList = existing.filter((s) => s.id !== id)
  if (nextList.length === existing.length) {
    throw new Error('Custom platform skill not found.')
  }
  await saveCustomPlatformSkills(nextList, actorUserId, db)
}
