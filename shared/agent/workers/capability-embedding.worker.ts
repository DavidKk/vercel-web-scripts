/**
 * Dedicated ES module Web Worker for Granite 97M INT8 multilingual capability embeddings.
 * Uses single-thread WASM so CPU usage stays bounded alongside chat LLMs and UI rendering.
 * Modeled after YGGIT's `lib/agent/workers/tool-embedding.worker.ts`.
 */

import { env, pipeline } from '@huggingface/transformers'

import { CAPABILITY_EMBEDDING_MODEL_SPEC } from '../capability-retrieval-types'
import { normalizeHfMirrorHost } from '../local-models'

type EmbeddingWorkerInMessage =
  { type: 'load'; requestId: string; mirrorUrl?: string } | { type: 'embed'; requestId: string; texts: string[]; mirrorUrl?: string } | { type: 'unload'; requestId: string }

interface ProgressEventPayload {
  status?: string
  file?: string
  loaded?: number
  total?: number
}

interface ExtractorLike {
  (text: string, opts: { pooling: 'cls'; normalize: true }): Promise<{ data: Float32Array | number[] }>
  dispose?: () => void
}

const IDLE_RELEASE_MS = 4 * 60 * 1000

let extractor: ExtractorLike | null = null
let activeMirrorHost = ''
let loadingPromise: Promise<void> | null = null
let idleTimer: ReturnType<typeof setTimeout> | null = null

function clearIdleTimer(): void {
  if (idleTimer !== null) {
    clearTimeout(idleTimer)
    idleTimer = null
  }
}

function disposeExtractor(): void {
  clearIdleTimer()
  try {
    extractor?.dispose?.()
  } catch {
    // Ignore dispose errors
  }
  extractor = null
}

function scheduleIdleRelease(): void {
  clearIdleTimer()
  idleTimer = setTimeout(() => {
    disposeExtractor()
  }, IDLE_RELEASE_MS)
}

async function ensureExtractor(requestId: string, mirrorUrl?: string): Promise<void> {
  const targetHost = normalizeHfMirrorHost(mirrorUrl)
  if (extractor && activeMirrorHost === targetHost) {
    scheduleIdleRelease()
    return
  }

  if (extractor && activeMirrorHost !== targetHost) {
    disposeExtractor()
  }

  if (loadingPromise) {
    return loadingPromise
  }

  loadingPromise = (async () => {
    env.useBrowserCache = true
    if (env.backends?.onnx?.wasm) {
      env.backends.onnx.wasm.numThreads = 1
    }
    env.remoteHost = targetHost
    activeMirrorHost = targetHost

    const progress_callback = (event: ProgressEventPayload) => {
      self.postMessage({
        type: 'progress',
        requestId,
        modelId: CAPABILITY_EMBEDDING_MODEL_SPEC.id,
        event,
      })
    }

    extractor = (await pipeline('feature-extraction', CAPABILITY_EMBEDDING_MODEL_SPEC.repository, {
      revision: CAPABILITY_EMBEDDING_MODEL_SPEC.revision,
      device: 'wasm',
      dtype: CAPABILITY_EMBEDDING_MODEL_SPEC.dtype,
      progress_callback,
    })) as unknown as ExtractorLike
    scheduleIdleRelease()
  })().finally(() => {
    loadingPromise = null
  })

  return loadingPromise
}

self.addEventListener('message', (ev: MessageEvent<EmbeddingWorkerInMessage>) => {
  const msg = ev.data
  if (!msg) return

  if (msg.type === 'unload') {
    disposeExtractor()
    self.postMessage({ type: 'unloaded', requestId: msg.requestId })
    return
  }

  if (msg.type === 'load') {
    void ensureExtractor(msg.requestId, msg.mirrorUrl)
      .then(() => {
        self.postMessage({
          type: 'ready',
          requestId: msg.requestId,
          modelId: CAPABILITY_EMBEDDING_MODEL_SPEC.id,
          device: 'wasm',
        })
      })
      .catch((error: unknown) => {
        self.postMessage({
          type: 'error',
          requestId: msg.requestId,
          error: error instanceof Error ? error.message : String(error),
        })
      })
    return
  }

  if (msg.type === 'embed') {
    void (async () => {
      await ensureExtractor(msg.requestId, msg.mirrorUrl)
      clearIdleTimer()
      const vectors: number[][] = []
      const dims = CAPABILITY_EMBEDDING_MODEL_SPEC.dimensions

      for (const text of msg.texts) {
        const clipped = text.slice(0, 1200)
        const out = await extractor!(clipped, {
          pooling: CAPABILITY_EMBEDDING_MODEL_SPEC.pooling,
          normalize: CAPABILITY_EMBEDDING_MODEL_SPEC.normalize,
        })
        const raw = out.data
        const row = new Array<number>(dims)
        for (let d = 0; d < dims; d += 1) {
          row[d] = raw[d] ?? 0
        }
        vectors.push(row)
      }

      scheduleIdleRelease()
      self.postMessage({
        type: 'embedded',
        requestId: msg.requestId,
        vectors,
      })
    })().catch((error: unknown) => {
      scheduleIdleRelease()
      self.postMessage({
        type: 'error',
        requestId: msg.requestId,
        error: error instanceof Error ? error.message : String(error),
      })
    })
  }
})
