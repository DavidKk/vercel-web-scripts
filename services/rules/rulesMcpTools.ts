/**
 * HTTP MCP tools for managing URL matching rules stored in Turso `user_settings`.
 */

import { z } from 'zod'

import { getRules, updateRules } from '@/app/actions/tampermonkey'
import { type Tool, tool } from '@/initializer/mcp/tool'
import { inferRuleTargetType, isRuleTargetType, type RuleConfig } from '@/services/tampermonkey/types'

/**
 * Build the HTTP MCP tool map for URL matching rules CRUD.
 */
export function buildRulesMcpToolsMap(): Map<string, Tool> {
  const list = tool('rules_list', 'List all URL matching rules stored in Turso user_settings.', z.object({}), async () => {
    const rules = await getRules()
    return { ok: true as const, total: rules.length, rules }
  })

  const create = tool(
    'rules_create',
    'Create a new URL matching rule mapping a wildcard pattern to a managed script or skill filename.',
    z.object({
      wildcard: z.string().min(1).describe('URL wildcard pattern, e.g. https://example.com/*'),
      script: z.string().min(1).describe('Target filename (script .ts/.js or skill *.skill.md)'),
      targetType: z.enum(['script', 'skill']).optional().describe('Target kind; inferred from *.skill.md if omitted'),
    }),
    async ({ wildcard, script, targetType }) => {
      const cleanWildcard = wildcard.trim()
      const cleanScript = script.trim()
      if (!cleanWildcard || !cleanScript) {
        return { ok: false as const, error: 'wildcard and script must be non-empty.' }
      }
      const existing = await getRules()
      const resolvedType = isRuleTargetType(targetType) ? targetType : inferRuleTargetType({ script: cleanScript })
      const rule: RuleConfig = { id: crypto.randomUUID(), wildcard: cleanWildcard, script: cleanScript, targetType: resolvedType }
      const next = [...existing, rule]
      await updateRules(next)
      return { ok: true as const, rule, total: next.length }
    }
  )

  const update = tool(
    'rules_update',
    'Update an existing URL matching rule by its id.',
    z.object({
      id: z.string().min(1).describe('Rule id returned by rules_list'),
      wildcard: z.string().min(1).optional().describe('Updated URL wildcard pattern'),
      script: z.string().min(1).optional().describe('Updated target script or skill filename'),
      targetType: z.enum(['script', 'skill']).optional().describe('Updated target kind'),
    }),
    async ({ id, wildcard, script, targetType }) => {
      const existing = await getRules()
      const index = existing.findIndex((r) => r.id === id)
      if (index < 0) {
        return { ok: false as const, error: `Rule "${id}" not found.` }
      }
      const current = existing[index]
      const nextScript = script !== undefined ? script.trim() : current.script
      const updated: RuleConfig = {
        id: current.id,
        wildcard: wildcard !== undefined ? wildcard.trim() : current.wildcard,
        script: nextScript,
        targetType: isRuleTargetType(targetType) ? targetType : inferRuleTargetType({ script: nextScript, targetType: current.targetType }),
      }
      if (!updated.wildcard || !updated.script) {
        return { ok: false as const, error: 'wildcard and script must be non-empty.' }
      }
      const next = existing.map((r, i) => (i === index ? updated : r))
      await updateRules(next)
      return { ok: true as const, rule: updated, total: next.length }
    }
  )

  const del = tool(
    'rules_delete',
    'Delete a URL matching rule by its id.',
    z.object({
      id: z.string().min(1).describe('Rule id to delete'),
    }),
    async ({ id }) => {
      const existing = await getRules()
      const next = existing.filter((r) => r.id !== id)
      if (next.length === existing.length) {
        return { ok: false as const, error: `Rule "${id}" not found.` }
      }
      await updateRules(next)
      return { ok: true as const, deletedId: id, total: next.length }
    }
  )

  const replaceAll = tool(
    'rules_replace_all',
    'Replace the entire URL matching rules list atomically.',
    z.object({
      rules: z.array(
        z.object({
          id: z.string().optional(),
          wildcard: z.string().min(1),
          script: z.string().min(1),
          targetType: z.enum(['script', 'skill']).optional(),
        })
      ),
    }),
    async ({ rules }) => {
      const normalized: RuleConfig[] = rules.map((r) => ({
        id: r.id?.trim() || crypto.randomUUID(),
        wildcard: r.wildcard.trim(),
        script: r.script.trim(),
        targetType: isRuleTargetType(r.targetType) ? r.targetType : inferRuleTargetType({ script: r.script }),
      }))
      await updateRules(normalized)
      return { ok: true as const, total: normalized.length, rules: normalized }
    }
  )

  return new Map([
    [list.name, list],
    [create.name, create],
    [update.name, update],
    [del.name, del],
    [replaceAll.name, replaceAll],
  ])
}
