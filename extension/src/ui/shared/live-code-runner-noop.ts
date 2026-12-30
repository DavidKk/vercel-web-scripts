/**
 * Store-build stub replacing `live-code-runner.ts` so zero dynamic execution code
 * or `new Function` references enter the Chrome Web Store bundle.
 */

export const MAGKY_AGENT_ELEMENT_ATTR = 'data-magky-agent-element'
export const VWS_AGENT_ELEMENT_ATTR = MAGKY_AGENT_ELEMENT_ATTR

export interface SandboxExecutionResult {
  ok: boolean
  result?: unknown
  logs: string[]
  error?: string
  modifiedCount?: number
}

/**
 * No-op runner for Chrome Web Store builds where ad-hoc JS execution is stripped.
 * @param _code Unused snippet string
 * @param _doc Unused document reference
 * @returns Disabled execution result
 */
export async function executeInPageSandbox(code: string, doc?: Document): Promise<SandboxExecutionResult> {
  void code
  void doc
  return { ok: false, logs: [] }
}

/**
 * No-op undo helper for Chrome Web Store builds.
 * @param doc Unused document reference
 * @returns Always 0
 */
export function undoSandboxModifications(doc?: Document): number {
  void doc
  return 0
}
