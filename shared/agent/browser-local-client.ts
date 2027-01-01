/**
 * Browser-local ONNX LLM client shared by Magky Service (Next.js) and Extension pages (MV3).
 * Accepts an injectable Worker factory so Next.js and Chrome Extension load their own worker bundles cleanly.
 */

import { maskSensitiveTokens } from '../security/secret-rules'
import { clearLocalModelCache, getLocalModelMirrorUrl, getLocalModelSpec, markLocalModelReady } from './local-models'
import { buildDisallowedToolFallbackMessage, createToolCodeStreamFilter, parseToolCodeCalls, TOOL_CODE_SYSTEM_INSTRUCTION } from './tool-code-parser'
import type { AgentChatMessage, AgentCompletionResponse, AgentToolDefinition } from './types'

export type BrowserLocalPhase = 'idle' | 'downloading' | 'preparing' | 'ready' | 'failed'

export interface BrowserLocalProgress {
  phase: BrowserLocalPhase
  percent?: number
  detail?: string
  device?: string
}

interface WorkerProgressPayload {
  status?: string
  file?: string
  loaded?: number
  total?: number
}

interface WorkerOutMessage {
  type: 'progress' | 'ready' | 'delta' | 'done' | 'unloaded' | 'error'
  requestId: string
  modelId?: string
  device?: string
  delta?: string
  error?: string
  event?: WorkerProgressPayload
}

export type LocalLlmWorkerFactory = () => Worker

let workerInstance: Worker | null = null
let activeLoadPromise: Promise<string> | null = null
let customFactory: LocalLlmWorkerFactory | null = null
let warmWorkerModelId: string | null = null

/**
 * Configure how the local LLM Web Worker is instantiated (e.g. `chrome.runtime.getURL(...)` in MV3).
 */
export function setLocalLlmWorkerFactory(factory: LocalLlmWorkerFactory): void {
  customFactory = factory
}

function getOrCreateWorker(factory?: LocalLlmWorkerFactory): Worker {
  if (typeof window === 'undefined' || typeof Worker === 'undefined') {
    throw new Error('Web Workers are not supported in this environment.')
  }
  if (!workerInstance) {
    const resolver = factory ?? customFactory
    if (!resolver) {
      throw new Error('Local LLM worker factory has not been configured.')
    }
    workerInstance = resolver()
  }
  return workerInstance
}

function makeRequestId(): string {
  return typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : `local_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
}

function createProgressTracker(modelId: string, onProgress?: (progress: BrowserLocalProgress) => void) {
  const spec = getLocalModelSpec(modelId)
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

      const denom = Math.max(sumTotal, spec.estimatedBytes)
      const computed = denom > 0 ? Math.min(99, Math.max(0, Math.round((sumLoaded / denom) * 100))) : undefined
      if (computed !== undefined && computed >= maxPercent) {
        maxPercent = computed
      }

      const doneDownloading = event.status === 'ready' || (sumTotal > 0 && sumLoaded >= sumTotal && sumTotal >= spec.estimatedBytes * 0.5)
      isPreparing = doneDownloading
      if (doneDownloading) {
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
    finish(device?: string) {
      onProgress?.({ phase: 'ready', percent: 100, device })
    },
    fail() {
      onProgress?.({ phase: 'failed' })
    },
  }
}

/**
 * Download (if not cached) and load a browser-local ONNX model inside the dedicated Web Worker.
 */
export async function ensureBrowserLocalModel(options?: {
  modelId?: string
  mirrorUrl?: string
  createWorker?: LocalLlmWorkerFactory
  onProgress?: (progress: BrowserLocalProgress) => void
}): Promise<string> {
  if (activeLoadPromise) return activeLoadPromise
  const spec = getLocalModelSpec(options?.modelId)
  const mirrorUrl = options?.mirrorUrl !== undefined ? options.mirrorUrl : getLocalModelMirrorUrl()
  const tracker = createProgressTracker(spec.id, options?.onProgress)
  tracker.markPreparing()

  activeLoadPromise = new Promise<string>((resolve, reject) => {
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
        warmWorkerModelId = spec.id
        markLocalModelReady(spec.id)
        tracker.finish(msg.device)
        resolve(msg.device || 'wasm')
        return
      }
      if (msg.type === 'error') {
        worker.removeEventListener('message', handleMessage)
        tracker.fail()
        reject(new Error(msg.error || 'Failed to load browser-local model.'))
      }
    }

    worker.addEventListener('message', handleMessage)
    worker.postMessage({ type: 'load', requestId, modelId: spec.id, mirrorUrl })
  }).finally(() => {
    activeLoadPromise = null
  })

  return activeLoadPromise
}

/**
 * Run a streaming chat generation turn directly on the local browser-local ONNX model.
 * All messages are programmatically masked before leaving JS memory into the worker.
 */
export async function generateBrowserLocalTurn(input: {
  modelId?: string
  mirrorUrl?: string
  messages: AgentChatMessage[]
  tools?: AgentToolDefinition[]
  maxNewTokens?: number
  createWorker?: LocalLlmWorkerFactory
  onDelta?: (delta: string) => void
  onProgress?: (progress: BrowserLocalProgress) => void
  signal?: AbortSignal
}): Promise<AgentCompletionResponse> {
  const spec = getLocalModelSpec(input.modelId)
  const mirrorUrl = input.mirrorUrl !== undefined ? input.mirrorUrl : getLocalModelMirrorUrl()
  const worker = getOrCreateWorker(input.createWorker)
  const tracker = createProgressTracker(spec.id, input.onProgress)
  const requestId = makeRequestId()
  if (warmWorkerModelId !== spec.id) {
    tracker.markPreparing()
  }

  const safeMessages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = []
  if (input.tools && input.tools.length > 0) {
    safeMessages.push({ role: 'system', content: TOOL_CODE_SYSTEM_INSTRUCTION })
  }
  for (const m of input.messages) {
    if (m.role === 'system' || m.role === 'user') {
      const content = maskSensitiveTokens((m.content || '').trim())
      if (content) safeMessages.push({ role: m.role, content })
      continue
    }
    if (m.role === 'assistant') {
      const content = maskSensitiveTokens((m.content || '').trim())
      if (content) safeMessages.push({ role: 'assistant', content })
      continue
    }
    if (m.role === 'tool') {
      const content = maskSensitiveTokens((m.content || '').trim())
      if (content) {
        safeMessages.push({ role: 'user', content: `Tool result (${m.name || 'tool'}): ${content.slice(0, 1_500)}` })
      }
    }
  }

  return new Promise<AgentCompletionResponse>((resolve, reject) => {
    let accumulated = ''
    let settled = false
    const hasTools = Boolean(input.tools && input.tools.length > 0)
    const streamFilter = hasTools ? createToolCodeStreamFilter(input.onDelta) : null

    const cleanup = () => {
      input.signal?.removeEventListener('abort', onAbort)
      worker.removeEventListener('message', handleMessage)
    }

    const onAbort = () => {
      if (settled) return
      settled = true
      cleanup()
      worker.terminate()
      workerInstance = null
      warmWorkerModelId = null
      reject(new DOMException('Aborted', 'AbortError'))
    }

    if (input.signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'))
      return
    }

    const handleMessage = (ev: MessageEvent<WorkerOutMessage>) => {
      const msg = ev.data
      if (!msg || msg.requestId !== requestId) return
      if (msg.type === 'progress') {
        tracker.handle(msg.event)
        return
      }
      if (msg.type === 'delta' && msg.delta) {
        accumulated += msg.delta
        if (streamFilter) streamFilter.push(msg.delta)
        else input.onDelta?.(msg.delta)
        return
      }
      if (msg.type === 'done') {
        if (settled) return
        settled = true
        streamFilter?.flush()
        cleanup()
        warmWorkerModelId = spec.id
        markLocalModelReady(spec.id)
        tracker.finish()
        const masked = maskSensitiveTokens(accumulated.trim())
        const allowedNames = input.tools && input.tools.length > 0 ? new Set(input.tools.map((t) => t.function.name)) : undefined
        const parsed = parseToolCodeCalls(masked, allowedNames)
        const lastUserText = [...input.messages].reverse().find((m) => m.role === 'user')?.content || ''
        const sanitizedText = parsed.text
          .replace(/^(?:Assistant|Kiki)\s*[:：]\s*/i, '')
          .replace(/\[calling\s+[^\]]+\]/gi, '')
          .replace(/\[tool\s+[^\]]+\]\s*:\s*\{[\s\S]*?\}/gi, '')
          .trim()
        const cleanText =
          !sanitizedText && parsed.toolCalls.length === 0 && parsed.rejectedToolNames.length > 0
            ? buildDisallowedToolFallbackMessage(lastUserText, parsed.rejectedToolNames)
            : sanitizedText
        resolve({
          text: cleanText,
          ...(parsed.toolCalls.length > 0 ? { toolCalls: parsed.toolCalls } : {}),
        })
        return
      }
      if (msg.type === 'error') {
        if (settled) return
        settled = true
        cleanup()
        tracker.fail()
        reject(new Error(msg.error || 'Browser-local generation failed.'))
      }
    }

    input.signal?.addEventListener('abort', onAbort, { once: true })
    worker.addEventListener('message', handleMessage)
    worker.postMessage({
      type: 'generate',
      requestId,
      modelId: spec.id,
      messages: safeMessages,
      maxNewTokens: input.maxNewTokens ?? 512,
      mirrorUrl,
    })
  })
}

export function unloadBrowserLocalModel(): void {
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

export async function clearBrowserLocalModelStorage(repository?: string): Promise<number> {
  unloadBrowserLocalModel()
  return clearLocalModelCache(repository)
}
