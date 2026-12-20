import { randomUUID } from 'node:crypto'

import type { NextRequest } from 'next/server'
import { NextResponse } from 'next/server'

import { resolveActiveAiRewriteConfig } from '@/services/ai/artifactRewrite'
import { resolveIntegrationContext } from '@/services/auth/integrationAuth'
import { createSafeFetch, resolveModelOutboundPolicy, SsrfBlockedError } from '@/services/security/ssrfGuard'
import { getResolvedAiChannelById } from '@/services/turso/aiChannels'
import { getTursoClient } from '@/services/turso/client'
import { getWorkspaceType } from '@/services/turso/workspace'
import { sendOpenApiChatCompletion } from '@/shared/agent/openapi-client'
import type { AgentChatMessage, AgentToolCall, AgentToolDefinition, EphemeralAgentConfig } from '@/shared/agent/types'
import { maskSensitiveTokens } from '@/shared/security/secret-rules'

export const dynamic = 'force-dynamic'

const MAX_MESSAGES = 36
const MAX_CONTENT_CHARS = 16_000
const MAX_TOOLS = 48
const MAX_ID_LEN = 80

function sanitizeClientTools(raw: unknown): AgentToolDefinition[] {
  if (!Array.isArray(raw)) return []
  const result: AgentToolDefinition[] = []
  for (const item of raw.slice(0, MAX_TOOLS)) {
    if (!item || typeof item !== 'object') continue
    const rec = item as { type?: unknown; function?: { name?: unknown; description?: unknown; parameters?: unknown } }
    const name = typeof rec.function?.name === 'string' ? rec.function.name.trim() : ''
    if (rec.type !== 'function' || !name || !/^[a-zA-Z0-9._-]{1,64}$/.test(name)) continue
    result.push({
      type: 'function',
      function: {
        name,
        description: typeof rec.function?.description === 'string' ? rec.function.description.slice(0, 600) : '',
        parameters:
          rec.function?.parameters && typeof rec.function.parameters === 'object' && !Array.isArray(rec.function.parameters)
            ? (rec.function.parameters as Record<string, unknown>)
            : { type: 'object', properties: {} },
      },
    })
  }
  return result
}

function sanitizeClientMessages(raw: unknown[]): AgentChatMessage[] {
  const result: AgentChatMessage[] = []
  for (const item of raw.slice(-MAX_MESSAGES)) {
    if (!item || typeof item !== 'object') continue
    const row = item as {
      role?: unknown
      content?: unknown
      name?: unknown
      tool_call_id?: unknown
      tool_calls?: unknown
    }
    if (row.role === 'user' && typeof row.content === 'string' && row.content.trim().length > 0) {
      result.push({ role: 'user', content: maskSensitiveTokens(row.content.slice(0, MAX_CONTENT_CHARS)) })
    } else if (row.role === 'assistant') {
      const toolCalls = Array.isArray(row.tool_calls)
        ? (row.tool_calls as AgentToolCall[])
            .slice(0, 16)
            .filter((tc) => tc && typeof tc.id === 'string' && typeof tc.function?.name === 'string' && typeof tc.function?.arguments === 'string')
            .map((tc) => ({
              ...tc,
              function: {
                name: tc.function.name.trim(),
                arguments: maskSensitiveTokens(tc.function.arguments.slice(0, MAX_CONTENT_CHARS)),
              },
            }))
        : []
      const text = typeof row.content === 'string' ? maskSensitiveTokens(row.content.slice(0, MAX_CONTENT_CHARS)) : null
      if ((text && text.trim().length > 0) || toolCalls.length > 0) {
        result.push({
          role: 'assistant',
          content: text,
          ...(toolCalls.length > 0 ? { tool_calls: toolCalls } : {}),
        })
      }
    } else if (row.role === 'tool' && typeof row.tool_call_id === 'string' && typeof row.content === 'string') {
      result.push({
        role: 'tool',
        tool_call_id: row.tool_call_id,
        ...(typeof row.name === 'string' && row.name.trim() ? { name: row.name.trim() } : {}),
        content: maskSensitiveTokens(row.content.slice(0, MAX_CONTENT_CHARS)),
      })
    }
  }
  return result
}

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
export async function POST(request: NextRequest) {
  const startedAt = Date.now()
  const ctx = await resolveIntegrationContext(request)
  if (!ctx || !ctx.userId || ctx.source === 'legacy_header') {
    return NextResponse.json({ code: 401, message: 'Authentication required.', data: null }, { status: 401 })
  }

  const body = (await request.json().catch(() => null)) as {
    messages?: unknown
    tools?: unknown
    pathname?: unknown
    sessionId?: unknown
    runId?: unknown
    traceId?: unknown
    channelId?: unknown
    model?: unknown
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

  const requestedChannelId = typeof body?.channelId === 'string' && body.channelId.trim() && body.channelId.trim() !== 'env' ? body.channelId.trim() : null
  const requestedModel = typeof body?.model === 'string' && body.model.trim() ? body.model.trim().slice(0, 160) : null

  let config: EphemeralAgentConfig | null = null
  if (requestedChannelId) {
    const db = getTursoClient()
    if (db) {
      const channel = await getResolvedAiChannelById(requestedChannelId, db).catch(() => null)
      if (channel && channel.enabled) {
        config = {
          provider: channel.provider,
          baseUrl: channel.baseUrl,
          modelsEndpoint: channel.modelsEndpoint ?? undefined,
          apiKey: channel.apiKey ?? undefined,
          model: requestedModel || channel.defaultModel,
          stream: false,
        }
      }
    }
  }
  if (!config) {
    const active = await resolveActiveAiRewriteConfig()
    if (active) {
      config = requestedModel ? { ...active, model: requestedModel } : active
    }
  }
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
  const sanitized = sanitizeClientMessages(body.messages)
  const clientTools = sanitizeClientTools(body.tools)

  if (sanitized.length === 0) {
    return NextResponse.json({ code: 400, message: 'Provide at least one non-empty message.', data: { sessionId, runId, traceId } }, { status: 400, headers: telemetryHeaders })
  }

  const systemPrompt: AgentChatMessage = {
    role: 'system',
    content: [
      'You are Kiki, a concise and practical AI assistant inside the Magky workspace.',
      `Current page: ${pathname}.`,
      'Help the user with userscripts (.ts/.js), Page/Script Skills (*.skill.md), Platform Skills (/settings/skills), URL matching rules (/settings/rules), model channels, Git workspace binding, and extension workflows.',
      clientTools.length > 0
        ? `Live page WebMCP tools attached (${clientTools.length}): ${clientTools.map((t) => t.function.name).join(', ')}. Call them directly when asked to inspect state, navigate, switch theme/locale, search, toggle, or open dialogs on the active Magky page.`
        : 'No live page WebMCP tools were attached for this turn.',
      'Be accurate and concise. Never claim you performed a mutation unless an attached tool confirmed it.',
    ].join('\n'),
  }

  try {
    const db = getTursoClient()
    const workspaceType = db ? await getWorkspaceType(db).catch(() => 'personal' as const) : 'personal'
    const safeModelFetch = createSafeFetch(resolveModelOutboundPolicy(workspaceType, 'ai-chat'))

    const completion = await sendOpenApiChatCompletion({
      config: { ...config, stream: false },
      messages: [systemPrompt, ...sanitized],
      ...(clientTools.length > 0 ? { tools: clientTools } : {}),
      fetchImpl: safeModelFetch,
    })
    const reply = maskSensitiveTokens(completion.text?.trim() || '')
    const toolCalls = (completion.toolCalls ?? []).map((tc) => ({
      ...tc,
      function: {
        ...tc.function,
        arguments: maskSensitiveTokens(tc.function.arguments),
      },
    }))
    const durationMs = Math.max(0, Date.now() - startedAt)
    return NextResponse.json(
      {
        code: 0,
        message: 'ok',
        data: {
          reply: toolCalls.length > 0 ? reply : reply || '(Empty response)',
          ...(toolCalls.length > 0 ? { toolCalls } : {}),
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
    const message = maskSensitiveTokens(err instanceof Error ? err.message : 'Failed to call AI model channel.')
    const durationMs = Math.max(0, Date.now() - startedAt)
    return NextResponse.json({ code: 502, message, data: { sessionId, runId, traceId, durationMs } }, { status: 502, headers: telemetryHeaders })
  }
}
