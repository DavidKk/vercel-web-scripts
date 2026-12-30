import type { WorkspaceType } from '@shared/sync/extension-settings'

import type { ServiceProfile } from '../types'
import { setServiceWorkspaceMeta } from './extension-storage/services-crud'
import { ensureExtensionServicesState } from './extension-storage/services-state'
import { probeWorkspaceMeta } from './sync/extension-sync-client'

/**
 * Normalized Magky service endpoint descriptor for extension Agent REST calls.
 */
export interface ResolvedServiceEndpoint {
  /** Extension service profile identifier */
  id: string
  /** Normalized origin URL without trailing slash */
  baseUrl: string
  /** Trimmed workspace script key */
  scriptKey: string
  /** Workspace type (`personal` or `team`) when known */
  workspaceType?: WorkspaceType
  /** True when the service is read-only (e.g. a shared `team` workspace) */
  readOnly?: boolean
}

/**
 * Outcome of resolving a writable target service for Agent mutations (`ext_scripts_upsert`, `ext_rules_upsert`, `ext_skills_upsert`).
 */
export type WritableTargetServiceResult =
  | {
      /** Resolution succeeded against a writable Personal service */
      ok: true
      /** Selected writable target service */
      service: ResolvedServiceEndpoint
      /** True when the request originally targeted a read-only Team service and was rerouted to Personal */
      reroutedFromTeam: boolean
      /** Original read-only Team scriptKey when `reroutedFromTeam` is true */
      originalScriptKey?: string
    }
  | {
      /** Resolution failed because no writable service is available */
      ok: false
      /** Structured failure reason */
      reason: 'no_service' | 'readonly_only' | 'not_found'
      /** User-facing actionable error message */
      error: string
    }

function isServiceReadOnly(service: Pick<ServiceProfile, 'workspaceType' | 'readOnly'>): boolean {
  return service.workspaceType === 'team' || service.readOnly === true
}

function toResolvedEndpoint(service: ServiceProfile): ResolvedServiceEndpoint {
  return {
    id: service.id,
    baseUrl: service.baseUrl.trim().replace(/\/+$/, ''),
    scriptKey: service.scriptKey.trim(),
    ...(service.workspaceType ? { workspaceType: service.workspaceType } : {}),
    readOnly: isServiceReadOnly(service),
  }
}

async function loadEnabledServicesWithWorkspaceMeta(probeMissing: boolean): Promise<ServiceProfile[]> {
  let state = await ensureExtensionServicesState()
  let enabled = state.services.filter((s) => s.enabled !== false && s.baseUrl.trim() && s.scriptKey.trim())
  if (!probeMissing || enabled.length === 0) {
    return enabled
  }

  const unprobed = enabled.filter((s) => !s.workspaceType)
  if (unprobed.length === 0) {
    return enabled
  }

  let updated = false
  for (const candidate of unprobed) {
    const probed = await probeWorkspaceMeta(candidate.baseUrl).catch(() => null)
    if (probed?.ok && probed.workspaceType) {
      await setServiceWorkspaceMeta(candidate.id, probed.workspaceType).catch(() => undefined)
      updated = true
    }
  }

  if (updated) {
    state = await ensureExtensionServicesState()
    enabled = state.services.filter((s) => s.enabled !== false && s.baseUrl.trim() && s.scriptKey.trim())
  }
  return enabled
}

/**
 * Resolve an enabled Magky service for read operations (`ext_scripts_get`, `ext_rules_list`).
 * Permits both `personal` and read-only `team` workspaces.
 * @param scriptKey Optional scriptKey filter
 * @returns Matching service endpoint or null when none is enabled
 */
export async function resolveReadableTargetService(scriptKey?: string): Promise<ResolvedServiceEndpoint | null> {
  const enabled = await loadEnabledServicesWithWorkspaceMeta(false)
  if (enabled.length === 0) {
    return null
  }
  const normalizedKey = scriptKey?.trim() ?? ''
  const found = normalizedKey ? enabled.find((s) => s.scriptKey.trim() === normalizedKey) : enabled[0]
  return found ? toResolvedEndpoint(found) : null
}

/**
 * Resolve an enabled writable (`personal`) Magky service for Agent write mutations.
 * When a user connects both a read-only `team` server and their own `personal` server,
 * writes triggered while executing a Team Skill (even when `scriptKey` points at the Team server
 * or the Team server is listed first) automatically reroute to the user's writable `personal` server.
 * @param scriptKey Optional requested scriptKey from the tool call
 * @returns Structured writable service resolution result
 */
export async function resolveWritableTargetService(scriptKey?: string): Promise<WritableTargetServiceResult> {
  const enabled = await loadEnabledServicesWithWorkspaceMeta(true)
  if (enabled.length === 0) {
    return {
      ok: false,
      reason: 'no_service',
      error: 'No enabled Magky service configured. Add one in Admin → Servers.',
    }
  }

  const writable = enabled.filter((s) => !isServiceReadOnly(s))
  const preferredPersonal = writable.find((s) => s.syncRole === 'primary') ?? writable[0] ?? null
  const requestedKey = scriptKey?.trim() ?? ''

  if (requestedKey) {
    const exactWritable = writable.find((s) => s.scriptKey.trim() === requestedKey)
    if (exactWritable) {
      return {
        ok: true,
        service: toResolvedEndpoint(exactWritable),
        reroutedFromTeam: false,
      }
    }

    const matchedReadOnly = enabled.find((s) => s.scriptKey.trim() === requestedKey && isServiceReadOnly(s))
    if (matchedReadOnly) {
      if (preferredPersonal) {
        return {
          ok: true,
          service: toResolvedEndpoint(preferredPersonal),
          reroutedFromTeam: true,
          originalScriptKey: requestedKey,
        }
      }
      return {
        ok: false,
        reason: 'readonly_only',
        error: 'Connected Team server is read-only. Connect your own Personal Magky server in Admin → Servers to create or save custom scripts, skills, and URL rules.',
      }
    }

    return {
      ok: false,
      reason: 'not_found',
      error: `No enabled Magky service found for scriptKey "${requestedKey}".`,
    }
  }

  if (preferredPersonal) {
    const firstIsReadOnly = isServiceReadOnly(enabled[0])
    return {
      ok: true,
      service: toResolvedEndpoint(preferredPersonal),
      reroutedFromTeam: firstIsReadOnly,
      ...(firstIsReadOnly ? { originalScriptKey: enabled[0].scriptKey.trim() } : {}),
    }
  }

  return {
    ok: false,
    reason: 'readonly_only',
    error: 'Connected Team server is read-only. Connect your own Personal Magky server in Admin → Servers to create or save custom scripts, skills, and URL rules.',
  }
}
