import type { BrowserAiStatus } from '@shared/agent/browser-ai-client'

/** Debug override for Chrome built-in Browser AI status display in `#agents/models`. */
export type BrowserAiDebugOverride = 'real' | BrowserAiStatus

/** Debug override for WebGPU/WASM Browser-Local LLM status display in `#agents/models`. */
export type BrowserLocalDebugOverride = 'real' | 'idle' | 'downloading' | 'preparing' | 'ready' | 'failed'

export type ModelsDebugOverrides = {
  browserAiStatus: BrowserAiDebugOverride
  browserLocalStatus: BrowserLocalDebugOverride
  downloadPercent: number
}

const listeners = new Set<() => void>()

let overrides: ModelsDebugOverrides = {
  browserAiStatus: 'real',
  browserLocalStatus: 'real',
  downloadPercent: 42,
}

/**
 * Check whether any model download/runtime debug override is active.
 */
export function isModelsDebugActive(): boolean {
  return overrides.browserAiStatus !== 'real' || overrides.browserLocalStatus !== 'real'
}

/**
 * Read current model runtime debug overrides.
 */
export function getModelsDebugOverrides(): Readonly<ModelsDebugOverrides> {
  return overrides
}

/**
 * Patch model runtime debug overrides and notify listeners.
 */
export function setModelsDebugOverrides(patch: Partial<ModelsDebugOverrides>): void {
  const nextPercent = patch.downloadPercent === undefined ? overrides.downloadPercent : Math.max(0, Math.min(100, Math.round(Number(patch.downloadPercent) || 0)))
  overrides = { ...overrides, ...patch, downloadPercent: nextPercent }
  listeners.forEach((fn) => fn())
}

/**
 * Reset all model debug overrides to live runtime status.
 */
export function resetModelsDebugOverrides(): void {
  setModelsDebugOverrides({
    browserAiStatus: 'real',
    browserLocalStatus: 'real',
    downloadPercent: 42,
  })
}

/**
 * Subscribe to model debug override changes.
 */
export function subscribeModelsDebug(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
