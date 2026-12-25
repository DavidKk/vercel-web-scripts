import {
  LEGACY_AUTO_UPDATE_SCRIPT_KEY,
  MODULE_MANIFEST_ETAG_KEY,
  OTA_MANUAL_UPDATE_KEY,
  PRESET_ACTIVATED_HASH_KEY,
  PRESET_CACHE_KEY,
  PRESET_ETAG_KEY,
  PRESET_PREVIOUS_HASH_KEY,
  PRESET_PROJECT_VERSION_KEY,
  PRESET_UPDATE_CHANNEL_KEY,
  PRESET_UPDATED_NOTIFY_KEY,
  REMOTE_SCRIPT_CACHE_KEY,
  REMOTE_SCRIPT_ETAG_KEY,
  RUNTIME_OTA_STAGE_KEY,
  RUNTIME_SCRIPT_LOAD_MODE_KEY,
  RUNTIME_SCRIPT_MODULES_KEY,
  RUNTIME_SCRIPT_POLICIES_KEY,
  RUNTIME_STATE_KEY_PREFIX,
  SCRIPT_BUNDLE_URL_KEY,
  SCRIPT_MODULE_CACHE_KEY,
  SHELL_LOG_PERSIST_ENABLED_KEY,
  SHELL_NETWORK_ENABLED_KEY,
} from '@shared/launcher-constants'
import { RULE_CACHE_KEY } from '@shared/runtime-cache-clear'
import {
  normalizeIncognitoLogCollection,
  normalizeShellLogOutputMode,
  SHELL_INCOGNITO_LOG_COLLECTION_KEY,
  SHELL_LOG_OUTPUT_MODE_KEY,
  type ShellLogOutputMode,
} from '@shared/shell-log-output'

import type { ExtensionConfig } from '../../types'
import { CONFIG_STORAGE_KEY, SERVICES_STORAGE_KEY } from '../../types'
import { SCRIPT_ENABLED_PREFIX, SCRIPT_INSTALLED_PREFIX, SCRIPTKEY_RULES_PREFIX } from '../extension-multi-service-pure'
import { getEnabledScriptKeys, resolveOtaEndpoint, serviceEndpointKey } from '../extension-services'
import { GM_STORAGE_PREFIX, SCRIPT_LIST_CACHE_KEY, SCRIPT_LIST_STORAGE_KEY, SHELL_MASTER_ENABLED_STORAGE_KEY } from './constants'
import { SCRIPT_INSTALL_REGISTRY_KEY } from './script-install-registry'
import { SCRIPT_PERMISSION_HISTORY_KEY } from './script-permission-history'
import { SCRIPT_PERMISSION_REGISTRY_KEY } from './script-permission-registry'
import { ensureExtensionServicesState, loadGmScopeForScriptKey, serviceProfileToExtensionConfig } from './services-state'

export function gmStorageKey(key: string): string {
  return `${GM_STORAGE_PREFIX}${key}`
}

export async function getShellNetworkEnabled(): Promise<boolean> {
  const result = await chrome.storage.local.get(gmStorageKey(SHELL_NETWORK_ENABLED_KEY))
  const v = result[gmStorageKey(SHELL_NETWORK_ENABLED_KEY)]
  if (v === true) {
    return true
  }
  if (v === false) {
    return false
  }
  const legacy = await chrome.storage.local.get(gmStorageKey(LEGACY_AUTO_UPDATE_SCRIPT_KEY))
  return legacy[gmStorageKey(LEGACY_AUTO_UPDATE_SCRIPT_KEY)] === true
}

export async function setShellNetworkEnabled(enabled: boolean): Promise<void> {
  await chrome.storage.local.set({ [gmStorageKey(SHELL_NETWORK_ENABLED_KEY)]: enabled })
}

export async function getShellLogOutputMode(): Promise<ShellLogOutputMode> {
  const result = await chrome.storage.local.get(gmStorageKey(SHELL_LOG_OUTPUT_MODE_KEY))
  return normalizeShellLogOutputMode(result[gmStorageKey(SHELL_LOG_OUTPUT_MODE_KEY)])
}

export async function setShellLogOutputMode(mode: ShellLogOutputMode): Promise<void> {
  await chrome.storage.local.set({ [gmStorageKey(SHELL_LOG_OUTPUT_MODE_KEY)]: mode })
}

export async function getIncognitoLogCollectionEnabled(): Promise<boolean> {
  const result = await chrome.storage.local.get(gmStorageKey(SHELL_INCOGNITO_LOG_COLLECTION_KEY))
  return normalizeIncognitoLogCollection(result[gmStorageKey(SHELL_INCOGNITO_LOG_COLLECTION_KEY)])
}

export async function setIncognitoLogCollectionEnabled(enabled: boolean): Promise<void> {
  await chrome.storage.local.set({ [gmStorageKey(SHELL_INCOGNITO_LOG_COLLECTION_KEY)]: enabled })
}

function scopedKeys(config: ExtensionConfig): string[] {
  const scope = encodeURIComponent(`${config.baseUrl}|${config.scriptKey}`)
  return [
    `${PRESET_CACHE_KEY}:${scope}`,
    `${PRESET_ETAG_KEY}:${scope}`,
    `${PRESET_UPDATED_NOTIFY_KEY}:${scope}`,
    `${PRESET_ACTIVATED_HASH_KEY}:${scope}`,
    `${PRESET_PROJECT_VERSION_KEY}:${scope}`,
    `${PRESET_PREVIOUS_HASH_KEY}:${scope}`,
    `${RUNTIME_OTA_STAGE_KEY}:${scope}`,
    `${MODULE_MANIFEST_ETAG_KEY}:${scope}`,
    `${SCRIPT_BUNDLE_URL_KEY}:${scope}`,
    `${RUNTIME_SCRIPT_LOAD_MODE_KEY}:${scope}`,
    `${RUNTIME_SCRIPT_MODULES_KEY}:${scope}`,
    `${RUNTIME_SCRIPT_POLICIES_KEY}:${scope}`,
    `${REMOTE_SCRIPT_CACHE_KEY}:${scope}`,
    `${REMOTE_SCRIPT_ETAG_KEY}:${scope}`,
  ]
}

/**
 * Purge all GM-scoped `#RuleCache@WebScripts` entries from `chrome.storage.local`
 * so the page-world preset fetches fresh URL rules from the server on the next page load.
 * @returns Promise resolving when stale GM rule cache keys have been removed
 */
export async function clearGmRuleCaches(): Promise<void> {
  if (typeof chrome === 'undefined' || !chrome.storage?.local) {
    return
  }
  const all = await chrome.storage.local.get(null).catch(() => ({}))
  const toRemove: string[] = []
  for (const key of Object.keys(all)) {
    if (key === RULE_CACHE_KEY || (key.startsWith(GM_STORAGE_PREFIX) && key.endsWith(RULE_CACHE_KEY))) {
      toRemove.push(key)
    }
  }
  if (toRemove.length > 0) {
    await chrome.storage.local.remove(toRemove).catch(() => undefined)
  }
}

/** Clear module cache and signal update (MVP update runtime). */
export async function clearRuntimeModuleCache(config: ExtensionConfig): Promise<void> {
  const keysToRemove = [
    ...scopedKeys(config),
    PRESET_CACHE_KEY,
    PRESET_ETAG_KEY,
    PRESET_ACTIVATED_HASH_KEY,
    PRESET_PROJECT_VERSION_KEY,
    PRESET_PREVIOUS_HASH_KEY,
    RUNTIME_OTA_STAGE_KEY,
    MODULE_MANIFEST_ETAG_KEY,
    SCRIPT_BUNDLE_URL_KEY,
    RUNTIME_SCRIPT_LOAD_MODE_KEY,
    RUNTIME_SCRIPT_MODULES_KEY,
    RUNTIME_SCRIPT_POLICIES_KEY,
    REMOTE_SCRIPT_CACHE_KEY,
    REMOTE_SCRIPT_ETAG_KEY,
    RULE_CACHE_KEY,
  ]
  const scope = encodeURIComponent(`${config.baseUrl}|${config.scriptKey}`)
  const gmScope = config.scriptKey.trim() ? await loadGmScopeForScriptKey(config.scriptKey, config.baseUrl) : ''
  const gmRemoves: string[] = []
  for (const k of keysToRemove) {
    gmRemoves.push(gmStorageKey(k))
    if (gmScope) {
      gmRemoves.push(gmStorageKey(`${gmScope}_${k}`))
    }
  }

  const moduleCachePrefix = gmScope ? `${gmScope}_${SCRIPT_MODULE_CACHE_KEY}:${scope}:` : `${SCRIPT_MODULE_CACHE_KEY}:${scope}:`
  const legacyModuleCachePrefix = `${SCRIPT_MODULE_CACHE_KEY}:${scope}:`
  const all = await chrome.storage.local.get(null)
  for (const key of Object.keys(all)) {
    if (
      key.startsWith(gmStorageKey(moduleCachePrefix)) ||
      key.startsWith(gmStorageKey(legacyModuleCachePrefix)) ||
      (key.startsWith(GM_STORAGE_PREFIX) && key.endsWith(RULE_CACHE_KEY))
    ) {
      gmRemoves.push(key)
    }
  }

  await chrome.storage.local.remove([...keysToRemove, ...gmRemoves])

  const manualScoped = `${OTA_MANUAL_UPDATE_KEY}:${scope}`
  const manualWrites: Record<string, number> = {
    [gmStorageKey(PRESET_UPDATE_CHANNEL_KEY)]: Date.now(),
    [gmStorageKey(manualScoped)]: Date.now(),
    [gmStorageKey(OTA_MANUAL_UPDATE_KEY)]: Date.now(),
  }
  if (gmScope) {
    manualWrites[gmStorageKey(`${gmScope}_${manualScoped}`)] = Date.now()
    manualWrites[gmStorageKey(`${gmScope}_${OTA_MANUAL_UPDATE_KEY}`)] = Date.now()
  }
  await chrome.storage.local.set(manualWrites)
}

/**
 * Clear OTA module caches for each enabled unique scriptKey (OTA representative endpoint).
 * @returns Number of distinct endpoint scopes cleared
 */
export async function clearRuntimeModuleCachesForEnabledScriptKeys(): Promise<number> {
  const state = await ensureExtensionServicesState()
  const clearedScopes = new Set<string>()
  let count = 0

  for (const scriptKey of getEnabledScriptKeys(state.services)) {
    const endpoint = resolveOtaEndpoint(scriptKey, state.services)
    if (!endpoint) {
      continue
    }
    const scope = serviceEndpointKey(endpoint.baseUrl, endpoint.scriptKey)
    if (clearedScopes.has(scope)) {
      continue
    }
    clearedScopes.add(scope)
    await clearRuntimeModuleCache(serviceProfileToExtensionConfig(endpoint))
    count += 1
  }

  return count
}

async function wipeGlobalRuntimeStorage(): Promise<void> {
  const all = await chrome.storage.local.get(null)
  const network = all[gmStorageKey(SHELL_NETWORK_ENABLED_KEY)]
  const legacy = all[gmStorageKey(LEGACY_AUTO_UPDATE_SCRIPT_KEY)]
  const logOutputMode = all[gmStorageKey(SHELL_LOG_OUTPUT_MODE_KEY)]
  const logPersist = all[gmStorageKey(SHELL_LOG_PERSIST_ENABLED_KEY)]
  const incognitoLogCollection = all[gmStorageKey(SHELL_INCOGNITO_LOG_COLLECTION_KEY)]
  const shellMasterEnabled = all[SHELL_MASTER_ENABLED_STORAGE_KEY]
  const toRemove: string[] = []
  for (const key of Object.keys(all)) {
    if (key === CONFIG_STORAGE_KEY || key === SERVICES_STORAGE_KEY || key === SHELL_MASTER_ENABLED_STORAGE_KEY) {
      continue
    }
    if (key.startsWith(SCRIPTKEY_RULES_PREFIX) || key.startsWith(SCRIPT_ENABLED_PREFIX) || key.startsWith(SCRIPT_INSTALLED_PREFIX)) {
      continue
    }
    if (key === SCRIPT_INSTALL_REGISTRY_KEY || key === SCRIPT_PERMISSION_REGISTRY_KEY || key === SCRIPT_PERMISSION_HISTORY_KEY) {
      continue
    }
    if (key.startsWith(RUNTIME_STATE_KEY_PREFIX) || key.startsWith(GM_STORAGE_PREFIX)) {
      toRemove.push(key)
    }
  }
  if (toRemove.length) {
    await chrome.storage.local.remove(toRemove)
  }
  await chrome.storage.local.set({
    [gmStorageKey(SHELL_NETWORK_ENABLED_KEY)]: network === true || network === false ? network : true,
  })
  if (shellMasterEnabled === true || shellMasterEnabled === false) {
    await chrome.storage.local.set({ [SHELL_MASTER_ENABLED_STORAGE_KEY]: shellMasterEnabled })
  }
  if (legacy === true || legacy === false) {
    await chrome.storage.local.set({ [gmStorageKey(LEGACY_AUTO_UPDATE_SCRIPT_KEY)]: legacy })
  }
  if (logOutputMode === 'console' || logOutputMode === 'logviewer' || logOutputMode === 'none') {
    await chrome.storage.local.set({ [gmStorageKey(SHELL_LOG_OUTPUT_MODE_KEY)]: logOutputMode })
  }
  if (logPersist === true || logPersist === false) {
    await chrome.storage.local.set({ [gmStorageKey(SHELL_LOG_PERSIST_ENABLED_KEY)]: logPersist })
  }
  if (incognitoLogCollection === true || incognitoLogCollection === false) {
    await chrome.storage.local.set({ [gmStorageKey(SHELL_INCOGNITO_LOG_COLLECTION_KEY)]: incognitoLogCollection })
  }
}

/** Reset runtime state and clear module caches for all enabled scriptKeys. */
export async function resetRuntimeStateForEnabledScriptKeys(): Promise<void> {
  await clearAllRuntimeCachesForEnabledScriptKeys()
}

/** Wipe OTA GM caches + module keys for every enabled scriptKey (Update runtime / Reset runtime). */
export async function clearAllRuntimeCachesForEnabledScriptKeys(): Promise<number> {
  await wipeGlobalRuntimeStorage()
  const count = await clearRuntimeModuleCachesForEnabledScriptKeys()
  await chrome.storage.local.set({ [gmStorageKey(PRESET_UPDATE_CHANNEL_KEY)]: Date.now() })
  return count
}

/** @deprecated Use {@link clearAllRuntimeCachesForEnabledScriptKeys} */
export async function resetRuntimeState(config: ExtensionConfig): Promise<void> {
  await wipeGlobalRuntimeStorage()
  await clearRuntimeModuleCache(config)
}

/**
 * Clear rules, script list, runtime/module caches, and per-script toggles when switching service.
 * Preserves shell network toggle preferences.
 * @param previousConfig Prior service config used to drop scoped module cache keys
 */
export async function clearExtensionCachesForServiceSwitch(previousConfig?: ExtensionConfig): Promise<void> {
  const all = await chrome.storage.local.get(null)
  const network = all[gmStorageKey(SHELL_NETWORK_ENABLED_KEY)]
  const legacy = all[gmStorageKey(LEGACY_AUTO_UPDATE_SCRIPT_KEY)]
  const shellMasterEnabled = all[SHELL_MASTER_ENABLED_STORAGE_KEY]

  if (previousConfig?.baseUrl.trim() && previousConfig.scriptKey.trim()) {
    await clearRuntimeModuleCache(previousConfig)
  }
  await clearRuntimeModuleCache({ baseUrl: '', scriptKey: '', developMode: true })

  const toRemove: string[] = [SCRIPT_LIST_CACHE_KEY, SCRIPT_LIST_STORAGE_KEY]
  for (const key of Object.keys(all)) {
    if (key === CONFIG_STORAGE_KEY || key === SERVICES_STORAGE_KEY || key === SHELL_MASTER_ENABLED_STORAGE_KEY) {
      continue
    }
    if (key.startsWith(SCRIPTKEY_RULES_PREFIX) || key.startsWith(SCRIPT_ENABLED_PREFIX) || key.startsWith(GM_STORAGE_PREFIX)) {
      continue
    }
    if (key.startsWith(RUNTIME_STATE_KEY_PREFIX)) {
      toRemove.push(key)
    }
  }

  if (toRemove.length > 0) {
    await chrome.storage.local.remove(toRemove)
  }

  await chrome.storage.local.set({
    [gmStorageKey(SHELL_NETWORK_ENABLED_KEY)]: network === true || network === false ? network : true,
  })
  if (shellMasterEnabled === true || shellMasterEnabled === false) {
    await chrome.storage.local.set({ [SHELL_MASTER_ENABLED_STORAGE_KEY]: shellMasterEnabled })
  }
  if (legacy === true || legacy === false) {
    await chrome.storage.local.set({ [gmStorageKey(LEGACY_AUTO_UPDATE_SCRIPT_KEY)]: legacy })
  }

  const { invalidateTabMatchCache } = await import('../tab-match-cache')
  await invalidateTabMatchCache()
}
