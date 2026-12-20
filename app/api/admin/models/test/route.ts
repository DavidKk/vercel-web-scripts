import { NextResponse } from 'next/server'

import { requireAdminUser } from '@/services/auth/session'
import { createSafeFetch, resolveModelOutboundPolicy, SsrfBlockedError } from '@/services/security/ssrfGuard'
import { getResolvedAiChannelById } from '@/services/turso/aiChannels'
import { getTursoClient } from '@/services/turso/client'
import { getWorkspaceType } from '@/services/turso/workspace'
import { sendOpenApiChatCompletion } from '@/shared/agent/openapi-client'
import type { AgentProviderType } from '@/shared/agent/types'

export const dynamic = 'force-dynamic'

const TEST_TIMEOUT_MS = 15_000

/**
 * POST /api/admin/models/test — probe connectivity and latency for a model channel configuration.
 * When `channelId` is provided and `apiKey` is blank, reuses the stored encrypted API key server-side.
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
  const defaultModel = typeof body?.defaultModel === 'string' ? body.defaultModel.trim() : ''
  if (!baseUrl) {
    return NextResponse.json({ code: 400, message: 'Base URL is required.', data: null }, { status: 400 })
  }
  if (!defaultModel) {
    return NextResponse.json({ code: 400, message: 'Default model is required.', data: null }, { status: 400 })
  }

  let apiKey = typeof body?.apiKey === 'string' && body.apiKey.trim() ? body.apiKey.trim() : undefined
  if (!apiKey && typeof body?.channelId === 'string' && body.channelId.trim()) {
    const existing = await getResolvedAiChannelById(body.channelId.trim())
    if (existing?.apiKey) {
      apiKey = existing.apiKey
    }
  }

  const startedAt = Date.now()
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TEST_TIMEOUT_MS)

  try {
    const db = getTursoClient()
    const workspaceType = db ? await getWorkspaceType(db).catch(() => 'personal' as const) : 'personal'
    const safeModelFetch = createSafeFetch({
      ...resolveModelOutboundPolicy(workspaceType, 'models-test'),
      timeoutMs: TEST_TIMEOUT_MS,
    })

    const completion = await sendOpenApiChatCompletion({
      config: {
        provider: (typeof body?.provider === 'string' ? body.provider : 'custom') as AgentProviderType,
        baseUrl,
        modelsEndpoint: modelsEndpoint || undefined,
        model: defaultModel,
        apiKey,
        stream: false,
        maxTokens: 16,
      },
      messages: [{ role: 'user', content: 'Reply with OK.' }],
      signal: controller.signal,
      fetchImpl: safeModelFetch,
    })
    const durationMs = Math.max(0, Date.now() - startedAt)
    return NextResponse.json({
      code: 0,
      message: 'ok',
      data: {
        ok: true,
        durationMs,
        model: defaultModel,
        replyPreview: (completion.text || '').trim().slice(0, 80),
      },
    })
  } catch (err) {
    if (err instanceof SsrfBlockedError) {
      return NextResponse.json({ code: err.status, message: err.message, data: { ok: false, reason: err.code } }, { status: err.status })
    }
    const message = err instanceof Error ? (err.name === 'AbortError' ? 'Request timed out (15s).' : err.message) : 'Connection test failed.'
    return NextResponse.json({ code: 502, message, data: { ok: false, durationMs: Math.max(0, Date.now() - startedAt) } }, { status: 502 })
  } finally {
    clearTimeout(timer)
  }
}
