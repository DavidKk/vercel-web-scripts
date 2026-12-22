/**
 * On-demand dynamic tool discovery modeled after YGGIT's `lib/agent/tool-discovery.ts`.
 * Lets the Agent search the full scoped tool pool (built-in + WebMCP + external MCP)
 * after budget pruning and dynamically unlock matching tools for the next turn.
 */

import { rankCapabilitiesWithBm25 } from './capability-bm25'
import type { CapabilityItem } from './capability-retrieval-types'
import { lookupToolCatalogEntry } from './tool-catalog'
import { formatCompactToolSignature } from './tool-code-parser'
import type { AgentToolDefinition } from './types'

export const MAGKY_DISCOVER_TOOL_NAME = 'magky_discover_tools'

export const MAGKY_DISCOVER_TOOL_DEFINITION: AgentToolDefinition = {
  type: 'function',
  function: {
    name: MAGKY_DISCOVER_TOOL_NAME,
    description:
      'Search the full tool catalog (built-in, WebMCP, and MCP) by keyword when a needed tool is not in the current active list. Matched tools become callable immediately.',
    parameters: {
      type: 'object',
      required: ['query'],
      properties: {
        query: {
          type: 'string',
          description: 'Task keywords or capability intent to search for (Chinese or English).',
        },
        limit: {
          type: 'integer',
          description: 'Maximum matching tools to return (default 8, max 16).',
        },
      },
    },
  },
}

export interface DiscoveredToolEntry {
  name: string
  signature: string
  description: string
  score: number
}

/**
 * Search the full tool pool via multilingual BM25 + bilingual catalog aliases.
 */
export function executeMagkyDiscoverTools(
  args: Record<string, unknown>,
  availableTools: readonly AgentToolDefinition[]
):
  | {
      ok: true
      query: string
      totalScanned: number
      returned: number
      discoveredToolNames: string[]
      tools: DiscoveredToolEntry[]
    }
  | { ok: false; error: string } {
  const query = typeof args.query === 'string' ? args.query.trim() : ''
  if (!query) {
    return { ok: false, error: 'query is required for magky_discover_tools.' }
  }
  const rawLimit = typeof args.limit === 'number' && Number.isFinite(args.limit) ? Math.trunc(args.limit) : 8
  const limit = Math.max(1, Math.min(16, rawLimit))

  const candidates = availableTools.filter((tool) => tool.function.name !== MAGKY_DISCOVER_TOOL_NAME)
  if (candidates.length === 0) {
    return { ok: true, query, totalScanned: 0, returned: 0, discoveredToolNames: [], tools: [] }
  }

  const byName = new Map(candidates.map((t) => [t.function.name, t]))
  const items: CapabilityItem[] = candidates.map((tool) => {
    const meta = lookupToolCatalogEntry(tool.function.name)
    return {
      id: `tool:${tool.function.name}`,
      kind: 'tool',
      name: tool.function.name,
      description: tool.function.description || tool.function.name,
      ...(meta ? { aliases: meta.aliases, detail: `${meta.priority} ${meta.tier}` } : {}),
    }
  })

  const ranked = rankCapabilitiesWithBm25(query, items)
  const picked = ranked.filter((entry) => entry.bm25 > 0 || entry.exactNameHit).slice(0, limit)
  const tools: DiscoveredToolEntry[] = picked
    .map((entry) => {
      const def = byName.get(entry.item.name)
      if (!def) return null
      const rawDesc = (def.function.description || '').trim()
      return {
        name: entry.item.name,
        signature: formatCompactToolSignature(def),
        description: rawDesc.length > 180 ? `${rawDesc.slice(0, 179)}…` : rawDesc,
        score: Number(entry.bm25.toFixed(3)),
      }
    })
    .filter((entry): entry is DiscoveredToolEntry => entry !== null)

  return {
    ok: true,
    query,
    totalScanned: candidates.length,
    returned: tools.length,
    discoveredToolNames: tools.map((t) => t.name),
    tools,
  }
}
