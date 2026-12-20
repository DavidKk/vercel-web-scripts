/**
 * Dedicated ES module Web Worker for browser-local ONNX LLM inference (WebGPU -> WASM fallback).
 * Shared by both Magky Service (Next.js) and Chrome Extension (MV3 extension pages).
 * Modeled after YGGIT's `lib/agent/workers/local-llm.worker.ts`.
 */

import { AutoProcessor, env, pipeline, Qwen3_5ForConditionalGeneration, TextStreamer } from '@huggingface/transformers'

import { getLocalModelSpec, type LocalBrowserModelSpec, normalizeHfMirrorHost } from '../local-models'

type WorkerInMessage =
  | { type: 'load'; requestId: string; modelId: string; mirrorUrl?: string }
  | { type: 'generate'; requestId: string; modelId: string; messages: Array<{ role: string; content: string }>; maxNewTokens?: number; mirrorUrl?: string }
  | { type: 'unload'; requestId: string }

interface ProgressEventPayload {
  status?: string
  file?: string
  loaded?: number
  total?: number
}

interface DisposableHandle {
  dispose?: () => void
}

interface QwenProcessorLike {
  tokenizer: unknown
  apply_chat_template: (messages: Array<{ role: string; content: Array<{ type: 'text'; text: string }> }>, opts: { add_generation_prompt: boolean }) => string
  (text: string): Promise<Record<string, unknown>>
}

interface QwenModelLike extends DisposableHandle {
  generate: (input: Record<string, unknown>) => Promise<unknown>
}

interface TextPipelineLike extends DisposableHandle {
  tokenizer: unknown
  (messages: Array<{ role: string; content: string }>, opts: Record<string, unknown>): Promise<unknown>
}

let loadedSpecId: string | null = null
let activeMirrorHost = ''
let activeDevice: 'webgpu' | 'wasm' = 'wasm'
let qwenModel: QwenModelLike | null = null
let qwenProcessor: QwenProcessorLike | null = null
let textPipeline: TextPipelineLike | null = null
let loadingPromise: Promise<void> | null = null
let loadingSpecId: string | null = null

async function detectDevice(): Promise<'webgpu' | 'wasm'> {
  try {
    const nav = self.navigator as Navigator & { gpu?: { requestAdapter: () => Promise<unknown | null> } }
    if (nav?.gpu) {
      const adapter = await nav.gpu.requestAdapter()
      if (adapter) return 'webgpu'
    }
  } catch {
    // Fallback to WASM when WebGPU adapter is unavailable
  }
  return 'wasm'
}

function disposeLoadedModel(): void {
  try {
    qwenModel?.dispose?.()
  } catch {
    // Ignore dispose errors
  }
  try {
    textPipeline?.dispose?.()
  } catch {
    // Ignore dispose errors
  }
  qwenModel = null
  qwenProcessor = null
  textPipeline = null
  loadedSpecId = null
}

async function ensureLoaded(spec: LocalBrowserModelSpec, requestId: string, mirrorUrl?: string): Promise<void> {
  const targetHost = normalizeHfMirrorHost(mirrorUrl)
  if (loadedSpecId === spec.id && activeMirrorHost === targetHost && (qwenModel || textPipeline)) return

  if (loadingPromise && loadingSpecId === spec.id && activeMirrorHost === targetHost) {
    return loadingPromise
  }

  loadingSpecId = spec.id
  activeMirrorHost = targetHost
  loadingPromise = (async () => {
    disposeLoadedModel()
    env.useBrowserCache = true
    env.remoteHost = targetHost
    activeDevice = await detectDevice()

    const progress_callback = (event: ProgressEventPayload) => {
      self.postMessage({
        type: 'progress',
        requestId,
        modelId: spec.id,
        event,
      })
    }

    if (spec.pipelineTask === 'qwen35') {
      qwenProcessor = (await AutoProcessor.from_pretrained(spec.repository, {
        revision: spec.revision,
        progress_callback,
      })) as unknown as QwenProcessorLike
      qwenModel = (await Qwen3_5ForConditionalGeneration.from_pretrained(spec.repository, {
        revision: spec.revision,
        device: activeDevice,
        dtype: spec.dtype as never,
        progress_callback,
      })) as unknown as QwenModelLike
    } else {
      textPipeline = (await pipeline('text-generation', spec.repository, {
        revision: spec.revision,
        device: activeDevice,
        dtype: spec.dtype as never,
        progress_callback,
      })) as unknown as TextPipelineLike
    }

    loadedSpecId = spec.id
  })().finally(() => {
    loadingPromise = null
    loadingSpecId = null
  })

  return loadingPromise
}

self.addEventListener('message', (ev: MessageEvent<WorkerInMessage>) => {
  const msg = ev.data
  if (!msg) return

  if (msg.type === 'unload') {
    disposeLoadedModel()
    self.postMessage({ type: 'unloaded', requestId: msg.requestId })
    return
  }

  if (msg.type === 'load') {
    const spec = getLocalModelSpec(msg.modelId)
    void ensureLoaded(spec, msg.requestId, msg.mirrorUrl)
      .then(() => {
        self.postMessage({ type: 'ready', requestId: msg.requestId, modelId: spec.id, device: activeDevice })
      })
      .catch((err: unknown) => {
        self.postMessage({
          type: 'error',
          requestId: msg.requestId,
          error: err instanceof Error ? err.message : String(err),
        })
      })
    return
  }

  if (msg.type === 'generate') {
    const spec = getLocalModelSpec(msg.modelId)
    const maxNewTokens = msg.maxNewTokens ?? 512
    void (async () => {
      await ensureLoaded(spec, msg.requestId, msg.mirrorUrl)

      if (spec.pipelineTask === 'qwen35' && qwenProcessor && qwenModel) {
        const formatted = msg.messages.map((m) => ({
          role: m.role === 'system' || m.role === 'assistant' ? m.role : 'user',
          content: [{ type: 'text' as const, text: m.content }],
        }))
        const text = qwenProcessor.apply_chat_template(formatted, { add_generation_prompt: true })
        const inputs = await qwenProcessor(text)
        const streamer = new TextStreamer(qwenProcessor.tokenizer as never, {
          skip_prompt: true,
          skip_special_tokens: true,
          callback_function: (delta: string) => {
            if (delta) self.postMessage({ type: 'delta', requestId: msg.requestId, delta })
          },
        })
        await qwenModel.generate({
          ...inputs,
          max_new_tokens: maxNewTokens,
          streamer,
        })
      } else if (textPipeline) {
        const formatted = msg.messages.map((m) => ({
          role: m.role === 'system' || m.role === 'assistant' ? m.role : 'user',
          content: m.content,
        }))
        const streamer = new TextStreamer(textPipeline.tokenizer as never, {
          skip_prompt: true,
          skip_special_tokens: true,
          callback_function: (delta: string) => {
            if (delta) self.postMessage({ type: 'delta', requestId: msg.requestId, delta })
          },
        })
        await textPipeline(formatted, {
          max_new_tokens: maxNewTokens,
          streamer,
        })
      }

      self.postMessage({ type: 'done', requestId: msg.requestId })
    })().catch((err: unknown) => {
      self.postMessage({
        type: 'error',
        requestId: msg.requestId,
        error: err instanceof Error ? err.message : String(err),
      })
    })
  }
})
