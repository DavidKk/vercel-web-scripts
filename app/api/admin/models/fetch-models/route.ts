import { NextResponse } from 'next/server'

import { requireAdminUser } from '@/services/auth/session'
import { getResolvedAiChannelById } from '@/services/turso/aiChannels'
import { fetchRemoteModels } from '@/shared/agent/openapi-client'
import type { AgentProviderType } from '@/shared/agent/types'

export const dynamic = 'force-dynamic'

/**
 * POST /api/admin/models/fetch-models — fetch available models from a channel endpoint.
 * If `channelId` is provided and `apiKey` is blank, reuses the stored encrypted key server-side.
 */
export async function POST(request: Request) {
  const admin = await requireAdminUser()
  if (!admin) {
    return NextResponse.json({ code: 403, message: 'Admin privileges required.', data: null }, { status: 403 })
  }

  const body = (await request.json().catch(() => null)) as {
    channelId?: unknown
    provider?: unknown
    baseUrl?: unknown
    modelsEndpoint?: unknown
    defaultModel?: unknown
    apiKey?: unknown
  } | null

  const baseUrl = typeof body?.baseUrl === 'string' ? body.baseUrl.trim() : ''
  const modelsEndpoint = typeof body?.modelsEndpoint === 'string' ? body.modelsEndpoint.trim() : ''
  if (!baseUrl && !modelsEndpoint) {
    return NextResponse.json({ code: 400, message: 'Base URL or Models List URL is required.', data: null }, { status: 400 })
  }

  let apiKey = typeof body?.apiKey === 'string' && body.apiKey.trim() ? body.apiKey.trim() : undefined
  if (!apiKey && typeof body?.channelId === 'string' && body.channelId.trim()) {
    const existing = await getResolvedAiChannelById(body.channelId.trim())
    if (existing?.apiKey) {
      apiKey = existing.apiKey
    }
  }

  const result = await fetchRemoteModels({
    provider: (typeof body?.provider === 'string' ? body.provider : 'custom') as AgentProviderType,
    baseUrl: baseUrl || undefined,
    modelsEndpoint: modelsEndpoint || undefined,
    model: typeof body?.defaultModel === 'string' ? body.defaultModel : '',
    apiKey,
  })

  if (!result.ok) {
    return NextResponse.json({ code: 502, message: result.error || 'Failed to fetch models.', data: { models: [] } }, { status: 502 })
  }

  return NextResponse.json({ code: 0, message: 'ok', data: { models: result.models } })
}
