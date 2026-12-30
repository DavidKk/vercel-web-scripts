/**
 * Store-build stub replacing `local-workers.ts` and `mm-embedding-app.ts` so zero
 * missing ONNX Web Worker references (`local-llm.worker.js` / `capability-embedding.worker.js`)
 * enter the Chrome Web Store bundle.
 */

/**
 * No-op ONNX worker registration in Chrome Web Store builds.
 * @returns Nothing
 */
export function ensureExtensionLocalWorkers(): void {
  // Local ONNX WASM workers are omitted from the store package.
}

/**
 * No-op custom element registration for the local ONNX embedding panel in Chrome Web Store builds.
 * @returns Nothing
 */
export function defineMmEmbeddingApp(): void {
  // Local ONNX embedding panel is omitted from the store package.
}
