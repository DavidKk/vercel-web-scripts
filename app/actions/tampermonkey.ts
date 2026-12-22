'use server'

import { resolveWorkspaceOwnerUserId } from '@/services/artifacts/gitTursoStore'
import { getCurrentSessionUser } from '@/services/auth/session'
import { isRuleConfig, type RuleConfig } from '@/services/tampermonkey/types'
import { listArtifactsForUser } from '@/services/turso/artifacts'
import { getTursoClient } from '@/services/turso/client'
import { getGlobalUserSetting, resolvePrimaryAdminUserId, setGlobalUserSetting, URL_RULES_SETTING_KEY } from '@/services/turso/userSettings'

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
}

export async function getScriptsGistUpdatedAt(): Promise<number> {
  const db = getTursoClient()
  if (!db) {
    return Date.now()
  }
  const userId = await resolveWorkspaceOwnerUserId(db)
  const rows = await listArtifactsForUser(userId, { type: 'script' }, db)
  return rows.reduce((max, row) => Math.max(max, row.updatedAt), 0) || Date.now()
}

export async function getScriptsWithMeta(): Promise<{ scripts: Script[]; gistUpdatedAt: number }> {
  const db = getTursoClient()
  if (!db) {
    return { scripts: [], gistUpdatedAt: Date.now() }
  }
  const userId = await resolveWorkspaceOwnerUserId(db)
  const rows = await listArtifactsForUser(userId, { type: 'script' }, db)
  let latestUpdated = 0

  const scripts: Script[] = rows.map((row) => {
    if (row.updatedAt > latestUpdated) latestUpdated = row.updatedAt
    return {
      file: row.filename,
      name: row.name || row.filename,
      updatedAt: row.updatedAt,
      ...(row.description ? { description: row.description } : {}),
      ...(row.version ? { version: row.version } : {}),
      ...(row.contentHash ? { contentHash: row.contentHash } : {}),
    }
  })

  return { scripts, gistUpdatedAt: latestUpdated || Date.now() }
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
  const ownerId = ownerIdOverride || session?.user.id || (await resolvePrimaryAdminUserId(db))
  if (!ownerId) {
    throw new Error('No active user found to store URL rules.')
  }
  await setGlobalUserSetting(ownerId, URL_RULES_SETTING_KEY, rules.filter(isRuleConfig), db)
}
