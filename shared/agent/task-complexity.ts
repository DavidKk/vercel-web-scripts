/**
 * Zero-token (<1ms) task complexity classifier for routing/recommendation between
 * compact on-device L1 models (Gemini Nano / local ONNX) and configured L2 cloud models.
 */

export type TaskComplexityLevel = 'simple' | 'multi_step' | 'complex'

export interface TaskComplexityResult {
  level: TaskComplexityLevel
  reasons: string[]
  /** True when a compact on-device model is likely underpowered for this request. */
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

const COMPLEX_PATTERNS: Array<{ re: RegExp; reason: string }> = [
  { re: /(写|编写|创建|生成|新增|修改|更新|重构|调试|修复).{0,10}(脚本|代码|skill|技能|规则|插件|组件|函数|接口)/i, reason: 'authoring' },
  { re: /(create|write|build|generate|modify|update|refactor|debug|fix).{0,16}(script|code|skill|rule|plugin|userscript|component|bug)/i, reason: 'authoring' },
  { re: /(监听.{0,12}(脚本|dom|变化|视频)|mutationobserver|自动点赞|自动回复|自动化脚本)/i, reason: 'automation_script' },
  { re: /(根因|原因分析|架构设计|方案设计|系统设计|性能优化|对比分析|深度分析)/i, reason: 'deep_analysis' },
  { re: /(root cause|architecture|design a |performance audit|compare .* in detail|deep dive)/i, reason: 'deep_analysis' },
]

const MULTI_STEP_PATTERNS: Array<{ re: RegExp; reason: string }> = [
  { re: /(先.{1,24}(再|然后|接着)|如果.{1,24}(就|则|否则)|找到.{1,24}(并|然后|再)|查(看|找).{1,24}(切过去|切换|打开|修改))/i, reason: 'conditional_or_chain' },
  { re: /(first .{1,32} then|if .{1,32} (then|otherwise)|and then |after that |switch to .* and |find .* and )/i, reason: 'conditional_or_chain' },
  { re: /(并且|同时|顺便).{1,20}(打开|切换|创建|修改|删除|启用|禁用|设置|发送|跳转)/i, reason: 'multiple_actions' },
  { re: /(第[一二三123]个.{0,12}(状态|修改|删除|切换|打开|启用|禁用))/i, reason: 'lookup_and_inspect' },
]

/**
 * Whether a provider runs as a compact on-device L1 model (`browser-ai` or `browser-local`).
 */
export function isCompactAgentProvider(provider: string | null | undefined): boolean {
  return provider === 'browser-ai' || provider === 'browser-local'
}

/**
 * Classify prompt complexity synchronously with zero model/token cost.
 */
export function classifyTaskComplexity(rawPrompt: string): TaskComplexityResult {
  const prompt = rawPrompt.trim()
  if (!prompt) {
    return { level: 'simple', reasons: [], recommendUpgrade: false }
  }

  const reasons: string[] = []
  for (const rule of COMPLEX_PATTERNS) {
    if (rule.re.test(prompt) && !reasons.includes(rule.reason)) {
      reasons.push(rule.reason)
    }
  }
  if (reasons.length > 0) {
    return { level: 'complex', reasons, recommendUpgrade: true }
  }

  for (const rule of MULTI_STEP_PATTERNS) {
    if (rule.re.test(prompt) && !reasons.includes(rule.reason)) {
      reasons.push(rule.reason)
    }
  }

  const clauseSeparators = (prompt.match(/[；;。\n]/g) ?? []).length
  if (prompt.length >= 160 && clauseSeparators >= 2) {
    reasons.push('long_multi_clause')
    return { level: 'complex', reasons, recommendUpgrade: true }
  }

  if (reasons.length > 0) {
    return { level: 'multi_step', reasons, recommendUpgrade: true }
  }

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
 * Decide whether to show a non-blocking upgrade countdown banner before running a turn.
 * Returns `null` when current model is already L2, task is simple, or no upgrade candidate exists.
 */
export function shouldSuggestModelUpgrade<T extends UpgradeCandidateModel>(params: {
  prompt: string
  currentProvider: string | null | undefined
  candidates: readonly T[]
}): { assessment: TaskComplexityResult; targetModel: T } | null {
  if (!isCompactAgentProvider(params.currentProvider)) {
    return null
  }
  const assessment = classifyTaskComplexity(params.prompt)
  if (!assessment.recommendUpgrade) {
    return null
  }
  const targetModel = findRecommendedUpgradeModel(params.candidates)
  if (!targetModel) {
    return null
  }
  return { assessment, targetModel }
}
