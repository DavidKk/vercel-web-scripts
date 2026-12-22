import { getRules } from '@/app/actions/tampermonkey'
import { resolveWorkspaceOwnerUserId } from '@/services/artifacts/gitTursoStore'
import { inferRuleTargetType, type RuleConfig } from '@/services/tampermonkey/types'
import { listArtifactsForUser } from '@/services/turso/artifacts'
import { getTursoClient } from '@/services/turso/client'
import { matchUrl } from '@/utils/url'

export interface TabMatchSummary {
  url: string
  /** Script filenames that would run on this URL (@match or configured URL rules). */
  scripts: string[]
  count: number
}

function scriptMatchesUrl(file: string, headerMatch: string[], rules: RuleConfig[], url: string): boolean {
  const scriptRules = rules.filter((rule) => rule.script === file && inferRuleTargetType(rule) === 'script' && Boolean(rule.wildcard))
  if (scriptRules.length > 0) {
    return scriptRules.some((rule) => Boolean(rule.wildcard && matchUrl(rule.wildcard, url)))
  }
  return headerMatch.some((pattern) => Boolean(pattern && matchUrl(pattern, url)))
}

/**
 * List managed scripts that would execute on the given page URL (backed by Turso `artifacts` + `user_settings.url_rules`).
 */
export async function getTabMatchSummary(url: string): Promise<TabMatchSummary> {
  if (!url.startsWith('http://') && !url.startsWith('https://')) {
    return { url, scripts: [], count: 0 }
  }

  const db = getTursoClient()
  if (!db) {
    return { url, scripts: [], count: 0 }
  }
  const userId = await resolveWorkspaceOwnerUserId(db)
  const [rows, rules] = await Promise.all([listArtifactsForUser(userId, { type: 'script' }, db), getRules()])

  const scripts: string[] = []
  for (const row of rows) {
    if (!row.enabled) continue
    let headerMatch: string[] = []
    try {
      const meta = JSON.parse(row.metaJson || '{}') as { matches?: unknown }
      if (Array.isArray(meta.matches)) {
        headerMatch = meta.matches.filter((m): m is string => typeof m === 'string' && Boolean(m))
      }
    } catch {
      headerMatch = []
    }
    if (scriptMatchesUrl(row.filename, headerMatch, rules, url)) {
      scripts.push(row.filename)
    }
  }

  scripts.sort()
  return { url, scripts, count: scripts.length }
}
