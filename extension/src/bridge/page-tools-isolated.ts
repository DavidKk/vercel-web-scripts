/**
 * Isolated-world (`content-bridge.js`) runner for builtin `vws.page.*` DOM tools.
 * Serves both `<magky-agent-pill>` and `sidepanel.html` without injecting code into the page `MAIN` world.
 */

import { PageController } from '@page-agent/page-controller'
import { VWS_WEBMCP_PAGE_SCRIPT_KEY, VWS_WEBMCP_PAGE_TOOLS_SCRIPT_FILE } from '@shared/webmcp/constants'
import { buildVwsWebMcpCanonicalName } from '@shared/webmcp/naming'

import { ensurePageAgentHighlightsHidden } from '../shell/webmcp/page-tools/page-agent-highlights'
import { createPageControllerAdapter } from '../shell/webmcp/page-tools/page-controller-adapter'
import { getPageToolDefinitions } from '../shell/webmcp/page-tools/page-tools-definitions'

let isolatedController: PageController | undefined

/** Serializable metadata entry returned for each builtin isolated-world page tool. */
export interface IsolatedPageToolSummary {
  name: string
  description: string
  inputSchema: Record<string, unknown>
  provider: 'magickmonkey'
  scriptKey: string
  scriptFile: string
  localName: string
  readOnlyHint: boolean
}

function getOrCreateAdapter() {
  ensurePageAgentHighlightsHidden(document)
  if (!isolatedController) {
    isolatedController = new PageController({
      enableMask: false,
      keepSemanticTags: true,
      highlightOpacity: 0,
      highlightLabelOpacity: 0,
    })
  }
  return createPageControllerAdapter(isolatedController)
}

/**
 * List builtin `vws.page.*` tool descriptors available in the content-script isolated world.
 * @returns Array of tool summaries
 */
export function listIsolatedPageTools(): IsolatedPageToolSummary[] {
  return getPageToolDefinitions().map((def) => ({
    name: buildVwsWebMcpCanonicalName(VWS_WEBMCP_PAGE_SCRIPT_KEY, def.localName),
    description: def.description,
    inputSchema: def.inputSchema,
    provider: 'magickmonkey',
    scriptKey: VWS_WEBMCP_PAGE_SCRIPT_KEY,
    scriptFile: VWS_WEBMCP_PAGE_TOOLS_SCRIPT_FILE,
    localName: def.localName,
    readOnlyHint: def.annotations?.readOnlyHint === true,
  }))
}

/**
 * Execute a builtin `vws.page.*` tool inside the content-script isolated world.
 * @param canonicalName Canonical tool name (`vws.page.<localName>`)
 * @param args Tool input arguments
 * @returns Execution outcome payload
 */
export async function executeIsolatedPageTool(canonicalName: string, args: Record<string, unknown>): Promise<{ ok: boolean; result?: unknown; error?: string }> {
  const def = getPageToolDefinitions().find((item) => buildVwsWebMcpCanonicalName(VWS_WEBMCP_PAGE_SCRIPT_KEY, item.localName) === canonicalName)
  if (!def) {
    return { ok: false, error: `Unknown isolated page tool: ${canonicalName}` }
  }
  try {
    const adapter = getOrCreateAdapter()
    const result = await def.execute(adapter, args)
    return { ok: true, result }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
}
