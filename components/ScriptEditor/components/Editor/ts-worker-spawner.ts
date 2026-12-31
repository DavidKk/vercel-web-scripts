/**
 * Spawn the Next.js Web `/editor` TypeScript 5.9 Language Service Web Worker via `import.meta.url`.
 * Aliased to `ext-ts-worker-spawner.ts` in extension Vite and Jest CommonJS builds.
 * @returns Dedicated Worker instance or `null`
 */
export function spawnTypeScriptEditorWorker(): Worker | null {
  return new Worker(new URL('./ts-worker.ts', import.meta.url))
}
