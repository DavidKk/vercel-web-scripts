import { pageNeedsCspReliefForInjection } from '@shared/csp-page-style'
import { createTraceId } from '@shared/trace-id'

import type { RuntimeLoadResult } from '../runtime/loader-types'
import { buildPageBootstrapConfig } from '../shared/extension-storage'
import type { ShellResponse } from '../shared/messages'
import type { ScriptKeyBootstrapEntry } from '../types'
import { GM_STORAGE_PREFIX } from './constants'
import { setPageTraceIdFromBridge } from './debug-log-relay'
import { getExtensionVersion, getRuntimeId, isExtensionContextInvalidated } from './extension-context'
import { extractGmStoreFromSnapshot, loadGmStore, postStorageChanged } from './gm-storage-bridge'
import { isHtmlDocumentForInjection } from './injection-gate'
import { injectPageLauncherWhenReady } from './page-injector'
import { installRuntimeMessageRelay } from './runtime-relay'

function isHttpPageUrl(url: string): boolean {
  return url.startsWith('http://') || url.startsWith('https://')
}

async function getSenderShellContext(): Promise<{ shellEnabled: boolean; incognito: boolean }> {
  try {
    const res = (await chrome.runtime.sendMessage({ type: 'GET_SHELL_ENABLED_FOR_SENDER' })) as ShellResponse
    if (!res.ok || !('shellEnabled' in res)) {
      return { shellEnabled: true, incognito: false }
    }
    return {
      shellEnabled: res.shellEnabled !== false,
      incognito: 'incognito' in res && res.incognito === true,
    }
  } catch (error) {
    isExtensionContextInvalidated(error)
    return { shellEnabled: true, incognito: false }
  }
}

async function getPagePermissionAllowKeys(): Promise<string[]> {
  try {
    const res = (await chrome.runtime.sendMessage({ type: 'GET_PAGE_PERMISSION_ALLOW_KEYS' })) as ShellResponse
    if (res.ok && 'permissionAllowKeys' in res && Array.isArray(res.permissionAllowKeys)) {
      return res.permissionAllowKeys
    }
  } catch (error) {
    isExtensionContextInvalidated(error)
  }
  return []
}

/**
 * Apply the same session disable as popup “This tab only” when URL has `__cf_chl_rt_tk`,
 * and clear that auto-disable once the challenge param is gone.
 * @param url Absolute page URL
 */
async function syncCloudflareChallengeShellDisable(url: string): Promise<void> {
  try {
    await chrome.runtime.sendMessage({
      type: 'SYNC_CLOUDFLARE_CHALLENGE_SHELL_DISABLE',
      details: { url },
    } satisfies { type: 'SYNC_CLOUDFLARE_CHALLENGE_SHELL_DISABLE'; details: { url: string } })
  } catch (error) {
    isExtensionContextInvalidated(error)
  }
}

function installGmStorageChangeListener(): void {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') {
      return
    }
    for (const [fullKey, change] of Object.entries(changes)) {
      if (!fullKey.startsWith(GM_STORAGE_PREFIX)) {
        continue
      }
      const key = fullKey.slice(GM_STORAGE_PREFIX.length)
      postStorageChanged(key, change.oldValue, change.newValue)
    }
  })
}

function notifyBootstrapReady(url: string): void {
  void chrome.runtime
    .sendMessage({
      type: 'PAGE_BOOTSTRAP_READY',
      details: { url },
    } satisfies { type: 'PAGE_BOOTSTRAP_READY'; details: { url: string } })
    .catch((error) => {
      isExtensionContextInvalidated(error)
    })
}

function notifyBootstrapSkipped(url: string, reason: 'no-config' | 'non-html'): void {
  void chrome.runtime
    .sendMessage({
      type: 'PAGE_BOOTSTRAP_SKIPPED',
      details: { url, reason },
    } satisfies { type: 'PAGE_BOOTSTRAP_SKIPPED'; details: { url: string; reason: 'no-config' | 'non-html' } })
    .catch((error) => {
      isExtensionContextInvalidated(error)
    })
}

/** Load bootstrap config, wire GM storage sync, inject page launcher. */
export async function bootstrapPageBridge(): Promise<void> {
  if (!getRuntimeId()) {
    return
  }
  const url = typeof location !== 'undefined' ? location.href : ''
  if (!isHttpPageUrl(url)) {
    return
  }
  // Clear stale CF challenge auto-disable asynchronously without stalling normal page injection.
  // Active challenge URLs (`__cf_chl_rt_tk`) are already short-circuited synchronously in `content.ts`.
  void syncCloudflareChallengeShellDisable(url)
  if (!isHtmlDocumentForInjection()) {
    notifyBootstrapSkipped(url, 'non-html')
    return
  }

  let shellContext: { shellEnabled: boolean; incognito: boolean }
  let permissionAllowKeys: string[]
  let storageSnapshot: Record<string, unknown>
  try {
    ;[shellContext, permissionAllowKeys, storageSnapshot] = await Promise.all([getSenderShellContext(), getPagePermissionAllowKeys(), chrome.storage.local.get(null)])
  } catch (error) {
    if (isExtensionContextInvalidated(error)) {
      return
    }
    throw error
  }

  if (!shellContext.shellEnabled) {
    return
  }

  const incognito = shellContext.incognito
  const gmStoreInitial = extractGmStoreFromSnapshot(storageSnapshot)
  const storageKeys = Object.keys(storageSnapshot)

  let bootstrapConfig: Awaited<ReturnType<typeof buildPageBootstrapConfig>>
  try {
    const extensionVersion = getExtensionVersion()
    bootstrapConfig = await buildPageBootstrapConfig(extensionVersion, { incognito, storageKeys })
  } catch (error) {
    if (isExtensionContextInvalidated(error)) {
      return
    }
    throw error
  }

  if (!bootstrapConfig) {
    notifyBootstrapSkipped(url, 'no-config')
    return
  }

  const pageConfig = incognito ? { ...bootstrapConfig, incognito: true } : bootstrapConfig

  try {
    installGmStorageChangeListener()
  } catch (error) {
    if (isExtensionContextInvalidated(error)) {
      return
    }
    throw error
  }

  if (pageNeedsCspReliefForInjection()) {
    const reloaded = await requestCspStripReloadForInjection(url)
    if (reloaded) {
      return
    }
  }

  const bootstrapTraceId = createTraceId()
  setPageTraceIdFromBridge(bootstrapTraceId)

  const runtimeLoadResults = await requestRuntimeEnsureLoad(pageConfig.scriptKeys, url, bootstrapTraceId)

  // Only re-read full GM store when background did not return inline preset text (e.g. cold cache download).
  const hasAllInlinePresets =
    runtimeLoadResults.length > 0 && runtimeLoadResults.every((item) => item.type === 'ready' && typeof item.presetText === 'string' && item.presetText.length > 0)
  let gmStore = gmStoreInitial
  if (!hasAllInlinePresets) {
    try {
      gmStore = await loadGmStore()
    } catch (error) {
      if (isExtensionContextInvalidated(error)) {
        return
      }
      throw error
    }
  }

  installRuntimeMessageRelay()
  await injectPageLauncherWhenReady(pageConfig, gmStore, permissionAllowKeys, runtimeLoadResults, bootstrapTraceId)
  notifyBootstrapReady(url)
}

async function requestCspStripReloadForInjection(pageUrl: string): Promise<boolean> {
  try {
    const res = (await chrome.runtime.sendMessage({
      type: 'ENSURE_CSP_STRIP_RELOAD_FOR_INJECTION',
      details: { pageUrl },
    })) as ShellResponse
    return res.ok === true && 'cspReloadScheduled' in res && res.cspReloadScheduled === true
  } catch (error) {
    isExtensionContextInvalidated(error)
    return false
  }
}

async function requestRuntimeEnsureLoad(entries: ScriptKeyBootstrapEntry[], pageUrl: string, traceId?: string): Promise<RuntimeLoadResult[]> {
  try {
    const res = (await chrome.runtime.sendMessage({
      type: 'RUNTIME_ENSURE_LOAD',
      details: { pageUrl, entries, traceId },
    })) as ShellResponse
    if (res.ok && 'runtimeLoadResults' in res && Array.isArray(res.runtimeLoadResults)) {
      return res.runtimeLoadResults
    }
    return []
  } catch (error) {
    isExtensionContextInvalidated(error)
    return []
  }
}

/** Notify background that a top-level http(s) document loaded. */
export function notifyTabPageLoad(): void {
  const url = typeof location !== 'undefined' ? location.href : ''
  if (!url.startsWith('http://') && !url.startsWith('https://')) {
    return
  }
  if (!getRuntimeId()) {
    return
  }
  void chrome.runtime
    .sendMessage({
      type: 'TAB_PAGE_LOAD',
      details: { url },
    })
    .catch((error) => {
      isExtensionContextInvalidated(error)
    })
}
