/**
 * Provider tier helpers for compact on-device L1 models (Gemini Nano / local ONNX)
 * vs non-compact L2 cloud/gateway models.
 *
 * Keyword/regex-based user-intent classification has been intentionally removed;
 * model selection and escalation are driven by explicit user choice or tool-tier
 * capability boundaries (`tier === 'L1'`), never by prompt keyword heuristics.
 */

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
