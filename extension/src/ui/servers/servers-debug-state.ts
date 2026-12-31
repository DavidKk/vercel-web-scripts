/**
 * Debug state overrides for the Admin Servers (`#servers`) view.
 */
export interface ServersDebugOverrides {
  /** Force empty server list & detail pane without deleting saved servers */
  forceEmpty: boolean
}

const listeners = new Set<() => void>()

let overrides: ServersDebugOverrides = {
  forceEmpty: false,
}

/**
 * Check whether any Servers debug override is currently active.
 * @returns True when at least one override is enabled
 */
export function isServersDebugActive(): boolean {
  return overrides.forceEmpty
}

/**
 * Read current Servers debug overrides.
 * @returns Readonly snapshot of current Servers debug overrides
 */
export function getServersDebugOverrides(): Readonly<ServersDebugOverrides> {
  return overrides
}

/**
 * Update Servers debug overrides and notify subscribed UI components.
 * @param patch Partial override fields to merge
 * @returns Nothing
 */
export function setServersDebugOverrides(patch: Partial<ServersDebugOverrides>): void {
  overrides = { ...overrides, ...patch }
  listeners.forEach((fn) => fn())
}

/**
 * Subscribe to Servers debug override changes.
 * @param listener Callback invoked whenever overrides change
 * @returns Unsubscribe function
 */
export function subscribeServersDebug(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
