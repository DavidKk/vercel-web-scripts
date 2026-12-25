/**
 * Model channel profiles serialization, validation, and storage helpers.
 * Manages user-configured model channels across Web and Extension environments.
 */

import { AGENT_PRESETS } from './presets'
import type { AgentModelProfile, ModelChannelStore } from './types'

export const MODEL_PROFILES_STORAGE_KEY = 'vws.agent.model-profiles.v1'

export const DEFAULT_MODEL_PROFILE: AgentModelProfile = {
  id: 'default',
  name: 'Browser AI',
  config: {
    provider: 'browser-ai',
    model: AGENT_PRESETS['browser-ai'].defaultModel,
    baseUrl: AGENT_PRESETS['browser-ai'].baseUrl,
    stream: true,
  },
  isDefault: true,
}

/**
 * Serialize model profiles for storage persistence.
 * @param store Model channel store containing profiles and active ID
 * @returns JSON string representation
 */
export function serializeModelProfiles(store: ModelChannelStore): string {
  return JSON.stringify({
    activeProfileId: store.activeProfileId,
    profiles: store.profiles.map((p) => ({
      id: p.id,
      name: p.name,
      config: {
        provider: p.config.provider,
        model: p.config.model,
        baseUrl: p.config.baseUrl,
        modelsEndpoint: p.config.modelsEndpoint,
        apiKey: p.config.apiKey,
        ...(p.config.hasApiKey === true ? { hasApiKey: true } : {}),
        stream: p.config.stream,
        temperature: p.config.temperature,
        maxTokens: p.config.maxTokens,
        ...(typeof p.config.isSmallModel === 'boolean' ? { isSmallModel: p.config.isSmallModel } : {}),
        ...(p.config.systemPromptId ? { systemPromptId: p.config.systemPromptId } : {}),
      },
      filter: p.filter
        ? {
            whitelist: p.filter.whitelist?.slice(),
            blacklist: p.filter.blacklist?.slice(),
          }
        : undefined,
      isDefault: p.isDefault,
    })),
  })
}

/**
 * Parse and validate stored model channel profiles.
 * @param raw Serialized JSON string or null
 * @returns Parsed store or fallback default store
 */
export function parseModelProfiles(raw: string | null): ModelChannelStore {
  if (!raw || typeof raw !== 'string') {
    return {
      activeProfileId: DEFAULT_MODEL_PROFILE.id,
      profiles: [{ ...DEFAULT_MODEL_PROFILE }],
    }
  }

  try {
    const data = JSON.parse(raw) as Partial<ModelChannelStore> | null
    if (!data || !Array.isArray(data.profiles) || data.profiles.length === 0) {
      return {
        activeProfileId: DEFAULT_MODEL_PROFILE.id,
        profiles: [{ ...DEFAULT_MODEL_PROFILE }],
      }
    }

    const validProfiles: AgentModelProfile[] = []
    const seenIds = new Set<string>()

    for (const item of data.profiles) {
      if (!item || typeof item.id !== 'string' || !item.id.trim()) continue
      if (seenIds.has(item.id)) continue
      seenIds.add(item.id)

      const provider = item.config?.provider in AGENT_PRESETS ? item.config.provider : 'custom'
      const model = typeof item.config?.model === 'string' && item.config.model.trim() ? item.config.model.trim() : 'default'

      validProfiles.push({
        id: item.id.trim(),
        name: typeof item.name === 'string' && item.name.trim() ? item.name.trim() : model,
        config: {
          provider,
          model,
          baseUrl: typeof item.config?.baseUrl === 'string' ? item.config.baseUrl.trim() : undefined,
          modelsEndpoint: typeof item.config?.modelsEndpoint === 'string' && item.config.modelsEndpoint.trim() ? item.config.modelsEndpoint.trim() : undefined,
          apiKey: typeof item.config?.apiKey === 'string' ? item.config.apiKey.trim() : undefined,
          ...(item.config?.hasApiKey === true ? { hasApiKey: true } : {}),
          stream: item.config?.stream !== false,
          temperature: typeof item.config?.temperature === 'number' ? item.config.temperature : undefined,
          maxTokens: typeof item.config?.maxTokens === 'number' ? item.config.maxTokens : undefined,
          ...(typeof item.config?.isSmallModel === 'boolean' ? { isSmallModel: item.config.isSmallModel } : {}),
          ...(item.config?.systemPromptId === 'auto' || item.config?.systemPromptId === 'preset:standard' || item.config?.systemPromptId === 'preset:compact'
            ? { systemPromptId: item.config.systemPromptId }
            : {}),
        },
        filter:
          item.filter && (Array.isArray(item.filter.whitelist) || Array.isArray(item.filter.blacklist))
            ? {
                whitelist: Array.isArray(item.filter.whitelist) ? item.filter.whitelist.filter((s) => typeof s === 'string' && s.trim()) : undefined,
                blacklist: Array.isArray(item.filter.blacklist) ? item.filter.blacklist.filter((s) => typeof s === 'string' && s.trim()) : undefined,
              }
            : undefined,
        isDefault: item.isDefault === true,
      })
    }

    if (validProfiles.length === 0) {
      return {
        activeProfileId: DEFAULT_MODEL_PROFILE.id,
        profiles: [{ ...DEFAULT_MODEL_PROFILE }],
      }
    }

    // Purge legacy unconfigured mock "DeepSeek Official" fallback cached in stale localStorage
    if (
      validProfiles.length === 1 &&
      validProfiles[0].id === 'default' &&
      validProfiles[0].name === 'DeepSeek Official' &&
      validProfiles[0].config.provider === 'deepseek' &&
      !validProfiles[0].config.apiKey &&
      !(data.profiles[0] as { config?: { hasApiKey?: boolean } } | undefined)?.config?.hasApiKey
    ) {
      return {
        activeProfileId: DEFAULT_MODEL_PROFILE.id,
        profiles: [{ ...DEFAULT_MODEL_PROFILE }],
      }
    }

    const activeProfileId = typeof data.activeProfileId === 'string' && validProfiles.some((p) => p.id === data.activeProfileId) ? data.activeProfileId : validProfiles[0].id

    return { activeProfileId, profiles: validProfiles }
  } catch {
    return {
      activeProfileId: DEFAULT_MODEL_PROFILE.id,
      profiles: [{ ...DEFAULT_MODEL_PROFILE }],
    }
  }
}

/**
 * Set active profile ID in a store.
 * @param store Current store
 * @param profileId Profile ID to activate
 * @returns New store with active profile updated
 */
export function setActiveModelProfile(store: ModelChannelStore, profileId: string): ModelChannelStore {
  if (!store.profiles.some((p) => p.id === profileId)) {
    return store
  }
  return {
    ...store,
    activeProfileId: profileId,
  }
}

/**
 * Retrieve the currently active model profile from a store, falling back to the first profile.
 * @param store Model channel store
 * @returns Active agent model profile
 */
export function getActiveModelProfile(store: ModelChannelStore): AgentModelProfile {
  const found = store.profiles.find((p) => p.id === store.activeProfileId)
  return found || store.profiles[0] || { ...DEFAULT_MODEL_PROFILE }
}

/**
 * Upsert a profile into a store.
 * @param store Current store
 * @param profile Profile to add or update
 * @returns New store with profile upserted
 */
export function upsertModelProfile(store: ModelChannelStore, profile: AgentModelProfile): ModelChannelStore {
  const index = store.profiles.findIndex((p) => p.id === profile.id)
  let nextProfiles: AgentModelProfile[]

  if (index >= 0) {
    nextProfiles = [...store.profiles]
    nextProfiles[index] = profile
  } else {
    nextProfiles = [...store.profiles, profile]
  }

  return {
    ...store,
    profiles: nextProfiles,
  }
}

/**
 * Remove a profile from a store by ID.
 * @param store Current store
 * @param profileId Profile ID to delete
 * @returns New store with profile removed
 */
export function deleteModelProfile(store: ModelChannelStore, profileId: string): ModelChannelStore {
  const nextProfiles = store.profiles.filter((p) => p.id !== profileId)
  if (nextProfiles.length === 0) {
    nextProfiles.push({ ...DEFAULT_MODEL_PROFILE })
  }

  let nextActiveId = store.activeProfileId
  if (nextActiveId === profileId) {
    nextActiveId = nextProfiles[0].id
  }

  return {
    activeProfileId: nextActiveId,
    profiles: nextProfiles,
  }
}
