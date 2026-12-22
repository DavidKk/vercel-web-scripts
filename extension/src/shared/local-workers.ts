/**
 * Configures the shared ONNX Web Worker factories to load the MV3 extension's dedicated
 * ES-module worker bundles (`local-llm.worker.js` and `capability-embedding.worker.js`).
 */

import { setLocalLlmWorkerFactory } from '@shared/agent/browser-local-client'
import { setCapabilityEmbeddingWorkerFactory } from '@shared/agent/capability-embedding-client'

let initialized = false

export function ensureExtensionLocalWorkers(): void {
  if (initialized) return
  initialized = true
  setLocalLlmWorkerFactory(() => new Worker(chrome.runtime.getURL('local-llm.worker.js'), { type: 'module' }))
  setCapabilityEmbeddingWorkerFactory(() => new Worker(chrome.runtime.getURL('capability-embedding.worker.js'), { type: 'module' }))
}
