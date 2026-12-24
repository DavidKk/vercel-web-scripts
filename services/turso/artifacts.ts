/**
 * Turso repository for unified artifact indexes (`artifacts`) and hot compiled outputs
 * (`compiled_artifacts`).
 *
 * Storage invariant:
 * - Full source code and commit history live in the user's Git repository (never duplicated here).
 * - `compiled_artifacts` stores ONLY the active `alpha` and `stable` outputs per artifact via UPSERT,
 *   so database size stays bounded regardless of how many Git commits accumulate.
 */

import type { Client } from '@libsql/client'
import { createHash, randomUUID } from 'crypto'

import { requireTursoClient } from './client'

export type ArtifactType = 'script' | 'skill' | 'config'
export type ArtifactTrack = 'alpha' | 'stable'

export interface ArtifactRecord {
  id: string
  userId: string
  type: ArtifactType
  filename: string
  gitPath: string
  name: string
  description: string
  version: string | null
  headCommitSha: string | null
  stableCommitSha: string | null
  contentHash: string | null
  byteLength: number
  metaJson: string
  otaStage: ArtifactTrack
  autoUpgrade: boolean
  lockedVersion: string | null
  enabled: boolean
  optimisticVer: number
  deletedAt: number | null
  createdAt: number
  updatedAt: number
}

export interface CompiledArtifactRecord {
  artifactId: string
  track: ArtifactTrack
  userId: string
  commitSha: string
  contentHash: string
  wrapperVersion: number
  compiledContent: string
  byteLength: number
  updatedAt: number
}

export interface UpsertArtifactInput {
  userId: string
  type: ArtifactType
  filename: string
  gitPath: string
  name: string
  description?: string
  version?: string | null
  headCommitSha?: string | null
  stableCommitSha?: string | null
  contentHash?: string | null
  byteLength?: number
  metaJson?: string
  otaStage?: ArtifactTrack
  autoUpgrade?: boolean
  lockedVersion?: string | null
  enabled?: boolean
  /** Optional optimistic concurrency guard when updating an existing row. */
  expectedOptimisticVer?: number
}

export interface UpsertCompiledArtifactInput {
  artifactId: string
  userId: string
  track: ArtifactTrack
  commitSha: string
  compiledContent: string
  wrapperVersion?: number
}

export class OptimisticLockError extends Error {
  constructor(message = 'Artifact was modified by another request. Reload and try again.') {
    super(message)
    this.name = 'OptimisticLockError'
  }
}

export function sha1Hex(content: string): string {
  return createHash('sha1').update(content, 'utf8').digest('hex')
}

function getDb(db?: Client): Client {
  return db ?? requireTursoClient()
}

function mapArtifactRow(row: Record<string, unknown>): ArtifactRecord {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    type: String(row.type) as ArtifactType,
    filename: String(row.filename),
    gitPath: String(row.git_path),
    name: String(row.name),
    description: String(row.description ?? ''),
    version: row.version == null ? null : String(row.version),
    headCommitSha: row.head_commit_sha == null ? null : String(row.head_commit_sha),
    stableCommitSha: row.stable_commit_sha == null ? null : String(row.stable_commit_sha),
    contentHash: row.content_hash == null ? null : String(row.content_hash),
    byteLength: Number(row.byte_length ?? 0),
    metaJson: String(row.meta_json ?? '{}'),
    otaStage: row.ota_stage === 'stable' ? 'stable' : 'alpha',
    autoUpgrade: Boolean(Number(row.auto_upgrade ?? 1)),
    lockedVersion: row.locked_version == null ? null : String(row.locked_version),
    enabled: Boolean(Number(row.enabled ?? 1)),
    optimisticVer: Number(row.optimistic_ver ?? 0),
    deletedAt: row.deleted_at == null ? null : Number(row.deleted_at),
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  }
}

function mapCompiledRow(row: Record<string, unknown>): CompiledArtifactRecord {
  return {
    artifactId: String(row.artifact_id),
    track: row.track === 'stable' ? 'stable' : 'alpha',
    userId: String(row.user_id),
    commitSha: String(row.commit_sha),
    contentHash: String(row.content_hash),
    wrapperVersion: Number(row.wrapper_version ?? 2),
    compiledContent: String(row.compiled_content),
    byteLength: Number(row.byte_length ?? 0),
    updatedAt: Number(row.updated_at),
  }
}

export async function listArtifactsForUser(userId: string, options?: { type?: ArtifactType; includeDeleted?: boolean }, db?: Client): Promise<ArtifactRecord[]> {
  const client = getDb(db)
  const clauses = ['user_id = ?']
  const args: Array<string | number> = [userId]

  if (options?.type) {
    clauses.push('type = ?')
    args.push(options.type)
  }
  if (!options?.includeDeleted) {
    clauses.push('deleted_at IS NULL')
  }

  const res = await client.execute({
    sql: `SELECT * FROM artifacts WHERE ${clauses.join(' AND ')} ORDER BY type ASC, filename ASC`,
    args,
  })
  return res.rows.map((row) => mapArtifactRow(row as Record<string, unknown>))
}

export async function getArtifactByKey(userId: string, type: ArtifactType, filename: string, db?: Client): Promise<ArtifactRecord | null> {
  const client = getDb(db)
  const res = await client.execute({
    sql: 'SELECT * FROM artifacts WHERE user_id = ? AND type = ? AND filename = ? LIMIT 1',
    args: [userId, type, filename],
  })
  return res.rows.length > 0 ? mapArtifactRow(res.rows[0] as Record<string, unknown>) : null
}

/**
 * Create or update an artifact metadata/pointer row, enforcing optimistic concurrency when supplied.
 */
export async function upsertArtifact(input: UpsertArtifactInput, db?: Client): Promise<ArtifactRecord> {
  const client = getDb(db)
  const existing = await getArtifactByKey(input.userId, input.type, input.filename, client)
  const now = Date.now()

  if (!existing) {
    const id = randomUUID()
    await client.execute({
      sql: `INSERT INTO artifacts (
              id, user_id, type, filename, git_path, name, description, version,
              head_commit_sha, stable_commit_sha, content_hash, byte_length, meta_json,
              ota_stage, auto_upgrade, locked_version, enabled, optimistic_ver, deleted_at,
              created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, ?, ?)`,
      args: [
        id,
        input.userId,
        input.type,
        input.filename,
        input.gitPath,
        input.name,
        input.description ?? '',
        input.version ?? null,
        input.headCommitSha ?? null,
        input.stableCommitSha ?? null,
        input.contentHash ?? null,
        input.byteLength ?? 0,
        input.metaJson ?? '{}',
        input.otaStage ?? 'alpha',
        input.autoUpgrade === false ? 0 : 1,
        input.lockedVersion ?? null,
        input.enabled === false ? 0 : 1,
        now,
        now,
      ],
    })
    const created = await getArtifactByKey(input.userId, input.type, input.filename, client)
    if (!created) throw new Error('Failed to load created artifact.')
    return created
  }

  if (input.expectedOptimisticVer !== undefined && existing.optimisticVer !== input.expectedOptimisticVer) {
    throw new OptimisticLockError()
  }

  const updateRes = await client.execute({
    sql: `UPDATE artifacts
          SET git_path = ?, name = ?, description = ?, version = ?,
              head_commit_sha = ?, stable_commit_sha = ?, content_hash = ?, byte_length = ?,
              meta_json = ?, ota_stage = ?, auto_upgrade = ?, locked_version = ?, enabled = ?,
              optimistic_ver = optimistic_ver + 1, deleted_at = NULL, updated_at = ?
          WHERE id = ? AND user_id = ? AND optimistic_ver = ?`,
    args: [
      input.gitPath,
      input.name,
      input.description ?? existing.description,
      input.version !== undefined ? input.version : existing.version,
      input.headCommitSha !== undefined ? input.headCommitSha : existing.headCommitSha,
      input.stableCommitSha !== undefined ? input.stableCommitSha : existing.stableCommitSha,
      input.contentHash !== undefined ? input.contentHash : existing.contentHash,
      input.byteLength !== undefined ? input.byteLength : existing.byteLength,
      input.metaJson !== undefined ? input.metaJson : existing.metaJson,
      input.otaStage ?? existing.otaStage,
      input.autoUpgrade !== undefined ? (input.autoUpgrade ? 1 : 0) : existing.autoUpgrade ? 1 : 0,
      input.lockedVersion !== undefined ? input.lockedVersion : existing.lockedVersion,
      input.enabled !== undefined ? (input.enabled ? 1 : 0) : existing.enabled ? 1 : 0,
      now,
      existing.id,
      input.userId,
      existing.optimisticVer,
    ],
  })

  if (updateRes.rowsAffected === 0) {
    throw new OptimisticLockError()
  }

  const updated = await getArtifactByKey(input.userId, input.type, input.filename, client)
  if (!updated) throw new Error('Failed to load updated artifact.')
  return updated
}

/**
 * Soft-delete an artifact row (preserves history in Git and audit trail).
 */
export async function softDeleteArtifact(userId: string, type: ArtifactType, filename: string, db?: Client): Promise<boolean> {
  const client = getDb(db)
  const now = Date.now()
  const res = await client.execute({
    sql: `UPDATE artifacts
          SET deleted_at = ?, optimistic_ver = optimistic_ver + 1, updated_at = ?
          WHERE user_id = ? AND type = ? AND filename = ? AND deleted_at IS NULL`,
    args: [now, now, userId, type, filename],
  })
  return res.rowsAffected > 0
}

/**
 * UPSERT the active hot compiled output for `(artifact_id, track)`.
 * Guarantees at most 2 rows per artifact (`alpha` and `stable`) — never accumulates history.
 */
export async function upsertCompiledArtifact(input: UpsertCompiledArtifactInput, db?: Client): Promise<CompiledArtifactRecord> {
  const client = getDb(db)
  const now = Date.now()
  const contentHash = sha1Hex(input.compiledContent)
  const byteLength = Buffer.byteLength(input.compiledContent, 'utf8')
  const wrapperVersion = input.wrapperVersion ?? 2

  await client.execute({
    sql: `INSERT INTO compiled_artifacts (
            artifact_id, track, user_id, commit_sha, content_hash, wrapper_version,
            compiled_content, byte_length, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(artifact_id, track) DO UPDATE SET
            commit_sha = excluded.commit_sha,
            content_hash = excluded.content_hash,
            wrapper_version = excluded.wrapper_version,
            compiled_content = excluded.compiled_content,
            byte_length = excluded.byte_length,
            updated_at = excluded.updated_at`,
    args: [input.artifactId, input.track, input.userId, input.commitSha, contentHash, wrapperVersion, input.compiledContent, byteLength, now],
  })

  const row = await getCompiledArtifact(input.artifactId, input.track, client)
  if (!row) throw new Error('Failed to load compiled artifact after upsert.')
  return row
}

export async function getCompiledArtifact(artifactId: string, track: ArtifactTrack, db?: Client): Promise<CompiledArtifactRecord | null> {
  const client = getDb(db)
  const res = await client.execute({
    sql: 'SELECT * FROM compiled_artifacts WHERE artifact_id = ? AND track = ? LIMIT 1',
    args: [artifactId, track],
  })
  return res.rows.length > 0 ? mapCompiledRow(res.rows[0] as Record<string, unknown>) : null
}

/**
 * Promote an artifact's current `alpha` hot build to `stable` without recompiling.
 */
export async function promoteAlphaToStable(userId: string, artifactId: string, db?: Client): Promise<CompiledArtifactRecord | null> {
  const client = getDb(db)
  const alpha = await getCompiledArtifact(artifactId, 'alpha', client)
  if (!alpha || alpha.userId !== userId) {
    return null
  }
  const promotedContent = alpha.compiledContent.replace(/^(\/\/ vws-wrapper:\d+\n)\/\/ vws-track:alpha\n/, '$1// vws-track:stable\n')
  const stable = await upsertCompiledArtifact(
    {
      artifactId,
      userId,
      track: 'stable',
      commitSha: alpha.commitSha,
      compiledContent: promotedContent,
      wrapperVersion: alpha.wrapperVersion,
    },
    client
  )
  await client.execute({
    sql: `UPDATE artifacts
          SET stable_commit_sha = ?, ota_stage = 'stable', optimistic_ver = optimistic_ver + 1, updated_at = ?
          WHERE id = ? AND user_id = ?`,
    args: [alpha.commitSha, Date.now(), artifactId, userId],
  })
  return stable
}
