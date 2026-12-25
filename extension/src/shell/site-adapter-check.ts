/**
 * Native extension background site-adapter check (`GME_hasSiteAdapter`).
 * Evaluates whether the caller tab's URL is already covered by at least one enabled
 * non-global URL matching rule and enabled userscript, without leaking rules across sites.
 */

import {
  ensureExtensionServicesState,
  loadLocalRulesForEnabledScriptKeys,
  loadManagedScriptListFromCacheForScriptKey,
  loadScriptEnabledMapForScriptKey,
  loadScriptKeyRules,
} from '@ext/shared/extension-storage'
import { matchUrl } from '@ext/shared/match-url'
import { type GME_SiteAdapterCheckOptions, type GME_SiteAdapterCheckResult, isGlobalAllSitesPattern } from '@shared/agent/small-model-judge'

import { normalizeAgentRuleWildcard } from './agent-extension-tools'

function normalizeScriptFilename(raw: string): string {
  return String(raw ?? '').trim()
}

const GENERIC_CAPABILITY_STOP_WORDS = new Set(['video', 'media', 'page', 'site', 'web', 'global', 'probe', 'auto', 'script', 'helper', 'adapter'])

function scriptMatchesCapabilityKey(file: string, capabilityKey: string | undefined): boolean {
  const cap = String(capabilityKey ?? '')
    .trim()
    .toLowerCase()
  if (!cap) return true
  const stem = file.toLowerCase().replace(/\.(?:user\.)?(?:ts|js)$/i, '')
  const capTokens = cap.split(/[^a-z0-9]+/).filter((token) => token.length >= 2 && !GENERIC_CAPABILITY_STOP_WORDS.has(token))
  if (capTokens.length === 0) return true
  const fileTokens = new Set(stem.split(/[^a-z0-9]+/).filter(Boolean))
  return capTokens.every((token) => fileTokens.has(token) || stem.includes(token))
}

function isSkillFilename(file: string): boolean {
  return /\.skill\.md$/i.test(file)
}

/**
 * Pure helper evaluating candidate rules and script enabled flags against a target page URL.
 * Exported for deterministic unit testing.
 * @param params Target tab URL, rule list, excluded rules, script enabled lookup, and optional excluded filenames
 * @returns Privacy-scoped `GME_SiteAdapterCheckResult`
 */
export function evaluateSiteAdapterRulesForUrl(params: {
  tabUrl: string
  rules: ReadonlyArray<{
    wildcard: string
    script: string
    enabled?: boolean
    mode?: 'include' | 'exclude' | 'script'
    targetType?: 'script' | 'skill'
  }>
  isScriptEnabled: (file: string) => boolean
  excludeFiles?: readonly string[]
  capabilityKey?: string
}): GME_SiteAdapterCheckResult {
  const tabUrl = String(params.tabUrl ?? '').trim()
  if (!/^https?:\/\//i.test(tabUrl)) {
    return { ok: true, adapted: false, matchedCount: 0 }
  }

  const excludedSet = new Set((params.excludeFiles ?? []).map((item) => normalizeScriptFilename(item).toLowerCase()).filter(Boolean))

  const explicitlyExcludedOnUrl = new Set<string>()
  for (const rule of params.rules) {
    if (rule.enabled === false || rule.mode !== 'exclude') continue
    const file = normalizeScriptFilename(rule.script)
    const wildcard = normalizeAgentRuleWildcard(rule.wildcard)
    if (!file || !wildcard) continue
    try {
      if (matchUrl(wildcard, tabUrl)) {
        explicitlyExcludedOnUrl.add(file.toLowerCase())
      }
    } catch {
      // Ignore malformed wildcard
    }
  }

  const matchedFiles = new Set<string>()
  for (const rule of params.rules) {
    if (rule.enabled === false || rule.mode === 'exclude') continue
    const file = normalizeScriptFilename(rule.script)
    if (!file || rule.targetType === 'skill' || isSkillFilename(file)) continue
    const lowerFile = file.toLowerCase()
    if (excludedSet.has(lowerFile) || explicitlyExcludedOnUrl.has(lowerFile)) continue
    if (!scriptMatchesCapabilityKey(file, params.capabilityKey)) continue

    const wildcard = normalizeAgentRuleWildcard(rule.wildcard)
    if (!wildcard || isGlobalAllSitesPattern(wildcard)) continue
    if (!params.isScriptEnabled(file)) continue

    try {
      if (matchUrl(wildcard, tabUrl)) {
        matchedFiles.add(lowerFile)
      }
    } catch {
      // Ignore malformed wildcard
    }
  }

  return {
    ok: true,
    adapted: matchedFiles.size > 0,
    matchedCount: matchedFiles.size,
  }
}

/**
 * Check whether the sender tab's URL is already covered by at least one active
 * non-global site-specific userscript rule across enabled Magky services.
 * @param options Optional exclusions (`excludeFiles`, `capabilityKey`)
 * @param sender Trusted sender metadata supplied by Chrome runtime messaging
 * @returns Privacy-scoped site-adapter check result for the current tab
 */
export async function checkTabSiteAdapter(options: GME_SiteAdapterCheckOptions | undefined, sender?: { tabId?: number; url?: string }): Promise<GME_SiteAdapterCheckResult> {
  const tabUrl = String(sender?.url ?? '').trim()
  if (!/^https?:\/\//i.test(tabUrl)) {
    return { ok: true, adapted: false, matchedCount: 0 }
  }

  try {
    const state = await ensureExtensionServicesState()
    const enabledServices = state.services.filter((s) => s.enabled !== false && s.scriptKey.trim())
    const scriptKeys = [...new Set(enabledServices.map((s) => s.scriptKey.trim()))]
    if (scriptKeys.length === 0) {
      return { ok: true, adapted: false, matchedCount: 0 }
    }

    const localRules = await loadLocalRulesForEnabledScriptKeys().catch(() => [])
    let totalMatchedCount = 0

    for (const scriptKey of scriptKeys) {
      const serverRules = await loadScriptKeyRules(scriptKey).catch(() => [])
      const scopedLocalRules = localRules
        .filter((r) => r.scriptKey === scriptKey)
        .map((r) => ({
          wildcard: r.wildcard,
          script: r.scriptFile || r.script,
          enabled: true,
          mode: r.mode,
          targetType: 'script' as const,
        }))

      const mergedRules = [...serverRules, ...scopedLocalRules]
      const candidateFiles = [...new Set(mergedRules.map((r) => normalizeScriptFilename(r.script)).filter(Boolean))]
      if (candidateFiles.length === 0) continue

      const knownScripts = await loadManagedScriptListFromCacheForScriptKey(scriptKey).catch(() => [])
      const knownFiles = new Set(knownScripts.map((s) => normalizeScriptFilename(s.file).toLowerCase()).filter(Boolean))
      const enabledMap = await loadScriptEnabledMapForScriptKey(scriptKey, candidateFiles).catch(() => new Map<string, boolean>())
      const evaluated = evaluateSiteAdapterRulesForUrl({
        tabUrl,
        rules: mergedRules,
        isScriptEnabled: (file) => enabledMap.get(file) !== false && (knownFiles.size === 0 || knownFiles.has(file.toLowerCase())),
        excludeFiles: options?.excludeFiles,
        capabilityKey: options?.capabilityKey,
      })
      totalMatchedCount += evaluated.matchedCount
    }

    return {
      ok: true,
      adapted: totalMatchedCount > 0,
      matchedCount: totalMatchedCount,
    }
  } catch {
    return { ok: false, adapted: false, matchedCount: 0 }
  }
}
