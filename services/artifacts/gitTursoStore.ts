/**
 * Unified Git + Turso artifact store (replaces Gist-based storage).
 *
 * - Source of truth & full commit history: user's GitHub repository (`scripts/`, `skills/`, `config/`).
 * - Hot runtime reads & metadata indexes: Turso (`artifacts` + `compiled_artifacts`).
 * - `compiled_artifacts` stores at most 2 rows per artifact (`alpha`, `stable`) via UPSERT.
 */

import type { Client } from '@libsql/client'
import { randomUUID } from 'crypto'

import { deleteGitHubFile, type GitHubRepoTarget, listGitHubDirectory, readGitHubFile, upsertGitHubFile } from '@/services/git/githubRepo'
import { compileRemoteScriptModulePayload } from '@/services/tampermonkey/remoteScriptBundle.server'
import {
  type ArtifactRecord,
  type ArtifactTrack,
  type ArtifactType,
  getArtifactByKey,
  getCompiledArtifact,
  listArtifactsForUser,
  promoteAlphaToStable,
  sha1Hex,
  softDeleteArtifact,
  upsertArtifact,
  upsertCompiledArtifact,
} from '@/services/turso/artifacts'
import { requireTursoClient } from '@/services/turso/client'
import { getResolvedGitConnection } from '@/services/turso/gitConnections'
import { getGlobalUserSetting, resolvePrimaryAdminUserId, setGlobalUserSetting, URL_RULES_SETTING_KEY } from '@/services/turso/userSettings'
import { buildCapabilitySkillFilename, normalizeCapabilitySlug, resolveScriptProvenance, type ScriptProvenanceMeta } from '@/shared/capabilities/capability-metadata'
import { ENTRY_SCRIPT_RULES_FILE, isManagedScriptFilename } from '@/shared/managed-script-files'
import { resolveScriptOtaPolicy, type ScriptOtaPolicy } from '@/shared/script-ota-policy'
import { isManagedSkillFilename } from '@/shared/skills/filenames'
import { parseSkillMarkdown } from '@/shared/skills/parser'

export interface WorkspaceFileWrite {
  file: string
  content: string | null
  message?: string
}

export interface HotSkillSummary {
  id: string
  filename: string
  gitPath: string
  name: string
  description: string
  version: string | null
  contentHash: string | null
  byteLength: number
  commitSha: string | null
  ota?: ScriptOtaPolicy
  enabled: boolean
  updatedAt: number
  content?: string
  alphaContent?: string
  stableContent?: string
}

export function classifyArtifactFilename(filename: string): { type: ArtifactType; gitPath: string } | null {
  if (!filename || filename.includes('/') || filename.includes('\\') || filename.includes('..')) {
    return null
  }
  if (isManagedSkillFilename(filename)) {
    return { type: 'skill', gitPath: `skills/${filename}` }
  }
  if (isManagedScriptFilename(filename)) {
    return { type: 'script', gitPath: `scripts/${filename}` }
  }
  if (filename === ENTRY_SCRIPT_RULES_FILE) {
    return { type: 'config', gitPath: `config/${filename}` }
  }
  return null
}

async function resolveRepoTarget(userId: string, db: Client, forceRefresh = false): Promise<GitHubRepoTarget> {
  const conn = await getResolvedGitConnection(userId, db, forceRefresh ? { forceRefresh: true } : undefined)
  if (!conn || !conn.repoOwner || !conn.repoName || !conn.accessToken) {
    throw new Error('GitHub source repository is not connected. Configure it in /admin -> Git & Auth.')
  }
  return {
    owner: conn.repoOwner,
    repo: conn.repoName,
    branch: conn.defaultBranch || 'main',
    token: conn.accessToken,
  }
}

function isGitAuthCredentialError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error)
  return /bad credentials|http 401\b/i.test(msg)
}

async function withGitAuthRetry<T>(userId: string, db: Client, explicitTarget: GitHubRepoTarget | undefined, run: (target: GitHubRepoTarget) => Promise<T>): Promise<T> {
  const target = explicitTarget ?? (await resolveRepoTarget(userId, db, false))
  try {
    return await run(target)
  } catch (error) {
    if (explicitTarget || !isGitAuthCredentialError(error)) {
      throw error
    }
    const refreshedTarget = await resolveRepoTarget(userId, db, true)
    return run(refreshedTarget)
  }
}

async function recordAudit(
  db: Client,
  userId: string,
  actorKind: 'user' | 'agent' | 'mcp' | 'system',
  action: string,
  targetType: string,
  targetId: string,
  meta: Record<string, unknown>,
  traceId?: string
): Promise<void> {
  try {
    await db.execute({
      sql: `INSERT INTO audit_logs (id, user_id, actor_kind, action, target_type, target_id, trace_id, meta_json, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [randomUUID(), userId, actorKind, action, targetType, targetId, traceId ?? null, JSON.stringify(meta), Date.now()],
    })
  } catch {
    // Non-fatal
  }
}

function extractScriptMeta(filename: string, source: string, existingMetaJson?: string): { name: string; description: string; version: string | null; metaJson: string } {
  const nameMatch = source.match(/@name\s+([^\r\n]+)/)
  const descMatch = source.match(/@description\s+([^\r\n]+)/)
  const versionMatch = source.match(/@version\s+([^\r\n]+)/)
  const matches = Array.from(source.matchAll(/@match\s+([^\r\n]+)/g)).map((m) => m[1].trim())
  let preserved: Record<string, unknown> = {}
  if (existingMetaJson) {
    try {
      const parsed = JSON.parse(existingMetaJson) as unknown
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        preserved = { ...(parsed as Record<string, unknown>) }
      }
    } catch {
      preserved = {}
    }
  }
  const prevProvenance =
    preserved.provenance && typeof preserved.provenance === 'object' && !Array.isArray(preserved.provenance) ? (preserved.provenance as Partial<ScriptProvenanceMeta>) : undefined
  const provenance = resolveScriptProvenance({
    filename,
    content: source,
    storedMeta: prevProvenance,
  })
  return {
    name: nameMatch?.[1]?.trim() || filename,
    description: descMatch?.[1]?.trim() || '',
    version: versionMatch?.[1]?.trim() || null,
    metaJson: JSON.stringify({ ...preserved, matches, provenance }),
  }
}

/**
 * Active GitHub + Turso workspace context when both Turso and a GitHub repo connection are configured.
 */
export interface ActiveGitTursoContext {
  /** Connected Turso database client */
  db: Client
  /** Resolved workspace owner user id */
  userId: string
  /** Connected GitHub repository target */
  target: GitHubRepoTarget
}

/**
 * Resolve active GitHub + Turso workspace context, or return null when unconfigured (e.g. legacy Gist mode).
 * @param dbOverride Optional Turso client override
 * @returns Resolved workspace context or null
 */
export async function resolveActiveGitTursoContext(dbOverride?: Client): Promise<ActiveGitTursoContext | null> {
  try {
    const { getTursoClient } = await import('@/services/turso/client')
    const db = dbOverride ?? getTursoClient()
    if (!db) {
      return null
    }
    const userId = await resolveWorkspaceOwnerUserId(db)
    const target = await resolveRepoTarget(userId, db)
    return { db, userId, target }
  } catch {
    return null
  }
}

/**
 * Read a single managed artifact's raw source content from cache or GitHub Repo.
 * @param userId Workspace owner user id
 * @param filename Managed script, skill, or config filename
 * @param options Optional database and GitHub target overrides
 * @returns Source content + Turso artifact row, or null when not found
 */
export async function readWorkspaceArtifactSource(
  userId: string,
  filename: string,
  options?: { db?: Client; target?: GitHubRepoTarget }
): Promise<{ content: string; record: ArtifactRecord | null } | null> {
  const classified = classifyArtifactFilename(filename)
  if (!classified) {
    return null
  }
  const db = options?.db ?? requireTursoClient()
  const record = await getArtifactByKey(userId, classified.type, filename, db)
  if (record && record.deletedAt !== null) {
    return null
  }

  const cached = sourceCache.get(userId)
  if (cached && Date.now() - cached.fetchedAt < SOURCE_CACHE_TTL_MS && cached.files[filename]) {
    return { content: cached.files[filename].content, record }
  }

  const gitFile = await withGitAuthRetry(userId, db, options?.target, (target) => readGitHubFile(target, record?.gitPath || classified.gitPath))
  if (!gitFile) {
    return null
  }
  return { content: gitFile.content, record }
}

/**
 * Update human-maintained search aliases, keywords, and OTA policy fields on a Turso script artifact row.
 * @param userId Workspace owner user id
 * @param filename Managed script filename
 * @param metadata Aliases, keywords, and/or partial OTA policy overrides
 * @param db Optional Turso client override
 * @returns Updated Turso artifact row
 */
export async function updateScriptArtifactMetadata(
  userId: string,
  filename: string,
  metadata: { aliases?: string[]; keywords?: string[]; ota?: Partial<ScriptOtaPolicy> },
  db?: Client
): Promise<ArtifactRecord> {
  const client = db ?? requireTursoClient()
  const existing = await getArtifactByKey(userId, 'script', filename, client)
  if (!existing || existing.deletedAt !== null) {
    throw new Error(`Script not found: ${filename}`)
  }

  let parsedMeta: Record<string, unknown> = {}
  try {
    const raw = JSON.parse(existing.metaJson || '{}') as unknown
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      parsedMeta = { ...(raw as Record<string, unknown>) }
    }
  } catch {
    parsedMeta = {}
  }

  if (metadata.aliases !== undefined) {
    const clean = [...new Set(metadata.aliases.map((v) => v.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b))
    if (clean.length > 0) {
      parsedMeta.aliases = clean
    } else {
      delete parsedMeta.aliases
    }
  }

  if (metadata.keywords !== undefined) {
    const clean = [...new Set(metadata.keywords.map((v) => v.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b))
    if (clean.length > 0) {
      parsedMeta.keywords = clean
    } else {
      delete parsedMeta.keywords
    }
  }

  const currentOta = resolveScriptOtaPolicy({
    stage: existing.otaStage,
    autoUpgrade: existing.autoUpgrade,
    ...(existing.lockedVersion ? { lockedVersion: existing.lockedVersion } : {}),
  })
  const nextOta = metadata.ota ? resolveScriptOtaPolicy({ ...currentOta, ...metadata.ota }) : currentOta

  return upsertArtifact(
    {
      userId,
      type: 'script',
      filename: existing.filename,
      gitPath: existing.gitPath,
      name: existing.name,
      description: existing.description,
      version: existing.version,
      headCommitSha: existing.headCommitSha,
      stableCommitSha: existing.stableCommitSha,
      contentHash: existing.contentHash,
      byteLength: existing.byteLength,
      metaJson: JSON.stringify(parsedMeta),
      otaStage: nextOta.stage,
      autoUpgrade: nextOta.autoUpgrade,
      lockedVersion: metadata.ota && 'lockedVersion' in metadata.ota ? (metadata.ota.lockedVersion ?? null) : (nextOta.lockedVersion ?? null),
      enabled: existing.enabled,
    },
    client
  )
}

/**
 * Resolve the workspace owner userId (prefer active session user, fall back to primary admin).
 */
export async function resolveWorkspaceOwnerUserId(db?: Client): Promise<string> {
  const client = db ?? requireTursoClient()
  const session = await import('@/services/auth/session').then((m) => m.getCurrentSessionUser()).catch(() => null)
  if (session?.user.id) {
    return session.user.id
  }
  const adminId = await resolvePrimaryAdminUserId(client)
  if (!adminId) {
    throw new Error('No workspace owner user found in Turso. Complete /setup first.')
  }
  return adminId
}

const SOURCE_CACHE_TTL_MS = 20_000
interface SourceCacheEntry {
  fingerprint: string
  fetchedAt: number
  files: Record<string, { content: string; commitSha: string | null; type: ArtifactType }>
  updatedAt: number
}

const sourceCache = new Map<string, SourceCacheEntry>()

/**
 * Invalidate in-memory source cache for a user after any write/delete.
 */
export function invalidateWorkspaceSourceCache(userId?: string): void {
  if (userId) {
    sourceCache.delete(userId)
  } else {
    sourceCache.clear()
  }
}

/**
 * Load all active artifacts' source content from GitHub (cached briefly by DB fingerprint).
 */
export async function listWorkspaceSourceFiles(
  userId: string,
  options?: { db?: Client; target?: GitHubRepoTarget; skipCache?: boolean }
): Promise<{ files: Record<string, { content: string; commitSha: string | null; type: ArtifactType }>; updatedAt: number }> {
  const db = options?.db ?? requireTursoClient()
  const rows = await listArtifactsForUser(userId, undefined, db)
  const fingerprint = rows.map((r) => `${r.filename}:${r.headCommitSha ?? ''}:${r.updatedAt}`).join('|')
  const cached = sourceCache.get(userId)
  if (!options?.skipCache && cached && cached.fingerprint === fingerprint && Date.now() - cached.fetchedAt < SOURCE_CACHE_TTL_MS) {
    return { files: cached.files, updatedAt: cached.updatedAt }
  }

  let latestUpdated = 0
  const files = await withGitAuthRetry(userId, db, options?.target, async (target) => {
    const nextFiles: Record<string, { content: string; commitSha: string | null; type: ArtifactType }> = {}
    await Promise.all(
      rows.map(async (row) => {
        if (row.updatedAt > latestUpdated) latestUpdated = row.updatedAt
        // Reuse previously fetched file source when its Git headCommitSha has not changed
        const prevCached = !options?.skipCache ? cached?.files[row.filename] : undefined
        if (prevCached && row.headCommitSha && prevCached.commitSha === row.headCommitSha) {
          nextFiles[row.filename] = prevCached
          return
        }
        const gitFile = await readGitHubFile(target, row.gitPath)
        if (gitFile) {
          nextFiles[row.filename] = {
            content: gitFile.content,
            commitSha: row.headCommitSha,
            type: row.type,
          }
        }
      })
    )
    return nextFiles
  })

  const updatedAt = latestUpdated || Date.now()
  sourceCache.set(userId, { fingerprint, fetchedAt: Date.now(), files, updatedAt })
  return { files, updatedAt }
}

/**
 * Result summary returned by {@link syncWorkspaceArtifactsFromGit}.
 */
export interface GitWorkspaceSyncResult {
  /** Number of managed scripts indexed/updated in Turso */
  scripts: number
  /** Number of managed skills indexed/updated in Turso */
  skills: number
  /** Number of unchanged files skipped */
  skipped: number
  /** Per-file sync or compilation errors (other files still succeed) */
  errors: Array<{ file: string; error: string }>
}

const GIT_SYNC_CONCURRENCY = 6

async function syncSingleGitArtifact(
  userId: string,
  target: GitHubRepoTarget,
  type: 'script' | 'skill',
  gitPath: string,
  filename: string,
  remoteSha: string,
  builtAt: number,
  db: Client
): Promise<'synced' | 'skipped'> {
  const existing = await getArtifactByKey(userId, type, filename, db)
  if (existing && existing.deletedAt === null && existing.headCommitSha === remoteSha) {
    const hasAlpha = await getCompiledArtifact(existing.id, 'alpha', db)
    const hasStable = type === 'script' ? await getCompiledArtifact(existing.id, 'stable', db) : hasAlpha
    if (hasAlpha && hasStable) {
      return 'skipped'
    }
  }

  const gitFile = await readGitHubFile(target, gitPath)
  if (!gitFile) {
    return 'skipped'
  }

  const contentHash = sha1Hex(gitFile.content)
  const byteLength = Buffer.byteLength(gitFile.content, 'utf8')
  let name = filename
  let description = ''
  let version: string | null = null
  let metaJson = '{}'

  if (type === 'skill') {
    const parsed = parseSkillMarkdown(gitFile.content)
    name = parsed.name
    description = parsed.description
    version = parsed.version ?? null
    metaJson = JSON.stringify({ compactHint: parsed.compactHint, triggers: parsed.triggers })
  } else {
    const extracted = extractScriptMeta(filename, gitFile.content, existing?.metaJson)
    name = extracted.name
    description = extracted.description
    version = extracted.version
    metaJson = extracted.metaJson
  }

  const record = await upsertArtifact(
    {
      userId,
      type,
      filename,
      gitPath,
      name,
      description,
      version,
      headCommitSha: gitFile.sha,
      stableCommitSha: gitFile.sha,
      contentHash,
      byteLength,
      metaJson,
      otaStage: existing?.otaStage ?? 'stable',
      autoUpgrade: existing?.autoUpgrade,
      lockedVersion: existing?.lockedVersion,
      enabled: existing?.enabled ?? true,
    },
    db
  )

  if (type === 'script') {
    const [alphaCompiled, stableCompiled] = await Promise.all([
      compileRemoteScriptModulePayload(filename, gitFile.content, 'alpha', builtAt),
      compileRemoteScriptModulePayload(filename, gitFile.content, 'stable', builtAt),
    ])
    if (!alphaCompiled || !stableCompiled) {
      throw new Error(`Script ${filename} compiled to empty output.`)
    }
    await Promise.all([
      upsertCompiledArtifact({ artifactId: record.id, userId, track: 'alpha', commitSha: gitFile.sha, compiledContent: alphaCompiled.content }, db),
      upsertCompiledArtifact({ artifactId: record.id, userId, track: 'stable', commitSha: gitFile.sha, compiledContent: stableCompiled.content }, db),
    ])
  } else {
    await Promise.all([
      upsertCompiledArtifact({ artifactId: record.id, userId, track: 'alpha', commitSha: gitFile.sha, compiledContent: gitFile.content }, db),
      upsertCompiledArtifact({ artifactId: record.id, userId, track: 'stable', commitSha: gitFile.sha, compiledContent: gitFile.content }, db),
    ])
  }

  return 'synced'
}

/**
 * Pull and index existing managed scripts (`scripts/`) and skills (`skills/`) from the bound
 * GitHub repository into Turso / local SQLite (`artifacts` and `compiled_artifacts`).
 * Strictly read-only against GitHub — never modifies or deletes any remote repository files.
 * @param userId Workspace owner user id
 * @param options Optional database client, explicit GitHub target override, and audit trace id
 * @returns Summary counts of synced scripts, skills, skipped unchanged files, and per-file errors
 */
export async function syncWorkspaceArtifactsFromGit(
  userId: string,
  options?: { db?: Client; target?: GitHubRepoTarget; actorKind?: 'user' | 'agent' | 'mcp'; traceId?: string }
): Promise<GitWorkspaceSyncResult> {
  const db = options?.db ?? requireTursoClient()
  const builtAt = Date.now()
  const result: GitWorkspaceSyncResult = { scripts: 0, skills: 0, skipped: 0, errors: [] }

  await withGitAuthRetry(userId, db, options?.target, async (target) => {
    const [scriptEntries, skillEntries] = await Promise.all([listGitHubDirectory(target, 'scripts'), listGitHubDirectory(target, 'skills')])

    const candidates: Array<{ type: 'script' | 'skill'; gitPath: string; filename: string; sha: string }> = []
    for (const entry of scriptEntries) {
      if (entry.type !== 'file') continue
      const filename = entry.path.split('/').pop() ?? ''
      if (isManagedScriptFilename(filename)) {
        candidates.push({ type: 'script', gitPath: entry.path, filename, sha: entry.sha })
      }
    }
    for (const entry of skillEntries) {
      if (entry.type !== 'file') continue
      const filename = entry.path.split('/').pop() ?? ''
      if (isManagedSkillFilename(filename)) {
        candidates.push({ type: 'skill', gitPath: entry.path, filename, sha: entry.sha })
      }
    }

    for (let i = 0; i < candidates.length; i += GIT_SYNC_CONCURRENCY) {
      const batch = candidates.slice(i, i + GIT_SYNC_CONCURRENCY)
      await Promise.all(
        batch.map(async (item) => {
          try {
            const status = await syncSingleGitArtifact(userId, target, item.type, item.gitPath, item.filename, item.sha, builtAt, db)
            if (status === 'skipped') {
              result.skipped += 1
            } else if (item.type === 'script') {
              result.scripts += 1
            } else {
              result.skills += 1
            }
          } catch (err) {
            result.errors.push({ file: item.filename, error: err instanceof Error ? err.message : String(err) })
          }
        })
      )
    }
  })

  invalidateWorkspaceSourceCache(userId)
  await recordAudit(
    db,
    userId,
    options?.actorKind ?? 'user',
    'git.workspace_synced',
    'git_connection',
    userId,
    { scripts: result.scripts, skills: result.skills, skipped: result.skipped, errorCount: result.errors.length },
    options?.traceId
  )
  return result
}

/**
 * Persist file writes/deletes to GitHub Repo (source truth) and update Turso `artifacts`
 * plus the active `alpha` hot row in `compiled_artifacts`.
 */
export async function saveWorkspaceArtifacts(
  userId: string,
  writes: WorkspaceFileWrite[],
  options?: {
    actorKind?: 'user' | 'agent' | 'mcp'
    traceId?: string
    db?: Client
    target?: GitHubRepoTarget
  }
): Promise<{ saved: ArtifactRecord[]; deleted: string[] }> {
  const db = options?.db ?? requireTursoClient()
  const actorKind = options?.actorKind ?? 'user'
  const builtAt = Date.now()

  return withGitAuthRetry(userId, db, options?.target, async (target) => {
    const saved: ArtifactRecord[] = []
    const deleted: string[] = []

    for (const write of writes) {
      const classified = classifyArtifactFilename(write.file)
      if (!classified) {
        continue
      }

      const { type, gitPath } = classified
      if (write.content === null) {
        await deleteGitHubFile(target, gitPath, write.message || `chore(${type}): delete ${write.file}`)
        await softDeleteArtifact(userId, type, write.file, db)
        await recordAudit(db, userId, actorKind, `${type}.delete`, type, write.file, { gitPath }, options?.traceId)
        deleted.push(write.file)
        continue
      }

      const commitMsg = write.message || `chore(${type}): update ${write.file}`
      const written = await upsertGitHubFile(target, gitPath, write.content, commitMsg)
      const contentHash = sha1Hex(write.content)
      const byteLength = Buffer.byteLength(write.content, 'utf8')

      let name = write.file
      let description = ''
      let version: string | null = null
      let metaJson = '{}'

      if (type === 'skill') {
        const parsed = parseSkillMarkdown(write.content)
        name = parsed.name
        description = parsed.description
        version = parsed.version ?? null
        metaJson = JSON.stringify({ compactHint: parsed.compactHint, triggers: parsed.triggers })
      } else if (type === 'script') {
        const existingScript = await getArtifactByKey(userId, 'script', write.file, db)
        const extracted = extractScriptMeta(write.file, write.content, existingScript?.metaJson)
        name = extracted.name
        description = extracted.description
        version = extracted.version
        metaJson = extracted.metaJson
      }

      const record = await upsertArtifact(
        {
          userId,
          type,
          filename: write.file,
          gitPath,
          name,
          description,
          version,
          headCommitSha: written.commitSha,
          contentHash,
          byteLength,
          metaJson,
          otaStage: 'alpha',
        },
        db
      )

      if (type === 'script') {
        const compiled = await compileRemoteScriptModulePayload(write.file, write.content, 'alpha', builtAt)
        if (!compiled) {
          throw new Error(`Script ${write.file} compiled to empty output.`)
        }
        await upsertCompiledArtifact(
          {
            artifactId: record.id,
            userId,
            track: 'alpha',
            commitSha: written.commitSha,
            compiledContent: compiled.content,
          },
          db
        )
      } else {
        // Cache active Skill / Config body in Turso so extension reads never hit GitHub API.
        await upsertCompiledArtifact(
          {
            artifactId: record.id,
            userId,
            track: 'alpha',
            commitSha: written.commitSha,
            compiledContent: write.content,
          },
          db
        )
      }

      await recordAudit(db, userId, actorKind, `${type}.save`, type, record.id, { filename: write.file, commitSha: written.commitSha }, options?.traceId)
      saved.push(record)
    }

    invalidateWorkspaceSourceCache(userId)
    return { saved, deleted }
  })
}

/**
 * Fleet-lock a script or skill artifact to a semver (defaults to its stored `@version` / frontmatter `version`).
 */
export async function lockArtifactVersion(userId: string, filename: string, version?: string, options?: { db?: Client; traceId?: string }): Promise<ArtifactRecord> {
  const db = options?.db ?? requireTursoClient()
  const classified = classifyArtifactFilename(filename)
  const targetType: ArtifactType = classified?.type === 'skill' ? 'skill' : 'script'
  const record = await getArtifactByKey(userId, targetType, filename, db)
  if (!record || record.deletedAt !== null) {
    throw new Error(`Artifact not found: ${filename}`)
  }
  const lockedVersion = version?.trim() || record.version?.trim() || '0.0.0'
  const now = Date.now()
  await db.execute({
    sql: `UPDATE artifacts SET locked_version = ?, auto_upgrade = 0, optimistic_ver = optimistic_ver + 1, updated_at = ? WHERE id = ? AND user_id = ?`,
    args: [lockedVersion, now, record.id, userId],
  })
  const updated = await getArtifactByKey(userId, targetType, filename, db)
  if (!updated) throw new Error('Failed to reload locked artifact.')
  await recordAudit(db, userId, 'user', `${targetType}.lock_version`, targetType, record.id, { filename, lockedVersion }, options?.traceId)
  return updated
}

/**
 * Remove fleet lock from a script or skill artifact and re-enable auto-upgrade.
 */
export async function unlockArtifactVersion(userId: string, filename: string, options?: { db?: Client; traceId?: string }): Promise<ArtifactRecord> {
  const db = options?.db ?? requireTursoClient()
  const classified = classifyArtifactFilename(filename)
  const targetType: ArtifactType = classified?.type === 'skill' ? 'skill' : 'script'
  const record = await getArtifactByKey(userId, targetType, filename, db)
  if (!record || record.deletedAt !== null) {
    throw new Error(`Artifact not found: ${filename}`)
  }
  const now = Date.now()
  await db.execute({
    sql: `UPDATE artifacts SET locked_version = NULL, auto_upgrade = 1, optimistic_ver = optimistic_ver + 1, updated_at = ? WHERE id = ? AND user_id = ?`,
    args: [now, record.id, userId],
  })
  const updated = await getArtifactByKey(userId, targetType, filename, db)
  if (!updated) throw new Error('Failed to reload unlocked artifact.')
  await recordAudit(db, userId, 'user', `${targetType}.unlock_version`, targetType, record.id, { filename }, options?.traceId)
  return updated
}

/**
 * Hot read of one compiled script module directly from Turso (zero GitHub API calls).
 */
export async function getHotScriptModule(
  userId: string,
  filename: string,
  track: ArtifactTrack = 'stable',
  db?: Client
): Promise<{ content: string; hash: string; track: ArtifactTrack } | null> {
  const client = db ?? requireTursoClient()
  const record = await getArtifactByKey(userId, 'script', filename, client)
  if (!record || record.deletedAt !== null || !record.enabled) {
    return null
  }
  const compiled = await getCompiledArtifact(record.id, track, client)
  if (!compiled?.compiledContent) {
    return null
  }
  return {
    content: compiled.compiledContent,
    hash: compiled.contentHash,
    track,
  }
}

/**
 * Hot read of all active script module metadata + compiled hashes from Turso (1 SQL query).
 */
export async function listHotScriptModulesForManifest(
  userId: string,
  db?: Client
): Promise<Array<{ record: ArtifactRecord; track: ArtifactTrack; contentHash: string; matches: string[] }>> {
  const client = db ?? requireTursoClient()
  const res = await client.execute({
    sql: `SELECT a.*, ca.track AS ca_track, ca.content_hash AS ca_hash
          FROM artifacts a
          INNER JOIN compiled_artifacts ca ON ca.artifact_id = a.id
          WHERE a.user_id = ? AND a.type = 'script' AND a.enabled = 1 AND a.deleted_at IS NULL
            AND ca.track = CASE WHEN a.ota_stage = 'alpha' THEN 'alpha' ELSE 'stable' END
          ORDER BY a.filename ASC`,
    args: [userId],
  })
  return res.rows.map((r) => {
    const row = r as Record<string, unknown>
    let matches: string[] = []
    try {
      const parsed = JSON.parse(String(row.meta_json ?? '{}')) as { matches?: unknown }
      if (Array.isArray(parsed.matches)) {
        matches = parsed.matches.filter((m): m is string => typeof m === 'string' && Boolean(m))
      }
    } catch {
      matches = []
    }
    const record: ArtifactRecord = {
      id: String(row.id),
      userId: String(row.user_id),
      type: 'script',
      filename: String(row.filename),
      gitPath: String(row.git_path),
      name: String(row.name),
      description: String(row.description ?? ''),
      version: row.version != null ? String(row.version) : null,
      headCommitSha: row.head_commit_sha != null ? String(row.head_commit_sha) : null,
      stableCommitSha: row.stable_commit_sha != null ? String(row.stable_commit_sha) : null,
      contentHash: row.content_hash != null ? String(row.content_hash) : null,
      byteLength: Number(row.byte_length ?? 0),
      metaJson: String(row.meta_json ?? '{}'),
      otaStage: row.ota_stage === 'stable' ? 'stable' : 'alpha',
      autoUpgrade: Number(row.auto_upgrade ?? 1) === 1,
      lockedVersion: row.locked_version != null ? String(row.locked_version) : null,
      enabled: Number(row.enabled ?? 1) === 1,
      optimisticVer: Number(row.optimistic_ver ?? 1),
      deletedAt: row.deleted_at != null ? Number(row.deleted_at) : null,
      createdAt: Number(row.created_at ?? 0),
      updatedAt: Number(row.updated_at ?? 0),
    }
    return {
      record,
      track: row.ca_track === 'alpha' ? 'alpha' : 'stable',
      contentHash: String(row.ca_hash ?? ''),
      matches,
    }
  })
}

/**
 * Promote a script or skill's current `alpha` hot build to `stable` without recompiling or calling GitHub.
 */
export async function publishArtifactStable(userId: string, filename: string, options?: { db?: Client; traceId?: string }) {
  const db = options?.db ?? requireTursoClient()
  const classified = classifyArtifactFilename(filename)
  const targetType: ArtifactType = classified?.type === 'skill' ? 'skill' : 'script'
  const record = await getArtifactByKey(userId, targetType, filename, db)
  if (!record || record.deletedAt !== null) {
    throw new Error(`Artifact not found: ${filename}`)
  }
  const promoted = await promoteAlphaToStable(userId, record.id, db)
  if (!promoted) {
    throw new Error(`No alpha build found for ${filename}. Save the file first.`)
  }
  await recordAudit(db, userId, 'user', `${targetType}.publish_stable`, targetType, record.id, { filename, commitSha: promoted.commitSha }, options?.traceId)
  return promoted
}

/**
 * Hot read of all active Skills directly from Turso (zero GitHub API calls), including both `stable` and `alpha` track snapshots.
 */
export async function listHotSkills(userId: string, options?: { includeContent?: boolean; db?: Client }): Promise<HotSkillSummary[]> {
  const db = options?.db ?? requireTursoClient()
  const rows = await listArtifactsForUser(userId, { type: 'skill' }, db)

  const results: HotSkillSummary[] = []
  for (const row of rows) {
    let alphaContent: string | undefined
    let stableContent: string | undefined
    if (options?.includeContent) {
      const [alphaRow, stableRow] = await Promise.all([getCompiledArtifact(row.id, 'alpha', db), getCompiledArtifact(row.id, 'stable', db)])
      alphaContent = alphaRow?.compiledContent
      stableContent = stableRow?.compiledContent
    }
    const defaultContent = row.otaStage === 'stable' ? (stableContent ?? alphaContent) : (stableContent ?? alphaContent)
    const ota = resolveScriptOtaPolicy({
      stage: row.otaStage,
      autoUpgrade: row.autoUpgrade,
      ...(row.lockedVersion ? { lockedVersion: row.lockedVersion } : {}),
    })
    results.push({
      id: row.id,
      filename: row.filename,
      gitPath: row.gitPath,
      name: row.name,
      description: row.description,
      version: row.version,
      contentHash: row.contentHash,
      byteLength: row.byteLength,
      commitSha: row.headCommitSha,
      ota,
      enabled: row.enabled,
      updatedAt: row.updatedAt,
      ...(options?.includeContent
        ? {
            content: defaultContent ?? '',
            ...(alphaContent !== undefined ? { alphaContent } : {}),
            ...(stableContent !== undefined ? { stableContent } : {}),
          }
        : {}),
    })
  }
  return results
}

/**
 * Hot read of compiled script bundle directly from Turso (zero recompilation, zero GitHub API calls).
 */
export async function getHotScriptBundle(
  userId: string,
  track: ArtifactTrack = 'stable',
  db?: Client
): Promise<{ content: string; hash: string; count: number; track: ArtifactTrack }> {
  const client = db ?? requireTursoClient()
  const res = await client.execute({
    sql: `SELECT ca.compiled_content, ca.commit_sha, a.filename
          FROM compiled_artifacts ca
          INNER JOIN artifacts a ON a.id = ca.artifact_id
          WHERE ca.user_id = ? AND ca.track = ? AND a.type = 'script' AND a.enabled = 1 AND a.deleted_at IS NULL
          ORDER BY a.filename ASC`,
    args: [userId, track],
  })

  const parts = res.rows.map((row) => String((row as Record<string, unknown>).compiled_content))
  const content = parts.join('\n\n')
  return {
    content,
    hash: sha1Hex(content),
    count: parts.length,
    track,
  }
}

/**
 * Atomically delete an entire Capability Suite (`Skill + Probe Listener + Dynamic Site Adapters`)
 * from GitHub + Turso AND remove all URL matching rules bound to any of those deleted artifacts.
 * @param userId Workspace owner user ID
 * @param capabilityId Capability slug or skill filename
 * @param options Optional explicit file list, database override, and traceId
 * @returns Summary of deleted files and cleaned URL rules
 */
export async function deleteWorkspaceCapabilitySuite(
  userId: string,
  capabilityId: string,
  options?: { explicitFiles?: string[]; db?: Client; traceId?: string }
): Promise<{ capabilityId: string; deletedFiles: string[]; deletedRulesCount: number }> {
  const slug = normalizeCapabilitySlug(capabilityId)
  if (!slug) {
    throw new Error('Invalid capability identifier.')
  }

  const db = options?.db ?? requireTursoClient()
  const allRows = await listArtifactsForUser(userId, undefined, db)
  const knownSlugs = new Set<string>([
    slug,
    ...allRows
      .filter((r) => r.type === 'skill')
      .map((r) => normalizeCapabilitySlug(r.filename))
      .filter(Boolean),
  ])

  const targetFiles = new Set<string>()
  const canonicalSkill = buildCapabilitySkillFilename(slug)
  for (const row of allRows) {
    if (row.type === 'skill' && (row.filename.toLowerCase() === canonicalSkill.toLowerCase() || normalizeCapabilitySlug(row.filename) === slug)) {
      targetFiles.add(row.filename)
      continue
    }
    if (row.type === 'script') {
      let storedProv: Partial<ScriptProvenanceMeta> | undefined
      try {
        const parsed = JSON.parse(row.metaJson || '{}') as { provenance?: Partial<ScriptProvenanceMeta> }
        storedProv = parsed.provenance
      } catch {
        storedProv = undefined
      }
      const prov = resolveScriptProvenance({
        filename: row.filename,
        storedMeta: storedProv,
        knownCapabilitySlugs: knownSlugs,
      })
      if (prov.capabilityId === slug) {
        targetFiles.add(row.filename)
      }
    }
  }

  for (const extra of options?.explicitFiles ?? []) {
    const trimmed = extra.trim()
    if (trimmed && classifyArtifactFilename(trimmed)) {
      targetFiles.add(trimmed)
    }
  }

  const deletedFiles = Array.from(targetFiles).sort((a, b) => a.localeCompare(b))
  if (deletedFiles.length > 0) {
    await saveWorkspaceArtifacts(
      userId,
      deletedFiles.map((file) => ({ file, content: null, message: `chore(capability): remove suite ${slug} (${file})` })),
      {
        db,
        actorKind: 'user',
        traceId: options?.traceId,
      }
    )
  }

  let deletedRulesCount = 0
  const rawRules = await getGlobalUserSetting<Array<{ id?: string; wildcard?: string; script?: string; targetType?: string }>>(URL_RULES_SETTING_KEY, db).catch(() => null)
  if (Array.isArray(rawRules) && rawRules.length > 0) {
    const deletedLower = new Set(deletedFiles.map((f) => f.toLowerCase()))
    const remaining = rawRules.filter((rule) => {
      const scriptName = typeof rule?.script === 'string' ? rule.script.trim().toLowerCase() : ''
      if (scriptName && deletedLower.has(scriptName)) {
        deletedRulesCount += 1
        return false
      }
      return true
    })
    if (deletedRulesCount > 0) {
      await setGlobalUserSetting(userId, URL_RULES_SETTING_KEY, remaining, db)
    }
  }

  return {
    capabilityId: slug,
    deletedFiles,
    deletedRulesCount,
  }
}
