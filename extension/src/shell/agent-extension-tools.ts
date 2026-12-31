/**
 * Background handlers for Agent-maintained Web Scripts and safe extension config updates.
 * Allows both In-Page Agent Pill and Sidepanel Agent to inspect, toggle, and maintain scripts.
 */

import {
  clearGmRuleCaches,
  clearRuntimeModuleCachesForEnabledScriptKeys,
  loadLocalRulesForEnabledScriptKeys,
  loadScriptEnabledMapForScriptKey,
  loadScriptKeyRules,
  loadScriptKeyScriptsGroupsFromCache,
  refreshScriptListsForEnabledScriptKeys,
  saveScriptKeyRules,
  setScriptEnabled,
  setShellLogOutputMode,
  setShellNetworkEnabled,
  syncRulesForEnabledScriptKeys,
} from '@ext/shared/extension-storage'
import { deleteLocalScript, getLocalScript, isLocalWorkspaceScriptKey, LOCAL_WORKSPACE_SCRIPT_KEY, upsertLocalScript } from '@ext/shared/local-workspace'
import { resolveReadableTargetService, resolveWritableTargetService } from '@ext/shared/resolve-target-service'
import { invalidateTabMatchCache } from '@ext/shared/tab-match-cache'
import { AGENT_PILL_ENABLED_STORAGE_KEY } from '@shared/agent/web-storage-client'
import {
  buildCapabilityProbeFilename,
  buildMaterializedAdapterFilename,
  normalizeCapabilitySiteDomain,
  normalizeCapabilitySlug,
  parseFilenameProvenance,
  parseUserscriptProvenanceHeaders,
  stampUserscriptProvenanceHeaders,
} from '@shared/capabilities/capability-metadata'
import { isManagedScriptFilename } from '@shared/managed-script-files'
import { formatScriptTsDiagnosticsSummary, type ScriptTsDiagnostic } from '@shared/scripts/ts-diagnostics'
import { formatSecretFindings, hasBlockingSecrets, maskSensitiveTokens, scanContentForSecrets } from '@shared/security/secret-rules'
import { isStrictSemverVersion } from '@shared/semver-compare'
import type { ShellLogOutputMode } from '@shared/shell-log-output'

import { fetchWithServiceAuth } from '../shared/extension-auth'
import { refreshShellLogOutputModeCache } from '../shared/shell-log-output-cache'
import { refreshAllBadges } from './background-status'

export type AgentExtensionToolResult = { ok: true; data?: unknown } | { ok: false; error: string }

/**
 * Optional runtime provenance context supplied by `AgentRuntimeEngine` during wake or `/skill` runs
 * so `handleAgentScriptsUpsert` deterministically normalizes `.dyn.<site>.ts` filenames and stamps headers.
 */
export interface ScriptUpsertProvenanceContext {
  /** Active capability slug when executing a wake or `/skill` run */
  capabilityId?: string
  /** Provenance source tag (e.g. `"wake:video-auto-like.probe.ts"` or `"slash:/video-auto-like"`) */
  source?: string
  /** Normalized base domain of the target tab */
  targetSite?: string
  /** True when the current run is materializing a site-specific adapter */
  isMaterializationRun?: boolean
}

/** Tracks recent canonical filename rewrites (`rawName -> canonicalName`) so subsequent `ext_rules_upsert` calls auto-align. */
const recentCanonicalScriptRenames = new Map<string, { canonicalFile: string; ts: number }>()

function isValidShellLogOutputMode(value: string): value is ShellLogOutputMode {
  return value === 'console' || value === 'logviewer' || value === 'none'
}

/**
 * List all known managed web scripts across enabled services with their current enabled flag.
 * Refreshes the script list cache from enabled servers first so deletions/additions are reflected immediately.
 * @returns Tool execution result with count, summary, and scripts array
 */
export async function handleAgentScriptsList(): Promise<AgentExtensionToolResult> {
  await refreshScriptListsForEnabledScriptKeys().catch(() => undefined)
  const groups = await loadScriptKeyScriptsGroupsFromCache()
  const scripts: Array<{
    scriptKey: string
    serviceLabel: string
    file: string
    name: string
    description?: string
    version?: string
    enabled: boolean
    updatedAt?: number
  }> = []

  for (const group of groups) {
    const enabledMap = await loadScriptEnabledMapForScriptKey(
      group.scriptKey,
      group.scripts.map((s) => s.file)
    )
    for (const s of group.scripts) {
      scripts.push({
        scriptKey: group.scriptKey,
        serviceLabel: group.primaryServiceLabel,
        file: s.file,
        name: s.name,
        description: s.description,
        version: s.version,
        enabled: enabledMap.get(s.file) !== false,
        updatedAt: s.updatedAt,
      })
    }
  }

  const enabledCount = scripts.filter((s) => s.enabled).length
  const first = scripts[0]
  const firstInfo = first ? `First (#1): ${first.name || first.file} (${first.enabled ? 'enabled' : 'disabled'}).` : ''
  const preview = scripts
    .slice(0, 12)
    .map((s, i) => `${i + 1}. ${s.name || s.file} (${s.enabled ? 'enabled' : 'disabled'})`)
    .join(', ')
  const extra = scripts.length > 12 ? ` (+${scripts.length - 12} more)` : ''
  const summary = scripts.length > 0 ? `${scripts.length} script(s) (${enabledCount} enabled). ${firstInfo} ${preview}${extra}.` : '0 scripts.'
  return { ok: true, data: { count: scripts.length, summary, scripts } }
}

/**
 * Enable or disable a web script for a given scriptKey.
 */
export async function handleAgentScriptsToggle(details: { scriptKey?: string; file?: string; enabled?: boolean }): Promise<AgentExtensionToolResult> {
  const scriptKey = typeof details.scriptKey === 'string' ? details.scriptKey.trim() : ''
  const file = typeof details.file === 'string' ? details.file.trim() : ''
  if (!scriptKey || !file || typeof details.enabled !== 'boolean') {
    return { ok: false, error: 'Missing required parameters: scriptKey, file, and boolean enabled.' }
  }
  await setScriptEnabled(scriptKey, file, details.enabled)
  await invalidateTabMatchCache()
  await refreshAllBadges()
  return { ok: true, data: { scriptKey, file, enabled: details.enabled } }
}

/**
 * Read a managed script's full source code from the Local Browser workspace or the connected server's REST v1 API.
 * @param details Target script lookup (`file` and optional `scriptKey`)
 * @returns Script content and metadata
 */
export async function handleAgentScriptsGet(details: { scriptKey?: string; file?: string }): Promise<AgentExtensionToolResult> {
  const file = typeof details.file === 'string' ? details.file.trim() : ''
  if (!file || !isManagedScriptFilename(file)) {
    return { ok: false, error: 'Invalid or missing managed script filename.' }
  }

  if (isLocalWorkspaceScriptKey(details.scriptKey)) {
    const localRec = await getLocalScript(file)
    if (!localRec) {
      return { ok: false, error: `Local script "${file}" not found in this browser.` }
    }
    return {
      ok: true,
      data: {
        scriptKey: LOCAL_WORKSPACE_SCRIPT_KEY,
        storage: 'local',
        file,
        content: maskSensitiveTokens(localRec.content),
        ...(localRec.version ? { version: localRec.version } : {}),
      },
    }
  }

  const service = await resolveReadableTargetService(details.scriptKey)
  if (!service) {
    const localFallback = await getLocalScript(file)
    if (localFallback) {
      return {
        ok: true,
        data: {
          scriptKey: LOCAL_WORKSPACE_SCRIPT_KEY,
          storage: 'local',
          file,
          content: maskSensitiveTokens(localFallback.content),
          ...(localFallback.version ? { version: localFallback.version } : {}),
        },
      }
    }
    return { ok: false, error: 'No enabled Magky service configured. Add one in Admin → Servers.' }
  }

  try {
    const res = await fetchWithServiceAuth(service, `/api/v1/scripts/${encodeURIComponent(file)}`, {
      method: 'GET',
    })
    if (!res.ok && !details.scriptKey) {
      const localFallback = await getLocalScript(file)
      if (localFallback) {
        return {
          ok: true,
          data: {
            scriptKey: LOCAL_WORKSPACE_SCRIPT_KEY,
            storage: 'local',
            file,
            content: maskSensitiveTokens(localFallback.content),
            ...(localFallback.version ? { version: localFallback.version } : {}),
          },
        }
      }
    }
    if (res.status === 401) {
      return { ok: false, error: `Not signed in to ${service.baseUrl}. Sign in to the web workspace first so the Agent can read scripts.` }
    }
    if (!res.ok) {
      const text = await res.text().catch(() => res.statusText)
      return { ok: false, error: `Failed to read script "${file}" (HTTP ${res.status}): ${maskSensitiveTokens(text).slice(0, 300)}` }
    }
    const body = (await res.json()) as { data?: unknown }
    const payload = typeof body.data === 'object' && body.data ? { ...(body.data as Record<string, unknown>) } : { content: body.data }
    if (typeof payload.content === 'string') {
      payload.content = maskSensitiveTokens(payload.content)
    }
    return { ok: true, data: { scriptKey: service.scriptKey, file, ...payload } }
  } catch (error) {
    return { ok: false, error: maskSensitiveTokens(error instanceof Error ? error.message : String(error)) }
  }
}

/**
 * Normalize common LLM URL wildcard typos where the host segment is omitted after triple slashes (e.g. `https:///path`).
 * @param raw Raw URL wildcard pattern passed by caller
 * @returns Normalized URL wildcard pattern
 */
export function normalizeAgentRuleWildcard(raw: string): string {
  const trimmed = raw.trim()
  const tripleSlashMatch = /^(\*|https?):\/\/\/(.*)$/i.exec(trimmed)
  if (tripleSlashMatch) {
    return `${tripleSlashMatch[1]}://*/${tripleSlashMatch[2]}`
  }
  return trimmed
}

function isGlobalAllSitesWildcard(wildcard: string): boolean {
  const normalized = normalizeAgentRuleWildcard(wildcard).toLowerCase()
  return normalized === '*' || normalized === '<all_urls>' || normalized === '*://*/*' || normalized === 'https://*/*' || normalized === 'http://*/*'
}

/**
 * Deterministically validate LLM-authored userscript source code against known runtime pitfalls:
 * 1. Non-standard jQuery `:contains(...)` pseudo-selectors inside DOM queries (throws SyntaxError).
 * 2. Copy-pasting a Pattern 3 `GME_requestAgent` probe into a single-domain materialized adapter script.
 * @param content Candidate userscript source code
 * @returns Null when valid, or an actionable error message for the Agent to self-correct
 */
export function validateAgentUserscriptContent(content: string): string | null {
  if (/(?:querySelector(?:All)?|closest|matches)\s*\([^)\r\n]*:contains\s*\(/i.test(content) || /['"`][a-z0-9._#[\]-]*:contains\s*\(/i.test(content)) {
    return 'Invalid CSS selector ":contains(...)" detected — standard browser querySelector/querySelectorAll throws SyntaxError on jQuery :contains(). Query standard selectors like \'button, [role="button"]\' and filter elements in JavaScript via aria-label, title, or textContent instead.'
  }

  if (/\.dataset\[\s*['"`][^'"`\r\n]*-[^'"`\r\n]*['"`]\s*\]/.test(content)) {
    return 'Invalid hyphenated HTMLElement.dataset property key detected — DOMStringMap throws SyntaxError when dataset keys contain "-". Use camelCase keys such as document.documentElement.dataset.mmAdaptedSite = "1" instead.'
  }
  const hyphenConstMatches = Array.from(content.matchAll(/\bconst\s+([A-Za-z_$][\w$]*)\s*=\s*['"`]([^'"`\r\n]*-[^'"`\r\n]*)['"`]/g))
  for (const [, varName] of hyphenConstMatches) {
    if (varName && new RegExp(`\\.dataset\\[\\s*${varName}\\s*\\]`).test(content)) {
      return `Invalid hyphenated HTMLElement.dataset key in "${varName}" — DOMStringMap throws SyntaxError when dataset keys contain "-". Use a camelCase key such as "mmAdaptedSite" instead.`
    }
  }

  const callsRequestAgent = /\bGME_requestAgent\s*\(/.test(content)
  const isExplicitAlwaysAgent = /mode\s*:\s*['"]always_agent['"]/.test(content)
  if (callsRequestAgent && !isExplicitAlwaysAgent) {
    const matchLines = Array.from(content.matchAll(/^\s*\/\/\s*@match\s+([^\r\n]+)/gm)).map((m) => m[1]?.trim() ?? '')
    const hasSpecificDomainMatch = matchLines.length > 0 && matchLines.every((m) => !isGlobalAllSitesWildcard(m))
    if (hasSpecificDomainMatch) {
      return 'Materialized site-specific scripts (targeting a single domain in @match rather than *://*/*) MUST NOT call GME_requestAgent(...)! A site-specific adapter replaces LLM calls on that domain at zero token cost: set the global probe’s document.documentElement.dataset.<marker> = "1" at startup, remove GME_requestAgent, and implement the standalone DOM/timer logic directly.'
    }
  }

  return null
}

function ensureStrictSemverUserscriptHeader(file: string, rawContent: string): { content: string; version: string } {
  const versionMatch = rawContent.match(/^(\s*\/\/\s*@version\s+)([^\r\n]+)/m)
  if (versionMatch) {
    const rawVer = versionMatch[2]?.trim() ?? ''
    if (isStrictSemverVersion(rawVer)) {
      return { content: rawContent, version: rawVer }
    }
    const twoPart = /^v?(\d+)\.(\d+)$/.exec(rawVer)
    const normalized = twoPart ? `${twoPart[1]}.${twoPart[2]}.0` : '0.1.0'
    const patched = rawContent.replace(/^(\s*\/\/\s*@version\s+)([^\r\n]+)/m, `$1${normalized}`)
    return { content: patched, version: normalized }
  }

  if (/^\s*\/\/\s*==\/UserScript==/m.test(rawContent)) {
    const patched = rawContent.replace(/^(\s*\/\/\s*==\/UserScript==)/m, '// @version      0.1.0\n$1')
    return { content: patched, version: '0.1.0' }
  }

  const cleanStem = file.replace(/\.(user\.)?(ts|js)$/i, '') || 'agent-script'
  const header = ['// ==UserScript==', `// @name         ${cleanStem}`, '// @version      0.1.0', '// ==/UserScript==', ''].join('\n')
  return { content: `${header}\n${rawContent}`, version: '0.1.0' }
}

/**
 * Create or update a managed script on the connected server via REST v1 API,
 * deterministically stamping provenance metadata (`@skill`, `@magky-role`, `@magky-source`, `@magky-site`)
 * and normalizing `.probe.ts` / `.dyn.<site>.ts` filenames for capability suite artifacts.
 * @param details Script upsert payload (`file`, `content`, optional `scriptKey` and `enabled`)
 * @param provenanceCtx Optional execution provenance context from `AgentRuntimeEngine`
 * @returns Tool execution result with save and stable-publish status
 */
export async function handleAgentScriptsUpsert(
  details: { scriptKey?: string; file?: string; content?: string; enabled?: boolean; wildcardRule?: string },
  provenanceCtx?: ScriptUpsertProvenanceContext
): Promise<AgentExtensionToolResult> {
  const requestedFile = typeof details.file === 'string' ? details.file.trim() : ''
  const rawContent = typeof details.content === 'string' ? details.content : ''
  if (!requestedFile || !isManagedScriptFilename(requestedFile)) {
    return { ok: false, error: 'Invalid or missing managed script filename (must end with .ts or .js).' }
  }
  if (!rawContent.trim()) {
    return { ok: false, error: 'Script content cannot be empty.' }
  }

  const ext: '.ts' | '.js' = requestedFile.toLowerCase().endsWith('.js') ? '.js' : '.ts'
  const { content: semverContent, version: parsedVersion } = ensureStrictSemverUserscriptHeader(requestedFile, rawContent)
  const validationError = validateAgentUserscriptContent(semverContent)
  if (validationError) {
    return { ok: false, error: validationError }
  }

  const headerProv = parseUserscriptProvenanceHeaders(semverContent)
  const fileProv = parseFilenameProvenance(requestedFile)
  const callsWake = /\bGME_requestAgent\s*\(/.test(semverContent) && !/mode\s*:\s*['"]always_agent['"]/.test(semverContent)
  const wakeSkillArgMatch = /\bGME_requestAgent\s*\(\s*\{[\s\S]{0,240}?\bskill(?:Id|Name)?\s*:\s*['"`]([^'"`]+)['"`]/.exec(semverContent)

  let file = requestedFile
  let content = semverContent

  if (callsWake) {
    const capSlug =
      normalizeCapabilitySlug(headerProv.capabilityId || fileProv.capabilityId || provenanceCtx?.capabilityId || wakeSkillArgMatch?.[1] || '') ||
      normalizeCapabilitySlug(requestedFile)
    const existingFiles = new Set((await loadScriptKeyScriptsGroupsFromCache().catch(() => [])).flatMap((g) => g.scripts.map((s) => s.file)))
    if (capSlug && !existingFiles.has(requestedFile) && !requestedFile.includes('.probe.')) {
      file = buildCapabilityProbeFilename(capSlug, ext)
      recentCanonicalScriptRenames.set(requestedFile, { canonicalFile: file, ts: Date.now() })
    }
    content = stampUserscriptProvenanceHeaders(semverContent, {
      skillFile: capSlug || null,
      role: 'probe',
      source: headerProv.source || provenanceCtx?.source || 'chat:agent',
    })
  } else if (provenanceCtx?.isMaterializationRun && provenanceCtx.capabilityId) {
    const capSlug = normalizeCapabilitySlug(provenanceCtx.capabilityId)
    const targetSite = normalizeCapabilitySiteDomain(headerProv.site || fileProv.site || provenanceCtx.targetSite || '')
    const existingFiles = new Set((await loadScriptKeyScriptsGroupsFromCache().catch(() => [])).flatMap((g) => g.scripts.map((s) => s.file)))
    if (capSlug && targetSite && !existingFiles.has(requestedFile)) {
      const canonical = buildMaterializedAdapterFilename(capSlug, targetSite, ext)
      if (canonical !== requestedFile) {
        file = canonical
        recentCanonicalScriptRenames.set(requestedFile, { canonicalFile: file, ts: Date.now() })
      }
    }
    content = stampUserscriptProvenanceHeaders(semverContent, {
      skillFile: capSlug,
      role: 'materialized',
      source: headerProv.source || provenanceCtx.source || `slash:/${capSlug}`,
      site: targetSite || undefined,
    })
  } else if (headerProv.role === 'materialized' || fileProv.role === 'materialized') {
    const capSlug = normalizeCapabilitySlug(headerProv.capabilityId || fileProv.capabilityId || provenanceCtx?.capabilityId || '')
    const targetSite = normalizeCapabilitySiteDomain(headerProv.site || fileProv.site || provenanceCtx?.targetSite || '')
    content = stampUserscriptProvenanceHeaders(semverContent, {
      skillFile: capSlug || null,
      role: 'materialized',
      source: headerProv.source || provenanceCtx?.source || 'chat:agent',
      site: targetSite || undefined,
    })
  } else if (!headerProv.role) {
    content = stampUserscriptProvenanceHeaders(semverContent, {
      skillFile: headerProv.capabilityId || null,
      role: headerProv.capabilityId ? 'probe' : 'standalone',
      source: headerProv.source || 'chat:agent',
    })
  }
  const secretFindings = scanContentForSecrets(file, content)
  if (hasBlockingSecrets(secretFindings)) {
    return {
      ok: false,
      error: `Blocked saving "${file}": potential plaintext secret detected.\n${formatSecretFindings(secretFindings)}`,
    }
  }

  if (isLocalWorkspaceScriptKey(details.scriptKey)) {
    const enabled = details.enabled !== false
    const saved = await upsertLocalScript({ file, content, enabled, wildcardRule: details.wildcardRule })
    await invalidateTabMatchCache().catch(() => undefined)
    await refreshAllBadges().catch(() => undefined)
    return {
      ok: true,
      data: {
        scriptKey: LOCAL_WORKSPACE_SCRIPT_KEY,
        storage: 'local',
        file: saved.file,
        version: saved.version ?? parsedVersion,
        enabled,
      },
    }
  }

  const resolvedTarget = await resolveWritableTargetService(details.scriptKey)
  if (!resolvedTarget.ok) {
    if (resolvedTarget.reason === 'no_service' || resolvedTarget.reason === 'readonly_only') {
      const enabled = details.enabled !== false
      const saved = await upsertLocalScript({ file, content, enabled, wildcardRule: details.wildcardRule })
      await invalidateTabMatchCache().catch(() => undefined)
      await refreshAllBadges().catch(() => undefined)
      const note =
        resolvedTarget.reason === 'readonly_only'
          ? 'Connected Team server is read-only; saved to Local Browser workspace on this device.'
          : 'No Personal server connected; saved to Local Browser workspace on this device.'
      return {
        ok: true,
        data: {
          scriptKey: LOCAL_WORKSPACE_SCRIPT_KEY,
          storage: 'local',
          file: saved.file,
          version: saved.version ?? parsedVersion,
          enabled,
          note,
        },
      }
    }
    return { ok: false, error: resolvedTarget.error }
  }
  const { service, reroutedFromTeam, originalScriptKey } = resolvedTarget

  try {
    const res = await fetchWithServiceAuth(service, `/api/v1/scripts/${encodeURIComponent(file)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content }),
    })
    if (res.status === 401) {
      return { ok: false, error: `Not signed in to ${service.baseUrl}. Sign in to the web workspace first so the Agent can maintain scripts.` }
    }
    if (!res.ok) {
      const text = await res.text().catch(() => res.statusText)
      return { ok: false, error: `Failed to save script "${file}" (HTTP ${res.status}): ${maskSensitiveTokens(text).slice(0, 300)}` }
    }

    const putBody = (await res.json().catch(() => null)) as { data?: { diagnostics?: ScriptTsDiagnostic[] } } | null
    const rawDiagnostics = Array.isArray(putBody?.data?.diagnostics) ? putBody!.data!.diagnostics! : []
    const tsErrors = rawDiagnostics.filter((d) => d && d.severity === 'error')
    const tsDiagnosticsSummary = formatScriptTsDiagnosticsSummary(tsErrors)

    let publishedStable = false
    if (parsedVersion && isStrictSemverVersion(parsedVersion)) {
      const otaRes = await fetchWithServiceAuth(service, `/api/v1/scripts/${encodeURIComponent(file)}/ota`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'publish-stable' }),
      }).catch(() => null)
      publishedStable = Boolean(otaRes?.ok)
    }

    const enabled = details.enabled !== false
    await setScriptEnabled(service.scriptKey, file, enabled).catch(() => undefined)
    await clearGmRuleCaches().catch(() => undefined)
    await clearRuntimeModuleCachesForEnabledScriptKeys().catch(() => undefined)
    await refreshScriptListsForEnabledScriptKeys().catch(() => undefined)
    await invalidateTabMatchCache().catch(() => undefined)
    await refreshAllBadges().catch(() => undefined)
    return {
      ok: true,
      data: {
        scriptKey: service.scriptKey,
        file,
        enabled,
        saved: true,
        publishedStable,
        version: parsedVersion,
        baseUrl: service.baseUrl,
        ...(reroutedFromTeam ? { reroutedToPersonal: true, originalScriptKey } : {}),
        ...(tsErrors.length > 0
          ? {
              tsErrorCount: tsErrors.length,
              tsDiagnostics: tsErrors.slice(0, 12),
              tsDiagnosticHint: `Script saved, MUST SELF-HEAL: ${tsErrors.length} TypeScript error(s) detected:\n${tsDiagnosticsSummary}\nFix these TypeScript errors (e.g. narrow querySelector<HTMLElement> / querySelector<HTMLVideoElement> or add explicit generic types) and call ext_scripts_upsert once more so the script has 0 editor errors.`,
            }
          : {}),
      },
    }
  } catch (error) {
    return { ok: false, error: maskSensitiveTokens(error instanceof Error ? error.message : String(error)) }
  }
}

/**
 * Delete a managed script from the Local Browser workspace or from a connected writable Personal server.
 * @param details Script deletion selector (`file` and optional `scriptKey`)
 * @returns Deletion status
 */
export async function handleAgentScriptsDelete(details: { scriptKey?: string; file?: string }): Promise<AgentExtensionToolResult> {
  const file = typeof details.file === 'string' ? details.file.trim() : ''
  if (!file || !isManagedScriptFilename(file)) {
    return { ok: false, error: 'Invalid or missing managed script filename.' }
  }

  if (isLocalWorkspaceScriptKey(details.scriptKey) || (!details.scriptKey && (await getLocalScript(file)) !== null)) {
    const removed = await deleteLocalScript(file)
    await invalidateTabMatchCache().catch(() => undefined)
    await refreshAllBadges().catch(() => undefined)
    return removed ? { ok: true, data: { scriptKey: LOCAL_WORKSPACE_SCRIPT_KEY, file, deleted: true } } : { ok: false, error: `Local script "${file}" not found.` }
  }

  const resolvedTarget = await resolveWritableTargetService(details.scriptKey)
  if (!resolvedTarget.ok) {
    return { ok: false, error: resolvedTarget.error }
  }
  try {
    const res = await fetchWithServiceAuth(resolvedTarget.service, `/api/v1/scripts/${encodeURIComponent(file)}`, {
      method: 'DELETE',
    })
    if (!res.ok) {
      const text = await res.text().catch(() => res.statusText)
      return { ok: false, error: `Failed to delete script "${file}" (HTTP ${res.status}): ${maskSensitiveTokens(text).slice(0, 300)}` }
    }
    await refreshScriptListsForEnabledScriptKeys().catch(() => undefined)
    await invalidateTabMatchCache().catch(() => undefined)
    await refreshAllBadges().catch(() => undefined)
    return { ok: true, data: { scriptKey: resolvedTarget.service.scriptKey, file, deleted: true } }
  } catch (error) {
    return { ok: false, error: maskSensitiveTokens(error instanceof Error ? error.message : String(error)) }
  }
}

interface ServerRuleItem {
  id: string
  wildcard: string
  script: string
  targetType?: 'script' | 'skill'
}

/**
 * List URL matching rules from the connected server (with cached fallback) and local extension rules.
 * @param details Optional `scriptKey` filter
 * @returns Tool execution result containing `rules`, `localRules`, `count`, and `summary`
 */
export async function handleAgentRulesList(details?: { scriptKey?: string }): Promise<AgentExtensionToolResult> {
  const service = await resolveReadableTargetService(details?.scriptKey)
  const localRules = await loadLocalRulesForEnabledScriptKeys().catch(() => [])
  if (!service) {
    return {
      ok: true,
      data: {
        count: localRules.length,
        summary: `${localRules.length} local rule(s) (no enabled remote service).`,
        rules: [],
        localRules,
      },
    }
  }

  let serverRules: ServerRuleItem[] = []
  let source: 'server' | 'cache' = 'cache'
  try {
    const res = await fetchWithServiceAuth(service, '/api/settings/rules', {
      method: 'GET',
    })
    if (res.ok) {
      const body = (await res.json()) as { code?: number; data?: { rules?: ServerRuleItem[] } }
      if (body.code === 0 && Array.isArray(body.data?.rules)) {
        serverRules = body.data.rules
        source = 'server'
      }
    }
  } catch {
    // Fall back to cached rules below
  }

  if (source === 'cache') {
    const cached = await loadScriptKeyRules(service.scriptKey).catch(() => [])
    serverRules = cached.map((r) => ({
      id: r.id,
      wildcard: r.wildcard,
      script: r.script,
      targetType: r.targetType,
    }))
  }

  const preview = serverRules
    .slice(0, 15)
    .map((r, idx) => `${idx + 1}. ${r.wildcard} -> ${r.script}${r.targetType === 'skill' ? ' [skill]' : ''}`)
    .join('; ')
  const summary =
    serverRules.length > 0
      ? `${serverRules.length} server rule(s) (${source}): ${preview}. Local overrides: ${localRules.length}.`
      : `0 server rules. Local overrides: ${localRules.length}.`

  return {
    ok: true,
    data: {
      scriptKey: service.scriptKey,
      source,
      count: serverRules.length,
      summary,
      rules: serverRules,
      localRules,
    },
  }
}

/**
 * Create or update a URL matching rule on the connected server (with automatic `(wildcard, script)` deduplication),
 * then sync extension rule caches and clear `#RuleCache@WebScripts`.
 * @param details Rule upsert parameters (`wildcard`, `script`, optional `id`, `targetType`, `scriptKey`)
 * @returns Tool execution result with the created/updated/deduplicated rule
 */
export async function handleAgentRulesUpsert(details: {
  id?: string
  wildcard?: string
  script?: string
  targetType?: 'script' | 'skill'
  scriptKey?: string
}): Promise<AgentExtensionToolResult> {
  const id = typeof details.id === 'string' ? details.id.trim() : ''
  const wildcard = typeof details.wildcard === 'string' ? normalizeAgentRuleWildcard(details.wildcard) : ''
  const rawScript = typeof details.script === 'string' ? details.script.trim() : ''
  const recentRename = rawScript ? recentCanonicalScriptRenames.get(rawScript) : undefined
  const script = recentRename && Date.now() - recentRename.ts < 5 * 60_000 ? recentRename.canonicalFile : rawScript
  const targetType = details.targetType === 'skill' || details.targetType === 'script' ? details.targetType : /\.skill\.md$/i.test(script) ? 'skill' : 'script'

  if (!wildcard || !script) {
    return { ok: false, error: 'Missing required parameters: wildcard and script.' }
  }

  if (targetType === 'skill' && isGlobalAllSitesWildcard(wildcard)) {
    return {
      ok: false,
      error:
        'Cannot bind a global all-sites wildcard ("*://*/*") directly to a Skill (.skill.md) — Skills are Markdown instructions and cannot run zero-LLM-cost DOM timers or probes, and binding "*://*/*" to a Skill would trigger on every website. For cross-site automation (Pattern 3), create a lightweight probe userscript (.ts or .user.js) via ext_scripts_upsert that checks required page elements and calls GME_requestAgent({ skill, reason, context, mode: "materialize" }), then bind "*://*/*" to that probe script via ext_rules_upsert.',
    }
  }

  const useLocalRuleBucket = isLocalWorkspaceScriptKey(details.scriptKey) || (!details.scriptKey && targetType === 'script' && (await getLocalScript(script)) !== null)

  const resolvedRuleTarget = useLocalRuleBucket ? null : await resolveWritableTargetService(details.scriptKey)
  if (useLocalRuleBucket || (resolvedRuleTarget && !resolvedRuleTarget.ok && (resolvedRuleTarget.reason === 'no_service' || resolvedRuleTarget.reason === 'readonly_only'))) {
    const existingLocal = await loadScriptKeyRules(LOCAL_WORKSPACE_SCRIPT_KEY)
    if (!id) {
      const duplicate = existingLocal.find((r) => r.wildcard.trim() === wildcard && r.script.trim() === script && (r.targetType ?? 'script') === targetType)
      if (duplicate) {
        await invalidateTabMatchCache().catch(() => undefined)
        await refreshAllBadges().catch(() => undefined)
        return {
          ok: true,
          data: {
            scriptKey: LOCAL_WORKSPACE_SCRIPT_KEY,
            storage: 'local',
            deduplicated: true,
            rule: duplicate,
            totalRules: existingLocal.length,
          },
        }
      }
    }
    const ruleId = id || (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : `local-rule-${Date.now()}`)
    const nextRule = {
      id: ruleId,
      wildcard,
      script,
      enabled: true,
      mode: 'include' as const,
      targetType,
    }
    const nextList = id && existingLocal.some((r) => r.id === id) ? existingLocal.map((r) => (r.id === id ? nextRule : r)) : [...existingLocal, nextRule]
    await saveScriptKeyRules(LOCAL_WORKSPACE_SCRIPT_KEY, nextList)
    await clearGmRuleCaches().catch(() => undefined)
    await invalidateTabMatchCache().catch(() => undefined)
    await refreshAllBadges().catch(() => undefined)
    return {
      ok: true,
      data: {
        scriptKey: LOCAL_WORKSPACE_SCRIPT_KEY,
        storage: 'local',
        deduplicated: false,
        rule: nextRule,
        totalRules: nextList.length,
      },
    }
  }

  if (!resolvedRuleTarget || !resolvedRuleTarget.ok) {
    return { ok: false, error: resolvedRuleTarget?.error ?? 'No writable target service.' }
  }
  const { service, reroutedFromTeam, originalScriptKey } = resolvedRuleTarget

  try {
    const listRes = await fetchWithServiceAuth(service, '/api/settings/rules', {
      method: 'GET',
    })
    if (listRes.status === 401) {
      return { ok: false, error: `Not signed in to ${service.baseUrl}. Sign in to the web workspace first so the Agent can manage URL rules.` }
    }
    if (!listRes.ok) {
      const text = await listRes.text().catch(() => listRes.statusText)
      return { ok: false, error: `Failed to inspect existing rules (HTTP ${listRes.status}): ${maskSensitiveTokens(text).slice(0, 300)}` }
    }
    const listBody = (await listRes.json()) as { code?: number; data?: { rules?: ServerRuleItem[] } }
    const existingRules = Array.isArray(listBody.data?.rules) ? listBody.data!.rules : []

    if (!id) {
      const duplicate = existingRules.find((r) => r.wildcard.trim() === wildcard && r.script.trim() === script && (r.targetType ?? 'script') === targetType)
      if (duplicate) {
        await syncRulesForEnabledScriptKeys().catch(() => undefined)
        await clearGmRuleCaches().catch(() => undefined)
        await clearRuntimeModuleCachesForEnabledScriptKeys().catch(() => undefined)
        await invalidateTabMatchCache().catch(() => undefined)
        await refreshAllBadges().catch(() => undefined)
        return {
          ok: true,
          data: {
            scriptKey: service.scriptKey,
            deduplicated: true,
            rule: duplicate,
            totalRules: existingRules.length,
            ...(reroutedFromTeam ? { reroutedToPersonal: true, originalScriptKey } : {}),
          },
        }
      }
    }

    const res = await fetchWithServiceAuth(service, '/api/settings/rules', {
      method: id ? 'PATCH' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(id ? { id, wildcard, script, targetType } : { wildcard, script, targetType }),
    })
    if (res.status === 401) {
      return { ok: false, error: `Not signed in to ${service.baseUrl}. Sign in to the web workspace first so the Agent can manage URL rules.` }
    }
    if (!res.ok) {
      const text = await res.text().catch(() => res.statusText)
      return { ok: false, error: `Failed to save URL rule "${wildcard} -> ${script}" (HTTP ${res.status}): ${maskSensitiveTokens(text).slice(0, 300)}` }
    }
    const body = (await res.json()) as { data?: { rule?: ServerRuleItem; rules?: ServerRuleItem[] } }

    await syncRulesForEnabledScriptKeys().catch(() => undefined)
    await clearGmRuleCaches().catch(() => undefined)
    await clearRuntimeModuleCachesForEnabledScriptKeys().catch(() => undefined)
    await invalidateTabMatchCache().catch(() => undefined)
    await refreshAllBadges().catch(() => undefined)

    return {
      ok: true,
      data: {
        scriptKey: service.scriptKey,
        deduplicated: false,
        rule: body.data?.rule ?? { id, wildcard, script, targetType },
        totalRules: body.data?.rules?.length ?? existingRules.length + (id ? 0 : 1),
        ...(reroutedFromTeam ? { reroutedToPersonal: true, originalScriptKey } : {}),
      },
    }
  } catch (error) {
    return { ok: false, error: maskSensitiveTokens(error instanceof Error ? error.message : String(error)) }
  }
}

/**
 * Delete a URL matching rule on the connected server by rule ID or `(wildcard, script)` pair.
 * @param details Rule deletion selector (`id` or `wildcard` + `script`, optional `scriptKey`)
 * @returns Tool execution result indicating deleted rule count
 */
export async function handleAgentRulesDelete(details: { id?: string; wildcard?: string; script?: string; scriptKey?: string }): Promise<AgentExtensionToolResult> {
  const id = typeof details.id === 'string' ? details.id.trim() : ''
  const wildcard = typeof details.wildcard === 'string' ? normalizeAgentRuleWildcard(details.wildcard) : ''
  const rawScript = typeof details.script === 'string' ? details.script.trim() : ''
  const recentRename = rawScript ? recentCanonicalScriptRenames.get(rawScript) : undefined
  const script = recentRename && Date.now() - recentRename.ts < 5 * 60_000 ? recentRename.canonicalFile : rawScript

  if (!id && (!wildcard || !script)) {
    return { ok: false, error: 'Provide either rule id or both wildcard and script to delete a URL rule.' }
  }

  const resolvedDeleteTarget = isLocalWorkspaceScriptKey(details.scriptKey) ? null : await resolveWritableTargetService(details.scriptKey)
  if (
    isLocalWorkspaceScriptKey(details.scriptKey) ||
    (resolvedDeleteTarget && !resolvedDeleteTarget.ok && (resolvedDeleteTarget.reason === 'no_service' || resolvedDeleteTarget.reason === 'readonly_only'))
  ) {
    const existingLocal = await loadScriptKeyRules(LOCAL_WORKSPACE_SCRIPT_KEY)
    const remaining = existingLocal.filter((r) => {
      if (id) return r.id !== id
      return !(r.wildcard.trim() === wildcard && r.script.trim() === script)
    })
    const deletedCount = existingLocal.length - remaining.length
    if (deletedCount === 0) {
      return { ok: false, error: `No matching local URL rule found for ${id || `${wildcard} -> ${script}`}.` }
    }
    await saveScriptKeyRules(LOCAL_WORKSPACE_SCRIPT_KEY, remaining)
    await clearGmRuleCaches().catch(() => undefined)
    await invalidateTabMatchCache().catch(() => undefined)
    await refreshAllBadges().catch(() => undefined)
    return { ok: true, data: { scriptKey: LOCAL_WORKSPACE_SCRIPT_KEY, storage: 'local', deleted: deletedCount } }
  }
  if (!resolvedDeleteTarget || !resolvedDeleteTarget.ok) {
    return { ok: false, error: resolvedDeleteTarget?.error ?? 'No writable target service.' }
  }
  const service = resolvedDeleteTarget.service

  try {
    let targetIds: string[] = id ? [id] : []
    if (targetIds.length === 0) {
      const listRes = await fetchWithServiceAuth(service, '/api/settings/rules', {
        method: 'GET',
      })
      if (listRes.status === 401) {
        return { ok: false, error: `Not signed in to ${service.baseUrl}. Sign in to the web workspace first so the Agent can delete URL rules.` }
      }
      if (!listRes.ok) {
        const text = await listRes.text().catch(() => listRes.statusText)
        return { ok: false, error: `Failed to inspect existing rules (HTTP ${listRes.status}): ${maskSensitiveTokens(text).slice(0, 300)}` }
      }
      const listBody = (await listRes.json()) as { data?: { rules?: ServerRuleItem[] } }
      const existing = Array.isArray(listBody.data?.rules) ? listBody.data!.rules : []
      targetIds = existing.filter((r) => r.wildcard.trim() === wildcard && r.script.trim() === script).map((r) => r.id)
    }

    if (targetIds.length === 0) {
      return { ok: false, error: `No matching URL rule found for ${id || `${wildcard} -> ${script}`}.` }
    }

    let deleted = 0
    for (const ruleId of targetIds) {
      const delRes = await fetchWithServiceAuth(service, `/api/settings/rules?id=${encodeURIComponent(ruleId)}`, {
        method: 'DELETE',
      })
      if (delRes.status === 401) {
        return { ok: false, error: `Not signed in to ${service.baseUrl}. Sign in to the web workspace first so the Agent can delete URL rules.` }
      }
      if (delRes.ok) {
        deleted += 1
      }
    }

    await syncRulesForEnabledScriptKeys().catch(() => undefined)
    await clearGmRuleCaches().catch(() => undefined)
    await clearRuntimeModuleCachesForEnabledScriptKeys().catch(() => undefined)
    await invalidateTabMatchCache().catch(() => undefined)
    await refreshAllBadges().catch(() => undefined)

    return { ok: true, data: { scriptKey: service.scriptKey, deleted, deletedIds: targetIds } }
  } catch (error) {
    return { ok: false, error: maskSensitiveTokens(error instanceof Error ? error.message : String(error)) }
  }
}

/**
 * Update an explicitly allowlisted extension configuration setting.
 */
export async function handleAgentConfigUpdate(details: { key?: string; value?: string }): Promise<AgentExtensionToolResult> {
  const key = typeof details.key === 'string' ? details.key.trim() : ''
  const value = typeof details.value === 'string' ? details.value.trim() : String(details.value ?? '').trim()

  switch (key) {
    case 'shellNetwork': {
      const enabled = value === 'true'
      await setShellNetworkEnabled(enabled)
      return { ok: true, data: { key, value: enabled } }
    }
    case 'logOutputMode': {
      if (!isValidShellLogOutputMode(value)) {
        return { ok: false, error: 'logOutputMode must be one of: console, logviewer, none.' }
      }
      await setShellLogOutputMode(value)
      await refreshShellLogOutputModeCache()
      return { ok: true, data: { key, value } }
    }
    case 'agentPillEnabled': {
      const enabled = value === 'true'
      await chrome.storage.local.set({ [AGENT_PILL_ENABLED_STORAGE_KEY]: enabled })
      return { ok: true, data: { key, value: enabled } }
    }
    default:
      return { ok: false, error: `Unsupported setting key "${key}". Allowed: shellNetwork, logOutputMode, agentPillEnabled.` }
  }
}
