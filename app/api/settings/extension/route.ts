import { randomUUID } from 'crypto'
import type { NextRequest } from 'next/server'
import { NextResponse } from 'next/server'

import { resolveIntegrationContext } from '@/services/auth/integrationAuth'
import { isRuleConfig } from '@/services/tampermonkey/types'
import { getTursoClient } from '@/services/turso/client'
import { getUserSettingsSnapshot, upsertUserSettingWithTimestamp } from '@/services/turso/userSettings'
import { getWorkspaceType } from '@/services/turso/workspace'
import {
  EXTENSION_SYNC_KEYS,
  EXTENSION_SYNC_MAX_ITEMS,
  EXTENSION_SYNC_MAX_VALUE_BYTES,
  type ExtensionSyncConflict,
  type ExtensionSyncEntry,
  type ExtensionSyncKey,
  isExtensionSyncKey,
} from '@/shared/sync/extension-settings'

export const dynamic = 'force-dynamic'

function normalizeValueForKey(key: ExtensionSyncKey, value: unknown): { ok: true; value: unknown } | { ok: false; message: string } {
  if (key === 'url_rules') {
    if (!Array.isArray(value)) {
      return { ok: false, message: 'url_rules must be an array.' }
    }
    const valid = value.filter(isRuleConfig).map((r) => ({
      id: r.id.trim() || randomUUID(),
      wildcard: r.wildcard.trim(),
      script: r.script.trim(),
    }))
    return { ok: true, value: valid }
  }
  if (value === undefined) {
    return { ok: false, message: `Value for "${key}" is required.` }
  }
  const serialized = JSON.stringify(value)
  if (serialized === undefined) {
    return { ok: false, message: `Value for "${key}" is not JSON-serializable.` }
  }
  if (Buffer.byteLength(serialized, 'utf8') > EXTENSION_SYNC_MAX_VALUE_BYTES) {
    return { ok: false, message: `Value for "${key}" exceeds the ${EXTENSION_SYNC_MAX_VALUE_BYTES}-byte limit.` }
  }
  return { ok: true, value }
}

/**
 * GET /api/settings/extension — fetch user-scoped extension settings snapshot from a personal instance.
 */
export async function GET(req: NextRequest) {
  const ctx = await resolveIntegrationContext(req, 'settings:read')
  if (!ctx) {
    return NextResponse.json({ code: 401, message: 'Authentication required (session or token with settings:read).', data: null }, { status: 401 })
  }
  if (!ctx.userId) {
    return NextResponse.json({ code: 403, message: 'A user-bound session or scoped API token is required.', data: null }, { status: 403 })
  }

  const db = getTursoClient()
  if (!db) {
    return NextResponse.json({ code: 503, message: 'Turso database is not configured.', data: null }, { status: 503 })
  }

  const workspaceType = await getWorkspaceType(db)
  if (workspaceType === 'team') {
    return NextResponse.json({ code: 403, message: 'Personal extension sync is disabled on team instances.', data: { workspaceType } }, { status: 403 })
  }

  const settings = await getUserSettingsSnapshot(ctx.userId, EXTENSION_SYNC_KEYS, db)
  return NextResponse.json({
    code: 0,
    message: 'ok',
    data: {
      workspaceType,
      settings,
      serverTime: Date.now(),
    },
  })
}

/**
 * PUT /api/settings/extension — upsert whitelisted extension settings with optimistic concurrency.
 */
export async function PUT(req: NextRequest) {
  const ctx = await resolveIntegrationContext(req, 'settings:write')
  if (!ctx) {
    return NextResponse.json({ code: 401, message: 'Authentication required (session or token with settings:write).', data: null }, { status: 401 })
  }
  if (!ctx.userId) {
    return NextResponse.json({ code: 403, message: 'A user-bound session or scoped API token is required.', data: null }, { status: 403 })
  }

  const db = getTursoClient()
  if (!db) {
    return NextResponse.json({ code: 503, message: 'Turso database is not configured.', data: null }, { status: 503 })
  }

  const workspaceType = await getWorkspaceType(db)
  if (workspaceType === 'team') {
    return NextResponse.json({ code: 403, message: 'Personal extension sync is disabled on team instances.', data: { workspaceType } }, { status: 403 })
  }

  const body = (await req.json().catch(() => null)) as { items?: unknown } | null
  if (!body || !Array.isArray(body.items) || body.items.length === 0) {
    return NextResponse.json({ code: 400, message: 'items must be a non-empty array.', data: null }, { status: 400 })
  }
  if (body.items.length > EXTENSION_SYNC_MAX_ITEMS) {
    return NextResponse.json({ code: 400, message: `At most ${EXTENSION_SYNC_MAX_ITEMS} items may be updated per request.`, data: null }, { status: 400 })
  }

  const parsedItems: Array<{ key: ExtensionSyncKey; value: unknown; expectedUpdatedAt?: number | null }> = []
  for (const rawItem of body.items) {
    if (!rawItem || typeof rawItem !== 'object') {
      return NextResponse.json({ code: 400, message: 'Each item must be an object.', data: null }, { status: 400 })
    }
    const item = rawItem as { key?: unknown; value?: unknown; expectedUpdatedAt?: unknown }
    if (typeof item.key !== 'string' || !isExtensionSyncKey(item.key)) {
      return NextResponse.json({ code: 400, message: `Unsupported or disallowed sync key: ${String(item.key ?? '')}`, data: null }, { status: 400 })
    }
    const normalized = normalizeValueForKey(item.key, item.value)
    if (!normalized.ok) {
      return NextResponse.json({ code: 400, message: normalized.message, data: null }, { status: 400 })
    }

    let expectedUpdatedAt: number | null | undefined = undefined
    if (item.expectedUpdatedAt === null) {
      expectedUpdatedAt = null
    } else if (typeof item.expectedUpdatedAt === 'number' && Number.isFinite(item.expectedUpdatedAt)) {
      expectedUpdatedAt = item.expectedUpdatedAt
    } else if (item.expectedUpdatedAt !== undefined) {
      return NextResponse.json({ code: 400, message: `expectedUpdatedAt for "${item.key}" must be a number or null.`, data: null }, { status: 400 })
    }

    parsedItems.push({ key: item.key, value: normalized.value, expectedUpdatedAt })
  }

  const updated: Partial<Record<ExtensionSyncKey, ExtensionSyncEntry>> = {}
  const conflicts: ExtensionSyncConflict[] = []

  for (const item of parsedItems) {
    const res = await upsertUserSettingWithTimestamp(ctx.userId, item.key, item.value, item.expectedUpdatedAt, db)
    if (res.status === 'updated') {
      updated[item.key] = res.entry
    } else {
      conflicts.push({ key: item.key, current: res.entry })
    }
  }

  if (Object.keys(updated).length > 0) {
    await db
      .execute({
        sql: `INSERT INTO audit_logs (id, user_id, actor_kind, action, target_type, target_id, meta_json, created_at)
              VALUES (?, ?, ?, 'settings.extension_sync', 'user_settings', ?, ?, ?)`,
        args: [randomUUID(), ctx.userId, ctx.source === 'api_token' ? 'agent' : 'user', ctx.userId, JSON.stringify({ keys: Object.keys(updated), source: ctx.source }), Date.now()],
      })
      .catch(() => undefined)
  }

  if (conflicts.length > 0) {
    return NextResponse.json(
      {
        code: 409,
        message: 'Setting conflict detected.',
        data: { updated, conflicts, serverTime: Date.now() },
      },
      { status: 409 }
    )
  }

  return NextResponse.json({
    code: 0,
    message: 'Settings synced.',
    data: { updated, serverTime: Date.now() },
  })
}
