'use server'

import { updateRules } from '@/app/actions/tampermonkey'
import { ENTRY_SCRIPT_RULES_FILE, SCRIPT_INDEX_FILE } from '@/constants/file'
import { withAuthAction } from '@/initializer/wrapper'
import {
  classifyArtifactFilename,
  deleteWorkspaceCapabilitySuite,
  listWorkspaceSourceFiles,
  lockArtifactVersion,
  publishArtifactStable,
  readWorkspaceArtifactSource,
  resolveWorkspaceOwnerUserId,
  saveWorkspaceArtifacts,
  unlockArtifactVersion,
} from '@/services/artifacts/gitTursoStore'
import { getCurrentSessionUser } from '@/services/auth/session'
import { isRuleConfig } from '@/services/tampermonkey/types'
import { type ArtifactRecord, getArtifactByKey } from '@/services/turso/artifacts'
import { getTursoClient, requireTursoClient } from '@/services/turso/client'
import { getWorkspaceType } from '@/services/turso/workspace'

async function assertEditorWriteAllowed(): Promise<void> {
  const db = getTursoClient()
  if (!db) {
    return
  }
  const workspaceType = await getWorkspaceType(db).catch(() => 'personal' as const)
  if (workspaceType !== 'team') {
    return
  }
  const session = await getCurrentSessionUser()
  if (session?.user.role !== 'admin') {
    throw new Error('Read-only team workspace: only administrators can modify shared scripts, skills, or rules.')
  }
}

function mapArtifactToEditorMeta(record: ArtifactRecord) {
  return {
    filename: record.filename,
    version: record.version ?? undefined,
    updatedAt: record.updatedAt,
    contentHash: record.contentHash ?? undefined,
    ota: {
      stage: record.otaStage,
      autoUpgrade: record.autoUpgrade,
      ...(record.lockedVersion ? { lockedVersion: record.lockedVersion } : {}),
    },
  }
}

export const fetchFiles = withAuthAction(async () => {
  const userId = await resolveWorkspaceOwnerUserId()
  const { files, updatedAt } = await listWorkspaceSourceFiles(userId)

  const formatted = Object.fromEntries(
    Object.entries(files)
      .filter(([filename]) => filename !== ENTRY_SCRIPT_RULES_FILE && filename !== SCRIPT_INDEX_FILE)
      .map(([filename, info]) => [filename, { content: info.content, rawUrl: '' }])
  )

  return {
    files: formatted,
    updatedAt,
  }
})

/**
 * Fetch a single online script or skill source file for fast `?file=...` deep-link hydration
 * while the full workspace background sync runs in parallel.
 */
export const fetchSingleEditorFile = withAuthAction(async (filename: string) => {
  const trimmed = typeof filename === 'string' ? filename.trim() : ''
  if (!trimmed || trimmed === ENTRY_SCRIPT_RULES_FILE || trimmed === SCRIPT_INDEX_FILE) {
    return null
  }
  const userId = await resolveWorkspaceOwnerUserId()
  const found = await readWorkspaceArtifactSource(userId, trimmed)
  if (!found) {
    return null
  }
  return {
    filename: trimmed,
    content: found.content,
    updatedAt: found.record?.updatedAt ?? Date.now(),
  }
})

/**
 * Persist editor file writes to GitHub + Turso (`artifacts` & `compiled_artifacts`).
 */
export const saveScriptFiles = withAuthAction(async (files: Array<{ file: string; content: string | null }>, options?: { saveAsDebug?: boolean; traceId?: string }) => {
  await assertEditorWriteAllowed()
  const artifactWrites: Array<{ file: string; content: string | null }> = []
  for (const item of files) {
    if (item.file === ENTRY_SCRIPT_RULES_FILE && typeof item.content === 'string') {
      const parsed = JSON.parse(item.content)
      if (Array.isArray(parsed)) {
        await updateRules(parsed.filter(isRuleConfig))
      }
      continue
    }
    if (item.file === SCRIPT_INDEX_FILE) {
      continue
    }
    artifactWrites.push(item)
  }
  if (artifactWrites.length > 0) {
    const userId = await resolveWorkspaceOwnerUserId()
    await saveWorkspaceArtifacts(userId, artifactWrites, {
      actorKind: 'user',
      traceId: options?.traceId,
    })
  }
})

/**
 * Publish the active managed script or skill's alpha build to stable in Turso.
 */
export const publishScriptStable = withAuthAction(async (filename: string, options?: { traceId?: string }) => {
  await assertEditorWriteAllowed()
  const userId = await resolveWorkspaceOwnerUserId()
  const classified = classifyArtifactFilename(filename)
  const targetType = classified?.type === 'skill' ? 'skill' : 'script'
  const promoted = await publishArtifactStable(userId, filename, { traceId: options?.traceId })
  const record = await getArtifactByKey(userId, targetType, filename, requireTursoClient())
  return record ? mapArtifactToEditorMeta(record) : { filename, commitSha: promoted.commitSha }
})

/**
 * Fleet-lock a managed script to a semver (defaults to header `@version`).
 */
export const lockScriptVersion = withAuthAction(async (filename: string, version?: string, options?: { traceId?: string }) => {
  await assertEditorWriteAllowed()
  const userId = await resolveWorkspaceOwnerUserId()
  const updated = await lockArtifactVersion(userId, filename, version, { traceId: options?.traceId })
  return mapArtifactToEditorMeta(updated)
})

/**
 * Remove fleet lock from a managed script.
 */
export const unlockScriptVersion = withAuthAction(async (filename: string, options?: { traceId?: string }) => {
  await assertEditorWriteAllowed()
  const userId = await resolveWorkspaceOwnerUserId()
  const updated = await unlockArtifactVersion(userId, filename, { traceId: options?.traceId })
  return mapArtifactToEditorMeta(updated)
})

/**
 * Delete an entire Capability Suite (`Skill + Probe + Dynamic Site Adapters`) and clean its bound URL rules.
 */
export const deleteCapabilitySuite = withAuthAction(async (input: { capabilityId: string; files?: string[]; traceId?: string }) => {
  await assertEditorWriteAllowed()
  const userId = await resolveWorkspaceOwnerUserId()
  return deleteWorkspaceCapabilitySuite(userId, input.capabilityId, {
    explicitFiles: input.files,
    traceId: input.traceId,
  })
})

/**
 * Read managed script or skill metadata (including OTA policy) from Turso `artifacts`.
 */
export const fetchManagedScriptMeta = withAuthAction(async (filename: string) => {
  const classified = classifyArtifactFilename(filename)
  if (!classified || (classified.type !== 'script' && classified.type !== 'skill')) {
    return null
  }
  const userId = await resolveWorkspaceOwnerUserId()
  const record = await getArtifactByKey(userId, classified.type, filename, requireTursoClient())
  if (!record || record.deletedAt !== null) {
    return null
  }
  return mapArtifactToEditorMeta(record)
})
