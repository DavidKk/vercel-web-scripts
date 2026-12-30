import type { NextRequest } from 'next/server'
import { NextResponse } from 'next/server'

import { getRules, updateRules } from '@/app/actions/tampermonkey'
import { authorizeWorkspaceReadIntegration, authorizeWorkspaceWriteIntegration } from '@/services/auth/integrationAuth'
import { inferRuleTargetType, isRuleConfig, isRuleTargetType, type RuleConfig } from '@/services/tampermonkey/types'

export const dynamic = 'force-dynamic'

function normalizeRuleWildcardInput(raw: string): string {
  const trimmed = raw.trim()
  const tripleSlash = /^(\*|https?):\/\/\/(.*)$/i.exec(trimmed)
  return tripleSlash ? `${tripleSlash[1]}://*/${tripleSlash[2]}` : trimmed
}

/**
 * GET /api/settings/rules — fetch URL matching rules stored in Turso `user_settings`.
 */
export async function GET(request: NextRequest) {
  if (!(await authorizeWorkspaceReadIntegration(request, 'settings:read'))) {
    return NextResponse.json({ code: 401, message: 'Authentication required.', data: null }, { status: 401 })
  }
  const rules = await getRules()
  return NextResponse.json({ code: 0, message: 'ok', data: { rules } })
}

/**
 * PUT /api/settings/rules — replace all URL matching rules in Turso `user_settings`.
 */
export async function PUT(request: NextRequest) {
  const auth = await authorizeWorkspaceWriteIntegration(request, 'settings:write')
  if (!auth.allowed || !auth.ctx.userId || auth.ctx.source === 'legacy_header') {
    const status = auth.allowed ? 401 : auth.status
    const message = auth.allowed ? 'Authentication required.' : auth.message
    return NextResponse.json({ code: status, message, data: null }, { status })
  }
  const ctx = auth.ctx

  const body = (await request.json().catch(() => null)) as { rules?: unknown } | null
  if (!body || !Array.isArray(body.rules)) {
    return NextResponse.json({ code: 400, message: 'rules array is required.', data: null }, { status: 400 })
  }

  const valid = body.rules.filter(isRuleConfig).map((r) => ({
    id: r.id.trim() || crypto.randomUUID(),
    wildcard: normalizeRuleWildcardInput(r.wildcard),
    script: r.script.trim(),
    targetType: inferRuleTargetType(r),
  }))

  try {
    await updateRules(valid, ctx.userId)
    return NextResponse.json({ code: 0, message: 'Rules saved.', data: { rules: valid } })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to save rules.'
    return NextResponse.json({ code: 400, message, data: null }, { status: 400 })
  }
}

/**
 * POST /api/settings/rules — create a single URL matching rule.
 */
export async function POST(request: NextRequest) {
  const auth = await authorizeWorkspaceWriteIntegration(request, 'settings:write')
  if (!auth.allowed || !auth.ctx.userId || auth.ctx.source === 'legacy_header') {
    const status = auth.allowed ? 401 : auth.status
    const message = auth.allowed ? 'Authentication required.' : auth.message
    return NextResponse.json({ code: status, message, data: null }, { status })
  }
  const ctx = auth.ctx

  const body = (await request.json().catch(() => null)) as { wildcard?: unknown; script?: unknown; targetType?: unknown } | null
  const wildcard = typeof body?.wildcard === 'string' ? normalizeRuleWildcardInput(body.wildcard) : ''
  const script = typeof body?.script === 'string' ? body.script.trim() : ''
  if (!wildcard || !script) {
    return NextResponse.json({ code: 400, message: 'wildcard and script are required.', data: null }, { status: 400 })
  }
  const targetType = isRuleTargetType(body?.targetType) ? body.targetType : inferRuleTargetType({ script })

  try {
    const existing = await getRules()
    const rule: RuleConfig = { id: crypto.randomUUID(), wildcard, script, targetType }
    const next = [...existing, rule]
    await updateRules(next, ctx.userId)
    return NextResponse.json({ code: 0, message: 'Rule created.', data: { rule, rules: next } }, { status: 201 })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to create rule.'
    return NextResponse.json({ code: 400, message, data: null }, { status: 400 })
  }
}

/**
 * PATCH /api/settings/rules — update a single URL matching rule by id.
 */
export async function PATCH(request: NextRequest) {
  const auth = await authorizeWorkspaceWriteIntegration(request, 'settings:write')
  if (!auth.allowed || !auth.ctx.userId || auth.ctx.source === 'legacy_header') {
    const status = auth.allowed ? 401 : auth.status
    const message = auth.allowed ? 'Authentication required.' : auth.message
    return NextResponse.json({ code: status, message, data: null }, { status })
  }
  const ctx = auth.ctx

  const body = (await request.json().catch(() => null)) as { id?: unknown; wildcard?: unknown; script?: unknown; targetType?: unknown } | null
  const id = typeof body?.id === 'string' ? body.id.trim() : ''
  const wildcard = typeof body?.wildcard === 'string' ? normalizeRuleWildcardInput(body.wildcard) : ''
  const script = typeof body?.script === 'string' ? body.script.trim() : ''
  if (!id || !wildcard || !script) {
    return NextResponse.json({ code: 400, message: 'id, wildcard, and script are required.', data: null }, { status: 400 })
  }

  try {
    const existing = await getRules()
    const index = existing.findIndex((r) => r.id === id)
    if (index < 0) {
      return NextResponse.json({ code: 404, message: 'Rule not found.', data: null }, { status: 404 })
    }
    const targetType = isRuleTargetType(body?.targetType) ? body.targetType : inferRuleTargetType({ script })
    const rule: RuleConfig = { id, wildcard, script, targetType }
    const next = existing.map((r, i) => (i === index ? rule : r))
    await updateRules(next, ctx.userId)
    return NextResponse.json({ code: 0, message: 'Rule updated.', data: { rule, rules: next } })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to update rule.'
    return NextResponse.json({ code: 400, message, data: null }, { status: 400 })
  }
}

/**
 * DELETE /api/settings/rules?id=... — remove a single URL matching rule by id.
 */
export async function DELETE(request: NextRequest) {
  const auth = await authorizeWorkspaceWriteIntegration(request, 'settings:write')
  if (!auth.allowed || !auth.ctx.userId || auth.ctx.source === 'legacy_header') {
    const status = auth.allowed ? 401 : auth.status
    const message = auth.allowed ? 'Authentication required.' : auth.message
    return NextResponse.json({ code: status, message, data: null }, { status })
  }
  const ctx = auth.ctx

  const url = new URL(request.url)
  const id = url.searchParams.get('id')?.trim() || ''
  if (!id) {
    return NextResponse.json({ code: 400, message: 'Rule id is required.', data: null }, { status: 400 })
  }

  try {
    const existing = await getRules()
    const next = existing.filter((r) => r.id !== id)
    if (next.length === existing.length) {
      return NextResponse.json({ code: 404, message: 'Rule not found.', data: null }, { status: 404 })
    }
    await updateRules(next, ctx.userId)
    return NextResponse.json({ code: 0, message: 'Rule deleted.', data: { rules: next } })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to delete rule.'
    return NextResponse.json({ code: 400, message, data: null }, { status: 400 })
  }
}
