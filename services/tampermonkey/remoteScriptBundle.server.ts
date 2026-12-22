import { createHash } from 'crypto'

import { getArtifactByKey, getCompiledArtifact } from '@/services/turso/artifacts'
import { getTursoClient } from '@/services/turso/client'
import { resolvePrimaryAdminUserId } from '@/services/turso/userSettings'
import { type ScriptBundleTrack } from '@/shared/script-ota-policy'

import { getRemoteScriptContent } from './createUserScript.server'

/** Bump when remote module wrapper / log scoping changes (invalidates cached tampermonkey-remote.js). */
export const REMOTE_SCRIPT_WRAPPER_VERSION = 2

/**
 * Compiled remote script body plus SHA-1 (same bytes as GET tampermonkey-remote.js).
 */
export interface RemoteScriptBundlePayload {
  /** Normalized LF script body */
  content: string
  /** SHA-1 hex of content */
  hash: string
  /** Track used to build this payload */
  track: ScriptBundleTrack
}

/**
 * Compile resolved Gist script files into a remote bundle payload.
 * @param files Filename → source
 * @param track Bundle track label
 * @param scriptBuiltAt Stable timestamp for log wrappers
 * @returns Payload or null when compile yields empty
 */
export async function compileRemoteScriptBundlePayload(files: Record<string, string>, track: ScriptBundleTrack, scriptBuiltAt: number): Promise<RemoteScriptBundlePayload | null> {
  const raw = await getRemoteScriptContent(files, { strictCompile: true, scriptBuiltAt })
  const content = `// vws-wrapper:${REMOTE_SCRIPT_WRAPPER_VERSION}\n// vws-track:${track}\n${raw.replace(/\r\n/g, '\n')}`
  if (!content.trim()) {
    return null
  }
  const hash = createHash('sha1').update(content, 'utf8').digest('hex')
  return { content, hash, track }
}

/**
 * Compile a single Gist script file into a remote module payload.
 * @param file Managed script filename
 * @param source Script source text
 * @param track Bundle track
 * @param scriptBuiltAt Stable timestamp for log wrappers
 */
export async function compileRemoteScriptModulePayload(file: string, source: string, track: ScriptBundleTrack, scriptBuiltAt: number): Promise<RemoteScriptBundlePayload | null> {
  return compileRemoteScriptBundlePayload({ [file]: source }, track, scriptBuiltAt)
}

/**
 * Load one compiled script module from Turso `compiled_artifacts` for the given track.
 */
export async function buildRemoteScriptModuleFromGist(filename: string, track: ScriptBundleTrack = 'stable'): Promise<RemoteScriptBundlePayload | null> {
  try {
    const db = getTursoClient()
    if (!db) return null
    const userId = await resolvePrimaryAdminUserId(db)
    if (!userId) return null
    const record = await getArtifactByKey(userId, 'script', filename, db)
    if (!record || record.deletedAt !== null || !record.enabled) {
      return null
    }
    const compiled = await getCompiledArtifact(record.id, track, db)
    if (!compiled?.compiledContent) {
      return null
    }
    return {
      content: compiled.compiledContent,
      hash: compiled.contentHash,
      track,
    }
  } catch {
    return null
  }
}

/**
 * Load merged compiled script bundle from Turso `compiled_artifacts` for the given track.
 */
export async function buildRemoteScriptBundleFromGist(track: ScriptBundleTrack = 'stable'): Promise<RemoteScriptBundlePayload | null> {
  try {
    const db = getTursoClient()
    if (!db) return null
    const userId = await resolvePrimaryAdminUserId(db)
    if (!userId) return null
    const res = await db.execute({
      sql: `SELECT ca.compiled_content
            FROM compiled_artifacts ca
            INNER JOIN artifacts a ON a.id = ca.artifact_id
            WHERE ca.user_id = ? AND ca.track = ? AND a.type = 'script' AND a.enabled = 1 AND a.deleted_at IS NULL
            ORDER BY a.filename ASC`,
      args: [userId, track],
    })
    const parts = res.rows.map((row) => String((row as Record<string, unknown>).compiled_content))
    const content = parts.join('\n\n')
    if (!content.trim()) {
      return null
    }
    return {
      content,
      hash: createHash('sha1').update(content, 'utf8').digest('hex'),
      track,
    }
  } catch {
    return null
  }
}

/**
 * Build stable and alpha remote bundles directly from Turso `compiled_artifacts`.
 */
export async function buildRemoteScriptBundlesFromGist(): Promise<{
  stable: RemoteScriptBundlePayload | null
  alpha: RemoteScriptBundlePayload | null
}> {
  const [stable, alpha] = await Promise.all([buildRemoteScriptBundleFromGist('stable'), buildRemoteScriptBundleFromGist('alpha')])
  return { stable, alpha }
}
