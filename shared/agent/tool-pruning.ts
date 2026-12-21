/**
 * Adaptive tool pruning & oversized-description compaction modeled after YGGIT's
 * `lib/agent/tool-pruning.ts` and `lib/agent/turn-context-strategy.ts`.
 *
 * Strategy:
 * - Sufficient context (non-compact model AND `<= 24` tools): passthrough (still caps huge descriptions).
 * - Compact/on-device model OR oversized catalog (`> 24` tools):
 *     1. CORE_ANCHOR_TOOLS (navigation, theme, popup dismiss, discovery)
 *     2. Matched Skill-declared tools
 *     3. Dynamically discovered tools (`magky_discover_tools`)
 *     4. Hybrid BM25 + Granite 97M INT8 top-K fill up to budget (`maxTools`)
 */

import { rankCapabilitiesHybridAsync } from './capability-retrieval'
import type { CapabilityItem } from './capability-retrieval-types'
import { lookupToolCatalogEntry } from './tool-catalog'
import { MAGKY_DISCOVER_TOOL_NAME } from './tool-discovery'
import type { AgentChatMessage, AgentToolDefinition } from './types'

export const TOOL_PRUNING_THRESHOLD = 24
export const DEFAULT_MAX_TOOL_DESC_CHARS = 220
export const DEFAULT_MAX_PARAM_DESC_CHARS = 80

export const CORE_ANCHOR_TOOLS = new Set<string>([
  MAGKY_DISCOVER_TOOL_NAME,
  'app_navigate',
  'app_set_theme',
  'tabs_manage',
  'page_navigate',
  'mm_nav_get_state',
  'mm_nav_goto',
  'mm_ui_set_theme',
  'mm_page_tools_list',
  'popup_detect',
  'popup_dismiss',
])

function truncateText(text: string | undefined, maxChars: number): string {
  const clean = (text ?? '').trim()
  if (clean.length <= maxChars) return clean
  return `${clean.slice(0, Math.max(0, maxChars - 1))}…`
}

/**
 * Cap oversized tool & parameter descriptions so verbose MCP schemas cannot blow context budgets.
 */
export function compactToolDefinition(
  tool: AgentToolDefinition,
  maxDescChars = DEFAULT_MAX_TOOL_DESC_CHARS,
  maxParamDescChars = DEFAULT_MAX_PARAM_DESC_CHARS
): AgentToolDefinition {
  const fn = tool.function
  const nextDesc = truncateText(fn.description, maxDescChars)
  const rawParams = fn.parameters as { properties?: Record<string, Record<string, unknown>>; [k: string]: unknown } | undefined
  if (!rawParams?.properties || typeof rawParams.properties !== 'object') {
    return nextDesc === fn.description ? tool : { ...tool, function: { ...fn, description: nextDesc } }
  }

  let changed = nextDesc !== fn.description
  const nextProps: Record<string, Record<string, unknown>> = {}
  for (const [key, prop] of Object.entries(rawParams.properties)) {
    if (prop && typeof prop === 'object' && typeof prop.description === 'string' && prop.description.length > maxParamDescChars) {
      changed = true
      nextProps[key] = { ...prop, description: truncateText(prop.description, maxParamDescChars) }
    } else {
      nextProps[key] = prop
    }
  }
  if (!changed) return tool
  return {
    ...tool,
    function: {
      ...fn,
      description: nextDesc,
      parameters: { ...rawParams, properties: nextProps },
    },
  }
}

/**
 * Extract recent user-only messages for intent inheritance (skips verbose JSON tool outputs,
 * matching YGGIT's `buildRecentContextText`).
 */
export function buildRecentUserContextText(history?: readonly AgentChatMessage[], limit = 6): string {
  if (!history || history.length === 0) return ''
  return history
    .slice(-limit)
    .filter((msg) => msg.role === 'user' && typeof msg.content === 'string' && msg.content.trim().length > 0)
    .map((msg) => (msg.content ?? '').trim().slice(0, 240))
    .join('\n')
}

export interface SelectActiveToolsResult {
  tools: AgentToolDefinition[]
  pruned: boolean
  usedEmbedding: boolean
  totalAvailable: number
}

/**
 * Select active tools for the current turn using YGGIT's budget-adaptive union strategy.
 */
export async function selectActiveToolsAsync(params: {
  query: string
  availableTools: readonly AgentToolDefinition[]
  isCompactModel?: boolean
  history?: readonly AgentChatMessage[]
  maxTools?: number
  pinnedToolNames?: ReadonlySet<string>
  discoveredToolNames?: ReadonlySet<string>
  embedTexts?: (texts: string[]) => Promise<number[][] | null>
}): Promise<SelectActiveToolsResult> {
  const { query, availableTools, isCompactModel = false, history, pinnedToolNames, discoveredToolNames, embedTexts } = params
  const maxTools = params.maxTools ?? (isCompactModel ? 10 : TOOL_PRUNING_THRESHOLD)

  if (!isCompactModel && availableTools.length <= TOOL_PRUNING_THRESHOLD) {
    return {
      tools: availableTools.map((t) => compactToolDefinition(t)),
      pruned: false,
      usedEmbedding: false,
      totalAvailable: availableTools.length,
    }
  }

  const byName = new Map(availableTools.map((t) => [t.function.name, t]))
  const pickedNames = new Set<string>()
  const addIfPresent = (name: string) => {
    if (byName.has(name)) pickedNames.add(name)
  }

  // 1. Core anchor tools (always available for navigation, theme, popup dismissal, discovery).
  for (const anchor of CORE_ANCHOR_TOOLS) {
    addIfPresent(anchor)
  }
  // 2. Skill-linked / caller-pinned tools.
  if (pinnedToolNames) {
    for (const name of pinnedToolNames) addIfPresent(name)
  }
  // 3. Tools dynamically unlocked via `magky_discover_tools`.
  if (discoveredToolNames) {
    for (const name of discoveredToolNames) addIfPresent(name)
  }

  // 4. Hybrid BM25 + Granite 97M INT8 retrieval over remaining tools.
  const combinedQuery = [query.trim(), buildRecentUserContextText(history)].filter(Boolean).join('\n')
  const items: CapabilityItem[] = availableTools.map((tool) => {
    const meta = lookupToolCatalogEntry(tool.function.name)
    return {
      id: `tool:${tool.function.name}`,
      kind: 'tool',
      name: tool.function.name,
      description: tool.function.description || tool.function.name,
      ...(meta ? { aliases: meta.aliases, detail: `${meta.priority} ${meta.tier}` } : {}),
    }
  })

  const retrieved = await rankCapabilitiesHybridAsync({
    query: combinedQuery || query,
    items,
    topK: Math.max(maxTools, 12),
    deps: embedTexts ? { embedTexts } : undefined,
  })

  for (const item of retrieved.items) {
    if (pickedNames.size >= maxTools) break
    addIfPresent(item.name)
  }

  const maxDesc = isCompactModel ? 140 : DEFAULT_MAX_TOOL_DESC_CHARS
  const maxParam = isCompactModel ? 50 : DEFAULT_MAX_PARAM_DESC_CHARS
  const selected = availableTools.filter((t) => pickedNames.has(t.function.name)).map((t) => compactToolDefinition(t, maxDesc, maxParam))

  return {
    tools: selected,
    pruned: selected.length < availableTools.length,
    usedEmbedding: retrieved.usedEmbedding,
    totalAvailable: availableTools.length,
  }
}
