/**
 * Spawn the Extension Capabilities CodeMirror 6 TypeScript 5.9 Language Service Web Worker (`ts-editor.worker.js`).
 * Avoids `import.meta.url` so Vite never duplicates asset workers and CommonJS Jest runs cleanly.
 * @returns Dedicated Worker instance or `null` when unavailable
 */
export function spawnTypeScriptEditorWorker(): Worker | null {
  const extRuntime = (globalThis as { chrome?: { runtime?: { getURL?: (path: string) => string } } }).chrome?.runtime
  if (typeof Worker !== 'undefined' && typeof extRuntime?.getURL === 'function') {
    return new Worker(extRuntime.getURL('ts-editor.worker.js'))
  }
  return null
}
