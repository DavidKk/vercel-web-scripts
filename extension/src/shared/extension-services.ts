import { DEFAULT_SCRIPT_PERMISSION_MODE, type ScriptPermissionMode } from '@shared/script-permission'
import type { WorkspaceType } from '@shared/sync/extension-settings'

import type { ExtensionServicesState, ScriptKeyMeta, ServiceProfile } from '../types'

/**
 * Normalize MagickMonkey server origin (trim, strip trailing slashes).
 * @param baseUrl Raw server URL from UI or Connect
 * @returns Normalized origin string
 */
export function normalizeBaseUrl(baseUrl: string): string {
  return baseUrl.trim().replace(/\/+$/, '')
}

/**
 * Whether the MagickMonkey server URL is a local dev host (localhost / 127.0.0.1).
 * Used for default per-service developMode on Connect and preset path selection.
 */
export function isLocalMagickMonkeyBase(baseUrl: string): boolean {
  try {
    const host = new URL(normalizeBaseUrl(baseUrl)).hostname
    return host === 'localhost' || host === '127.0.0.1' || host === '[::1]'
  } catch {
    return false
  }
}

/**
 * Default per-service Extension auto-reload: on for local dev hosts only.
 * @param baseUrl MagickMonkey server URL
 */
export function defaultDevelopModeForBaseUrl(baseUrl: string): boolean {
  return isLocalMagickMonkeyBase(baseUrl)
}

/**
 * Normalize script key (trim whitespace).
 * @param scriptKey Raw script key
 * @returns Trimmed script key
 */
export function normalizeScriptKey(scriptKey: string): string {
  return scriptKey.trim()
}

/**
 * Stable endpoint identity for dedupe and OTA cache scope.
 * @param baseUrl Server URL
 * @param scriptKey Script key
 * @returns `${baseUrl}|${scriptKey}` with normalized parts
 */
export function serviceEndpointKey(baseUrl: string, scriptKey: string): string {
  return `${normalizeBaseUrl(baseUrl)}|${normalizeScriptKey(scriptKey)}`
}

/**
 * Whether two services point at the same endpoint.
 * @param a First service
 * @param b Second service
 * @returns True when baseUrl and scriptKey match after normalization
 */
export function isSameServiceEndpoint(a: ServiceProfile, b: ServiceProfile): boolean {
  return serviceEndpointKey(a.baseUrl, a.scriptKey) === serviceEndpointKey(b.baseUrl, b.scriptKey)
}

/**
 * Find a service by endpoint in a list.
 * @param services Service list
 * @param baseUrl Server URL
 * @param scriptKey Script key
 * @returns Matching service or undefined
 */
export function findServiceByEndpoint(services: ServiceProfile[], baseUrl: string, scriptKey: string): ServiceProfile | undefined {
  const key = serviceEndpointKey(baseUrl, scriptKey)
  return services.find((s) => serviceEndpointKey(s.baseUrl, s.scriptKey) === key)
}

/**
 * Count how many services reference a scriptKey.
 * @param scriptKey Script key to count
 * @param services Service list
 * @returns Number of services with that scriptKey
 */
export function countServiceRefs(scriptKey: string, services: ServiceProfile[]): number {
  const normalized = normalizeScriptKey(scriptKey)
  return services.filter((s) => normalizeScriptKey(s.scriptKey) === normalized).length
}

/**
 * Unique enabled scriptKeys in list order (first occurrence wins).
 * @param services Service list
 * @returns Ordered unique scriptKeys from enabled services
 */
export function getEnabledScriptKeys(services: ServiceProfile[]): string[] {
  const seen = new Set<string>()
  const keys: string[] = []
  for (const service of services) {
    if (!service.enabled) {
      continue
    }
    const key = normalizeScriptKey(service.scriptKey)
    if (!key || seen.has(key)) {
      continue
    }
    seen.add(key)
    keys.push(key)
  }
  return keys
}

/**
 * Resolve OTA endpoint for a scriptKey (first enabled service in list order).
 * @param scriptKey Target script key
 * @param services Service list
 * @returns First enabled matching service or null
 */
export function resolveOtaEndpoint(scriptKey: string, services: ServiceProfile[]): ServiceProfile | null {
  const normalized = normalizeScriptKey(scriptKey)
  for (const service of services) {
    if (service.enabled && normalizeScriptKey(service.scriptKey) === normalized) {
      return service
    }
  }
  return null
}

/**
 * UI selection: active row when enabled, otherwise first enabled service in list order.
 * @param state Persisted services state
 */
export function resolveActiveServiceForUi(state: ExtensionServicesState): ServiceProfile | null {
  if (state.activeServiceId) {
    const selected = state.services.find((s) => s.id === state.activeServiceId)
    if (selected?.enabled) {
      return selected
    }
  }
  for (const service of state.services) {
    if (service.enabled) {
      return service
    }
  }
  return null
}

/**
 * Resolve develop service (first enabled + developMode in list order).
 * @param services Service list
 * @returns First develop service or null when none qualify
 */
export function resolveDevelopService(services: ServiceProfile[]): ServiceProfile | null {
  for (const service of services) {
    if (service.enabled && service.developMode) {
      return service
    }
  }
  return null
}

/**
 * Derive a default service label from server URL host (and port for local dev).
 * @param baseUrl Server URL
 * @returns Hostname with port for localhost, otherwise hostname
 */
export function defaultLabelFromBaseUrl(baseUrl: string): string {
  try {
    const url = new URL(normalizeBaseUrl(baseUrl))
    const host = url.hostname
    if (!host) {
      return 'Service'
    }
    if (host === 'localhost' || host === '127.0.0.1' || host === '[::1]') {
      const port = url.port || (url.protocol === 'https:' ? '443' : '80')
      return `localhost:${port}`
    }
    return host
  } catch {
    return 'Service'
  }
}

/**
 * Resolve label used to seed gmScope from service label and/or server URL.
 * @param label Service label from form or profile
 * @param baseUrl Server URL fallback when label is empty
 * @returns Non-empty label candidate
 */
export function resolveGmScopeSeedLabel(label: string, baseUrl?: string): string {
  const trimmed = label.trim()
  if (trimmed) {
    return trimmed
  }
  if (baseUrl?.trim()) {
    return defaultLabelFromBaseUrl(baseUrl)
  }
  return ''
}

/**
 * Derive default gmScope from a label (alphanumeric + underscore).
 * @param label Service or group label
 * @returns Sanitized gmScope candidate
 */
export function defaultGmScopeFromLabel(label: string): string {
  const trimmed = label.trim()
  if (!trimmed) {
    return 'svc'
  }
  const sanitized = trimmed.replace(/[^\w-]+/g, '_').replace(/^_+|_+$/g, '')
  return sanitized || 'svc'
}

/**
 * Ensure gmScope is unique within existing meta entries.
 * @param gmScope Desired scope
 * @param scriptKey Script key owning this scope
 * @param meta Existing scriptKey meta list
 * @returns Unique gmScope string
 */
export function ensureUniqueGmScope(gmScope: string, scriptKey: string, meta: ScriptKeyMeta[]): string {
  const normalizedScriptKey = normalizeScriptKey(scriptKey)
  const base = defaultGmScopeFromLabel(gmScope)
  const taken = new Set(meta.filter((m) => normalizeScriptKey(m.scriptKey) !== normalizedScriptKey).map((m) => m.gmScope))
  if (!taken.has(base)) {
    return base
  }
  let index = 2
  while (taken.has(`${base}_${index}`)) {
    index += 1
  }
  return `${base}_${index}`
}

/**
 * Get gmScope for a scriptKey, falling back to label-derived default.
 * @param scriptKey Script key
 * @param meta Script key meta list
 * @param fallbackLabel Label used when meta is missing
 * @returns gmScope string
 */
export function getGmScopeForScriptKey(scriptKey: string, meta: ScriptKeyMeta[], fallbackLabel: string, baseUrl?: string): string {
  const normalized = normalizeScriptKey(scriptKey)
  const found = meta.find((m) => normalizeScriptKey(m.scriptKey) === normalized)
  if (found?.gmScope) {
    return found.gmScope
  }
  const seed = resolveGmScopeSeedLabel(fallbackLabel, baseUrl)
  return ensureUniqueGmScope(defaultGmScopeFromLabel(seed || 'svc'), scriptKey, meta)
}

/**
 * Resolve permission mode for a scriptKey (Servers → Script key scope).
 * @param scriptKey Script key
 * @param meta ScriptKey meta rows
 * @returns trust or ask (default)
 */
export function getPermissionModeForScriptKey(scriptKey: string, meta: ScriptKeyMeta[]): ScriptPermissionMode {
  const normalized = normalizeScriptKey(scriptKey)
  if (!normalized) {
    return DEFAULT_SCRIPT_PERMISSION_MODE
  }
  const found = meta.find((m) => normalizeScriptKey(m.scriptKey) === normalized)
  return found?.permissionMode === 'trust' ? 'trust' : DEFAULT_SCRIPT_PERMISSION_MODE
}

/**
 * Set permission mode on scriptKey meta (shared across services with the same key).
 * @param state Services state (mutated in place)
 * @param scriptKey Script key
 * @param permissionMode trust or ask
 */
export function setPermissionModeOnState(state: ExtensionServicesState, scriptKey: string, permissionMode: ScriptPermissionMode): void {
  const normalized = normalizeScriptKey(scriptKey)
  if (!normalized) {
    return
  }
  const existing = state.scriptKeyMeta.find((m) => normalizeScriptKey(m.scriptKey) === normalized)
  if (existing) {
    if (permissionMode === DEFAULT_SCRIPT_PERMISSION_MODE) {
      delete existing.permissionMode
    } else {
      existing.permissionMode = permissionMode
    }
    return
  }
  const seed = 'svc'
  state.scriptKeyMeta.push({
    scriptKey: normalized,
    gmScope: ensureUniqueGmScope(defaultGmScopeFromLabel(seed), normalized, state.scriptKeyMeta),
    ...(permissionMode !== DEFAULT_SCRIPT_PERMISSION_MODE ? { permissionMode } : {}),
  })
}

/**
 * Upsert scriptKey meta entry with a gmScope.
 * @param state Services state (mutated in place)
 * @param scriptKey Script key
 * @param label Label for default gmScope when missing
 * @param baseUrl Server URL fallback when label is empty
 */
export function ensureScriptKeyMetaEntry(state: ExtensionServicesState, scriptKey: string, label: string, baseUrl?: string): void {
  const normalized = normalizeScriptKey(scriptKey)
  if (!normalized) {
    return
  }
  const existing = state.scriptKeyMeta.find((m) => normalizeScriptKey(m.scriptKey) === normalized)
  if (existing) {
    return
  }
  const seed = resolveGmScopeSeedLabel(label, baseUrl)
  state.scriptKeyMeta.push({
    scriptKey: normalized,
    gmScope: ensureUniqueGmScope(defaultGmScopeFromLabel(seed || 'svc'), normalized, state.scriptKeyMeta),
  })
}

/**
 * Whether scriptKey looks like SHA-256 hex (64 chars).
 * @param scriptKey Script key to validate
 * @returns True when format matches Tampermonkey script key
 */
export function isValidScriptKeyFormat(scriptKey: string): boolean {
  return /^[a-f0-9]{64}$/i.test(normalizeScriptKey(scriptKey))
}

/**
 * Compact scriptKey for UI labels (Git-style short hash).
 * @param scriptKey Raw script key
 * @returns Short display form when key is long
 */
export function formatScriptKeyShort(scriptKey: string): string {
  const trimmed = normalizeScriptKey(scriptKey)
  if (!trimmed) {
    return '—'
  }
  if (trimmed.length <= 12) {
    return trimmed
  }
  return `${trimmed.slice(0, 8)}…`
}

/**
 * Mask a script key for sensitive display (head + asterisks + tail).
 * Asterisk count matches hidden character count so total length stays the same.
 * @param scriptKey Raw script key
 * @param head Visible prefix length
 * @param tail Visible suffix length
 * @returns Masked display form when key is long enough
 */
export function formatScriptKeyMasked(scriptKey: string, head = 8, tail = 8): string {
  const trimmed = normalizeScriptKey(scriptKey)
  if (!trimmed) {
    return ''
  }
  if (trimmed.length <= head + tail) {
    return trimmed
  }
  const hiddenLen = trimmed.length - head - tail
  return `${trimmed.slice(0, head)}${'*'.repeat(hiddenLen)}${trimmed.slice(-tail)}`
}

/**
 * Label for script picker entries (local rules / quick add).
 * @param scriptDisplayName Script name or file
 * @param scriptKey Script key scope
 * @param showScriptKeySuffix Whether multiple enabled script keys exist
 * @returns Display label without service origin
 */
export function formatScriptSelectLabel(scriptDisplayName: string, scriptKey: string, showScriptKeySuffix: boolean): string {
  const name = scriptDisplayName.trim() || scriptKey
  if (!showScriptKeySuffix) {
    return name
  }
  return `${name} (${formatScriptKeyShort(scriptKey)})`
}

/**
 * Create a new service id.
 * @returns Unique service id string
 */
export function createServiceId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `svc_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`
}

/**
 * Normalize persisted services state shape.
 * @param raw Raw storage value
 * @returns Normalized state
 */
export function normalizeExtensionServicesState(raw: unknown): ExtensionServicesState {
  if (!raw || typeof raw !== 'object') {
    return { services: [], scriptKeyMeta: [] }
  }
  const value = raw as ExtensionServicesState
  const rawServices = Array.isArray(value.services) ? value.services.filter(isValidServiceProfile) : []
  let primaryAssigned = false
  const services: ServiceProfile[] = rawServices.map((service) => {
    const workspaceType: WorkspaceType | undefined = service.workspaceType === 'team' ? 'team' : service.workspaceType === 'personal' ? 'personal' : undefined
    const readOnly = workspaceType === 'team' ? service.readOnly !== false : service.readOnly
    let syncRole: 'primary' | null | undefined = service.syncRole
    // Team instances can never serve as the personal settings sync target.
    if (workspaceType === 'team' && syncRole === 'primary') {
      syncRole = null
    }
    // Enforce at most one primary sync service across the entire extension.
    if (syncRole === 'primary') {
      if (primaryAssigned) {
        syncRole = null
      } else {
        primaryAssigned = true
      }
    }
    return {
      ...service,
      ...(workspaceType ? { workspaceType } : {}),
      ...(readOnly !== undefined ? { readOnly } : {}),
      ...(syncRole !== undefined ? { syncRole } : {}),
    }
  })
  const scriptKeyMeta = Array.isArray(value.scriptKeyMeta) ? value.scriptKeyMeta.filter(isValidScriptKeyMeta) : []
  const activeServiceId = typeof value.activeServiceId === 'string' && services.some((s) => s.id === value.activeServiceId) ? value.activeServiceId : undefined
  return { services, scriptKeyMeta, activeServiceId }
}

/**
 * Resolve the single enabled `personal` service designated as primary settings sync target.
 */
export function resolvePrimarySyncService(services: readonly ServiceProfile[]): ServiceProfile | null {
  return services.find((s) => s.enabled && s.syncRole === 'primary' && s.workspaceType !== 'team') ?? null
}

function isValidServiceProfile(value: unknown): value is ServiceProfile {
  if (!value || typeof value !== 'object') {
    return false
  }
  const s = value as ServiceProfile
  return (
    typeof s.id === 'string' &&
    typeof s.label === 'string' &&
    typeof s.baseUrl === 'string' &&
    typeof s.scriptKey === 'string' &&
    typeof s.enabled === 'boolean' &&
    typeof s.createdAt === 'number' &&
    typeof s.updatedAt === 'number'
  )
}

function isValidScriptKeyMeta(value: unknown): value is ScriptKeyMeta {
  if (!value || typeof value !== 'object') {
    return false
  }
  const m = value as ScriptKeyMeta
  const mode = m.permissionMode
  return typeof m.scriptKey === 'string' && typeof m.gmScope === 'string' && (mode === undefined || mode === 'ask' || mode === 'trust')
}
