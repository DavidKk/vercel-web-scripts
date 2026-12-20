import { randomUUID } from 'node:crypto'

import { NextResponse } from 'next/server'

import { resolveActiveAiRewriteConfig } from '@/services/ai/artifactRewrite'
import { getCurrentSessionUser } from '@/services/auth/session'
import { createSafeFetch, resolveModelOutboundPolicy, SsrfBlockedError } from '@/services/security/ssrfGuard'
import { getTursoClient } from '@/services/turso/client'
import { getWorkspaceType } from '@/services/turso/workspace'
import { sendOpenApiChatCompletion } from '@/shared/agent/openapi-client'
import type { AgentChatMessage } from '@/shared/agent/types'

export const dynamic = 'force-dynamic'

const MAX_MESSAGES = 24
const MAX_CONTENT_CHARS = 16_000
const MAX_ID_LEN = 80

function normalizeTelemetryId(raw: unknown, prefix: 'sess' | 'run' | 'tr'): string {
  if (typeof raw === 'string') {
    const trimmed = raw.trim()
    if (trimmed.length > 0 && trimmed.length <= MAX_ID_LEN && /^[a-zA-Z0-9._-]+$/.test(trimmed)) {
      return trimmed
    }
  }
  return `${prefix}_${randomUUID().replace(/-/g, '').slice(0, 12)}`
}

/**
 * POST /api/ai/chat — send a workspace Agent conversation turn using the active Turso `ai_channels` config.
 * Echoes `sessionId`, `runId`, and `traceId` in both JSON payload and response headers for full traceability.
 */
export async function POST(request: Request) {
  const startedAt = Date.now()
  const session = await getCurrentSessionUser()
  if (!session) {
    return NextResponse.json({ code: 401, message: 'Authentication required.', data: null }, { status: 401 })
  }

  const body = (await request.json().catch(() => null)) as {
    messages?: unknown
    pathname?: unknown
    sessionId?: unknown
    runId?: unknown
    traceId?: unknown
  } | null

  const sessionId = normalizeTelemetryId(body?.sessionId ?? request.headers.get('x-session-id'), 'sess')
  const runId = normalizeTelemetryId(body?.runId ?? request.headers.get('x-run-id'), 'run')
  const traceId = normalizeTelemetryId(body?.traceId ?? request.headers.get('x-trace-id'), 'tr')
  const telemetryHeaders = {
    'x-session-id': sessionId,
    'x-run-id': runId,
    'x-trace-id': traceId,
  }

  if (!body || !Array.isArray(body.messages) || body.messages.length === 0) {
    return NextResponse.json({ code: 400, message: 'messages must be a non-empty array.', data: { sessionId, runId, traceId } }, { status: 400, headers: telemetryHeaders })
  }

  const config = await resolveActiveAiRewriteConfig()
  if (!config) {
    return NextResponse.json(
      {
        code: 400,
        message: 'No active AI model channel is configured. Add and enable a channel in Model Settings first.',
        data: { reason: 'MODEL_NOT_CONFIGURED', sessionId, runId, traceId },
      },
      { status: 400, headers: telemetryHeaders }
    )
  }

  const pathname = typeof body.pathname === 'string' ? body.pathname.slice(0, 120) : '/'
  const sanitized: AgentChatMessage[] = body.messages
    .slice(-MAX_MESSAGES)
    .filter((item): item is { role: 'user' | 'assistant'; content: string } => {
      if (!item || typeof item !== 'object') return false
      const row = item as { role?: unknown; content?: unknown }
      return (row.role === 'user' || row.role === 'assistant') && typeof row.content === 'string' && row.content.trim().length > 0
    })
    .map((item) => ({
      role: item.role,
      content: item.content.slice(0, MAX_CONTENT_CHARS),
    }))

  if (sanitized.length === 0) {
    return NextResponse.json({ code: 400, message: 'Provide at least one non-empty message.', data: { sessionId, runId, traceId } }, { status: 400, headers: telemetryHeaders })
  }

  const systemPrompt: AgentChatMessage = {
    role: 'system',
    content: [
      'You are Kiki, a concise and practical AI assistant inside the Magky workspace.',
      `Current page: ${pathname}.`,
      'Help the user with userscripts (.ts/.js), Page/Script Skills (*.skill.md), Platform Skills (/settings/skills), URL matching rules (/settings/rules), model channels, Git workspace binding, and extension workflows.',
      'Be accurate and concise. Never claim you performed a server mutation unless the user runs it or an attached tool confirms it.',
    ].join('\n'),
  }

  try {
    const db = getTursoClient()
    const workspaceType = db ? await getWorkspaceType(db).catch(() => 'personal' as const) : 'personal'
    const safeModelFetch = createSafeFetch(resolveModelOutboundPolicy(workspaceType, 'ai-chat'))

    const completion = await sendOpenApiChatCompletion({
      config: { ...config, stream: false },
      messages: [systemPrompt, ...sanitized],
      fetchImpl: safeModelFetch,
    })
    const reply = completion.text?.trim() || ''
    const durationMs = Math.max(0, Date.now() - startedAt)
    return NextResponse.json(
      {
        code: 0,
        message: 'ok',
        data: {
          reply: reply || '(Empty response)',
          model: config.model,
          provider: config.provider,
          sessionId,
          runId,
          traceId,
          durationMs,
        },
      },
      { headers: telemetryHeaders }
    )
  } catch (err) {
    if (err instanceof SsrfBlockedError) {
      return NextResponse.json({ code: err.status, message: err.message, data: { sessionId, runId, traceId, reason: err.code } }, { status: err.status, headers: telemetryHeaders })
    }
    const message = err instanceof Error ? err.message : 'Failed to call AI model channel.'
    const durationMs = Math.max(0, Date.now() - startedAt)
    return NextResponse.json({ code: 502, message, data: { sessionId, runId, traceId, durationMs } }, { status: 502, headers: telemetryHeaders })
  }
}
