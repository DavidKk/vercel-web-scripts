/**
 * Model filtering rule engine supporting whitelists, blacklists, and conflict detection.
 */

import type { ModelFilterOptions } from './types'

/**
 * Check if a specific model identifier is permitted by the filter rules.
 * Blacklist takes precedence over whitelist when conflicts occur.
 * @param model Model identifier to evaluate
 * @param filter Optional whitelist and blacklist rules
 * @returns True if the model is permitted for consumption
 */
export function isModelAllowed(model: string, filter?: ModelFilterOptions): boolean {
  if (!filter) return true

  const normalized = model.trim().toLowerCase()
  if (!normalized) return false

  // Blacklist check (case-insensitive substring or exact match)
  if (filter.blacklist && filter.blacklist.length > 0) {
    const blocked = filter.blacklist.some((pattern) => {
      const p = pattern.trim().toLowerCase()
      if (!p) return false
      return normalized === p || normalized.includes(p)
    })
    if (blocked) return false
  }

  // Whitelist check: if whitelist is specified, model must match at least one entry
  if (filter.whitelist && filter.whitelist.length > 0) {
    const allowed = filter.whitelist.some((pattern) => {
      const p = pattern.trim().toLowerCase()
      if (!p) return false
      return normalized === p || normalized.includes(p)
    })
    return allowed
  }

  return true
}

/**
 * Filter an array of model names, returning only those allowed by the filter.
 * @param models Candidate model identifiers
 * @param filter Optional filter options
 * @returns Filtered array of allowed models
 */
export function filterAllowedModels(models: string[], filter?: ModelFilterOptions): string[] {
  if (!filter) return models
  return models.filter((m) => isModelAllowed(m, filter))
}

/**
 * Find conflicting patterns that appear in both whitelist and blacklist.
 * @param filter Filter options to inspect
 * @returns Array of conflicting model patterns
 */
export function getModelFilterConflicts(filter?: ModelFilterOptions): string[] {
  if (!filter?.whitelist || !filter?.blacklist) return []

  const whiteSet = new Set(filter.whitelist.map((s) => s.trim().toLowerCase()).filter(Boolean))
  const blackPatterns = filter.blacklist.map((s) => s.trim().toLowerCase()).filter(Boolean)

  const conflicts: string[] = []
  for (const bp of blackPatterns) {
    if (whiteSet.has(bp)) {
      conflicts.push(bp)
    }
  }

  return conflicts
}
