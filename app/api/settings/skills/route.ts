import type { NextRequest } from 'next/server'
import { NextResponse } from 'next/server'

import { authorizeWorkspaceWriteIntegration, resolveIntegrationContext } from '@/services/auth/integrationAuth'
import {
  createCustomPlatformSkill,
  deleteCustomPlatformSkill,
  isPresetPlatformSkillId,
  isValidPlatformSkillCategory,
  listPlatformSkills,
  type PlatformSkillCategory,
  updateCustomPlatformSkill,
} from '@/services/skills/platformSkills'

export const dynamic = 'force-dynamic'

/**
 * GET /api/settings/skills — list built-in preset and custom platform skills.
 */
export async function GET(request: NextRequest) {
  const ctx = await resolveIntegrationContext(request, 'skills:read')
  if (!ctx || !ctx.userId || ctx.source === 'legacy_header') {
    return NextResponse.json({ code: 401, message: 'Authentication required.', data: null }, { status: 401 })
  }
  const skills = await listPlatformSkills()
  return NextResponse.json({ code: 0, message: 'ok', data: { skills } })
}

/**
 * POST /api/settings/skills — create a custom platform skill.
 */
export async function POST(request: NextRequest) {
  const auth = await authorizeWorkspaceWriteIntegration(request, 'skills:write')
  if (!auth.allowed || !auth.ctx.userId || auth.ctx.source === 'legacy_header') {
    const status = auth.allowed ? 401 : auth.status
    const message = auth.allowed ? 'Authentication required.' : auth.message
    return NextResponse.json({ code: status, message, data: null }, { status })
  }
  const ctx = auth.ctx

  const body = (await request.json().catch(() => null)) as {
    name?: unknown
    description?: unknown
    category?: unknown
    content?: unknown
    enabled?: unknown
  } | null

  if (!body || typeof body.name !== 'string' || typeof body.content !== 'string') {
    return NextResponse.json({ code: 400, message: 'name and content are required.', data: null }, { status: 400 })
  }

  const category: PlatformSkillCategory = isValidPlatformSkillCategory(body.category) ? body.category : 'custom'

  try {
    const skill = await createCustomPlatformSkill(
      {
        name: body.name,
        description: typeof body.description === 'string' ? body.description : '',
        category,
        content: body.content,
        enabled: body.enabled !== false,
      },
      ctx.userId
    )
    const skills = await listPlatformSkills()
    return NextResponse.json({ code: 0, message: 'Skill created.', data: { skill, skills } }, { status: 201 })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to create skill.'
    return NextResponse.json({ code: 400, message, data: null }, { status: 400 })
  }
}

/**
 * PATCH /api/settings/skills — update a platform skill (supports both custom skills and built-in preset overrides).
 */
export async function PATCH(request: NextRequest) {
  const auth = await authorizeWorkspaceWriteIntegration(request, 'skills:write')
  if (!auth.allowed || !auth.ctx.userId || auth.ctx.source === 'legacy_header') {
    const status = auth.allowed ? 401 : auth.status
    const message = auth.allowed ? 'Authentication required.' : auth.message
    return NextResponse.json({ code: status, message, data: null }, { status })
  }
  const ctx = auth.ctx

  const body = (await request.json().catch(() => null)) as {
    id?: unknown
    name?: unknown
    description?: unknown
    category?: unknown
    content?: unknown
    enabled?: unknown
  } | null

  const id = typeof body?.id === 'string' ? body.id.trim() : ''
  if (!id) {
    return NextResponse.json({ code: 400, message: 'Skill id is required.', data: null }, { status: 400 })
  }

  try {
    const skill = await updateCustomPlatformSkill(
      id,
      {
        ...(typeof body?.name === 'string' ? { name: body.name } : {}),
        ...(typeof body?.description === 'string' ? { description: body.description } : {}),
        ...(isValidPlatformSkillCategory(body?.category) ? { category: body.category } : {}),
        ...(typeof body?.content === 'string' ? { content: body.content } : {}),
        ...(typeof body?.enabled === 'boolean' ? { enabled: body.enabled } : {}),
      },
      ctx.userId
    )
    const skills = await listPlatformSkills()
    return NextResponse.json({ code: 0, message: 'Skill updated.', data: { skill, skills } })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to update skill.'
    const status = /not found/i.test(message) ? 404 : 400
    return NextResponse.json({ code: status, message, data: null }, { status })
  }
}

/**
 * DELETE /api/settings/skills?id=... — delete a custom platform skill (built-in presets cannot be deleted).
 */
export async function DELETE(request: NextRequest) {
  const auth = await authorizeWorkspaceWriteIntegration(request, 'skills:write')
  if (!auth.allowed || !auth.ctx.userId || auth.ctx.source === 'legacy_header') {
    const status = auth.allowed ? 401 : auth.status
    const message = auth.allowed ? 'Authentication required.' : auth.message
    return NextResponse.json({ code: status, message, data: null }, { status })
  }
  const ctx = auth.ctx

  const url = new URL(request.url)
  const id = url.searchParams.get('id')?.trim() || ''
  if (!id) {
    return NextResponse.json({ code: 400, message: 'Skill id is required.', data: null }, { status: 400 })
  }
  if (isPresetPlatformSkillId(id)) {
    return NextResponse.json({ code: 403, message: 'Built-in preset skills cannot be deleted.', data: null }, { status: 403 })
  }

  try {
    await deleteCustomPlatformSkill(id, ctx.userId)
    const skills = await listPlatformSkills()
    return NextResponse.json({ code: 0, message: 'Skill deleted.', data: { skills } })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to delete skill.'
    const status = /not found/i.test(message) ? 404 : 400
    return NextResponse.json({ code: status, message, data: null }, { status })
  }
}
