/**
 * Empty no-op stubs substituted for `mm-*-debug-panel.ts` in all non-dev builds
 * (both self-installed Full/OTA releases and Chrome Web Store builds) via Vite resolve aliases
 * so debug floating panels only exist during local development (`--watch` / `VITE_EXT_ENV=dev`).
 */

/** Custom event name dispatched by vault debug prompts in dev builds. */
export const VAULT_DEBUG_PROMPT_EVENT = 'mm-vault-debug-prompt'

/**
 * No-op mount stub for servers debug panel in non-dev builds.
 * @returns Nothing
 */
export function mountServersDebugPanel(): void {}

/**
 * No-op mount stub for scripts debug panel in non-dev builds.
 * @returns Nothing
 */
export function mountScriptsDebugPanel(): void {}

/**
 * No-op mount stub for logs debug panel in non-dev builds.
 * @returns Nothing
 */
export function mountLogsDebugPanel(): void {}

/**
 * No-op mount stub for permissions debug panel in non-dev builds.
 * @returns Nothing
 */
export function mountPermissionsDebugPanel(): void {}

/**
 * No-op mount stub for models debug panel in non-dev builds.
 * @returns Nothing
 */
export function mountModelsDebugPanel(): void {}

/**
 * No-op mount stub for sidepanel debug panel in non-dev builds.
 * @returns Nothing
 */
export function mountSidepanelDebugPanel(): void {}
