import { RUNTIME_PRESET_READY_MESSAGE_TYPE } from '@ext/bridge/runtime-messages'
import { buildLauncherUrls } from '@ext/page/config'
import { getShellNetworkEnabled } from '@ext/shared/extension-storage'
import { type ExtensionLogger, extensionLogger } from '@ext/shared/logger'
import {
  MODULE_MANIFEST_ETAG_KEY,
  OTA_MANUAL_UPDATE_KEY,
  PRESET_ACTIVATED_HASH_KEY,
  PRESET_CACHE_KEY,
  PRESET_ETAG_KEY,
  PRESET_PREVIOUS_HASH_KEY,
  PRESET_PROJECT_VERSION_KEY,
  RUNTIME_OTA_STAGE_KEY,
  RUNTIME_SCRIPT_LOAD_MODE_KEY,
  RUNTIME_SCRIPT_MODULES_KEY,
  RUNTIME_SCRIPT_POLICIES_KEY,
  SCRIPT_BUNDLE_URL_KEY,
} from '@shared/launcher-constants'
import type { ScriptOtaPolicy } from '@shared/script-ota-policy'
import { createTraceId, normalizeTraceId } from '@shared/trace-id'

import type { LoaderModuleManifest, RuntimeEnsureLoadRequest, RuntimeLoadEntry, RuntimeLoadResult, RuntimePresetReadyPayload } from './loader-types'
import { getResponseHeader, normalizeEtag, readScopedGmValue, writeScopedGmValue } from './runtime-storage'

interface FetchResult {
  status: number
  responseText: string
  responseHeaders: string
}

interface LoadContext {
  logPrefix: string
  log: ExtensionLogger
  entry: RuntimeLoadEntry
  acceptAlpha: boolean
  urls: ReturnType<typeof buildLauncherUrls>
  scopedKeys: {
    scopedPresetCacheKey: string
    scopedPresetEtagKey: string
    scopedPresetActivatedHashKey: string
    scopedPresetPreviousHashKey: string
    scopedModuleManifestEtagKey: string
  }
  scopedScriptBundleUrlKey: string
  cacheScope: string
  otaManualUpdate: boolean
}

const BACKGROUND_FETCH_TIMEOUT_MS = 20_000

async function backgroundFetch(url: string, headers: Record<string, string> = {}, timeoutMs = BACKGROUND_FETCH_TIMEOUT_MS): Promise<FetchResult> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : undefined
  const timer = controller && timeoutMs > 0 ? setTimeout(() => controller.abort(), timeoutMs) : undefined
  try {
    const res = await fetch(url, { method: 'GET', headers, credentials: 'omit', signal: controller?.signal })
    const responseHeaders = Array.from(res.headers.entries())
      .map(([k, v]) => `${k}: ${v}`)
      .join('\r\n')
    const responseText = await res.text()
    return { status: res.status, responseText, responseHeaders }
  } finally {
    if (timer) {
      clearTimeout(timer)
    }
  }
}

function logPrefixForEntry(entry: RuntimeLoadEntry): string {
  const shortKey = entry.scriptKey.length > 8 ? `${entry.scriptKey.slice(0, 8)}…` : entry.scriptKey
  return `[ModuleLoad][${shortKey}]`
}

function resolveAcceptAlpha(entry: RuntimeLoadEntry): boolean {
  if (entry.acceptAlpha === true) {
    return true
  }
  return Object.entries(entry.enabledScripts).some(([file, enabled]) => enabled !== false && entry.acceptAlphaByFile?.[file] === true)
}

function extractPresetCoreModule(data: LoaderModuleManifest | null) {
  return data?.modules?.find((m) => m?.id === 'preset-core') ?? null
}

function hashFromPresetCoreModule(mod: ReturnType<typeof extractPresetCoreModule>): string {
  if (!mod?.hash || mod.hash.algorithm !== 'sha1' || typeof mod.hash.value !== 'string') {
    return ''
  }
  return normalizeEtag(mod.hash.value)
}

function extractScriptBundleModule(data: LoaderModuleManifest | null, acceptAlpha: boolean) {
  if (!data?.modules) {
    return null
  }
  const preferredId = acceptAlpha ? 'script-bundle-alpha' : 'script-bundle'
  const preferred = data.modules.find((m) => m?.id === preferredId)
  if (preferred?.url) {
    return preferred
  }
  return data.modules.find((m) => m?.id === 'script-bundle') ?? null
}

async function consumeManualUpdateFlag(cacheScope: string, gmScope?: string): Promise<boolean> {
  const scoped = `${OTA_MANUAL_UPDATE_KEY}:${cacheScope}`
  const flag = await readScopedGmValue(scoped, OTA_MANUAL_UPDATE_KEY, '', gmScope)
  if (flag) {
    await writeScopedGmValue(scoped, OTA_MANUAL_UPDATE_KEY, '', gmScope)
    return true
  }
  return false
}

async function persistManifestEtag(scopedKey: string, etag: string): Promise<void> {
  if (etag) {
    await writeScopedGmValue(scopedKey, MODULE_MANIFEST_ETAG_KEY, etag)
  }
}

async function readCachedScriptPolicies(cacheScope: string): Promise<Record<string, ScriptOtaPolicy & { version?: string }>> {
  const raw = (await readScopedGmValue(`${RUNTIME_SCRIPT_POLICIES_KEY}:${cacheScope}`, RUNTIME_SCRIPT_POLICIES_KEY, '')) as string
  if (typeof raw !== 'string' || !raw.trim()) {
    return {}
  }
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {}
    }
    return parsed as Record<string, ScriptOtaPolicy & { version?: string }>
  } catch {
    return {}
  }
}

async function persistProjectVersionFromManifest(data: LoaderModuleManifest | null | undefined, cacheScope: string, gmScope?: string): Promise<void> {
  const version = data?.projectVersion
  if (typeof version === 'string' && version.trim()) {
    await writeScopedGmValue(`${PRESET_PROJECT_VERSION_KEY}:${cacheScope}`, PRESET_PROJECT_VERSION_KEY, version.trim(), gmScope)
  }
  const stage = data?.runtime?.stage === 'alpha' ? 'alpha' : 'stable'
  await writeScopedGmValue(`${RUNTIME_OTA_STAGE_KEY}:${cacheScope}`, RUNTIME_OTA_STAGE_KEY, stage, gmScope)
  const scriptLoadMode = data?.runtime?.scriptLoadMode === 'match-fallback' ? 'match-fallback' : 'aggregate'
  await writeScopedGmValue(`${RUNTIME_SCRIPT_LOAD_MODE_KEY}:${cacheScope}`, RUNTIME_SCRIPT_LOAD_MODE_KEY, scriptLoadMode, gmScope)
  if (data?.scriptPolicies && typeof data.scriptPolicies === 'object' && !Array.isArray(data.scriptPolicies)) {
    await writeScopedGmValue(`${RUNTIME_SCRIPT_POLICIES_KEY}:${cacheScope}`, RUNTIME_SCRIPT_POLICIES_KEY, JSON.stringify(data.scriptPolicies), gmScope)
  }
  if (Array.isArray(data?.scriptModules)) {
    await writeScopedGmValue(`${RUNTIME_SCRIPT_MODULES_KEY}:${cacheScope}`, RUNTIME_SCRIPT_MODULES_KEY, JSON.stringify(data.scriptModules), gmScope)
  }
}

async function applyScriptBundleUrlFromManifest(
  data: LoaderModuleManifest | null,
  manifestNotModified: boolean,
  acceptAlpha: boolean,
  scopedScriptBundleUrlKey: string,
  cachedUrl: string,
  gmScope?: string
): Promise<string> {
  if (manifestNotModified) {
    return cachedUrl
  }
  const sb = extractScriptBundleModule(data, acceptAlpha)
  if (sb?.url) {
    await writeScopedGmValue(scopedScriptBundleUrlKey, SCRIPT_BUNDLE_URL_KEY, sb.url, gmScope)
    return sb.url
  }
  return cachedUrl
}

async function persistPresetCache(scopedKeys: LoadContext['scopedKeys'], presetText: string, normalizedHash: string, pendingManifestEtag: string): Promise<boolean> {
  const activeHash = normalizeEtag((await readScopedGmValue(scopedKeys.scopedPresetActivatedHashKey, PRESET_ACTIVATED_HASH_KEY, '')) as string)
  const contentChanged = Boolean(activeHash && normalizedHash && activeHash !== normalizedHash)
  if (activeHash && normalizedHash && activeHash !== normalizedHash) {
    await writeScopedGmValue(scopedKeys.scopedPresetPreviousHashKey, PRESET_PREVIOUS_HASH_KEY, activeHash)
  }
  if (normalizedHash) {
    await writeScopedGmValue(scopedKeys.scopedPresetActivatedHashKey, PRESET_ACTIVATED_HASH_KEY, normalizedHash)
    await writeScopedGmValue(scopedKeys.scopedPresetEtagKey, PRESET_ETAG_KEY, normalizedHash)
  }
  await writeScopedGmValue(scopedKeys.scopedPresetCacheKey, PRESET_CACHE_KEY, presetText)
  if (pendingManifestEtag) {
    await persistManifestEtag(scopedKeys.scopedModuleManifestEtagKey, pendingManifestEtag)
  }
  return contentChanged
}

async function fetchModuleManifestWithConditional(
  moduleManifestUrl: string,
  ifNoneMatch: string,
  skipConditional: boolean,
  logPrefix: string,
  log: ExtensionLogger
): Promise<{ notModified: true } | { notModified: false; data: LoaderModuleManifest; etag: string }> {
  const headers: Record<string, string> = {}
  if (!skipConditional && ifNoneMatch) {
    headers['If-None-Match'] = ifNoneMatch
  }
  const res = await backgroundFetch(moduleManifestUrl, headers)
  if (res.status === 304) {
    log.info(`${logPrefix} manifest:not-modified (304)`)
    return { notModified: true as const }
  }
  if (res.status === 200 && res.responseText) {
    const data = JSON.parse(res.responseText) as LoaderModuleManifest
    const etag = normalizeEtag(getResponseHeader(res.responseHeaders, 'etag'))
    return { notModified: false as const, data, etag }
  }
  throw new Error(`manifest HTTP ${res.status}`)
}

let cachedBundledPresetText: string | null = null

async function loadBundledPresetText(logPrefix: string, log: ExtensionLogger): Promise<string | null> {
  if (cachedBundledPresetText) {
    return cachedBundledPresetText
  }
  if (typeof chrome === 'undefined' || !chrome.runtime?.getURL) {
    return null
  }
  try {
    const bundledUrl = chrome.runtime.getURL('preset.js')
    const bundledRes = await fetch(bundledUrl)
    if (!bundledRes.ok) {
      log.warn(`${logPrefix} preset-core:bundled:http-${bundledRes.status}`)
      return null
    }
    const text = await bundledRes.text()
    if (text) {
      cachedBundledPresetText = text
    }
    return text || null
  } catch (err) {
    log.warn(`${logPrefix} preset-core:bundled:failed`, err)
    return null
  }
}

async function requestPresetFetch(
  _fetchUrl: string,
  _expectedHash: string,
  _forceFullFetch: boolean,
  _localPresetHash: string,
  _skipConditionalRequest: boolean,
  ctx: LoadContext,
  _manifest: LoaderModuleManifest | null,
  pendingManifestEtag: string
): Promise<{ ok: true; presetText: string; hash: string; contentChanged: boolean } | { ok: false }> {
  // Always load preset-core directly from the local extension bundle (MV3 store compliance; no remote code execution).
  const bundledText = await loadBundledPresetText(ctx.logPrefix, ctx.log)
  if (!bundledText) {
    return { ok: false }
  }
  try {
    await persistPresetCache(ctx.scopedKeys, bundledText, 'bundled', pendingManifestEtag)
  } catch (cacheError) {
    ctx.log.warn(`${ctx.logPrefix} preset-core:cache-write-failed`, cacheError)
  }
  return { ok: true, presetText: bundledText, hash: 'bundled', contentChanged: false }
}

async function buildReadyPayload(
  ctx: LoadContext,
  runtimeScriptUrl: string,
  manifest: LoaderModuleManifest | null,
  scriptLoadMode: 'aggregate' | 'match-fallback',
  options?: { presetText?: string; presetContentChanged?: boolean }
): Promise<RuntimePresetReadyPayload> {
  const presetFromCache = (await readScopedGmValue(ctx.scopedKeys.scopedPresetCacheKey, PRESET_CACHE_KEY, '')) as string
  const presetText = options?.presetText || presetFromCache || undefined
  const g = { ...ctx.urls.globals }
  if (runtimeScriptUrl) {
    g.__SCRIPT_URL__ = runtimeScriptUrl
  }
  const rawScriptPolicies = manifest?.scriptPolicies ?? (await readCachedScriptPolicies(ctx.cacheScope))
  const scriptPolicies: Record<string, ScriptOtaPolicy & { version?: string }> = { ...rawScriptPolicies }
  if (ctx.entry.autoUpgradeByFile) {
    for (const [file, enabled] of Object.entries(ctx.entry.autoUpgradeByFile)) {
      if (enabled === false) {
        const existing = scriptPolicies[file]
        scriptPolicies[file] = {
          ...(existing ?? { stage: 'stable', autoUpgrade: true }),
          autoUpgrade: false,
        }
      }
    }
  }
  return {
    scriptKey: ctx.entry.scriptKey,
    gmScope: ctx.entry.gmScope,
    globals: g,
    runtimeScriptUrl: runtimeScriptUrl || String(ctx.urls.globals.__SCRIPT_URL__ || ''),
    scriptPolicies,
    otaManualUpdate: ctx.otaManualUpdate,
    enabledScripts: ctx.entry.enabledScripts,
    contentHashByFile: ctx.entry.contentHashByFile ?? {},
    scriptLoadMode,
    ...(presetText ? { presetText } : {}),
    ...(options?.presetContentChanged ? { presetContentChanged: true } : {}),
  }
}

async function loadWithNetwork(ctx: LoadContext, presetCode: string, localPresetHash: string, manifestEtagStored: string): Promise<RuntimeLoadResult> {
  const { presetUrl, moduleManifestUrl } = ctx.urls
  let runtimeScriptUrl = (await readScopedGmValue(ctx.scopedScriptBundleUrlKey, SCRIPT_BUNDLE_URL_KEY, '')) as string
  let lastManifest: LoaderModuleManifest | null = null
  let scriptLoadMode: 'aggregate' | 'match-fallback' = 'aggregate'

  const runFullRetry = async (): Promise<RuntimeLoadResult> => {
    ctx.log.info(`${ctx.logPrefix} load:retry full manifest + preset fetch`)
    try {
      const mres = await fetchModuleManifestWithConditional(moduleManifestUrl, '', true, ctx.logPrefix, ctx.log)
      if (!mres.notModified) {
        lastManifest = mres.data
        await persistProjectVersionFromManifest(mres.data, ctx.cacheScope, ctx.entry.gmScope)
        runtimeScriptUrl = await applyScriptBundleUrlFromManifest(mres.data, false, ctx.acceptAlpha, ctx.scopedScriptBundleUrlKey, runtimeScriptUrl, ctx.entry.gmScope)
        scriptLoadMode = mres.data.runtime?.scriptLoadMode === 'match-fallback' ? 'match-fallback' : 'aggregate'
      }
      const presetMod = extractPresetCoreModule(lastManifest)
      const presetFetchUrl = presetMod?.url ?? presetUrl
      const remoteHash = hashFromPresetCoreModule(presetMod)
      const presetResult = await requestPresetFetch(presetFetchUrl, remoteHash || localPresetHash, true, localPresetHash, true, ctx, lastManifest, '')
      if (!presetResult.ok) {
        if (presetCode) {
          return { type: 'ready', ...(await buildReadyPayload(ctx, runtimeScriptUrl, lastManifest, scriptLoadMode, { presetText: presetCode })) }
        }
        return { type: 'failed', scriptKey: ctx.entry.scriptKey, gmScope: ctx.entry.gmScope, rollbackTried: Boolean(presetCode) }
      }
      return {
        type: 'ready',
        ...(await buildReadyPayload(ctx, runtimeScriptUrl, lastManifest, scriptLoadMode, {
          presetText: presetResult.presetText,
          presetContentChanged: presetResult.contentChanged,
        })),
      }
    } catch (err) {
      ctx.log.warn(`${ctx.logPrefix} load:retry failed`, err)
      if (presetCode) {
        return { type: 'ready', ...(await buildReadyPayload(ctx, runtimeScriptUrl, lastManifest, scriptLoadMode, { presetText: presetCode })) }
      }
      return { type: 'failed', scriptKey: ctx.entry.scriptKey, gmScope: ctx.entry.gmScope, rollbackTried: false }
    }
  }

  try {
    const mres = await fetchModuleManifestWithConditional(moduleManifestUrl, manifestEtagStored, false, ctx.logPrefix, ctx.log)
    let pendingManifestEtag = ''
    if (!mres.notModified) {
      lastManifest = mres.data
      pendingManifestEtag = mres.etag
      await persistProjectVersionFromManifest(mres.data, ctx.cacheScope, ctx.entry.gmScope)
      runtimeScriptUrl = await applyScriptBundleUrlFromManifest(mres.data, false, ctx.acceptAlpha, ctx.scopedScriptBundleUrlKey, runtimeScriptUrl, ctx.entry.gmScope)
      scriptLoadMode = mres.data.runtime?.scriptLoadMode === 'match-fallback' ? 'match-fallback' : 'aggregate'
    } else {
      runtimeScriptUrl = await applyScriptBundleUrlFromManifest(null, true, ctx.acceptAlpha, ctx.scopedScriptBundleUrlKey, runtimeScriptUrl, ctx.entry.gmScope)
      const modeRaw = await readScopedGmValue(`${RUNTIME_SCRIPT_LOAD_MODE_KEY}:${ctx.cacheScope}`, RUNTIME_SCRIPT_LOAD_MODE_KEY, 'aggregate')
      scriptLoadMode = modeRaw === 'match-fallback' ? 'match-fallback' : 'aggregate'
      if (presetCode) {
        return { type: 'ready', ...(await buildReadyPayload(ctx, runtimeScriptUrl, lastManifest, scriptLoadMode, { presetText: presetCode })) }
      }
    }

    const presetMod = extractPresetCoreModule(lastManifest)
    const presetFetchUrl = presetMod?.url ?? presetUrl
    const remoteHash = hashFromPresetCoreModule(presetMod)

    if (!mres.notModified && remoteHash && localPresetHash && remoteHash === localPresetHash && presetCode) {
      if (pendingManifestEtag) {
        await persistManifestEtag(ctx.scopedKeys.scopedModuleManifestEtagKey, pendingManifestEtag)
      }
      return { type: 'ready', ...(await buildReadyPayload(ctx, runtimeScriptUrl, lastManifest, scriptLoadMode, { presetText: presetCode })) }
    }

    const presetResult = await requestPresetFetch(presetFetchUrl, remoteHash || localPresetHash, false, localPresetHash, false, ctx, lastManifest, pendingManifestEtag)

    if (!presetResult.ok) {
      if (presetCode) {
        return { type: 'ready', ...(await buildReadyPayload(ctx, runtimeScriptUrl, lastManifest, scriptLoadMode, { presetText: presetCode })) }
      }
      return runFullRetry()
    }

    return {
      type: 'ready',
      ...(await buildReadyPayload(ctx, runtimeScriptUrl, lastManifest, scriptLoadMode, {
        presetText: presetResult.presetText,
        presetContentChanged: presetResult.contentChanged,
      })),
    }
  } catch (err) {
    ctx.log.warn(`${ctx.logPrefix} manifest:fetch:failed`, err)
    if (presetCode) {
      const modeRaw = await readScopedGmValue(`${RUNTIME_SCRIPT_LOAD_MODE_KEY}:${ctx.cacheScope}`, RUNTIME_SCRIPT_LOAD_MODE_KEY, 'aggregate')
      scriptLoadMode = modeRaw === 'match-fallback' ? 'match-fallback' : 'aggregate'
      return { type: 'ready', ...(await buildReadyPayload(ctx, runtimeScriptUrl, lastManifest, scriptLoadMode, { presetText: presetCode })) }
    }
    return runFullRetry()
  }
}

/**
 * Load manifest + preset for one scriptKey.
 * @param entry One scriptKey load request
 * @param networkEnabled Whether shell network fetches are allowed
 * @param traceId Bound TraceId for concurrent-safe ModuleLoad logs
 */
export async function loadRuntimeEntry(entry: RuntimeLoadEntry, networkEnabled: boolean, traceId: string, tabId: number): Promise<RuntimeLoadResult> {
  const logPrefix = logPrefixForEntry(entry)
  const log = extensionLogger.withTrace(traceId)
  const acceptAlpha = resolveAcceptAlpha(entry)
  const urls = buildLauncherUrls({
    baseUrl: entry.baseUrl,
    scriptKey: entry.scriptKey,
    developMode: entry.developMode,
  })
  const {
    presetUrl,
    cacheScope,
    scopedPresetCacheKey,
    scopedPresetEtagKey,
    scopedPresetActivatedHashKey,
    scopedPresetPreviousHashKey,
    scopedModuleManifestEtagKey,
    scopedScriptBundleUrlKey,
  } = urls

  const ctx: LoadContext = {
    logPrefix,
    log,
    entry,
    acceptAlpha,
    urls,
    cacheScope,
    otaManualUpdate: await consumeManualUpdateFlag(cacheScope, entry.gmScope),
    scopedScriptBundleUrlKey,
    scopedKeys: {
      scopedPresetCacheKey,
      scopedPresetEtagKey,
      scopedPresetActivatedHashKey,
      scopedPresetPreviousHashKey,
      scopedModuleManifestEtagKey,
    },
  }

  let runtimeScriptUrl = (await readScopedGmValue(scopedScriptBundleUrlKey, SCRIPT_BUNDLE_URL_KEY, '', entry.gmScope)) as string
  const bundledPreset = await loadBundledPresetText(logPrefix, log)
  const presetCode = bundledPreset ?? ((await readScopedGmValue(scopedPresetCacheKey, PRESET_CACHE_KEY, '')) as string)
  const localPresetHash = bundledPreset ? 'bundled' : normalizeEtag((await readScopedGmValue(scopedPresetEtagKey, PRESET_ETAG_KEY, '')) as string)
  const manifestEtagStored = normalizeEtag((await readScopedGmValue(scopedModuleManifestEtagKey, MODULE_MANIFEST_ETAG_KEY, '')) as string)

  log.info(`${logPrefix} load:start network=${networkEnabled ? 'on' : 'off'} cachedPresetBytes=${presetCode?.length ?? 0}`)

  if (!networkEnabled) {
    if (!presetCode) {
      const fallback = await requestPresetFetch(presetUrl, '', true, localPresetHash, true, ctx, null, '')
      if (!fallback.ok || !fallback.presetText) {
        return { type: 'failed', scriptKey: entry.scriptKey, gmScope: entry.gmScope, rollbackTried: false }
      }
      runtimeScriptUrl = runtimeScriptUrl || String(urls.globals.__SCRIPT_URL__ || '')
      const modeRaw = await readScopedGmValue(`${RUNTIME_SCRIPT_LOAD_MODE_KEY}:${cacheScope}`, RUNTIME_SCRIPT_LOAD_MODE_KEY, 'aggregate')
      const scriptLoadMode = modeRaw === 'match-fallback' ? 'match-fallback' : 'aggregate'
      return {
        type: 'ready',
        ...(await buildReadyPayload(ctx, runtimeScriptUrl, null, scriptLoadMode, { presetText: fallback.presetText })),
      }
    }
    const modeRaw = await readScopedGmValue(`${RUNTIME_SCRIPT_LOAD_MODE_KEY}:${cacheScope}`, RUNTIME_SCRIPT_LOAD_MODE_KEY, 'aggregate')
    const scriptLoadMode = modeRaw === 'match-fallback' ? 'match-fallback' : 'aggregate'
    return { type: 'ready', ...(await buildReadyPayload(ctx, runtimeScriptUrl, null, scriptLoadMode, { presetText: presetCode })) }
  }

  if (presetCode && !ctx.otaManualUpdate) {
    const modeRaw = await readScopedGmValue(`${RUNTIME_SCRIPT_LOAD_MODE_KEY}:${cacheScope}`, RUNTIME_SCRIPT_LOAD_MODE_KEY, 'aggregate', entry.gmScope)
    const scriptLoadMode = modeRaw === 'match-fallback' ? 'match-fallback' : 'aggregate'
    const initialScriptUrl = runtimeScriptUrl || String(urls.globals.__SCRIPT_URL__ || '')
    // Stale-while-revalidate: inject cached preset immediately with zero network stall,
    // then refresh manifest/preset in background and notify the tab when preset or script-bundle changed.
    void loadWithNetwork(ctx, presetCode, localPresetHash, manifestEtagStored)
      .then((result) => {
        if (result.type !== 'ready') {
          return
        }
        const scriptBundleChanged = Boolean(result.runtimeScriptUrl && result.runtimeScriptUrl !== initialScriptUrl)
        if ((result.presetContentChanged || scriptBundleChanged) && typeof chrome !== 'undefined' && chrome?.tabs?.sendMessage) {
          const payload = { ...result, ...(scriptBundleChanged ? { scriptBundleChanged: true } : {}) }
          delete (payload as { type?: string }).type
          void chrome.tabs.sendMessage(tabId, { type: RUNTIME_PRESET_READY_MESSAGE_TYPE, payload }).catch(() => undefined)
        }
      })
      .catch((error) => {
        log.debug(`${logPrefix} swr:revalidate-failed`, error)
      })
    return { type: 'ready', ...(await buildReadyPayload(ctx, runtimeScriptUrl, null, scriptLoadMode, { presetText: presetCode })) }
  }

  return loadWithNetwork(ctx, presetCode, localPresetHash, manifestEtagStored)
}

/**
 * Ensure runtime modules are loaded for all scriptKeys on a tab.
 * Uses an explicit TraceId on the logger so concurrent tab loads do not cross-correlate.
 * @param request Tab load request (optional `traceId` from content bootstrap)
 * @returns Per-entry load results
 */
export async function ensureRuntimeLoad(request: RuntimeEnsureLoadRequest): Promise<RuntimeLoadResult[]> {
  const traceId = normalizeTraceId(request.traceId) ?? createTraceId()
  const networkEnabled = await getShellNetworkEnabled()
  return Promise.all(request.entries.map((entry) => loadRuntimeEntry(entry, networkEnabled, traceId, request.tabId)))
}
