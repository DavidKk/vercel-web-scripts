import { NextResponse } from 'next/server'

import { requireAdminUser } from '@/services/auth/session'
import { assertStaticSafeUrl, resolveModelOutboundPolicy, SsrfBlockedError } from '@/services/security/ssrfGuard'
import { deleteAiChannel, getPublicAiChannelById, updateAiChannel } from '@/services/turso/aiChannels'
import { getTursoClient } from '@/services/turso/client'
import { getWorkspaceType } from '@/services/turso/workspace'
import type { SystemPromptPresetId } from '@/shared/agent/system-prompt'
import type { AgentProviderType } from '@/shared/agent/types'

export const dynamic = 'force-dynamic'

/**
 * GET /api/admin/models/:id — fetch a single public AI model channel (admin only).
 */
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const admin = await requireAdminUser()
  if (!admin) {
    return NextResponse.json({ code: 403, message: 'Admin privileges required.', data: null }, { status: 403 })
  }

  const { id } = await context.params
  const channel = await getPublicAiChannelById(id)
  if (!channel) {
    return NextResponse.json({ code: 404, message: 'AI channel not found.', data: null }, { status: 404 })
  }
  return NextResponse.json({ code: 0, message: 'ok', data: { channel } })
}

/**
 * PATCH /api/admin/models/:id — update an AI model channel (admin only).
 */
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const admin = await requireAdminUser()
  if (!admin) {
    return NextResponse.json({ code: 403, message: 'Admin privileges required.', data: null }, { status: 403 })
  }

  const { id } = await context.params
  const body = (await request.json().catch(() => null)) as {
    name?: unknown
    provider?: unknown
    baseUrl?: unknown
    modelsEndpoint?: unknown
    defaultModel?: unknown
    apiKey?: unknown
    clearApiKey?: unknown
    syncKey?: unknown
    isSmallModel?: unknown
    systemPromptId?: unknown
    enabled?: unknown
    sortOrder?: unknown
  } | null

  if (!body || typeof body !== 'object') {
    return NextResponse.json({ code: 400, message: 'Invalid JSON request body.', data: null }, { status: 400 })
  }

  try {
    const db = getTursoClient()
    const workspaceType = db ? await getWorkspaceType(db).catch(() => 'personal' as const) : 'personal'
    const policy = resolveModelOutboundPolicy(workspaceType, 'models-update')
    if (typeof body.baseUrl === 'string' && body.baseUrl.trim()) {
      assertStaticSafeUrl(body.baseUrl.trim(), policy)
    }
    if (typeof body.modelsEndpoint === 'string' && body.modelsEndpoint.trim()) {
      assertStaticSafeUrl(body.modelsEndpoint.trim(), policy)
    }

    const channel = await updateAiChannel(admin.id, id, {
      name: typeof body.name === 'string' ? body.name : undefined,
      provider: typeof body.provider === 'string' ? (body.provider as AgentProviderType) : undefined,
      baseUrl: typeof body.baseUrl === 'string' ? body.baseUrl : undefined,
      modelsEndpoint: body.modelsEndpoint !== undefined ? (typeof body.modelsEndpoint === 'string' ? body.modelsEndpoint : null) : undefined,
      defaultModel: typeof body.defaultModel === 'string' ? body.defaultModel : undefined,
      apiKey: typeof body.apiKey === 'string' && body.apiKey.trim() ? body.apiKey : undefined,
      clearApiKey: body.clearApiKey === true,
      syncKey: typeof body.syncKey === 'boolean' ? body.syncKey : undefined,
      isSmallModel: typeof body.isSmallModel === 'boolean' ? body.isSmallModel : undefined,
      systemPromptId: typeof body.systemPromptId === 'string' ? (body.systemPromptId as SystemPromptPresetId) : undefined,
      enabled: typeof body.enabled === 'boolean' ? body.enabled : undefined,
      sortOrder: typeof body.sortOrder === 'number' ? body.sortOrder : undefined,
    })
    return NextResponse.json({ code: 0, message: 'Model channel updated.', data: { channel } })
  } catch (err) {
    if (err instanceof SsrfBlockedError) {
      return NextResponse.json({ code: err.status, message: err.message, data: { reason: err.code } }, { status: err.status })
    }
    const message = err instanceof Error ? err.message : 'Failed to update model channel.'
    const status = /not found/i.test(message) ? 404 : 400
    return NextResponse.json({ code: status, message, data: null }, { status })
  }
}

/**
 * DELETE /api/admin/models/:id — delete an AI model channel (admin only).
 */
export async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
  const admin = await requireAdminUser()
  if (!admin) {
    return NextResponse.json({ code: 403, message: 'Admin privileges required.', data: null }, { status: 403 })
  }

  const { id } = await context.params
  const removed = await deleteAiChannel(admin.id, id)
  if (!removed) {
    return NextResponse.json({ code: 404, message: 'AI channel not found.', data: null }, { status: 404 })
  }
  return NextResponse.json({ code: 0, message: 'Model channel deleted.', data: null })
}
