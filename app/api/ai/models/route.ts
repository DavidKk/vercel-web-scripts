import type { NextRequest } from 'next/server'
import { NextResponse } from 'next/server'

import { resolveServerAiRewriteConfig } from '@/services/ai/artifactRewrite'
import { resolveIntegrationContext } from '@/services/auth/integrationAuth'
import { createSafeFetch, resolveModelOutboundPolicy } from '@/services/security/ssrfGuard'
import { getResolvedAiChannelById, listAiChannels } from '@/services/turso/aiChannels'
import { getTursoClient } from '@/services/turso/client'
import { getWorkspaceType } from '@/services/turso/workspace'
import { fetchRemoteModels, type RemoteModelItem } from '@/shared/agent/openapi-client'

export const dynamic = 'force-dynamic'

export interface PublicAiModelOption {
  channelId: string
  channelName: string
  provider: string
  id: string
  name: string
  isDefault: boolean
}

/**
 * GET /api/ai/models — list selectable models across enabled Turso `ai_channels`
 * (never exposes API keys). Falls back to each channel's `defaultModel` when remote listing fails.
 */
export async function GET(request: NextRequest) {
  const ctx = await resolveIntegrationContext(request)
  if (!ctx || !ctx.userId || ctx.source === 'legacy_header') {
    return NextResponse.json({ code: 401, message: 'Authentication required.', data: null }, { status: 401 })
  }

  const db = getTursoClient()
  if (!db) {
    const envConfig = resolveServerAiRewriteConfig()
    if (!envConfig) {
      return NextResponse.json({ code: 0, message: 'ok', data: { models: [], defaultChannelId: null, defaultModel: null } })
    }
    return NextResponse.json({
      code: 0,
      message: 'ok',
      data: {
        models: [
          {
            channelId: 'env',
            channelName: envConfig.provider,
            provider: envConfig.provider,
            id: envConfig.model,
            name: envConfig.model,
            isDefault: true,
          },
        ] satisfies PublicAiModelOption[],
        defaultChannelId: 'env',
        defaultModel: envConfig.model,
      },
    })
  }

  const allChannels = await listAiChannels(db).catch(() => [])
  const enabledChannels = allChannels.filter((ch) => ch.enabled)
  if (enabledChannels.length === 0) {
    const envConfig = resolveServerAiRewriteConfig()
    if (!envConfig) {
      return NextResponse.json({ code: 0, message: 'ok', data: { models: [], defaultChannelId: null, defaultModel: null } })
    }
    return NextResponse.json({
      code: 0,
      message: 'ok',
      data: {
        models: [
          {
            channelId: 'env',
            channelName: envConfig.provider,
            provider: envConfig.provider,
            id: envConfig.model,
            name: envConfig.model,
            isDefault: true,
          },
        ] satisfies PublicAiModelOption[],
        defaultChannelId: 'env',
        defaultModel: envConfig.model,
      },
    })
  }

  const workspaceType = await getWorkspaceType(db).catch(() => 'personal' as const)
  const safeFetch = createSafeFetch({
    ...resolveModelOutboundPolicy(workspaceType, 'models-fetch'),
    timeoutMs: 4500,
  })

  const defaultChannel = enabledChannels[0]
  const resolvedLists = await Promise.all(
    enabledChannels.map(async (channel) => {
      const resolved = await getResolvedAiChannelById(channel.id, db).catch(() => null)
      let items: RemoteModelItem[] = []
      if (resolved) {
        const res = await fetchRemoteModels(
          {
            provider: resolved.provider,
            baseUrl: resolved.baseUrl,
            modelsEndpoint: resolved.modelsEndpoint ?? undefined,
            model: resolved.defaultModel,
            apiKey: resolved.apiKey ?? undefined,
          },
          { fetchImpl: safeFetch }
        ).catch(() => ({ ok: false as const, models: [] as RemoteModelItem[] }))
        if (res.ok && res.models.length > 0) {
          items = res.models
        }
      }
      if (items.length === 0 && channel.defaultModel.trim()) {
        items = [{ id: channel.defaultModel.trim(), name: channel.defaultModel.trim() }]
      } else if (channel.defaultModel.trim() && !items.some((m) => m.id === channel.defaultModel.trim())) {
        items = [{ id: channel.defaultModel.trim(), name: channel.defaultModel.trim() }, ...items]
      }
      return items.map<PublicAiModelOption>((item) => ({
        channelId: channel.id,
        channelName: channel.name,
        provider: channel.provider,
        id: item.id,
        name: item.name || item.id,
        isDefault: channel.id === defaultChannel.id && item.id === channel.defaultModel.trim(),
      }))
    })
  )

  return NextResponse.json({
    code: 0,
    message: 'ok',
    data: {
      models: resolvedLists.flat(),
      defaultChannelId: defaultChannel.id,
      defaultModel: defaultChannel.defaultModel,
    },
  })
}
