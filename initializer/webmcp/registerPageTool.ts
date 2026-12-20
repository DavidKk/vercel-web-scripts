import { rememberVwsWebMcpPageToolHint } from '@shared/webmcp/page-tool-hints'

import type { WebMcpToolDefinition } from './modelContext'
import { getDocumentModelContext } from './modelContext'

const registeredToolNames = new Set<string>()
const activePageRegistrations = new Set<string>()

/**
 * Track active WebMCP registrar scopes (multi-scope enabled, matching YGGIT so global shell
 * tools and page-specific tools can coexist cleanly).
 * @param pageId Page registration id
 */
export function assertPageLevelWebMcpRegistration(pageId: string): void {
  activePageRegistrations.add(pageId)
}

/**
 * Release a WebMCP registrar scope.
 * @param pageId Page registration id
 */
export function releasePageLevelWebMcpRegistration(pageId: string): void {
  activePageRegistrations.delete(pageId)
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && (error.name === 'AbortError' || (error.name === 'DOMException' && /abort/i.test(error.message)))
}

/**
 * Register one WebMCP tool for a page (deduped by tool name).
 * @param pageId Page id for diagnostics
 * @param definition Tool definition
 * @param signal Abort signal that unregisters the tool
 */
export async function registerPageTool(pageId: string, definition: WebMcpToolDefinition, signal: AbortSignal): Promise<void> {
  if (signal.aborted) {
    return
  }
  if (registeredToolNames.has(definition.name)) {
    throw new Error(`[WebMCP] duplicate tool on page "${pageId}": ${definition.name}`)
  }

  const modelContext = getDocumentModelContext()
  if (!modelContext) {
    return
  }

  registeredToolNames.add(definition.name)
  signal.addEventListener(
    'abort',
    () => {
      registeredToolNames.delete(definition.name)
    },
    { once: true }
  )

  // Chromium listTools often drops annotations; stash readOnlyHint for the extension Agent.
  rememberVwsWebMcpPageToolHint(definition.name, definition.annotations?.readOnlyHint === true, signal)

  try {
    await modelContext.registerTool(definition, { signal })
  } catch (error) {
    if (signal.aborted && isAbortError(error)) {
      return
    }
    throw error
  }
}

/**
 * Register all tools for a page registrar lifecycle.
 * @param pageId Page id
 * @param tools Tool definitions
 * @param signal Shared abort signal for the whole page
 */
export async function registerPageTools(pageId: string, tools: WebMcpToolDefinition[], signal: AbortSignal): Promise<void> {
  await Promise.all(tools.map((tool) => registerPageTool(pageId, tool, signal)))
}
