/**
 * Background handlers for Agent-maintained Web Scripts and safe extension config updates.
 * Allows both In-Page Agent Pill and Sidepanel Agent to inspect, toggle, and maintain scripts.
 */

import {
  clearRuntimeModuleCachesForEnabledScriptKeys,
  ensureExtensionServicesState,
  loadScriptEnabledMapForScriptKey,
  loadScriptKeyScriptsGroupsFromCache,
  refreshScriptListsForEnabledScriptKeys,
  setScriptEnabled,
  setShellLogOutputMode,
  setShellNetworkEnabled,
} from '@ext/shared/extension-storage'
import { invalidateTabMatchCache } from '@ext/shared/tab-match-cache'
import { AGENT_PILL_ENABLED_STORAGE_KEY } from '@shared/agent/web-storage-client'
import { isManagedScriptFilename } from '@shared/managed-script-files'
import { formatSecretFindings, hasBlockingSecrets, maskSensitiveTokens, scanContentForSecrets } from '@shared/security/secret-rules'
import { isStrictSemverVersion } from '@shared/semver-compare'
import type { ShellLogOutputMode } from '@shared/shell-log-output'

import { refreshShellLogOutputModeCache } from '../shared/shell-log-output-cache'
import { refreshAllBadges } from './background-status'

export type AgentExtensionToolResult = { ok: true; data?: unknown } | { ok: false; error: string }

function isValidShellLogOutputMode(value: string): value is ShellLogOutputMode {
  return value === 'console' || value === 'logviewer' || value === 'none'
}

async function resolveTargetService(scriptKey?: string): Promise<{ baseUrl: string; scriptKey: string } | null> {
  const state = await ensureExtensionServicesState()
  const enabled = state.services.filter((s) => s.enabled !== false && s.baseUrl.trim() && s.scriptKey.trim())
  if (enabled.length === 0) {
    return null
  }
  const normalizedKey = scriptKey?.trim()
  const found = normalizedKey ? enabled.find((s) => s.scriptKey.trim() === normalizedKey) : enabled[0]
  if (!found) {
    return null
  }
  return {
    baseUrl: found.baseUrl.trim().replace(/\/+$/, ''),
    scriptKey: found.scriptKey.trim(),
  }
}

/**
 * List all known managed web scripts across enabled services with their current enabled flag.
 */
export async function handleAgentScriptsList(): Promise<AgentExtensionToolResult> {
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
 * Read a managed script's full source code from the connected server's REST v1 API.
 */
export async function handleAgentScriptsGet(details: { scriptKey?: string; file?: string }): Promise<AgentExtensionToolResult> {
  const file = typeof details.file === 'string' ? details.file.trim() : ''
  if (!file || !isManagedScriptFilename(file)) {
    return { ok: false, error: 'Invalid or missing managed script filename.' }
  }

  const service = await resolveTargetService(details.scriptKey)
  if (!service) {
    return { ok: false, error: 'No enabled Magky service configured. Add one in Admin → Servers.' }
  }

  try {
    const res = await fetch(`${service.baseUrl}/api/v1/scripts/${encodeURIComponent(file)}`, {
      method: 'GET',
      credentials: 'include',
    })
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
 * Create or update a managed script on the connected server via REST v1 API,
 * then refresh the extension script list cache so changes take effect cleanly.
 */
export async function handleAgentScriptsUpsert(details: { scriptKey?: string; file?: string; content?: string }): Promise<AgentExtensionToolResult> {
  const file = typeof details.file === 'string' ? details.file.trim() : ''
  const content = typeof details.content === 'string' ? details.content : ''
  if (!file || !isManagedScriptFilename(file)) {
    return { ok: false, error: 'Invalid or missing managed script filename (must end with .ts or .js).' }
  }
  if (!content.trim()) {
    return { ok: false, error: 'Script content cannot be empty.' }
  }

  const secretFindings = scanContentForSecrets(file, content)
  if (hasBlockingSecrets(secretFindings)) {
    return {
      ok: false,
      error: `Blocked saving "${file}": potential plaintext secret detected.\n${formatSecretFindings(secretFindings)}`,
    }
  }

  const service = await resolveTargetService(details.scriptKey)
  if (!service) {
    return { ok: false, error: 'No enabled Magky service configured. Add one in Admin → Servers.' }
  }

  try {
    const res = await fetch(`${service.baseUrl}/api/v1/scripts/${encodeURIComponent(file)}`, {
      method: 'PUT',
      credentials: 'include',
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

    const versionMatch = content.match(/^\s*\/\/\s*@version\s+([^\r\n]+)/m)
    const parsedVersion = versionMatch?.[1]?.trim() ?? ''
    let publishedStable = false
    if (parsedVersion && isStrictSemverVersion(parsedVersion)) {
      const otaRes = await fetch(`${service.baseUrl}/api/v1/scripts/${encodeURIComponent(file)}/ota`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'publish-stable' }),
      }).catch(() => null)
      publishedStable = Boolean(otaRes?.ok)
    }

    await setScriptEnabled(service.scriptKey, file, true).catch(() => undefined)
    await clearRuntimeModuleCachesForEnabledScriptKeys().catch(() => undefined)
    await refreshScriptListsForEnabledScriptKeys().catch(() => undefined)
    await invalidateTabMatchCache().catch(() => undefined)
    await refreshAllBadges().catch(() => undefined)
    return { ok: true, data: { scriptKey: service.scriptKey, file, saved: true, publishedStable, baseUrl: service.baseUrl } }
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
