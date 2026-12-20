'use client'

import { setLocalLlmWorkerFactory } from '@/shared/agent/browser-local-client'
import { setCapabilityEmbeddingWorkerFactory } from '@/shared/agent/capability-embedding-client'

let configured = false

/**
 * Register webpack/Next.js ES-module Web Worker factories for browser-local ONNX models.
 */
export function ensureServiceLocalWorkers(): void {
  if (configured || typeof window === 'undefined') return
  configured = true
  setLocalLlmWorkerFactory(() => new Worker(new URL('../../../shared/agent/workers/local-llm.worker.ts', import.meta.url), { type: 'module' }))
  setCapabilityEmbeddingWorkerFactory(() => new Worker(new URL('../../../shared/agent/workers/capability-embedding.worker.ts', import.meta.url), { type: 'module' }))
}
