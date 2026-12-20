/**
 * Page-level WebMCP tool builders for `/settings/rules`, `/settings/rules/new`, and `/settings/rules/[id]`.
 * Modeled after YGGIT's `usePageWebMcp` + `getContext()` ref pattern.
 */

import type { WebMcpToolDefinition } from '@/initializer/webmcp'
import { inferRuleTargetType, type RuleConfig, type RuleTargetType } from '@/services/tampermonkey/types'

export interface RulesListWebMcpContext {
  rules: RuleConfig[]
  setRules: (next: RuleConfig[]) => void
  navigate: (href: string) => void
  notifySuccess: (message: string) => void
  notifyError: (message: string) => void
}

export interface RuleEditorWebMcpContext {
  mode: 'create' | 'edit'
  ruleId: string | null
  targetType: RuleTargetType
  wildcard: string
  script: string
  availableScripts: string[]
  availableSkills: string[]
  setTargetType: (next: RuleTargetType) => void
  setWildcard: (next: string) => void
  setScript: (next: string) => void
  submit: () => Promise<{ ok: boolean; message?: string }>
  deleteCurrent: () => Promise<{ ok: boolean; message?: string }>
  navigateBack: () => void
}

function webMcpError(code: string, message: string) {
  return { ok: false as const, error: { code, message } }
}

/**
 * Build WebMCP tools for the read-only rules list page (`/settings/rules`).
 */
export function buildRulesListWebMcpTools(getContext: () => RulesListWebMcpContext | null): WebMcpToolDefinition[] {
  return [
    {
      name: 'mm_rules_list',
      description: 'List all URL matching rules currently shown on /settings/rules.',
      annotations: { readOnlyHint: true },
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      execute() {
        const ctx = getContext()
        if (!ctx) return webMcpError('context_stale', 'The URL Rules page is not active.')
        const count = ctx.rules.length
        return {
          ok: true,
          total: count,
          summary: `${count} ${count === 1 ? 'rule' : 'rules'}. Add button: "添加规则" (top-right, tool: mm_rules_open_create).`,
          rules: ctx.rules,
        }
      },
    },
    {
      name: 'mm_rules_refresh',
      description: 'Reload URL matching rules from the server (GET /api/settings/rules) and update the UI.',
      annotations: { readOnlyHint: true },
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      async execute() {
        const ctx = getContext()
        if (!ctx) return webMcpError('context_stale', 'The URL Rules page is not active.')
        const res = await fetch('/api/settings/rules', { cache: 'no-store' })
        const json = (await res.json().catch(() => null)) as { message?: string; data?: { rules?: RuleConfig[] } } | null
        if (!res.ok || !Array.isArray(json?.data?.rules)) {
          return webMcpError('request_failed', json?.message || `HTTP ${res.status}`)
        }
        ctx.setRules(json.data.rules)
        return { ok: true, total: json.data.rules.length, rules: json.data.rules }
      },
    },
    {
      name: 'mm_rules_create',
      description: 'Create a new URL matching rule via POST /api/settings/rules and refresh the list immediately.',
      annotations: { readOnlyHint: false },
      inputSchema: {
        type: 'object',
        properties: {
          wildcard: { type: 'string', description: 'URL wildcard pattern (e.g. https://example.com/*).' },
          script: { type: 'string', description: 'Target filename (script .ts/.js or skill *.skill.md).' },
          targetType: { type: 'string', enum: ['script', 'skill'], description: 'Target kind; inferred from *.skill.md if omitted.' },
        },
        required: ['wildcard', 'script'],
        additionalProperties: false,
      },
      async execute(input) {
        const ctx = getContext()
        if (!ctx) return webMcpError('context_stale', 'The URL Rules page is not active.')
        const wildcard = typeof input?.wildcard === 'string' ? input.wildcard.trim() : ''
        const script = typeof input?.script === 'string' ? input.script.trim() : ''
        const targetType = input?.targetType === 'skill' || input?.targetType === 'script' ? input.targetType : inferRuleTargetType({ script })
        if (!wildcard || !script) return webMcpError('invalid_input', 'Both wildcard and script are required.')
        const res = await fetch('/api/settings/rules', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ wildcard, script, targetType }),
        })
        const json = (await res.json().catch(() => null)) as { message?: string; data?: { rule?: RuleConfig; rules?: RuleConfig[] } } | null
        if (!res.ok || !json?.data?.rule) {
          const msg = json?.message || `HTTP ${res.status}`
          ctx.notifyError(msg)
          return webMcpError('request_failed', msg)
        }
        if (Array.isArray(json.data.rules)) ctx.setRules(json.data.rules)
        ctx.notifySuccess(`Created rule: ${json.data.rule.wildcard}`)
        return { ok: true, rule: json.data.rule, total: json.data.rules?.length ?? ctx.rules.length + 1 }
      },
    },
    {
      name: 'mm_rules_update',
      description: 'Update an existing URL matching rule by id via PATCH /api/settings/rules and refresh the list.',
      annotations: { readOnlyHint: false },
      inputSchema: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'Rule id from mm_rules_list.' },
          wildcard: { type: 'string', description: 'Updated URL wildcard pattern.' },
          script: { type: 'string', description: 'Updated target script or skill filename.' },
          targetType: { type: 'string', enum: ['script', 'skill'], description: 'Updated target kind.' },
        },
        required: ['id'],
        additionalProperties: false,
      },
      async execute(input) {
        const ctx = getContext()
        if (!ctx) return webMcpError('context_stale', 'The URL Rules page is not active.')
        const id = typeof input?.id === 'string' ? input.id.trim() : ''
        const target = ctx.rules.find((r) => r.id === id)
        if (!id || !target) return webMcpError('not_found', `Rule "${id}" was not found.`)
        const wildcard = typeof input?.wildcard === 'string' ? input.wildcard.trim() : target.wildcard
        const script = typeof input?.script === 'string' ? input.script.trim() : target.script
        const targetType = input?.targetType === 'skill' || input?.targetType === 'script' ? input.targetType : inferRuleTargetType({ script, targetType: target.targetType })
        if (!wildcard || !script) return webMcpError('invalid_input', 'Both wildcard and script must be non-empty.')
        const res = await fetch('/api/settings/rules', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id, wildcard, script, targetType }),
        })
        const json = (await res.json().catch(() => null)) as { message?: string; data?: { rule?: RuleConfig; rules?: RuleConfig[] } } | null
        if (!res.ok || !json?.data?.rule) {
          const msg = json?.message || `HTTP ${res.status}`
          ctx.notifyError(msg)
          return webMcpError('request_failed', msg)
        }
        if (Array.isArray(json.data.rules)) ctx.setRules(json.data.rules)
        ctx.notifySuccess(`Updated rule: ${json.data.rule.wildcard}`)
        return { ok: true, rule: json.data.rule }
      },
    },
    {
      name: 'mm_rules_delete',
      description: 'Delete a URL matching rule by id via DELETE /api/settings/rules and refresh the list.',
      annotations: { readOnlyHint: false },
      inputSchema: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'Rule id from mm_rules_list.' },
        },
        required: ['id'],
        additionalProperties: false,
      },
      async execute(input) {
        const ctx = getContext()
        if (!ctx) return webMcpError('context_stale', 'The URL Rules page is not active.')
        const id = typeof input?.id === 'string' ? input.id.trim() : ''
        if (!id) return webMcpError('invalid_input', 'id is required.')
        const res = await fetch(`/api/settings/rules?id=${encodeURIComponent(id)}`, { method: 'DELETE' })
        const json = (await res.json().catch(() => null)) as { message?: string; data?: { rules?: RuleConfig[] } } | null
        if (!res.ok) {
          const msg = json?.message || `HTTP ${res.status}`
          ctx.notifyError(msg)
          return webMcpError('request_failed', msg)
        }
        if (Array.isArray(json?.data?.rules)) ctx.setRules(json.data.rules)
        else ctx.setRules(ctx.rules.filter((r) => r.id !== id))
        ctx.notifySuccess('Rule deleted.')
        return { ok: true, deletedId: id }
      },
    },
    {
      name: 'mm_rules_open_create',
      description: 'Navigate to /settings/rules/new to open the rule creation form, optionally pre-filling wildcard, script, or targetType.',
      annotations: { readOnlyHint: false },
      inputSchema: {
        type: 'object',
        properties: {
          wildcard: { type: 'string', description: 'Optional URL wildcard pattern to pre-fill (e.g. *://example.com/*).' },
          script: { type: 'string', description: 'Optional script or skill filename to pre-fill.' },
          targetType: { type: 'string', enum: ['script', 'skill'], description: 'Optional target type to pre-fill.' },
        },
        additionalProperties: false,
      },
      execute(input) {
        const ctx = getContext()
        if (!ctx) return webMcpError('context_stale', 'The URL Rules page is not active.')
        const params = new URLSearchParams()
        const prefilledFields: string[] = []
        const wildcard = typeof input?.wildcard === 'string' ? input.wildcard.trim() : ''
        const script = typeof input?.script === 'string' ? input.script.trim() : ''
        const targetType = input?.targetType === 'script' || input?.targetType === 'skill' ? input.targetType : ''
        if (wildcard) {
          params.set('wildcard', wildcard)
          prefilledFields.push('wildcard')
        }
        if (script) {
          params.set('script', script)
          prefilledFields.push('script')
        }
        if (targetType) {
          params.set('targetType', targetType)
          prefilledFields.push('targetType')
        }
        const qs = params.toString()
        const href = qs ? `/settings/rules/new?${qs}` : '/settings/rules/new'
        ctx.navigate(href)
        return prefilledFields.length > 0
          ? { ok: true, href, prefilledFields, wildcard: wildcard || undefined, script: script || undefined, targetType: targetType || undefined }
          : { ok: true, href, nextStep: 'Page opened; NO fields are filled yet. Call mm_rule_editor_set_fields to fill them.' }
      },
    },
    {
      name: 'mm_rules_open_edit',
      description: 'Navigate to /settings/rules/[id] to inspect or edit a rule.',
      annotations: { readOnlyHint: false },
      inputSchema: {
        type: 'object',
        properties: { id: { type: 'string', description: 'Rule id from mm_rules_list.' } },
        required: ['id'],
        additionalProperties: false,
      },
      execute(input) {
        const ctx = getContext()
        if (!ctx) return webMcpError('context_stale', 'The URL Rules page is not active.')
        const id = typeof input?.id === 'string' ? input.id.trim() : ''
        if (!id || !ctx.rules.some((r) => r.id === id)) {
          return webMcpError('not_found', `Rule "${id}" was not found.`)
        }
        const href = `/settings/rules/${encodeURIComponent(id)}`
        ctx.navigate(href)
        return { ok: true, href }
      },
    },
  ]
}

/**
 * Build WebMCP tools for the rule create/edit form (`/settings/rules/new` and `/settings/rules/[id]`).
 */
export function buildRuleEditorWebMcpTools(getContext: () => RuleEditorWebMcpContext | null): WebMcpToolDefinition[] {
  return [
    {
      name: 'mm_rule_editor_get_state',
      description: 'Inspect the current URL rule editor form fields and available scripts.',
      annotations: { readOnlyHint: true },
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      execute() {
        const ctx = getContext()
        if (!ctx) return webMcpError('context_stale', 'The rule editor form is not active.')
        return {
          ok: true,
          mode: ctx.mode,
          ruleId: ctx.ruleId,
          targetType: ctx.targetType,
          wildcard: ctx.wildcard,
          script: ctx.script,
          availableScripts: ctx.availableScripts,
          availableSkills: ctx.availableSkills,
        }
      },
    },
    {
      name: 'mm_rule_editor_set_fields',
      description: 'Fill target type (script/skill), wildcard pattern, and/or target filename in the rule editor form.',
      annotations: { readOnlyHint: false },
      inputSchema: {
        type: 'object',
        properties: {
          targetType: { type: 'string', enum: ['script', 'skill'], description: 'Rule target kind.' },
          wildcard: { type: 'string', description: 'URL wildcard pattern.' },
          script: { type: 'string', description: 'Target script or skill filename.' },
        },
        additionalProperties: false,
      },
      execute(input) {
        const ctx = getContext()
        if (!ctx) return webMcpError('context_stale', 'The rule editor form is not active.')
        if (input?.targetType === 'script' || input?.targetType === 'skill') ctx.setTargetType(input.targetType)
        if (typeof input?.wildcard === 'string') ctx.setWildcard(input.wildcard)
        if (typeof input?.script === 'string') ctx.setScript(input.script)
        return {
          ok: true,
          targetType: input?.targetType === 'script' || input?.targetType === 'skill' ? input.targetType : ctx.targetType,
          wildcard: typeof input?.wildcard === 'string' ? input.wildcard : ctx.wildcard,
          script: typeof input?.script === 'string' ? input.script : ctx.script,
        }
      },
    },
    {
      name: 'mm_rule_editor_submit',
      description: 'Submit the current rule editor form (creates or updates the rule in Turso).',
      annotations: { readOnlyHint: false },
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      async execute() {
        const ctx = getContext()
        if (!ctx) return webMcpError('context_stale', 'The rule editor form is not active.')
        return ctx.submit()
      },
    },
    {
      name: 'mm_rule_editor_delete',
      description: 'Delete the rule currently open in edit mode.',
      annotations: { readOnlyHint: false },
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      async execute() {
        const ctx = getContext()
        if (!ctx) return webMcpError('context_stale', 'The rule editor form is not active.')
        if (ctx.mode !== 'edit' || !ctx.ruleId) {
          return webMcpError('invalid_mode', 'Delete is only available when editing an existing rule.')
        }
        return ctx.deleteCurrent()
      },
    },
    {
      name: 'mm_rule_editor_back',
      description: 'Navigate back to the /settings/rules list page.',
      annotations: { readOnlyHint: false },
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      execute() {
        const ctx = getContext()
        if (!ctx) return webMcpError('context_stale', 'The rule editor form is not active.')
        ctx.navigateBack()
        return { ok: true, href: '/settings/rules' }
      },
    },
  ]
}
