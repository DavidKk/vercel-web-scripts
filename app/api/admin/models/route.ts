import { NextResponse } from 'next/server'

import { requireAdminUser } from '@/services/auth/session'
import { assertStaticSafeUrl, resolveModelOutboundPolicy, SsrfBlockedError } from '@/services/security/ssrfGuard'
import { createAiChannel, listAiChannels } from '@/services/turso/aiChannels'
import { getTursoClient } from '@/services/turso/client'
import { getWorkspaceType } from '@/services/turso/workspace'
import type { SystemPromptPresetId } from '@/shared/agent/system-prompt'
import type { AgentProviderType } from '@/shared/agent/types'

export const dynamic = 'force-dynamic'

/**
 * GET /api/admin/models — list all server-managed AI model channels (admin only).
 */
export async function GET() {
  const admin = await requireAdminUser()
  if (!admin) {
    return NextResponse.json({ code: 403, message: 'Admin privileges required.', data: null }, { status: 403 })
  }

  const channels = await listAiChannels()
  return NextResponse.json({ code: 0, message: 'ok', data: { channels } })
}

/**
 * POST /api/admin/models — create a new AI model channel (admin only).
 */
export async function POST(request: Request) {
  const admin = await requireAdminUser()
  if (!admin) {
    return NextResponse.json({ code: 403, message: 'Admin privileges required.', data: null }, { status: 403 })
  }

  const body = (await request.json().catch(() => null)) as {
    name?: unknown
    provider?: unknown
    baseUrl?: unknown
    modelsEndpoint?: unknown
    defaultModel?: unknown
    apiKey?: unknown
    syncKey?: unknown
    isSmallModel?: unknown
    systemPromptId?: unknown
    enabled?: unknown
    sortOrder?: unknown
  } | null

  if (!body || typeof body.baseUrl !== 'string' || typeof body.defaultModel !== 'string') {
    return NextResponse.json({ code: 400, message: 'baseUrl and defaultModel are required.', data: null }, { status: 400 })
  }

  try {
    const db = getTursoClient()
    const workspaceType = db ? await getWorkspaceType(db).catch(() => 'personal' as const) : 'personal'
    const policy = resolveModelOutboundPolicy(workspaceType, 'models-create')
    assertStaticSafeUrl(body.baseUrl.trim(), policy)
    if (typeof body.modelsEndpoint === 'string' && body.modelsEndpoint.trim()) {
      assertStaticSafeUrl(body.modelsEndpoint.trim(), policy)
    }

    const channel = await createAiChannel(admin.id, {
      name: typeof body.name === 'string' ? body.name : body.defaultModel,
      provider: (typeof body.provider === 'string' ? body.provider : 'custom') as AgentProviderType,
      baseUrl: body.baseUrl,
      modelsEndpoint: typeof body.modelsEndpoint === 'string' ? body.modelsEndpoint : null,
      defaultModel: body.defaultModel,
      apiKey: typeof body.apiKey === 'string' && body.apiKey.trim() ? body.apiKey : undefined,
      syncKey: body.syncKey === true,
      isSmallModel: body.isSmallModel === true,
      systemPromptId: typeof body.systemPromptId === 'string' ? (body.systemPromptId as SystemPromptPresetId) : undefined,
      enabled: body.enabled !== false,
      sortOrder: typeof body.sortOrder === 'number' ? body.sortOrder : 0,
    })
    return NextResponse.json({ code: 0, message: 'Model channel created.', data: { channel } }, { status: 201 })
  } catch (err) {
    if (err instanceof SsrfBlockedError) {
      return NextResponse.json({ code: err.status, message: err.message, data: { reason: err.code } }, { status: err.status })
    }
    const message = err instanceof Error ? err.message : 'Failed to create model channel.'
    return NextResponse.json({ code: 400, message, data: null }, { status: 400 })
  }
}
