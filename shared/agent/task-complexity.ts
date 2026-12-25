/**
 * Provider tier helpers for compact on-device L1 models (Gemini Nano / local ONNX)
 * vs non-compact L2 cloud/gateway models.
 *
 * Keyword/regex-based user-intent classification has been intentionally removed;
 * model selection and escalation are driven by explicit user choice or tool-tier
 * capability boundaries (`tier === 'L1'`), never by prompt keyword heuristics.
 */

import { rankCapabilitiesWithBm25 } from './capability-bm25'
import type { CapabilityItem } from './capability-retrieval-types'
import { AGENT_PRESETS } from './presets'
import { BUILTIN_TOOL_CATALOG, lookupToolCatalogEntry } from './tool-catalog'
import type { AgentProviderType } from './types'

export type TaskComplexityLevel = 'simple' | 'multi_step' | 'complex'

export interface TaskComplexityResult {
  level: TaskComplexityLevel
  reasons: string[]
  /** Always false without an explicit heuristic/keyword intent classifier. */
  recommendUpgrade: boolean
}

export interface UpgradeCandidateModel {
  provider: string
  model?: string
  id?: string
  channelId?: string
  label?: string
  enabled?: boolean
  hasCredentials?: boolean
}

/**
 * Check whether an agent model config has usable credentials (including vault-sanitized `hasApiKey: true` in page world).
 * @param config Ephemeral model config or partial descriptor
 * @returns True when the profile can execute requests
 */
export function hasProfileCredentials(config?: { provider?: string | null; apiKey?: string | null; hasApiKey?: boolean | null } | null): boolean {
  if (!config) return false
  const provider = (config.provider ?? '').trim() as AgentProviderType
  if (provider && Object.prototype.hasOwnProperty.call(AGENT_PRESETS, provider) && AGENT_PRESETS[provider].requiresKey === false) {
    return true
  }
  return config.hasApiKey === true || Boolean(config.apiKey?.trim())
}

/**
 * Whether a provider runs as a compact on-device L1 model (`browser-ai` or `browser-local`).
 */
export function isCompactAgentProvider(provider: string | null | undefined): boolean {
  return provider === 'browser-ai' || provider === 'browser-local'
}

/**
 * Return a neutral classification with zero keyword/regex intent matching.
 */
export function classifyTaskComplexity(rawPrompt: string): TaskComplexityResult {
  void rawPrompt
  return { level: 'simple', reasons: [], recommendUpgrade: false }
}

/**
 * Pick the first usable non-compact (cloud or Ollama) model candidate for upgrade suggestion.
 */
export function findRecommendedUpgradeModel<T extends UpgradeCandidateModel>(candidates: readonly T[]): T | null {
  for (const item of candidates) {
    if (isCompactAgentProvider(item.provider)) continue
    if (item.enabled === false) continue
    if (item.hasCredentials === false) continue
    return item
  }
  return null
}

/**
 * Upgrade suggestion entry point kept for UI compatibility.
 * Returns `null` because keyword-based user-intent detection is disabled.
 */
export function shouldSuggestModelUpgrade<T extends UpgradeCandidateModel>(params: {
  prompt: string
  currentProvider: string | null | undefined
  candidates: readonly T[]
}): { assessment: TaskComplexityResult; targetModel: T } | null {
  void params
  return null
}

const CATALOG_CAPABILITY_ITEMS: readonly CapabilityItem[] = BUILTIN_TOOL_CATALOG.map((entry) => ({
  id: `tool:${entry.name}`,
  kind: 'tool',
  name: entry.name,
  description: entry.aliases.join(' '),
  aliases: entry.aliases,
  detail: `${entry.priority} ${entry.tier}`,
}))

/**
 * Detect whether a user query maps primarily to L2-only capabilities in `BUILTIN_TOOL_CATALOG`
 * via BM25 capability retrieval (pure tool-tier boundary detection, zero prompt regex heuristics).
 * @param prompt Raw user query text
 * @returns Top-ranked L2 tool names when the #1 retrieved tool is `tier === 'L2'`, else empty array
 */
export function detectPrunedL2CapabilityBoundary(prompt: string): string[] {
  const clean = prompt.trim()
  if (!clean) return []
  const ranked = rankCapabilitiesWithBm25(clean, CATALOG_CAPABILITY_ITEMS)
  const top = ranked[0]
  if (!top || top.bm25 <= 0) return []
  const topMeta = lookupToolCatalogEntry(top.item.name)
  if (!topMeta || topMeta.tier !== 'L2') return []

  const l2Tools: string[] = []
  for (const hit of ranked.slice(0, 3)) {
    if (hit.bm25 <= 0) break
    const meta = lookupToolCatalogEntry(hit.item.name)
    if (meta?.tier === 'L2') {
      l2Tools.push(hit.item.name)
    }
  }
  return l2Tools
}

/**
 * Suggest upgrading from a compact on-device L1 model to a configured L2 model when
 * BM25 capability retrieval ranks an L2-only tool at #1 for the request.
 * @param params Current prompt, active provider, and available model candidates
 * @returns Upgrade recommendation and target L2 model, or null when L1 suffices or already on L2
 */
export function suggestUpgradeByToolTierBoundary<T extends UpgradeCandidateModel>(params: {
  prompt: string
  currentProvider: string | null | undefined
  candidates: readonly T[]
}): { assessment: TaskComplexityResult; targetModel: T; topL2Tools: string[] } | null {
  if (!isCompactAgentProvider(params.currentProvider)) return null
  const targetModel = findRecommendedUpgradeModel(params.candidates)
  if (!targetModel) return null
  const topL2Tools = detectPrunedL2CapabilityBoundary(params.prompt)
  if (topL2Tools.length === 0) return null
  return {
    assessment: {
      level: 'complex',
      reasons: topL2Tools,
      recommendUpgrade: true,
    },
    targetModel,
    topL2Tools,
  }
}
