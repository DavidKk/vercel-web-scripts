import { AUTO_UPGRADE_PREFIX, autoUpgradeStorageKey, parseAutoUpgradeStorageKey } from '../extension-multi-service-pure'
import { normalizeScriptKey } from '../extension-services'

export { parseAutoUpgradeStorageKey }

/**
 * Read whether auto-upgrade is enabled for one script file (defaults to `true`).
 * When set to `false`, the client pins the currently cached version and skips auto OTA updates.
 */
export async function readAutoUpgradeForScript(scriptKey: string, file: string): Promise<boolean> {
  const key = autoUpgradeStorageKey(scriptKey, file)
  const result = await chrome.storage.local.get([key])
  if (result[key] !== undefined) {
    return result[key] !== false
  }
  return true
}

/**
 * Load auto-upgrade flags for multiple files under one scriptKey (defaults to `true`).
 */
export async function readAutoUpgradeMapForScriptKey(scriptKey: string, files: string[]): Promise<Map<string, boolean>> {
  const normalized = normalizeScriptKey(scriptKey)
  const keys = files.map((file) => autoUpgradeStorageKey(normalized, file))
  const result = await chrome.storage.local.get(keys)
  const map = new Map<string, boolean>()
  for (const file of files) {
    const key = autoUpgradeStorageKey(normalized, file)
    map.set(file, result[key] !== false)
  }
  return map
}

/**
 * Persist auto-upgrade preference for one script file.
 */
export async function setAutoUpgradeForScript(scriptKey: string, file: string, autoUpgrade: boolean): Promise<void> {
  const key = autoUpgradeStorageKey(scriptKey, file)
  await chrome.storage.local.set({ [key]: autoUpgrade })
}

export { AUTO_UPGRADE_PREFIX }
