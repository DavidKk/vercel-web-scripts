/**
 * Browser-local ONNX LLM catalog and CacheStorage helpers shared by Service and Extension.
 * Modeled after YGGIT's `lib/agent/local-models.ts`.
 */

export interface LocalBrowserModelSpec {
  id: string
  name: string
  repository: string
  revision: string
  dtype: string | Record<string, string>
  estimatedBytes: number
  contextWindow: number
  recommended?: boolean
  pipelineTask: 'qwen35' | 'text-generation'
}

export const TRANSFORMERS_CACHE_NAME = 'transformers-cache'
const READY_MODELS_STORAGE_KEY = 'magky.browser-local.ready-models'
const LOCAL_MIRROR_STORAGE_KEY = 'magky.browser-local.mirror-url'
const DEFAULT_HF_MIRROR = 'https://huggingface.co/'

export interface LocalModelMirrorPreset {
  id: string
  url: string
  label: string
  badge?: string
}

/**
 * Curated Hugging Face / ONNX download mirror presets shown in the model mirror combobox.
 */
export const LOCAL_MODEL_MIRROR_PRESETS: readonly LocalModelMirrorPreset[] = [
  { id: 'hf-official', url: 'https://huggingface.co/', label: 'Hugging Face Official', badge: 'Default' },
  { id: 'hf-mirror', url: 'https://hf-mirror.com/', label: 'HF Mirror (China)', badge: 'CN' },
  { id: 'hf-cdn', url: 'https://cdn.huggingface.co/', label: 'Hugging Face CDN' },
  { id: 'modelscope', url: 'https://modelscope.cn/', label: 'ModelScope Mirror', badge: 'CN' },
] as const

/**
 * Curated lightweight ONNX models suitable for in-browser WebGPU / WASM inference.
 */
export const LOCAL_BROWSER_MODELS: readonly LocalBrowserModelSpec[] = [
  {
    id: 'qwen3.5-0.8b-q4',
    name: 'Qwen3.5 0.8B (Q4 · ~635MB)',
    repository: 'onnx-community/Qwen3.5-0.8B-ONNX-OPT',
    revision: 'main',
    dtype: {
      embed_tokens: 'q4',
      decoder_model_merged: 'q4',
      vision_encoder: 'q4',
    },
    estimatedBytes: 665_845_760,
    contextWindow: 8_192,
    recommended: true,
    pipelineTask: 'qwen35',
  },
  {
    id: 'lfm2.5-350m-q4',
    name: 'LFM2.5 350M (Q4 · ~283MB)',
    repository: 'onnx-community/LFM2.5-350M-ONNX',
    revision: 'main',
    dtype: 'q4',
    estimatedBytes: 296_747_008,
    contextWindow: 4_096,
    pipelineTask: 'text-generation',
  },
] as const

export function getLocalModelSpec(modelId?: string): LocalBrowserModelSpec {
  return LOCAL_BROWSER_MODELS.find((m) => m.id === modelId) ?? LOCAL_BROWSER_MODELS[0]
}

export function getLocalModelMirrorUrl(): string {
  if (typeof window === 'undefined') return ''
  try {
    return window.localStorage.getItem(LOCAL_MIRROR_STORAGE_KEY)?.trim() ?? ''
  } catch {
    return ''
  }
}

export function setLocalModelMirrorUrl(url: string): void {
  if (typeof window === 'undefined') return
  try {
    const trimmed = url.trim()
    if (!trimmed) {
      window.localStorage.removeItem(LOCAL_MIRROR_STORAGE_KEY)
    } else {
      window.localStorage.setItem(LOCAL_MIRROR_STORAGE_KEY, trimmed)
    }
  } catch {
    // Ignore storage errors
  }
}

export function normalizeHfMirrorHost(mirrorUrl?: string): string {
  const trimmed = (mirrorUrl || '').trim()
  if (!trimmed) return DEFAULT_HF_MIRROR
  return trimmed.endsWith('/') ? trimmed : `${trimmed}/`
}

export function markLocalModelReady(modelId: string): void {
  if (typeof window === 'undefined') return
  try {
    const raw = window.localStorage.getItem(READY_MODELS_STORAGE_KEY)
    const list: unknown = raw ? JSON.parse(raw) : []
    if (!Array.isArray(list)) {
      window.localStorage.setItem(READY_MODELS_STORAGE_KEY, JSON.stringify([modelId]))
      return
    }
    if (!list.includes(modelId)) {
      window.localStorage.setItem(READY_MODELS_STORAGE_KEY, JSON.stringify([...list, modelId]))
    }
  } catch {
    // Ignore storage errors
  }
}

export function isLocalModelMarkedReady(modelId: string): boolean {
  if (typeof window === 'undefined') return false
  try {
    const raw = window.localStorage.getItem(READY_MODELS_STORAGE_KEY)
    const list: unknown = raw ? JSON.parse(raw) : []
    return Array.isArray(list) && list.includes(modelId)
  } catch {
    return false
  }
}

export function clearLocalModelReadyMarks(modelId?: string): void {
  if (typeof window === 'undefined') return
  try {
    if (!modelId) {
      window.localStorage.removeItem(READY_MODELS_STORAGE_KEY)
      return
    }
    const raw = window.localStorage.getItem(READY_MODELS_STORAGE_KEY)
    const list: unknown = raw ? JSON.parse(raw) : []
    if (Array.isArray(list)) {
      window.localStorage.setItem(READY_MODELS_STORAGE_KEY, JSON.stringify(list.filter((id) => id !== modelId)))
    }
  } catch {
    // Ignore storage errors
  }
}

export interface LocalModelCacheInfo {
  supported: boolean
  fileCount: number
  bytes: number
}

/**
 * Inspect current-origin CacheStorage (`transformers-cache`) for cached Hugging Face model weights.
 */
export async function inspectLocalModelCache(repository?: string): Promise<LocalModelCacheInfo> {
  if (typeof globalThis === 'undefined' || typeof globalThis.caches === 'undefined') {
    return { supported: false, fileCount: 0, bytes: 0 }
  }
  try {
    const cache = await globalThis.caches.open(TRANSFORMERS_CACHE_NAME)
    const keys = await cache.keys()
    const matching = repository ? keys.filter((req) => req.url.includes(`/${repository}/`)) : keys

    const lengths = await Promise.all(
      matching.map(async (req) => {
        const res = await cache.match(req)
        const len = res?.headers.get('content-length')
        const parsed = len ? Number.parseInt(len, 10) : 0
        return Number.isFinite(parsed) && parsed > 0 ? parsed : 0
      })
    )
    const bytes = lengths.reduce((acc, cur) => acc + cur, 0)
    return { supported: true, fileCount: matching.length, bytes }
  } catch {
    return { supported: false, fileCount: 0, bytes: 0 }
  }
}

/**
 * Clear cached model files from current-origin CacheStorage (`transformers-cache`).
 */
export async function clearLocalModelCache(repository?: string): Promise<number> {
  if (!repository) {
    clearLocalModelReadyMarks()
  } else {
    for (const spec of LOCAL_BROWSER_MODELS) {
      if (spec.repository === repository) {
        clearLocalModelReadyMarks(spec.id)
      }
    }
  }
  if (typeof globalThis === 'undefined' || typeof globalThis.caches === 'undefined') {
    return 0
  }
  try {
    const cache = await globalThis.caches.open(TRANSFORMERS_CACHE_NAME)
    const keys = await cache.keys()
    const targets = repository ? keys.filter((req) => req.url.includes(`/${repository}/`)) : keys
    let removed = 0
    for (const req of targets) {
      if (await cache.delete(req)) removed += 1
    }
    return removed
  } catch {
    return 0
  }
}

/** Format byte counts cleanly for model cache UI labels. */
export function formatModelBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  let value = bytes
  let idx = 0
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024
    idx += 1
  }
  return `${value >= 100 || idx === 0 ? Math.round(value) : value.toFixed(1)} ${units[idx]}`
}
