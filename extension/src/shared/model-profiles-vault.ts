/**
 * Sealed persistence helpers for `MODEL_PROFILES_STORAGE_KEY` inside extension-origin contexts.
 * Strips plaintext `apiKey` before writing to `chrome.storage.local`, storing `sealedApiKey` instead
 * (AES-256-GCM via `credential-vault.ts`), and transparently opens it on read for extension callers.
 */

import { MODEL_PROFILES_STORAGE_KEY, parseModelProfiles, serializeModelProfiles } from '@shared/agent/model-profiles'
import type { AgentModelProfile, ModelChannelStore } from '@shared/agent/types'

import { isSealedExtensionSecret, openExtensionSecret, type SealedExtensionSecret, sealExtensionSecret } from './credential-vault'

interface StoredSealedProfile {
  id: string
  name: string
  config: Omit<AgentModelProfile['config'], 'apiKey'> & { apiKey?: string }
  sealedApiKey?: SealedExtensionSecret | string
  filter?: AgentModelProfile['filter']
  isDefault?: boolean
}

interface StoredSealedModelStore {
  activeProfileId?: string
  profiles?: StoredSealedProfile[]
}

function profileAad(profileId: string): string {
  return `model-profile:${profileId}`
}

/**
 * Load and decrypt the extension's stored model profiles into an in-memory `ModelChannelStore`.
 * Transparently reads legacy plaintext `apiKey` entries.
 */
export async function loadExtensionModelProfilesStore(): Promise<ModelChannelStore> {
  if (typeof chrome === 'undefined' || !chrome?.storage?.local) {
    return parseModelProfiles(null)
  }
  const data = await chrome.storage.local.get(MODEL_PROFILES_STORAGE_KEY)
  const raw = data?.[MODEL_PROFILES_STORAGE_KEY]
  if (typeof raw !== 'string' || !raw.trim()) {
    return parseModelProfiles(null)
  }

  let parsed: StoredSealedModelStore | null = null
  try {
    parsed = JSON.parse(raw) as StoredSealedModelStore
  } catch {
    return parseModelProfiles(null)
  }
  if (!parsed || !Array.isArray(parsed.profiles) || parsed.profiles.length === 0) {
    return parseModelProfiles(null)
  }

  let hasLegacyPlaintextKey = false
  const hydratedProfiles = await Promise.all(
    parsed.profiles.map(async (item) => {
      if (!item || typeof item.id !== 'string') return item
      let apiKey = typeof item.config?.apiKey === 'string' && item.config.apiKey.trim() ? item.config.apiKey.trim() : undefined
      if (apiKey) {
        hasLegacyPlaintextKey = true
      } else if (item.sealedApiKey !== undefined) {
        if (!isSealedExtensionSecret(item.sealedApiKey)) {
          hasLegacyPlaintextKey = true
        }
        const opened = await openExtensionSecret(item.sealedApiKey, profileAad(item.id))
        if (opened && opened.trim()) {
          apiKey = opened.trim()
        }
      }
      return {
        ...item,
        config: {
          ...item.config,
          apiKey,
        },
      }
    })
  )

  const store = parseModelProfiles(
    JSON.stringify({
      activeProfileId: parsed.activeProfileId,
      profiles: hydratedProfiles,
    })
  )

  // Auto-migrate legacy plaintext apiKey records into sealed AES-256-GCM envelopes when Vault is available.
  if (hasLegacyPlaintextKey) {
    void saveExtensionModelProfilesStore(store).catch(() => undefined)
  }

  return store
}

/**
 * Check whether `MODEL_PROFILES_STORAGE_KEY` currently contains any saved profiles.
 */
export async function hasStoredExtensionModelProfiles(): Promise<boolean> {
  if (typeof chrome === 'undefined' || !chrome?.storage?.local) {
    return false
  }
  const data = await chrome.storage.local.get(MODEL_PROFILES_STORAGE_KEY)
  const raw = data?.[MODEL_PROFILES_STORAGE_KEY]
  return typeof raw === 'string' && raw.trim().length > 0
}

/**
 * Persist a `ModelChannelStore` to `chrome.storage.local` with every non-empty `apiKey`
 * encrypted under `sealedApiKey` (never stored in plaintext).
 */
export async function saveExtensionModelProfilesStore(store: ModelChannelStore): Promise<void> {
  if (typeof chrome === 'undefined' || !chrome?.storage?.local) {
    return
  }
  const normalized = parseModelProfiles(serializeModelProfiles(store))
  const sealedProfiles: StoredSealedProfile[] = await Promise.all(
    normalized.profiles.map(async (profile) => {
      const { apiKey, ...restConfig } = profile.config
      const trimmedKey = apiKey?.trim()
      const sealedApiKey = trimmedKey ? await sealExtensionSecret(trimmedKey, profileAad(profile.id)) : undefined
      return {
        id: profile.id,
        name: profile.name,
        config: restConfig,
        ...(sealedApiKey ? { sealedApiKey } : {}),
        ...(profile.filter ? { filter: profile.filter } : {}),
        ...(profile.isDefault ? { isDefault: true } : {}),
      }
    })
  )

  await chrome.storage.local.set({
    [MODEL_PROFILES_STORAGE_KEY]: JSON.stringify({
      activeProfileId: normalized.activeProfileId,
      profiles: sealedProfiles,
    }),
  })
}

/**
 * Strip both plaintext `apiKey` and encrypted `sealedApiKey` before sending profiles
 * to untrusted web origins over `window.postMessage` (content script safe — no IndexedDB needed).
 */
export function stripSecretsFromModelProfilesJson(raw: string | undefined): string | null {
  if (!raw || typeof raw !== 'string' || !raw.trim()) return null
  try {
    const parsed = JSON.parse(raw) as StoredSealedModelStore
    if (!parsed || !Array.isArray(parsed.profiles)) return null
    const sanitized = parsed.profiles.map((item) => {
      const { apiKey, ...restConfig } = item.config ?? ({} as StoredSealedProfile['config'])
      const hasKey = Boolean(
        (typeof apiKey === 'string' && apiKey.trim()) || isSealedExtensionSecret(item.sealedApiKey) || (typeof item.sealedApiKey === 'string' && item.sealedApiKey.trim())
      )
      return {
        id: item.id,
        name: item.name,
        config: {
          ...restConfig,
          hasApiKey: hasKey,
        },
        ...(item.filter ? { filter: item.filter } : {}),
        ...(item.isDefault ? { isDefault: true } : {}),
      }
    })
    return JSON.stringify({
      activeProfileId: parsed.activeProfileId,
      profiles: sanitized,
    })
  } catch {
    return null
  }
}

/**
 * Merge a web-page profile update into existing stored JSON without exposing or storing
 * plaintext `apiKey` values from untrusted web origins (preserves existing `sealedApiKey`).
 */
export function mergeWebModelProfilesPreservingSealedKeys(existingRaw: string | undefined, incomingRaw: string): string | null {
  try {
    const incoming = JSON.parse(incomingRaw) as StoredSealedModelStore
    if (!incoming || !Array.isArray(incoming.profiles)) return null

    const existingMap = new Map<string, StoredSealedProfile>()
    if (existingRaw && existingRaw.trim()) {
      const existing = JSON.parse(existingRaw) as StoredSealedModelStore
      if (Array.isArray(existing.profiles)) {
        for (const item of existing.profiles) {
          if (item?.id) existingMap.set(item.id, item)
        }
      }
    }

    const mergedProfiles: StoredSealedProfile[] = incoming.profiles.map((item) => {
      const prev = item?.id ? existingMap.get(item.id) : undefined
      const restConfig = { ...(item.config ?? ({} as StoredSealedProfile['config'])) }
      delete restConfig.apiKey
      return {
        id: item.id,
        name: item.name,
        config: restConfig,
        ...(prev?.sealedApiKey !== undefined ? { sealedApiKey: prev.sealedApiKey } : {}),
        ...(item.filter ? { filter: item.filter } : {}),
        ...(item.isDefault ? { isDefault: true } : {}),
      }
    })

    return JSON.stringify({
      activeProfileId: incoming.activeProfileId,
      profiles: mergedProfiles,
    })
  } catch {
    return null
  }
}
