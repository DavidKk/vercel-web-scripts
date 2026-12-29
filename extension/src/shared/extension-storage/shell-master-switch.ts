import {
  SHELL_CF_CHALLENGE_AUTO_DISABLED_TAB_IDS_STORAGE_KEY,
  SHELL_DISABLED_DOMAINS_STORAGE_KEY,
  SHELL_DISABLED_TAB_IDS_STORAGE_KEY,
  SHELL_MASTER_ENABLED_STORAGE_KEY,
} from './constants'
import {
  extractHttpHostname,
  isCloudflareChallengeRtTkUrl,
  isShellEnabledForTabState,
  normalizeDisabledDomainPattern,
  normalizeDisabledDomainsList,
} from './shell-master-switch-pure'

function normalizeDisabledTabIds(raw: unknown): number[] {
  if (!Array.isArray(raw)) {
    return []
  }
  return raw.filter((id): id is number => typeof id === 'number' && Number.isInteger(id) && id > 0)
}

/**
 * Read the global extension master switch.
 * @returns True unless explicitly disabled globally
 */
export async function getShellGloballyEnabled(): Promise<boolean> {
  if (typeof chrome === 'undefined' || !chrome.storage?.local?.get) {
    return true
  }
  const result = await chrome.storage.local.get(SHELL_MASTER_ENABLED_STORAGE_KEY)
  const value = result[SHELL_MASTER_ENABLED_STORAGE_KEY]
  return value !== false
}

/**
 * Persist the global extension master switch.
 * @param enabled Target global enabled state
 * @returns Promise resolving after storage write
 */
export async function setShellGloballyEnabled(enabled: boolean): Promise<void> {
  await chrome.storage.local.set({ [SHELL_MASTER_ENABLED_STORAGE_KEY]: enabled })
}

/**
 * Read the persistent list of excluded domain patterns where the extension must never inject.
 * @returns Normalized unique domain patterns
 */
export async function getShellDisabledDomains(): Promise<string[]> {
  if (typeof chrome === 'undefined' || !chrome.storage?.local?.get) {
    return []
  }
  const result = await chrome.storage.local.get(SHELL_DISABLED_DOMAINS_STORAGE_KEY)
  return normalizeDisabledDomainsList(result[SHELL_DISABLED_DOMAINS_STORAGE_KEY])
}

/**
 * Persist the excluded domain patterns list.
 * @param domains Raw list of domains or wildcard patterns
 * @returns Normalized list actually saved to storage
 */
export async function setShellDisabledDomains(domains: readonly string[] | string): Promise<string[]> {
  const normalized = normalizeDisabledDomainsList(domains)
  if (normalized.length === 0) {
    await chrome.storage.local.remove(SHELL_DISABLED_DOMAINS_STORAGE_KEY)
    return []
  }
  await chrome.storage.local.set({ [SHELL_DISABLED_DOMAINS_STORAGE_KEY]: normalized })
  return normalized
}

/**
 * Add a hostname or URL's host to the persistent disabled-domains list.
 * @param domainOrUrl Domain pattern (e.g. `example.com`, `*.bank.com`) or full HTTP(S) URL
 * @returns Updated normalized disabled-domains list
 */
export async function addShellDisabledDomain(domainOrUrl: string): Promise<string[]> {
  const pattern = extractHttpHostname(domainOrUrl) ?? normalizeDisabledDomainPattern(domainOrUrl)
  if (!pattern) {
    return getShellDisabledDomains()
  }
  const current = await getShellDisabledDomains()
  if (current.includes(pattern)) {
    return current
  }
  return setShellDisabledDomains([...current, pattern])
}

/**
 * Remove matching domain patterns for a hostname or URL from the persistent disabled-domains list.
 * @param domainOrUrl Domain pattern or full HTTP(S) URL
 * @returns Updated normalized disabled-domains list
 */
export async function removeShellDisabledDomain(domainOrUrl: string): Promise<string[]> {
  const target = extractHttpHostname(domainOrUrl) ?? normalizeDisabledDomainPattern(domainOrUrl)
  if (!target) {
    return getShellDisabledDomains()
  }
  const current = await getShellDisabledDomains()
  const next = current.filter((pattern) => {
    if (pattern === target) {
      return false
    }
    if (pattern.startsWith('*.')) {
      const base = pattern.slice(2)
      return !(target === base || target.endsWith(`.${base}`))
    }
    return true
  })
  if (next.length === current.length) {
    return current
  }
  return setShellDisabledDomains(next)
}

/**
 * Read session-scoped disabled tab ids.
 * @returns Array of positive integer tab ids
 */
export async function getShellDisabledTabIds(): Promise<number[]> {
  if (typeof chrome === 'undefined' || !chrome.storage?.session?.get) {
    return []
  }
  const result = await chrome.storage.session.get(SHELL_DISABLED_TAB_IDS_STORAGE_KEY)
  return normalizeDisabledTabIds(result[SHELL_DISABLED_TAB_IDS_STORAGE_KEY])
}

async function saveShellDisabledTabIds(tabIds: number[]): Promise<void> {
  const unique = [...new Set(tabIds.filter((id) => id > 0))]
  if (unique.length === 0) {
    await chrome.storage.session.remove(SHELL_DISABLED_TAB_IDS_STORAGE_KEY)
    return
  }
  await chrome.storage.session.set({ [SHELL_DISABLED_TAB_IDS_STORAGE_KEY]: unique })
}

async function getCfChallengeAutoDisabledTabIds(): Promise<number[]> {
  const result = await chrome.storage.session.get(SHELL_CF_CHALLENGE_AUTO_DISABLED_TAB_IDS_STORAGE_KEY)
  return normalizeDisabledTabIds(result[SHELL_CF_CHALLENGE_AUTO_DISABLED_TAB_IDS_STORAGE_KEY])
}

async function saveCfChallengeAutoDisabledTabIds(tabIds: number[]): Promise<void> {
  const unique = [...new Set(tabIds.filter((id) => id > 0))]
  if (unique.length === 0) {
    await chrome.storage.session.remove(SHELL_CF_CHALLENGE_AUTO_DISABLED_TAB_IDS_STORAGE_KEY)
    return
  }
  await chrome.storage.session.set({ [SHELL_CF_CHALLENGE_AUTO_DISABLED_TAB_IDS_STORAGE_KEY]: unique })
}

async function markCfChallengeAutoDisabledTab(tabId: number): Promise<void> {
  const tabIds = await getCfChallengeAutoDisabledTabIds()
  if (tabIds.includes(tabId)) {
    return
  }
  await saveCfChallengeAutoDisabledTabIds([...tabIds, tabId])
}

async function clearCfChallengeAutoDisabledTab(tabId: number): Promise<void> {
  const tabIds = await getCfChallengeAutoDisabledTabIds()
  if (!tabIds.includes(tabId)) {
    return
  }
  await saveCfChallengeAutoDisabledTabIds(tabIds.filter((id) => id !== tabId))
}

async function resolveTabUrlForDomainCheck(tabId: number, url: string | undefined): Promise<string | undefined> {
  if (url) {
    return url
  }
  if (typeof chrome === 'undefined' || !chrome.tabs?.get) {
    return undefined
  }
  try {
    const tab = await chrome.tabs.get(tabId)
    return tab?.url
  } catch {
    return undefined
  }
}

/**
 * Determine whether the extension shell is enabled on a tab, checking the global switch,
 * session-scoped disabled tab list, and persistent excluded-domains list.
 * @param tabId Chrome tab id
 * @param url Optional absolute URL for domain exclusion checks (auto-resolved via `tabs.get` when omitted and exclusions exist)
 * @returns True when the extension is allowed to inject and run on this tab
 */
export async function isShellEnabledForTab(tabId: number, url?: string): Promise<boolean> {
  const [globalEnabled, disabledTabIds, disabledDomains] = await Promise.all([getShellGloballyEnabled(), getShellDisabledTabIds(), getShellDisabledDomains()])
  if (!isShellEnabledForTabState(globalEnabled, disabledTabIds, tabId)) {
    return false
  }
  if (disabledDomains.length === 0) {
    return true
  }
  const effectiveUrl = await resolveTabUrlForDomainCheck(tabId, url)
  return isShellEnabledForTabState(globalEnabled, disabledTabIds, tabId, effectiveUrl, disabledDomains)
}

/**
 * Disable MagickMonkey on one tab (same storage as popup “This tab only”).
 * @param tabId Chrome tab id
 */
export async function disableShellForTab(tabId: number): Promise<void> {
  const disabledTabIds = await getShellDisabledTabIds()
  if (disabledTabIds.includes(tabId)) {
    return
  }
  await saveShellDisabledTabIds([...disabledTabIds, tabId])
}

export async function disableShellGlobally(): Promise<void> {
  await setShellGloballyEnabled(false)
}

export async function clearShellDisabledTabIds(): Promise<void> {
  await saveShellDisabledTabIds([])
  await saveCfChallengeAutoDisabledTabIds([])
}

/**
 * Turn master switch on. When `clearAllTabDisables` is set, every tab-scoped disable is cleared
 * (used after a global off → on). Otherwise only `activeTabId` is removed from the disable list.
 * @param activeTabId Optional tab to re-enable when not clearing all
 * @param options clearAllTabDisables clears every tab disable including CF auto-disables
 */
export async function enableShellMaster(activeTabId?: number, options?: { clearAllTabDisables?: boolean }): Promise<void> {
  await setShellGloballyEnabled(true)
  if (options?.clearAllTabDisables) {
    await clearShellDisabledTabIds()
    return
  }
  if (activeTabId != null) {
    await removeShellDisabledTabId(activeTabId)
  }
}

/** @deprecated Use {@link enableShellMaster} */
export async function enableShellForTab(tabId?: number): Promise<void> {
  await enableShellMaster(tabId)
}

/**
 * Remove a tab from the session disable list (same as re-enabling after “This tab only”).
 * @param tabId Chrome tab id
 */
export async function removeShellDisabledTabId(tabId: number): Promise<void> {
  const disabledTabIds = await getShellDisabledTabIds()
  if (disabledTabIds.includes(tabId)) {
    await saveShellDisabledTabIds(disabledTabIds.filter((id) => id !== tabId))
  }
  await clearCfChallengeAutoDisabledTab(tabId)
}

/**
 * Apply the same “This tab only” disable while the page URL carries `__cf_chl_rt_tk`,
 * and undo that auto-disable once the challenge param is gone (manual disables stay).
 * @param tabId Chrome tab id
 * @param url Absolute page URL
 */
export async function syncShellDisableForCloudflareChallenge(tabId: number, url: string): Promise<void> {
  if (tabId <= 0 || (!url.startsWith('http://') && !url.startsWith('https://'))) {
    return
  }
  if (isCloudflareChallengeRtTkUrl(url)) {
    const disabledTabIds = await getShellDisabledTabIds()
    const alreadyDisabled = disabledTabIds.includes(tabId)
    await disableShellForTab(tabId)
    if (!alreadyDisabled) {
      await markCfChallengeAutoDisabledTab(tabId)
    }
    return
  }
  const autoDisabled = await getCfChallengeAutoDisabledTabIds()
  if (!autoDisabled.includes(tabId)) {
    return
  }
  await removeShellDisabledTabId(tabId)
}
