import { fetchGist, getGistInfo, readGistFile, writeGistFiles } from '@/services/gist'
import { isManagedSkillFilename } from '@/shared/skills/filenames'
import { parseSkillMarkdown } from '@/shared/skills/parser'
import type { SkillTriggerSpec } from '@/shared/skills/types'

export interface ManagedSkillMeta {
  filename: string
  name: string
  description: string
  version?: string
  compactHint?: string
  triggers?: SkillTriggerSpec
  byteLength: number
  /** Included when `includeContent` is requested. */
  content?: string
}

export interface ListManagedSkillsResult {
  files: ManagedSkillMeta[]
  gistUpdatedAt: number
}

/**
 * List managed `*.skill.md` files from the backing Gist.
 * Reuses the same Gist as Web Scripts while staying isolated from JS/TS script bundling.
 */
export async function listManagedSkillFiles(options?: { includeContent?: boolean }): Promise<ListManagedSkillsResult> {
  const { gistId, gistToken } = getGistInfo()
  const gist = await fetchGist({ gistId, gistToken })
  const gistUpdatedAt = Date.parse(gist.updated_at) || Date.now()
  const includeContent = options?.includeContent === true

  const files: ManagedSkillMeta[] = []
  for (const [filename, fileObj] of Object.entries(gist.files ?? {})) {
    if (!isManagedSkillFilename(filename)) {
      continue
    }
    const content = fileObj?.content ?? ''
    const parsed = parseSkillMarkdown(content)
    files.push({
      filename,
      name: parsed.name,
      description: parsed.description,
      version: parsed.version,
      compactHint: parsed.compactHint,
      triggers: parsed.triggers,
      byteLength: Buffer.byteLength(content, 'utf8'),
      ...(includeContent ? { content } : {}),
    })
  }

  files.sort((a, b) => a.name.localeCompare(b.name) || a.filename.localeCompare(b.filename))
  return { files, gistUpdatedAt }
}

/**
 * Read one managed `*.skill.md` file from Gist.
 */
export async function getManagedSkillFile(
  filename: string
): Promise<{ filename: string; content: string; name: string; description: string; version?: string; triggers?: SkillTriggerSpec }> {
  if (!isManagedSkillFilename(filename)) {
    throw new Error(`Invalid skill filename: ${filename}`)
  }
  const { gistId, gistToken } = getGistInfo()
  const content = await readGistFile({ gistId, gistToken, fileName: filename })
  const parsed = parseSkillMarkdown(content)
  return {
    filename,
    content,
    name: parsed.name,
    description: parsed.description,
    version: parsed.version,
    triggers: parsed.triggers,
  }
}

/**
 * Create or update a managed `*.skill.md` file in the backing Gist.
 */
export async function upsertManagedSkillFile(filename: string, content: string): Promise<void> {
  if (!isManagedSkillFilename(filename)) {
    throw new Error(`Invalid skill filename: ${filename}`)
  }
  const { gistId, gistToken } = getGistInfo()
  await writeGistFiles({
    gistId,
    gistToken,
    files: [{ file: filename, content }],
  })
}

/**
 * Delete a managed `*.skill.md` file from the backing Gist.
 */
export async function deleteManagedSkillFile(filename: string): Promise<void> {
  if (!isManagedSkillFilename(filename)) {
    throw new Error(`Invalid skill filename: ${filename}`)
  }
  const { gistId, gistToken } = getGistInfo()
  await writeGistFiles({
    gistId,
    gistToken,
    files: [{ file: filename, content: null }],
  })
}
