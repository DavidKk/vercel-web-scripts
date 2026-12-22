/**
 * Local settings, CacheStorage inspection, and IndexedDB dynamic vector cache
 * for the unified Granite 97M INT8 capability Embedding model.
 * Modeled after YGGIT's `lib/agent/tool-embedding-cache.ts`.
 */

import type { DynamicCapabilityVectorRecord } from './capability-retrieval-types'
import { CAPABILITY_EMBEDDING_MODEL_SPEC } from './capability-retrieval-types'
import { clearLocalModelCache, inspectLocalModelCache, type LocalModelCacheInfo } from './local-models'

const EMBEDDING_ENABLED_KEY = 'magky.capability-embedding.enabled'
const EMBEDDING_READY_KEY = 'magky.capability-embedding.ready'
const EMBEDDING_MIRROR_KEY = 'magky.capability-embedding.mirror-url'
const EMBEDDING_SETTINGS_EVENT = 'magky:capability-embedding-settings'

const VECTOR_DB_NAME = 'magky-capability-vectors'
const VECTOR_DB_VERSION = 1
const VECTOR_STORE_NAME = 'vectors'

function emitSettingsChanged(): void {
  if (typeof window === 'undefined') return
  try {
    window.dispatchEvent(new CustomEvent(EMBEDDING_SETTINGS_EVENT))
  } catch {
    // Ignore
  }
}

export function isCapabilityEmbeddingEnabled(): boolean {
  if (typeof window === 'undefined') return false
  try {
    return window.localStorage.getItem(EMBEDDING_ENABLED_KEY) === 'true'
  } catch {
    return false
  }
}

export function setCapabilityEmbeddingEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(EMBEDDING_ENABLED_KEY, enabled ? 'true' : 'false')
    emitSettingsChanged()
  } catch {
    // Ignore
  }
}

export function isCapabilityEmbeddingMarkedReady(): boolean {
  if (typeof window === 'undefined') return false
  try {
    return window.localStorage.getItem(EMBEDDING_READY_KEY) === CAPABILITY_EMBEDDING_MODEL_SPEC.id
  } catch {
    return false
  }
}

export function markCapabilityEmbeddingReady(): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(EMBEDDING_READY_KEY, CAPABILITY_EMBEDDING_MODEL_SPEC.id)
    emitSettingsChanged()
  } catch {
    // Ignore
  }
}

export function clearCapabilityEmbeddingReadyMark(): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.removeItem(EMBEDDING_READY_KEY)
    emitSettingsChanged()
  } catch {
    // Ignore
  }
}

export function getCapabilityEmbeddingMirrorUrl(): string {
  if (typeof window === 'undefined') return ''
  try {
    return window.localStorage.getItem(EMBEDDING_MIRROR_KEY)?.trim() ?? ''
  } catch {
    return ''
  }
}

export function setCapabilityEmbeddingMirrorUrl(url: string): void {
  if (typeof window === 'undefined') return
  try {
    const trimmed = url.trim()
    if (!trimmed) {
      window.localStorage.removeItem(EMBEDDING_MIRROR_KEY)
    } else {
      window.localStorage.setItem(EMBEDDING_MIRROR_KEY, trimmed)
    }
    emitSettingsChanged()
  } catch {
    // Ignore
  }
}

export function subscribeCapabilityEmbeddingSettings(cb: () => void): () => void {
  if (typeof window === 'undefined') return () => {}
  const onStorage = (ev: StorageEvent) => {
    if (ev.key === EMBEDDING_ENABLED_KEY || ev.key === EMBEDDING_READY_KEY || ev.key === EMBEDDING_MIRROR_KEY) {
      cb()
    }
  }
  window.addEventListener(EMBEDDING_SETTINGS_EVENT, cb)
  window.addEventListener('storage', onStorage)
  return () => {
    window.removeEventListener(EMBEDDING_SETTINGS_EVENT, cb)
    window.removeEventListener('storage', onStorage)
  }
}

export function makeDynamicCapabilityVectorKey(modelId: string, capabilityId: string): string {
  return `${modelId}::${capabilityId}`
}

export function inspectCapabilityEmbeddingModelCache(): Promise<LocalModelCacheInfo> {
  return inspectLocalModelCache(CAPABILITY_EMBEDDING_MODEL_SPEC.repository)
}

export async function clearCapabilityEmbeddingModelCache(): Promise<number> {
  clearCapabilityEmbeddingReadyMark()
  return clearLocalModelCache(CAPABILITY_EMBEDDING_MODEL_SPEC.repository)
}

function openVectorDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null)
  return new Promise<IDBDatabase | null>((resolve) => {
    try {
      const req = indexedDB.open(VECTOR_DB_NAME, VECTOR_DB_VERSION)
      req.onupgradeneeded = () => {
        const db = req.result
        if (!db.objectStoreNames.contains(VECTOR_STORE_NAME)) {
          const store = db.createObjectStore(VECTOR_STORE_NAME, { keyPath: 'key' })
          store.createIndex('by_modelId', 'modelId', { unique: false })
        }
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => resolve(null)
      req.onblocked = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
}

export async function readDynamicCapabilityVectors(modelId: string): Promise<Map<string, DynamicCapabilityVectorRecord>> {
  const result = new Map<string, DynamicCapabilityVectorRecord>()
  const db = await openVectorDb()
  if (!db) return result

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(VECTOR_STORE_NAME, 'readonly')
      const req = tx.objectStore(VECTOR_STORE_NAME).index('by_modelId').getAll(IDBKeyRange.only(modelId))
      req.onsuccess = () => {
        const rows = Array.isArray(req.result) ? (req.result as DynamicCapabilityVectorRecord[]) : []
        for (const row of rows) {
          if (row?.capabilityId && Array.isArray(row.vector)) {
            result.set(row.capabilityId, row)
          }
        }
        resolve(result)
      }
      req.onerror = () => resolve(result)
    } catch {
      resolve(result)
    }
  })
}

export async function writeDynamicCapabilityVectors(records: DynamicCapabilityVectorRecord[]): Promise<void> {
  if (records.length === 0) return
  const db = await openVectorDb()
  if (!db) return

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(VECTOR_STORE_NAME, 'readwrite')
      const store = tx.objectStore(VECTOR_STORE_NAME)
      for (const rec of records) {
        store.put(rec)
      }
      tx.oncomplete = () => resolve()
      tx.onerror = () => resolve()
    } catch {
      resolve()
    }
  })
}

export async function clearDynamicCapabilityVectors(): Promise<void> {
  const db = await openVectorDb()
  if (!db) return

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(VECTOR_STORE_NAME, 'readwrite')
      tx.objectStore(VECTOR_STORE_NAME).clear()
      tx.oncomplete = () => resolve()
      tx.onerror = () => resolve()
    } catch {
      resolve()
    }
  })
}
