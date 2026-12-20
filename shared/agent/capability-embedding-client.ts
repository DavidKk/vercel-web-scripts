/**
 * Client controller for the unified Granite 97M INT8 capability Embedding Web Worker.
 * Runs single-threaded WASM with a 3-minute idle hibernation timer and serialized queue.
 * Modeled after YGGIT's `lib/agent/tool-embedding-client.ts`.
 */

import { clearCapabilityEmbeddingModelCache, clearDynamicCapabilityVectors, getCapabilityEmbeddingMirrorUrl, markCapabilityEmbeddingReady } from './capability-embedding-cache'
import { CAPABILITY_EMBEDDING_MODEL_SPEC } from './capability-retrieval-types'

export type CapabilityEmbeddingPhase = 'idle' | 'downloading' | 'preparing' | 'ready' | 'failed'

export interface CapabilityEmbeddingProgress {
  phase: CapabilityEmbeddingPhase
  percent?: number
  detail?: string
}

interface WorkerProgressPayload {
  status?: string
  file?: string
  loaded?: number
  total?: number
}

interface WorkerOutMessage {
  type: 'progress' | 'ready' | 'embedded' | 'unloaded' | 'error'
  requestId: string
  vectors?: number[][]
  error?: string
  event?: WorkerProgressPayload
}

export type EmbeddingWorkerFactory = () => Worker

const WORKER_IDLE_MS = 3 * 60 * 1000

let workerInstance: Worker | null = null
let activeLoadPromise: Promise<void> | null = null
let embedTailQueue: Promise<unknown> = Promise.resolve()
let activeTasks = 0
let idleTimer: ReturnType<typeof setTimeout> | null = null
let customFactory: EmbeddingWorkerFactory | null = null

/**
 * Configure how the Embedding Web Worker is instantiated (e.g. `chrome.runtime.getURL(...)` in MV3).
 */
export function setCapabilityEmbeddingWorkerFactory(factory: EmbeddingWorkerFactory): void {
  customFactory = factory
}

function clearIdleTimer(): void {
  if (idleTimer !== null) {
    clearTimeout(idleTimer)
    idleTimer = null
  }
}

function makeRequestId(): string {
  return typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : `emb_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
}

function terminateWorkerNow(): void {
  clearIdleTimer()
  if (!workerInstance) return
  try {
    workerInstance.postMessage({ type: 'unload', requestId: makeRequestId() })
  } catch {
    // Ignore
  }
  workerInstance.terminate()
  workerInstance = null
  activeLoadPromise = null
}

function scheduleIdleHibernate(): void {
  clearIdleTimer()
  if (!workerInstance || activeTasks > 0) return
  idleTimer = setTimeout(() => {
    idleTimer = null
    if (activeTasks === 0) {
      terminateWorkerNow()
    }
  }, WORKER_IDLE_MS)
}

function getOrCreateWorker(factory?: EmbeddingWorkerFactory): Worker {
  clearIdleTimer()
  if (typeof window === 'undefined' || typeof Worker === 'undefined') {
    throw new Error('Web Workers are not supported in this environment.')
  }
  if (!workerInstance) {
    const resolver = factory ?? customFactory
    if (!resolver) {
      throw new Error('Capability Embedding worker factory has not been configured.')
    }
    workerInstance = resolver()
  }
  return workerInstance
}

function createProgressTracker(onProgress?: (progress: CapabilityEmbeddingProgress) => void) {
  const fileProgress = new Map<string, { loaded: number; total: number }>()
  let maxPercent = 0
  let isPreparing = false

  return {
    handle(event: WorkerProgressPayload | undefined) {
      if (!event?.file) return
      const prev = fileProgress.get(event.file)
      const rawLoaded = typeof event.loaded === 'number' && Number.isFinite(event.loaded) ? event.loaded : 0
      const rawTotal = typeof event.total === 'number' && Number.isFinite(event.total) ? event.total : 0
      const total = Math.max(prev?.total ?? 0, rawTotal)

      if (event.status === 'done' && total > 0) {
        fileProgress.set(event.file, { loaded: total, total })
      } else if (total > 0) {
        fileProgress.set(event.file, { loaded: Math.min(total, Math.max(prev?.loaded ?? 0, rawLoaded)), total })
      }

      let sumLoaded = 0
      let sumTotal = 0
      for (const item of fileProgress.values()) {
        sumLoaded += item.loaded
        sumTotal += item.total
      }
      const denom = Math.max(sumTotal, CAPABILITY_EMBEDDING_MODEL_SPEC.estimatedBytes)
      const computed = denom > 0 ? Math.min(99, Math.max(0, Math.round((sumLoaded / denom) * 100))) : undefined
      if (computed !== undefined && computed >= maxPercent) {
        maxPercent = computed
      }
      if (sumTotal > 0 && sumLoaded >= sumTotal) {
        isPreparing = true
        maxPercent = 100
      }

      onProgress?.({
        phase: isPreparing ? 'preparing' : 'downloading',
        percent: isPreparing ? 100 : maxPercent,
        detail: event.file,
      })
    },
    markPreparing() {
      isPreparing = true
      onProgress?.({ phase: 'preparing' })
    },
    finish() {
      onProgress?.({ phase: 'ready', percent: 100 })
    },
    fail() {
      onProgress?.({ phase: 'failed' })
    },
  }
}

export async function ensureCapabilityEmbeddingModel(options?: {
  mirrorUrl?: string
  createWorker?: EmbeddingWorkerFactory
  onProgress?: (progress: CapabilityEmbeddingProgress) => void
}): Promise<void> {
  if (activeLoadPromise) return activeLoadPromise

  const mirrorUrl = options?.mirrorUrl !== undefined ? options.mirrorUrl : getCapabilityEmbeddingMirrorUrl()
  const tracker = createProgressTracker(options?.onProgress)
  tracker.markPreparing()

  activeTasks += 1
  clearIdleTimer()
  activeLoadPromise = new Promise<void>((resolve, reject) => {
    let worker: Worker
    try {
      worker = getOrCreateWorker(options?.createWorker)
    } catch (error) {
      tracker.fail()
      reject(error)
      return
    }

    const requestId = makeRequestId()
    const handleMessage = (ev: MessageEvent<WorkerOutMessage>) => {
      const msg = ev.data
      if (!msg || msg.requestId !== requestId) return
      if (msg.type === 'progress') {
        tracker.handle(msg.event)
        return
      }
      if (msg.type === 'ready') {
        worker.removeEventListener('message', handleMessage)
        markCapabilityEmbeddingReady()
        tracker.finish()
        resolve()
        return
      }
      if (msg.type === 'error') {
        worker.removeEventListener('message', handleMessage)
        tracker.fail()
        reject(new Error(msg.error || 'Failed to initialize Embedding model.'))
      }
    }

    worker.addEventListener('message', handleMessage)
    worker.postMessage({ type: 'load', requestId, mirrorUrl })
  }).finally(() => {
    activeLoadPromise = null
    activeTasks = Math.max(0, activeTasks - 1)
    if (activeTasks === 0) {
      scheduleIdleHibernate()
    }
  })

  return activeLoadPromise
}

/**
 * Compute normalized 384-dim embeddings inside the dedicated WASM worker.
 * Returns `null` gracefully when Web Workers are unavailable or any error occurs.
 */
export async function embedTextsInCapabilityWorker(texts: string[], options?: { mirrorUrl?: string; createWorker?: EmbeddingWorkerFactory }): Promise<number[][] | null> {
  if (texts.length === 0) return []
  if (typeof window === 'undefined' || typeof Worker === 'undefined') return null

  const run = async (): Promise<number[][] | null> => {
    const mirrorUrl = options?.mirrorUrl !== undefined ? options.mirrorUrl : getCapabilityEmbeddingMirrorUrl()
    activeTasks += 1
    clearIdleTimer()
    let worker: Worker
    try {
      worker = getOrCreateWorker(options?.createWorker)
    } catch {
      activeTasks = Math.max(0, activeTasks - 1)
      scheduleIdleHibernate()
      return null
    }

    return new Promise<number[][] | null>((resolve) => {
      const requestId = makeRequestId()
      const timeout = setTimeout(() => {
        worker.removeEventListener('message', handleMessage)
        resolve(null)
      }, 25_000)

      const handleMessage = (ev: MessageEvent<WorkerOutMessage>) => {
        const msg = ev.data
        if (!msg || msg.requestId !== requestId) return
        if (msg.type === 'embedded') {
          clearTimeout(timeout)
          worker.removeEventListener('message', handleMessage)
          markCapabilityEmbeddingReady()
          resolve(Array.isArray(msg.vectors) ? msg.vectors : null)
          return
        }
        if (msg.type === 'error') {
          clearTimeout(timeout)
          worker.removeEventListener('message', handleMessage)
          resolve(null)
        }
      }

      worker.addEventListener('message', handleMessage)
      worker.postMessage({ type: 'embed', requestId, texts, mirrorUrl })
    }).finally(() => {
      activeTasks = Math.max(0, activeTasks - 1)
      if (activeTasks === 0) {
        scheduleIdleHibernate()
      }
    })
  }

  const next = embedTailQueue.then(run, run)
  embedTailQueue = next.catch(() => undefined)
  return next
}

export async function clearCapabilityEmbeddingStorage(): Promise<number> {
  terminateWorkerNow()
  await clearDynamicCapabilityVectors()
  return clearCapabilityEmbeddingModelCache()
}
