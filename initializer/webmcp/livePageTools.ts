/**
 * Multi-scope in-memory registry of live page WebMCP tools (modeled 1:1 after YGGIT `live-page-tools.ts`).
 *
 * Dual-publishing every tool here alongside `document.modelContext` ensures BOTH:
 * - Magky's own embedded Agent (Kiki drawer / pill)
 * - The Chrome Extension Agent
 * can discover and invoke page tools even when Chrome's `enable-webmcp-testing` flag is off.
 */

import type { WebMcpToolDefinition } from './modelContext'

const LIVE_SCOPES_GLOBAL_KEY = '__VWS_LIVE_PAGE_SCOPES__'

function getScopeMap(): Map<string, WebMcpToolDefinition[]> {
  const g = globalThis as Record<string, unknown>
  if (!(g[LIVE_SCOPES_GLOBAL_KEY] instanceof Map)) {
    g[LIVE_SCOPES_GLOBAL_KEY] = new Map<string, WebMcpToolDefinition[]>()
  }
  return g[LIVE_SCOPES_GLOBAL_KEY] as Map<string, WebMcpToolDefinition[]>
}

/**
 * Publish a scope's active WebMCP tool definitions and return an unsubscribe cleanup.
 */
export function publishLivePageTools(scope: string, tools: WebMcpToolDefinition[]): () => void {
  const liveScopes = getScopeMap()
  liveScopes.set(scope, tools)
  return () => {
    const current = liveScopes.get(scope)
    if (current === tools) {
      liveScopes.delete(scope)
    }
  }
}

/**
 * List all currently active live page WebMCP tools (deduplicated by name; later scopes win on collision).
 */
export function getLivePageTools(): WebMcpToolDefinition[] {
  const liveScopes = getScopeMap()
  const byName = new Map<string, WebMcpToolDefinition>()
  for (const tools of liveScopes.values()) {
    for (const tool of tools) {
      if (tool?.name) {
        byName.set(tool.name, tool)
      }
    }
  }
  return Array.from(byName.values())
}

/**
 * Execute a live page WebMCP tool by name.
 */
export async function executeLivePageTool(name: string, input: Record<string, unknown> = {}): Promise<unknown> {
  const target = getLivePageTools().find((tool) => tool.name === name)
  if (!target) {
    throw new Error(`Live page WebMCP tool not found: ${name}`)
  }
  return target.execute(input)
}
