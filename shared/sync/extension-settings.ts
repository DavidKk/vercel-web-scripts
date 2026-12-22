/**
 * Shared pure helpers and contracts for workspace isolation (`personal` / `team`)
 * and cross-device extension settings synchronization.
 */

import type { AgentModelProfile } from '../agent/types'

export type WorkspaceType = 'personal' | 'team'

export type GitOwnerType = 'User' | 'Organization'

export type ExtensionSyncKey = 'url_rules' | 'agent_prefs' | 'agent_pill' | 'ui_prefs' | 'artifact_states'

export const EXTENSION_SYNC_KEYS: readonly ExtensionSyncKey[] = ['url_rules', 'agent_prefs', 'agent_pill', 'ui_prefs', 'artifact_states'] as const

export const EXTENSION_SYNC_MAX_ITEMS = 20
export const EXTENSION_SYNC_MAX_VALUE_BYTES = 262_144

export interface ExtensionSyncEntry<T = unknown> {
  value: T
  updatedAt: number
}

export type ExtensionSyncSnapshot = Partial<Record<ExtensionSyncKey, ExtensionSyncEntry>>

export interface ExtensionSyncItemInput {
  key: ExtensionSyncKey
  value: unknown
  expectedUpdatedAt?: number | null
}

export interface ExtensionSyncConflict {
  key: ExtensionSyncKey
  current: ExtensionSyncEntry
}

export interface ModelChannelSyncItem {
  id: string
  name: string
  provider: string
  baseUrl: string
  modelsEndpoint?: string | null
  defaultModel: string
  enabled: boolean
  syncKey: boolean
  hasApiKey: boolean
  updatedAt: number
}

/**
 * Validate whether `value` is a recognized workspace type.
 */
export function isWorkspaceType(value: unknown): value is WorkspaceType {
  return value === 'personal' || value === 'team'
}

/**
 * Validate whether `key` is allowed in cross-device extension settings sync.
 * Explicitly rejects `vws_gm_*`, connection tokens, and prototype keys.
 */
export function isExtensionSyncKey(key: string): key is ExtensionSyncKey {
  return (EXTENSION_SYNC_KEYS as readonly string[]).includes(key)
}

/**
 * Detect whether a model channel URL targets the local machine
 * (`localhost`, `127.0.0.0/8`, or IPv6 loopback `::1`).
 * Local gateways stay on-device by default and are never overwritten by cloud sync.
 */
export function isLocalModelBaseUrl(baseUrl: string): boolean {
  const trimmed = baseUrl.trim()
  if (!trimmed) return false
  let parsed: URL
  try {
    parsed = new URL(trimmed.includes('://') ? trimmed : `http://${trimmed}`)
  } catch {
    return false
  }
  const host = parsed.hostname.toLowerCase()
  if (host === 'localhost' || host === '::1' || host === '[::1]') {
    return true
  }
  if (/^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host)) {
    return true
  }
  return false
}

/**
 * Sort Git owners or repositories so entries matching the active workspace type appear first.
 * Secondary order preserves preferred workspace repo names (if provided), then alphabetical order.
 */
export function sortByWorkspaceType<T extends { type?: GitOwnerType | 'user' | 'org'; ownerType?: GitOwnerType; name?: string; login?: string }>(
  items: readonly T[],
  workspaceType: WorkspaceType,
  preferredRepoName?: string
): T[] {
  const preferredOwnerType: GitOwnerType = workspaceType === 'team' ? 'Organization' : 'User'
  const normalizedPreferredName = preferredRepoName?.trim().toLowerCase()

  return [...items].sort((a, b) => {
    const aOwner: GitOwnerType | undefined = a.ownerType ?? (a.type === 'org' ? 'Organization' : a.type === 'user' ? 'User' : a.type)
    const bOwner: GitOwnerType | undefined = b.ownerType ?? (b.type === 'org' ? 'Organization' : b.type === 'user' ? 'User' : b.type)
    const aMatch = aOwner === preferredOwnerType ? 0 : 1
    const bMatch = bOwner === preferredOwnerType ? 0 : 1
    if (aMatch !== bMatch) return aMatch - bMatch

    const aLabel = (a.name ?? a.login ?? '').toLowerCase()
    const bLabel = (b.name ?? b.login ?? '').toLowerCase()

    if (normalizedPreferredName) {
      const aPreferred = aLabel === normalizedPreferredName ? 0 : 1
      const bPreferred = bLabel === normalizedPreferredName ? 0 : 1
      if (aPreferred !== bPreferred) return aPreferred - bPreferred
    }

    return aLabel.localeCompare(bLabel)
  })
}

/**
 * Merge local model channel profiles with remote non-local channels:
 * - Always preserves local loopback (`localhost` / `127.x` / `::1`) profiles untouched.
 * - Updates or adds remote non-local channels by `id`.
 * - Removes non-local profiles listed in `deletedIds`.
 */
export function mergeModelProfilesWithRemote(
  localProfiles: readonly AgentModelProfile[],
  remoteChannels: readonly ModelChannelSyncItem[],
  deletedIds: readonly string[] = []
): AgentModelProfile[] {
  const deletedSet = new Set(deletedIds)
  const localLoopback = localProfiles.filter((p) => isLocalModelBaseUrl(p.config.baseUrl ?? ''))
  const remoteById = new Map<string, AgentModelProfile>()

  for (const profile of localProfiles) {
    if (isLocalModelBaseUrl(profile.config.baseUrl ?? '')) continue
    if (deletedSet.has(profile.id)) continue
    remoteById.set(profile.id, profile)
  }

  for (const channel of remoteChannels) {
    if (isLocalModelBaseUrl(channel.baseUrl)) continue
    if (deletedSet.has(channel.id)) continue
    const existing = remoteById.get(channel.id)
    remoteById.set(channel.id, {
      id: channel.id,
      name: channel.name,
      config: {
        ...(existing?.config ?? { stream: true }),
        provider: channel.provider as AgentModelProfile['config']['provider'],
        baseUrl: channel.baseUrl,
        modelsEndpoint: channel.modelsEndpoint ?? undefined,
        model: channel.defaultModel,
        // Preserve locally entered API key when remote payload omits secrets.
        apiKey: existing?.config.apiKey,
      },
      filter: existing?.filter,
      isDefault: existing?.isDefault,
    })
  }

  return [...localLoopback, ...remoteById.values()]
}
