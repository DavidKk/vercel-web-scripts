export type RuleTargetType = 'script' | 'skill'

export interface RuleConfig {
  id: string
  wildcard: string
  /** Target filename (`.ts/.js` script or `*.skill.md` skill). Kept as `script` for backward compatibility. */
  script: string
  /** Target kind; optional for legacy rows (inferred from `*.skill.md` suffix when absent). */
  targetType?: RuleTargetType
}

export function isRuleTargetType(value: unknown): value is RuleTargetType {
  return value === 'script' || value === 'skill'
}

export function inferRuleTargetType(rule: Pick<RuleConfig, 'script' | 'targetType'>): RuleTargetType {
  if (isRuleTargetType(rule.targetType)) {
    return rule.targetType
  }
  return /\.skill\.md$/i.test(rule.script.trim()) ? 'skill' : 'script'
}

export function isRuleConfig(rule: any): rule is RuleConfig {
  if (!rule) {
    return false
  }
  const hasValidType = rule.targetType === undefined || isRuleTargetType(rule.targetType)
  return typeof rule.id === 'string' && typeof rule.wildcard === 'string' && typeof rule.script === 'string' && hasValidType
}
