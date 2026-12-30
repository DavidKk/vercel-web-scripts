'use server'

import { resolveWorkspaceOwnerUserId } from '@/services/artifacts/gitTursoStore'
import { getCurrentSessionUser } from '@/services/auth/session'
import { isRuleConfig, type RuleConfig } from '@/services/tampermonkey/types'
import { listArtifactsForUser } from '@/services/turso/artifacts'
import { getTursoClient } from '@/services/turso/client'
import { getGlobalUserSetting, resolvePrimaryAdminUserId, setGlobalUserSetting, URL_RULES_SETTING_KEY } from '@/services/turso/userSettings'
import { getWorkspaceType } from '@/services/turso/workspace'
import { type MagkyScriptRole, normalizeCapabilitySlug, resolveScriptProvenance, type ScriptProvenanceMeta } from '@/shared/capabilities/capability-metadata'
import { resolveScriptOtaPolicy, type ScriptOtaPolicy } from '@/shared/script-ota-policy'

export interface Script {
  name: string
  file: string
  /** Last known content change time (epoch ms) */
  updatedAt: number
  /** Userscript @description when available */
  description?: string
  /** Userscript @icon URL when available */
  icon?: string
  /** Userscript @version when available */
  version?: string
  /** Userscript @author when available */
  author?: string
  /** SHA-1 content hash from Turso artifacts */
  contentHash?: string
  /** Linked capability slug when part of a capability suite */
  capabilityId?: string
  /** Linked `.skill.md` filename when part of a capability suite */
  skillFile?: string
  /** Script role (`standalone`, `probe`, or `materialized`) */
  role?: MagkyScriptRole
  /** Creation provenance tag (e.g. `wake:...`, `slash:/...`, `chat:agent`, `manual:editor`) */
  source?: string
  /** Target domain for dynamically materialized site adapters */
  site?: string
  /** Server OTA policy (`stage`, `autoUpgrade`, optional `lockedVersion`) */
  ota?: ScriptOtaPolicy
}

/**
 * Lightweight `.skill.md` metadata entry returned alongside managed scripts (no markdown body).
 */
export interface SkillMeta {
  /** Managed `.skill.md` filename */
  file: string
  /** Display title from frontmatter `name` */
  name: string
  /** Last known content change time (epoch ms) */
  updatedAt: number
  /** Short summary from frontmatter `description` */
  description?: string
  /** Semantic version from frontmatter `version` */
  version?: string
  /** SHA-1 content hash from Turso artifacts */
  contentHash?: string
  /** Server OTA policy (`stage`, `autoUpgrade`, optional `lockedVersion`) */
  ota?: ScriptOtaPolicy
}

/**
 * Return the latest script/skill revision timestamp (including soft-deletions) for cache invalidation.
 * @returns Latest capability mutation epoch timestamp in milliseconds
 */
export async function getScriptsGistUpdatedAt(): Promise<number> {
  const db = getTursoClient()
  if (!db) {
    return Date.now()
  }
  const userId = await resolveWorkspaceOwnerUserId(db)
  const result = await db.execute({
    sql: `SELECT MAX(CASE WHEN COALESCE(deleted_at, 0) > updated_at THEN deleted_at ELSE updated_at END) AS rev
          FROM artifacts
          WHERE user_id = ? AND type IN ('script', 'skill')`,
    args: [userId],
  })
  const rev = Number(result.rows[0]?.rev ?? 0)
  return Number.isFinite(rev) && rev > 0 ? rev : Date.now()
}

/**
 * List active user scripts and skill metadata with capability provenance and overall revision timestamp.
 * @returns Active scripts array, skill metadata array, and latest revision timestamp
 */
export async function getScriptsWithMeta(): Promise<{ scripts: Script[]; skills: SkillMeta[]; gistUpdatedAt: number }> {
  const db = getTursoClient()
  if (!db) {
    return { scripts: [], skills: [], gistUpdatedAt: Date.now() }
  }
  const userId = await resolveWorkspaceOwnerUserId(db)
  const allRows = await listArtifactsForUser(userId, { includeDeleted: true }, db)
  const activeRows = allRows.filter((r) => !r.deletedAt)
  const skillRows = activeRows.filter((r) => r.type === 'skill')
  const knownSlugs = new Set<string>(skillRows.map((r) => normalizeCapabilitySlug(r.filename)).filter(Boolean))
  let latestUpdated = 0
  for (const row of allRows) {
    if (row.type !== 'script' && row.type !== 'skill') continue
    const rowRev = Math.max(row.updatedAt, row.deletedAt ?? 0)
    if (rowRev > latestUpdated) latestUpdated = rowRev
  }
  const rows = activeRows.filter((r) => r.type === 'script')

  const scripts: Script[] = rows.map((row) => {
    let storedProv: Partial<ScriptProvenanceMeta> | undefined
    try {
      const parsed = JSON.parse(row.metaJson || '{}') as { provenance?: Partial<ScriptProvenanceMeta>; matches?: string[] }
      storedProv = parsed.provenance
      if (storedProv?.role === 'materialized' && !storedProv.site && Array.isArray(parsed.matches) && parsed.matches.length === 1) {
        storedProv = { ...storedProv, site: parsed.matches[0] }
      }
    } catch {
      storedProv = undefined
    }
    const prov = resolveScriptProvenance({
      filename: row.filename,
      storedMeta: storedProv,
      knownCapabilitySlugs: knownSlugs,
    })
    return {
      file: row.filename,
      name: row.name || row.filename,
      updatedAt: row.updatedAt,
      ...(row.description ? { description: row.description } : {}),
      ...(row.version ? { version: row.version } : {}),
      ...(row.contentHash ? { contentHash: row.contentHash } : {}),
      ...(prov.capabilityId ? { capabilityId: prov.capabilityId } : {}),
      ...(prov.skillFile ? { skillFile: prov.skillFile } : {}),
      role: prov.role,
      ...(prov.source ? { source: prov.source } : {}),
      ...(prov.site ? { site: prov.site } : {}),
      ota: resolveScriptOtaPolicy({
        stage: row.otaStage,
        autoUpgrade: row.autoUpgrade,
        ...(row.lockedVersion ? { lockedVersion: row.lockedVersion } : {}),
      }),
    }
  })

  const skills: SkillMeta[] = skillRows.map((row) => ({
    file: row.filename,
    name: row.name || row.filename,
    updatedAt: row.updatedAt,
    ...(row.description ? { description: row.description } : {}),
    ...(row.version ? { version: row.version } : {}),
    ...(row.contentHash ? { contentHash: row.contentHash } : {}),
    ota: resolveScriptOtaPolicy({
      stage: row.otaStage,
      autoUpgrade: row.autoUpgrade,
      ...(row.lockedVersion ? { lockedVersion: row.lockedVersion } : {}),
    }),
  }))

  return { scripts, skills, gistUpdatedAt: latestUpdated || Date.now() }
}

/** @deprecated Prefer {@link getScriptsWithMeta} */
export async function getScripts(): Promise<Script[]> {
  const { scripts } = await getScriptsWithMeta()
  return scripts
}

export async function getRules(): Promise<RuleConfig[]> {
  const db = getTursoClient()
  if (!db) {
    return []
  }
  const stored = await getGlobalUserSetting<unknown[]>(URL_RULES_SETTING_KEY, db).catch(() => null)
  return Array.isArray(stored) ? stored.filter(isRuleConfig) : []
}

export async function updateRules(rules: RuleConfig[], ownerIdOverride?: string) {
  const db = getTursoClient()
  if (!db) {
    throw new Error('Turso database is not configured; cannot persist URL rules.')
  }
  const session = ownerIdOverride ? null : await getCurrentSessionUser().catch(() => null)
  if (!ownerIdOverride && session && session.user.role !== 'admin') {
    const workspaceType = await getWorkspaceType(db).catch(() => 'personal' as const)
    if (workspaceType === 'team') {
      throw new Error('Read-only team workspace: only administrators can modify shared URL rules.')
    }
  }
  const ownerId = ownerIdOverride || session?.user.id || (await resolvePrimaryAdminUserId(db))
  if (!ownerId) {
    throw new Error('No active user found to store URL rules.')
  }
  await setGlobalUserSetting(ownerId, URL_RULES_SETTING_KEY, rules.filter(isRuleConfig), db)
}
