/**
 * Cross-device personal extension settings sync client.
 *
 * Guardrails:
 * - Only syncs against the single enabled `personal` service marked `syncRole = 'primary'`.
 * - Never syncs `team` instances, `vws_gm_*`, connection tokens, master/log switches, chat sessions, or caches.
 * - Uses `isApplyingRemote` guard so writes applied from the server never echo back as dirty pushes.
 * - Degrades cleanly offline or on 401/403/503 without blocking extension runtime behavior.
 */

import { LOCALE_STORAGE_KEY } from '@shared/i18n'
import {
  EXTENSION_SYNC_KEYS,
  type ExtensionSyncConflict,
  type ExtensionSyncEntry,
  type ExtensionSyncKey,
  type ExtensionSyncSnapshot,
  isExtensionSyncKey,
  isWorkspaceType,
  type WorkspaceType,
} from '@shared/sync/extension-settings'
import { THEME_STORAGE_KEY } from '@shared/theme'

import { EXTENSION_SYNC_META_STORAGE_KEY, type ExtensionSyncMeta, type ServiceProfile } from '../../types'
import { getValidExtensionAccessToken } from '../extension-auth'
import { scriptKeyRulesStorageKey } from '../extension-multi-service-pure'
import { normalizeBaseUrl, resolvePrimarySyncService } from '../extension-services'
import { loadExtensionServicesState, saveExtensionServicesState } from '../extension-storage/services-state'

export const SYNC_PUSH_DEBOUNCE_MS = 1500

const AGENT_PREFS_KEY = 'vws_agent_prefs'
const PILL_KEYS = {
  enabled: 'vws.agent.pill.enabled',
  position: 'vws.agent.pill.position',
  theme: 'vws.agent.pill.theme',
  whitelist: 'vws.agent.pill.whitelist',
  blacklist: 'vws.agent.pill.blacklist',
} as const
const UI_LOCALE_KEY = LOCALE_STORAGE_KEY
const UI_THEME_KEY = THEME_STORAGE_KEY

let isApplyingRemote = false
let pushTimer: ReturnType<typeof setTimeout> | null = null
let listenerBound = false

export interface SyncCycleResult {
  status: 'synced' | 'skipped' | 'conflict' | 'error'
  appliedKeys: ExtensionSyncKey[]
  pushedKeys: ExtensionSyncKey[]
  conflicts: ExtensionSyncConflict[]
  error?: string
}

export interface WorkspaceMetaResult {
  ok: boolean
  workspaceType?: WorkspaceType
  bootstrapped?: boolean
  error?: string
}

/** Whether remote settings are currently being written to local storage (prevents echo loops). */
export function isApplyingRemoteSync(): boolean {
  return isApplyingRemote
}

/** Build an empty sync bookkeeping object. */
export function createEmptySyncMeta(serviceId: string | null = null): ExtensionSyncMeta {
  return {
    serviceId,
    revisions: {},
    dirtyKeys: [],
    lastSyncedAt: null,
    lastError: null,
  }
}

/** Load local sync bookkeeping metadata from `chrome.storage.local`. */
export async function loadExtensionSyncMeta(): Promise<ExtensionSyncMeta> {
  const result = await chrome.storage.local.get(EXTENSION_SYNC_META_STORAGE_KEY)
  const raw = result[EXTENSION_SYNC_META_STORAGE_KEY] as Partial<ExtensionSyncMeta> | undefined
  if (!raw || typeof raw !== 'object') {
    return createEmptySyncMeta()
  }
  const dirtyKeys = Array.isArray(raw.dirtyKeys) ? raw.dirtyKeys.filter((k): k is ExtensionSyncKey => typeof k === 'string' && isExtensionSyncKey(k)) : []
  return {
    serviceId: typeof raw.serviceId === 'string' ? raw.serviceId : null,
    revisions: raw.revisions && typeof raw.revisions === 'object' ? { ...raw.revisions } : {},
    dirtyKeys: [...new Set(dirtyKeys)],
    lastSyncedAt: typeof raw.lastSyncedAt === 'number' ? raw.lastSyncedAt : null,
    lastError: typeof raw.lastError === 'string' ? raw.lastError : null,
  }
}

/** Persist local sync bookkeeping metadata to `chrome.storage.local`. */
export async function saveExtensionSyncMeta(meta: ExtensionSyncMeta): Promise<void> {
  await chrome.storage.local.set({ [EXTENSION_SYNC_META_STORAGE_KEY]: meta })
}

/**
 * Probe `GET /api/workspace/meta` to discover whether a server is a `personal` or `team` instance.
 */
export async function probeWorkspaceMeta(baseUrl: string, fetchImpl: typeof fetch = fetch): Promise<WorkspaceMetaResult> {
  const origin = normalizeBaseUrl(baseUrl)
  if (!origin) return { ok: false, error: 'Missing server baseUrl.' }
  try {
    const res = await fetchImpl(`${origin}/api/workspace/meta`, { method: 'GET', cache: 'no-store' })
    const json = (await res.json().catch(() => null)) as {
      message?: string
      data?: { workspaceType?: unknown; bootstrapped?: unknown }
    } | null
    if (!res.ok) {
      return { ok: false, error: json?.message || `HTTP ${res.status}` }
    }
    const wsType = json?.data?.workspaceType
    if (!isWorkspaceType(wsType)) {
      return { ok: false, error: 'Invalid workspaceType in meta response.' }
    }
    return {
      ok: true,
      workspaceType: wsType,
      bootstrapped: Boolean(json?.data?.bootstrapped),
    }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Network error' }
  }
}

/**
 * Build auth headers when an optional scoped Bearer token is provided by the caller.
 */
function buildHeaders(bearerToken?: string): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  const token = bearerToken?.trim()
  if (token) {
    headers.Authorization = `Bearer ${token}`
  }
  return headers
}

/**
 * Read a single whitelisted sync value from local `chrome.storage.local` for the primary service.
 */
export async function readLocalSyncValue(key: ExtensionSyncKey, primaryScriptKey: string): Promise<unknown> {
  switch (key) {
    case 'url_rules': {
      const storageKey = scriptKeyRulesStorageKey(primaryScriptKey)
      const data = await chrome.storage.local.get(storageKey)
      return Array.isArray(data[storageKey]) ? data[storageKey] : []
    }
    case 'agent_prefs': {
      const data = await chrome.storage.local.get(AGENT_PREFS_KEY)
      return data[AGENT_PREFS_KEY] ?? { global: {}, byHost: {} }
    }
    case 'agent_pill': {
      const data = await chrome.storage.local.get(Object.values(PILL_KEYS))
      return {
        enabled: data[PILL_KEYS.enabled] !== false,
        position: typeof data[PILL_KEYS.position] === 'string' ? data[PILL_KEYS.position] : 'bottom-right',
        theme: typeof data[PILL_KEYS.theme] === 'string' ? data[PILL_KEYS.theme] : 'auto',
        whitelist: typeof data[PILL_KEYS.whitelist] === 'string' ? data[PILL_KEYS.whitelist] : '',
        blacklist: typeof data[PILL_KEYS.blacklist] === 'string' ? data[PILL_KEYS.blacklist] : '',
      }
    }
    case 'ui_prefs': {
      const data = await chrome.storage.local.get([UI_LOCALE_KEY, UI_THEME_KEY])
      return {
        locale: typeof data[UI_LOCALE_KEY] === 'string' ? data[UI_LOCALE_KEY] : 'auto',
        themePref: typeof data[UI_THEME_KEY] === 'string' ? data[UI_THEME_KEY] : 'auto',
      }
    }
    case 'artifact_states': {
      const all = await chrome.storage.local.get(null)
      const enabledPrefix = `vws_script_enabled:${primaryScriptKey}:`
      const alphaPrefix = `vws_accept_alpha:${primaryScriptKey}:`
      const scripts: Record<string, { enabled?: boolean; acceptAlpha?: boolean }> = {}
      for (const [k, v] of Object.entries(all)) {
        if (k.startsWith(enabledPrefix) && typeof v === 'boolean') {
          const file = k.slice(enabledPrefix.length)
          scripts[file] = { ...scripts[file], enabled: v }
        } else if (k.startsWith(alphaPrefix) && typeof v === 'boolean') {
          const file = k.slice(alphaPrefix.length)
          scripts[file] = { ...scripts[file], acceptAlpha: v }
        }
      }
      return { scripts }
    }
  }
}

/**
 * Apply a remote sync entry into local `chrome.storage.local` while holding `isApplyingRemote`.
 */
export async function applyRemoteSyncValue(key: ExtensionSyncKey, value: unknown, primaryScriptKey: string): Promise<void> {
  isApplyingRemote = true
  try {
    switch (key) {
      case 'url_rules': {
        if (Array.isArray(value)) {
          await chrome.storage.local.set({ [scriptKeyRulesStorageKey(primaryScriptKey)]: value })
        }
        break
      }
      case 'agent_prefs': {
        if (value && typeof value === 'object') {
          await chrome.storage.local.set({ [AGENT_PREFS_KEY]: value })
        }
        break
      }
      case 'agent_pill': {
        if (value && typeof value === 'object') {
          const pill = value as Record<string, unknown>
          const writes: Record<string, unknown> = {}
          if (typeof pill.enabled === 'boolean') writes[PILL_KEYS.enabled] = pill.enabled
          if (typeof pill.position === 'string') writes[PILL_KEYS.position] = pill.position
          if (typeof pill.theme === 'string') writes[PILL_KEYS.theme] = pill.theme
          if (typeof pill.whitelist === 'string') writes[PILL_KEYS.whitelist] = pill.whitelist
          if (typeof pill.blacklist === 'string') writes[PILL_KEYS.blacklist] = pill.blacklist
          if (Object.keys(writes).length > 0) {
            await chrome.storage.local.set(writes)
          }
        }
        break
      }
      case 'ui_prefs': {
        if (value && typeof value === 'object') {
          const prefs = value as Record<string, unknown>
          const writes: Record<string, unknown> = {}
          if (typeof prefs.locale === 'string') writes[UI_LOCALE_KEY] = prefs.locale
          if (typeof prefs.themePref === 'string') writes[UI_THEME_KEY] = prefs.themePref
          if (Object.keys(writes).length > 0) {
            await chrome.storage.local.set(writes)
          }
        }
        break
      }
      case 'artifact_states': {
        if (value && typeof value === 'object') {
          const scripts = (value as { scripts?: Record<string, { enabled?: boolean; acceptAlpha?: boolean }> }).scripts
          if (scripts && typeof scripts === 'object') {
            const writes: Record<string, boolean> = {}
            for (const [file, state] of Object.entries(scripts)) {
              if (typeof state?.enabled === 'boolean') {
                writes[`vws_script_enabled:${primaryScriptKey}:${file}`] = state.enabled
              }
              if (typeof state?.acceptAlpha === 'boolean') {
                writes[`vws_accept_alpha:${primaryScriptKey}:${file}`] = state.acceptAlpha
              }
            }
            if (Object.keys(writes).length > 0) {
              await chrome.storage.local.set(writes)
            }
          }
        }
        break
      }
    }
  } finally {
    isApplyingRemote = false
  }
}

/**
 * Pull remote settings snapshot from the primary personal service, apply newer entries,
 * detect conflicts against dirty local keys, and push any remaining clean dirty keys.
 */
export async function pullAndMergeExtensionSettings(
  options: {
    service?: ServiceProfile | null
    bearerToken?: string
    fetchImpl?: typeof fetch
  } = {}
): Promise<SyncCycleResult> {
  const fetchImpl = options.fetchImpl ?? fetch
  const service = options.service ?? resolvePrimarySyncService((await loadExtensionServicesState()).services)
  if (!service || service.workspaceType === 'team' || !service.enabled) {
    return { status: 'skipped', appliedKeys: [], pushedKeys: [], conflicts: [] }
  }

  let meta = await loadExtensionSyncMeta()
  if (meta.serviceId !== service.id) {
    meta = createEmptySyncMeta(service.id)
  }

  try {
    let bearerToken = options.bearerToken?.trim() || (await getValidExtensionAccessToken(service.id, service.baseUrl, { fetchImpl })) || undefined
    let res = await fetchImpl(`${normalizeBaseUrl(service.baseUrl)}/api/settings/extension`, {
      method: 'GET',
      headers: buildHeaders(bearerToken),
      credentials: 'include',
      cache: 'no-store',
    })
    if (res.status === 401 && !options.bearerToken && bearerToken) {
      const refreshed = await getValidExtensionAccessToken(service.id, service.baseUrl, { forceRefresh: true, fetchImpl })
      if (refreshed) {
        bearerToken = refreshed
        res = await fetchImpl(`${normalizeBaseUrl(service.baseUrl)}/api/settings/extension`, {
          method: 'GET',
          headers: buildHeaders(bearerToken),
          credentials: 'include',
          cache: 'no-store',
        })
      }
    }
    const json = (await res.json().catch(() => null)) as {
      message?: string
      data?: { workspaceType?: WorkspaceType; settings?: ExtensionSyncSnapshot }
    } | null
    if (!res.ok) {
      const error = json?.message || `HTTP ${res.status}`
      meta.lastError = error
      await saveExtensionSyncMeta(meta)
      return { status: 'error', appliedKeys: [], pushedKeys: [], conflicts: [], error }
    }

    if (json?.data?.workspaceType === 'team') {
      // Defensive guard: downgrade syncRole locally if server switched to team.
      const state = await loadExtensionServicesState()
      const nextServices = state.services.map((s) => (s.id === service.id ? { ...s, workspaceType: 'team' as const, readOnly: true, syncRole: null } : s))
      await saveExtensionServicesState({ ...state, services: nextServices })
      return { status: 'skipped', appliedKeys: [], pushedKeys: [], conflicts: [] }
    }

    const remoteSettings = json?.data?.settings ?? {}
    const appliedKeys: ExtensionSyncKey[] = []
    const conflicts: ExtensionSyncConflict[] = []

    for (const key of EXTENSION_SYNC_KEYS) {
      const remoteEntry = remoteSettings[key]
      if (!remoteEntry) continue
      const localRev = meta.revisions[key] ?? 0
      const isDirty = meta.dirtyKeys.includes(key)

      if (isDirty && remoteEntry.updatedAt > localRev) {
        conflicts.push({ key, current: remoteEntry })
        continue
      }
      if (!isDirty && remoteEntry.updatedAt > localRev) {
        await applyRemoteSyncValue(key, remoteEntry.value, service.scriptKey)
        meta.revisions[key] = remoteEntry.updatedAt
        appliedKeys.push(key)
      }
    }

    meta.lastError = null
    meta.lastSyncedAt = Date.now()
    await saveExtensionSyncMeta(meta)

    const conflictKeySet = new Set(conflicts.map((c) => c.key))
    const pushable = meta.dirtyKeys.filter((k) => !conflictKeySet.has(k))
    let pushedKeys: ExtensionSyncKey[] = []
    if (pushable.length > 0) {
      const pushRes = await pushDirtyExtensionSettings({
        service,
        keys: pushable,
        bearerToken,
        fetchImpl,
      })
      pushedKeys = pushRes.pushedKeys
      conflicts.push(...pushRes.conflicts)
      if (pushRes.status === 'error') {
        return { status: 'error', appliedKeys, pushedKeys, conflicts, error: pushRes.error }
      }
    }

    return {
      status: conflicts.length > 0 ? 'conflict' : 'synced',
      appliedKeys,
      pushedKeys,
      conflicts,
    }
  } catch (err) {
    const error = err instanceof Error ? err.message : 'Network error'
    meta.lastError = error
    await saveExtensionSyncMeta(meta)
    return { status: 'error', appliedKeys: [], pushedKeys: [], conflicts: [], error }
  }
}

/**
 * Push dirty local keys to `PUT /api/settings/extension` with optimistic `expectedUpdatedAt` checks.
 */
export async function pushDirtyExtensionSettings(
  options: {
    service?: ServiceProfile | null
    keys?: ExtensionSyncKey[]
    force?: boolean
    bearerToken?: string
    fetchImpl?: typeof fetch
  } = {}
): Promise<SyncCycleResult> {
  const fetchImpl = options.fetchImpl ?? fetch
  const service = options.service ?? resolvePrimarySyncService((await loadExtensionServicesState()).services)
  if (!service || service.workspaceType === 'team' || !service.enabled) {
    return { status: 'skipped', appliedKeys: [], pushedKeys: [], conflicts: [] }
  }

  const meta = await loadExtensionSyncMeta()
  const targetKeys = options.keys ?? meta.dirtyKeys
  if (targetKeys.length === 0) {
    return { status: 'synced', appliedKeys: [], pushedKeys: [], conflicts: [] }
  }

  const items = await Promise.all(
    targetKeys.map(async (key) => ({
      key,
      value: await readLocalSyncValue(key, service.scriptKey),
      expectedUpdatedAt: options.force ? undefined : (meta.revisions[key] ?? null),
    }))
  )

  try {
    let bearerToken = options.bearerToken?.trim() || (await getValidExtensionAccessToken(service.id, service.baseUrl, { fetchImpl })) || undefined
    let res = await fetchImpl(`${normalizeBaseUrl(service.baseUrl)}/api/settings/extension`, {
      method: 'PUT',
      headers: buildHeaders(bearerToken),
      credentials: 'include',
      body: JSON.stringify({ items }),
    })
    if (res.status === 401 && !options.bearerToken && bearerToken) {
      const refreshed = await getValidExtensionAccessToken(service.id, service.baseUrl, { forceRefresh: true, fetchImpl })
      if (refreshed) {
        bearerToken = refreshed
        res = await fetchImpl(`${normalizeBaseUrl(service.baseUrl)}/api/settings/extension`, {
          method: 'PUT',
          headers: buildHeaders(bearerToken),
          credentials: 'include',
          body: JSON.stringify({ items }),
        })
      }
    }
    const json = (await res.json().catch(() => null)) as {
      message?: string
      data?: {
        updated?: Partial<Record<ExtensionSyncKey, ExtensionSyncEntry>>
        conflicts?: ExtensionSyncConflict[]
      }
    } | null

    const updated = json?.data?.updated ?? {}
    const conflicts = json?.data?.conflicts ?? []
    const pushedKeys: ExtensionSyncKey[] = []

    for (const [k, entry] of Object.entries(updated)) {
      if (isExtensionSyncKey(k) && entry) {
        meta.revisions[k] = entry.updatedAt
        pushedKeys.push(k)
      }
    }
    const pushedSet = new Set(pushedKeys)
    meta.dirtyKeys = meta.dirtyKeys.filter((k) => !pushedSet.has(k))

    if (res.status === 409 || conflicts.length > 0) {
      meta.lastError = json?.message || 'Setting conflict detected.'
      await saveExtensionSyncMeta(meta)
      return { status: 'conflict', appliedKeys: [], pushedKeys, conflicts }
    }

    if (!res.ok) {
      const error = json?.message || `HTTP ${res.status}`
      meta.lastError = error
      await saveExtensionSyncMeta(meta)
      return { status: 'error', appliedKeys: [], pushedKeys, conflicts: [], error }
    }

    meta.lastError = null
    meta.lastSyncedAt = Date.now()
    await saveExtensionSyncMeta(meta)
    return { status: 'synced', appliedKeys: [], pushedKeys, conflicts: [] }
  } catch (err) {
    const error = err instanceof Error ? err.message : 'Network error'
    meta.lastError = error
    await saveExtensionSyncMeta(meta)
    return { status: 'error', appliedKeys: [], pushedKeys: [], conflicts: [], error }
  }
}

/**
 * Mark a sync key dirty and debounce a push to the primary personal service.
 * Ignored while remote updates are being applied (`isApplyingRemote === true`).
 */
export async function schedulePushKey(key: ExtensionSyncKey, debounceMs: number = SYNC_PUSH_DEBOUNCE_MS): Promise<void> {
  if (isApplyingRemote) return
  const meta = await loadExtensionSyncMeta()
  if (!meta.dirtyKeys.includes(key)) {
    meta.dirtyKeys.push(key)
    await saveExtensionSyncMeta(meta)
  }
  if (pushTimer) {
    clearTimeout(pushTimer)
  }
  pushTimer = setTimeout(() => {
    pushTimer = null
    void pushDirtyExtensionSettings()
  }, debounceMs)
}

/**
 * Map a changed `chrome.storage.local` key back to its sync bucket (or `null` for local-only/blacklisted keys).
 */
export function mapLocalStorageKeyToSyncKey(storageKey: string, primaryScriptKey: string): ExtensionSyncKey | null {
  if (storageKey.startsWith('vws_gm_')) return null
  if (storageKey === scriptKeyRulesStorageKey(primaryScriptKey)) return 'url_rules'
  if (storageKey === AGENT_PREFS_KEY) return 'agent_prefs'
  if ((Object.values(PILL_KEYS) as string[]).includes(storageKey)) return 'agent_pill'
  if (storageKey === UI_LOCALE_KEY || storageKey === UI_THEME_KEY) return 'ui_prefs'
  if (storageKey.startsWith(`vws_script_enabled:${primaryScriptKey}:`) || storageKey.startsWith(`vws_accept_alpha:${primaryScriptKey}:`)) {
    return 'artifact_states'
  }
  return null
}

/**
 * Bind a `chrome.storage.onChanged` listener once to auto-schedule pushes for whitelisted local changes.
 */
export function bindExtensionSyncStorageListener(): void {
  if (listenerBound || typeof chrome === 'undefined' || !chrome.storage?.onChanged) return
  listenerBound = true
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || isApplyingRemote) return
    void (async () => {
      const state = await loadExtensionServicesState()
      const primary = resolvePrimarySyncService(state.services)
      if (!primary) return
      const seen = new Set<ExtensionSyncKey>()
      for (const changedKey of Object.keys(changes)) {
        const mapped = mapLocalStorageKeyToSyncKey(changedKey, primary.scriptKey)
        if (mapped && !seen.has(mapped)) {
          seen.add(mapped)
          await schedulePushKey(mapped)
        }
      }
    })()
  })
}
