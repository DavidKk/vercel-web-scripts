import {
  listHotSkills,
  lockArtifactVersion,
  publishArtifactStable,
  readWorkspaceArtifactSource,
  resolveActiveGitTursoContext,
  saveWorkspaceArtifacts,
  unlockArtifactVersion,
} from '@/services/artifacts/gitTursoStore'
import { fetchGist, getGistInfo, readGistFile, writeGistFiles } from '@/services/gist'
import { getArtifactByKey, getCompiledArtifact } from '@/services/turso/artifacts'
import { resolveScriptOtaPolicy, type ScriptOtaPolicy } from '@/shared/script-ota-policy'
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
  updatedAt?: number
  contentHash?: string
  ota?: ScriptOtaPolicy
  /** Included when `includeContent` is requested (defaults to stable snapshot with alpha fallback). */
  content?: string
  /** Latest alpha snapshot content when `includeContent` is requested. */
  alphaContent?: string
  /** Latest stable snapshot content when `includeContent` is requested. */
  stableContent?: string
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
  const includeContent = options?.includeContent === true
  const ctx = await resolveActiveGitTursoContext()
  if (ctx) {
    const hotSkills = await listHotSkills(ctx.userId, { includeContent: true, db: ctx.db })
    let latestUpdated = 0
    const files: ManagedSkillMeta[] = []
    for (const item of hotSkills) {
      if (!item.enabled || !isManagedSkillFilename(item.filename)) {
        continue
      }
      if (item.updatedAt > latestUpdated) {
        latestUpdated = item.updatedAt
      }
      const rawContent = item.content ?? ''
      const parsed = rawContent ? parseSkillMarkdown(rawContent) : null
      files.push({
        filename: item.filename,
        name: parsed?.name || item.name,
        description: parsed?.description || item.description,
        version: parsed?.version ?? item.version ?? undefined,
        compactHint: parsed?.compactHint,
        triggers: parsed?.triggers,
        byteLength: item.byteLength || Buffer.byteLength(rawContent, 'utf8'),
        updatedAt: item.updatedAt,
        ...(item.contentHash ? { contentHash: item.contentHash } : {}),
        ota: item.ota,
        ...(includeContent
          ? {
              content: rawContent,
              ...(item.alphaContent !== undefined ? { alphaContent: item.alphaContent } : {}),
              ...(item.stableContent !== undefined ? { stableContent: item.stableContent } : {}),
            }
          : {}),
      })
    }
    files.sort((a, b) => a.name.localeCompare(b.name) || a.filename.localeCompare(b.filename))
    return { files, gistUpdatedAt: latestUpdated || Date.now() }
  }

  const { gistId, gistToken } = getGistInfo()
  const gist = await fetchGist({ gistId, gistToken })
  const gistUpdatedAt = Date.parse(gist.updated_at) || Date.now()
  const includeContentFromGist = options?.includeContent === true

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
      ...(includeContentFromGist ? { content } : {}),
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
  const ctx = await resolveActiveGitTursoContext()
  if (ctx) {
    const record = await getArtifactByKey(ctx.userId, 'skill', filename, ctx.db)
    let content: string | undefined
    if (record && record.deletedAt === null) {
      const compiled = await getCompiledArtifact(record.id, 'alpha', ctx.db)
      content = compiled?.compiledContent
    }
    if (!content) {
      const fromRepo = await readWorkspaceArtifactSource(ctx.userId, filename, { db: ctx.db, target: ctx.target })
      content = fromRepo?.content
    }
    if (content === undefined) {
      throw new Error(`Skill not found: ${filename}`)
    }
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
  const ctx = await resolveActiveGitTursoContext()
  if (ctx) {
    await saveWorkspaceArtifacts(ctx.userId, [{ file: filename, content }], {
      actorKind: 'agent',
      db: ctx.db,
      target: ctx.target,
    })
    return
  }
  const { gistId, gistToken } = getGistInfo()
  await writeGistFiles({
    gistId,
    gistToken,
    files: [{ file: filename, content }],
  })
}

/**
 * Promote a managed `*.skill.md` file's alpha build to stable in Turso.
 * @param filename Managed `.skill.md` filename
 * @returns Updated skill OTA metadata summary
 */
export async function publishManagedSkillStable(filename: string): Promise<{ filename: string; ota: ScriptOtaPolicy }> {
  if (!isManagedSkillFilename(filename)) {
    throw new Error(`Invalid skill filename: ${filename}`)
  }
  const ctx = await resolveActiveGitTursoContext()
  if (!ctx) {
    return { filename, ota: resolveScriptOtaPolicy({ stage: 'stable', autoUpgrade: true }) }
  }
  await publishArtifactStable(ctx.userId, filename, { db: ctx.db })
  const record = await getArtifactByKey(ctx.userId, 'skill', filename, ctx.db)
  return {
    filename,
    ota: resolveScriptOtaPolicy({
      stage: record?.otaStage ?? 'stable',
      autoUpgrade: record?.autoUpgrade ?? true,
      ...(record?.lockedVersion ? { lockedVersion: record.lockedVersion } : {}),
    }),
  }
}

/**
 * Fleet-lock a managed `*.skill.md` file to a semver version.
 * @param filename Managed `.skill.md` filename
 * @param version Optional target semver string
 * @returns Updated skill OTA metadata summary
 */
export async function lockManagedSkillVersion(filename: string, version?: string): Promise<{ filename: string; ota: ScriptOtaPolicy }> {
  if (!isManagedSkillFilename(filename)) {
    throw new Error(`Invalid skill filename: ${filename}`)
  }
  const ctx = await resolveActiveGitTursoContext()
  if (!ctx) {
    throw new Error('Turso workspace is required to fleet-lock skill versions.')
  }
  const updated = await lockArtifactVersion(ctx.userId, filename, version, { db: ctx.db })
  return {
    filename,
    ota: resolveScriptOtaPolicy({
      stage: updated.otaStage,
      autoUpgrade: updated.autoUpgrade,
      ...(updated.lockedVersion ? { lockedVersion: updated.lockedVersion } : {}),
    }),
  }
}

/**
 * Remove fleet version lock from a managed `*.skill.md` file.
 * @param filename Managed `.skill.md` filename
 * @returns Updated skill OTA metadata summary
 */
export async function unlockManagedSkillVersion(filename: string): Promise<{ filename: string; ota: ScriptOtaPolicy }> {
  if (!isManagedSkillFilename(filename)) {
    throw new Error(`Invalid skill filename: ${filename}`)
  }
  const ctx = await resolveActiveGitTursoContext()
  if (!ctx) {
    throw new Error('Turso workspace is required to unlock skill versions.')
  }
  const updated = await unlockArtifactVersion(ctx.userId, filename, { db: ctx.db })
  return {
    filename,
    ota: resolveScriptOtaPolicy({
      stage: updated.otaStage,
      autoUpgrade: updated.autoUpgrade,
      ...(updated.lockedVersion ? { lockedVersion: updated.lockedVersion } : {}),
    }),
  }
}

/**
 * Delete a managed `*.skill.md` file from the backing Gist.
 */
export async function deleteManagedSkillFile(filename: string): Promise<void> {
  if (!isManagedSkillFilename(filename)) {
    throw new Error(`Invalid skill filename: ${filename}`)
  }
  const ctx = await resolveActiveGitTursoContext()
  if (ctx) {
    await saveWorkspaceArtifacts(ctx.userId, [{ file: filename, content: null }], {
      actorKind: 'agent',
      db: ctx.db,
      target: ctx.target,
    })
    return
  }
  const { gistId, gistToken } = getGistInfo()
  await writeGistFiles({
    gistId,
    gistToken,
    files: [{ file: filename, content: null }],
  })
}
