'use server'

import { updateRules } from '@/app/actions/tampermonkey'
import { ENTRY_SCRIPT_RULES_FILE, SCRIPT_INDEX_FILE } from '@/constants/file'
import { withAuthAction } from '@/initializer/wrapper'
import {
  listWorkspaceSourceFiles,
  lockArtifactVersion,
  publishArtifactStable,
  resolveWorkspaceOwnerUserId,
  saveWorkspaceArtifacts,
  unlockArtifactVersion,
} from '@/services/artifacts/gitTursoStore'
import { isRuleConfig } from '@/services/tampermonkey/types'
import { type ArtifactRecord, getArtifactByKey } from '@/services/turso/artifacts'
import { requireTursoClient } from '@/services/turso/client'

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
 * Persist editor file writes to GitHub + Turso (`artifacts` & `compiled_artifacts`).
 */
export const saveScriptFiles = withAuthAction(async (files: Array<{ file: string; content: string | null }>, options?: { saveAsDebug?: boolean; traceId?: string }) => {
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
 * Publish the active managed script's alpha build to stable in Turso.
 */
export const publishScriptStable = withAuthAction(async (filename: string, options?: { traceId?: string }) => {
  const userId = await resolveWorkspaceOwnerUserId()
  const promoted = await publishArtifactStable(userId, filename, { traceId: options?.traceId })
  const record = await getArtifactByKey(userId, 'script', filename, requireTursoClient())
  return record ? mapArtifactToEditorMeta(record) : { filename, commitSha: promoted.commitSha }
})

/**
 * Fleet-lock a managed script to a semver (defaults to header `@version`).
 */
export const lockScriptVersion = withAuthAction(async (filename: string, version?: string, options?: { traceId?: string }) => {
  const userId = await resolveWorkspaceOwnerUserId()
  const updated = await lockArtifactVersion(userId, filename, version, { traceId: options?.traceId })
  return mapArtifactToEditorMeta(updated)
})

/**
 * Remove fleet lock from a managed script.
 */
export const unlockScriptVersion = withAuthAction(async (filename: string, options?: { traceId?: string }) => {
  const userId = await resolveWorkspaceOwnerUserId()
  const updated = await unlockArtifactVersion(userId, filename, { traceId: options?.traceId })
  return mapArtifactToEditorMeta(updated)
})

/**
 * Read managed script metadata (including OTA policy) from Turso `artifacts`.
 */
export const fetchManagedScriptMeta = withAuthAction(async (filename: string) => {
  const userId = await resolveWorkspaceOwnerUserId()
  const record = await getArtifactByKey(userId, 'script', filename, requireTursoClient())
  if (!record || record.deletedAt !== null) {
    return null
  }
  return mapArtifactToEditorMeta(record)
})
