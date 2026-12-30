/**
 * Store-build stub replacing `agent-llm-ollama-origin-bypass.ts` so zero
 * `declarativeNetRequest` API references or loopback DNR rules enter the Chrome Web Store bundle.
 */

/**
 * Always false in store builds where local DNR header rewriting is omitted.
 * @param _hostname Unused hostname
 * @returns False
 */
export function isOllamaOriginBypassHost(hostname: string): boolean {
  void hostname
  return false
}

/**
 * Always returns null in store builds.
 * @returns Null
 */
export function getOllamaOriginBypassInstallError(): string | null {
  return null
}

/**
 * Always returns an empty string in store builds.
 * @returns Empty string
 */
export function formatOllamaOriginBypassFailureHint(): string {
  return ''
}

/**
 * No-op in store builds (users configure `OLLAMA_ORIGINS` directly when using local Ollama).
 * @param _baseUrl Unused Ollama base URL
 * @returns Resolved promise
 */
export async function ensureOllamaOriginBypassRules(baseUrl?: string): Promise<void> {
  void baseUrl
  return undefined
}
