/**
 * AI model channel CRUD backed by Turso `ai_channels`.
 * API keys are encrypted with AES-256-GCM via `SETTINGS_ENCRYPTION_KEY` and never returned in plaintext.
 */

import type { Client } from '@libsql/client'
import { randomUUID } from 'crypto'

import { AGENT_PRESETS } from '@/shared/agent/presets'
import { AUTO_SYSTEM_PROMPT_ID, PRESET_COMPACT_PROMPT_ID, PRESET_STANDARD_PROMPT_ID, type SystemPromptPresetId } from '@/shared/agent/system-prompt'
import type { AgentProviderType } from '@/shared/agent/types'

import { requireTursoClient } from './client'
import { decryptSecret, encryptSecret } from './crypto'

export interface PublicAiChannel {
  id: string
  userId: string
  name: string
  provider: AgentProviderType
  baseUrl: string
  modelsEndpoint: string | null
  defaultModel: string
  hasApiKey: boolean
  syncKey: boolean
  isDeviceLocal: boolean
  isSmallModel: boolean
  systemPromptId: SystemPromptPresetId
  enabled: boolean
  sortOrder: number
  createdAt: number
  updatedAt: number
}

export interface ResolvedAiChannel extends PublicAiChannel {
  apiKey: string | null
}

export interface CreateAiChannelInput {
  name: string
  provider: AgentProviderType
  baseUrl: string
  modelsEndpoint?: string | null
  defaultModel: string
  apiKey?: string
  syncKey?: boolean
  isSmallModel?: boolean
  systemPromptId?: SystemPromptPresetId
  enabled?: boolean
  sortOrder?: number
}

export interface UpdateAiChannelInput {
  name?: string
  provider?: AgentProviderType
  baseUrl?: string
  modelsEndpoint?: string | null
  defaultModel?: string
  /** Set a new API key (omit to keep existing key). */
  apiKey?: string
  /** Explicitly erase the stored API key. */
  clearApiKey?: boolean
  syncKey?: boolean
  isSmallModel?: boolean
  systemPromptId?: SystemPromptPresetId
  enabled?: boolean
  sortOrder?: number
}

const VALID_PROVIDERS = new Set<string>(Object.keys(AGENT_PRESETS))
const VALID_PROMPT_IDS = new Set<SystemPromptPresetId>([AUTO_SYSTEM_PROMPT_ID, PRESET_STANDARD_PROMPT_ID, PRESET_COMPACT_PROMPT_ID])
const migratedClients = new WeakSet<Client>()

function getDb(db?: Client): Client {
  return db ?? requireTursoClient()
}

function normalizePromptId(raw: unknown): SystemPromptPresetId {
  if (typeof raw === 'string' && VALID_PROMPT_IDS.has(raw as SystemPromptPresetId)) {
    return raw as SystemPromptPresetId
  }
  return AUTO_SYSTEM_PROMPT_ID
}

/**
 * Safely ensure `is_small_model` and `system_prompt_id` columns exist on pre-existing Turso databases.
 */
async function ensureAiChannelsColumns(client: Client): Promise<void> {
  if (migratedClients.has(client)) return
  try {
    const info = await client.execute('PRAGMA table_info(ai_channels)')
    const cols = new Set(info.rows.map((r) => String((r as Record<string, unknown>).name)))
    if (cols.size === 0) return
    if (!cols.has('is_small_model')) {
      await client.execute('ALTER TABLE ai_channels ADD COLUMN is_small_model INTEGER NOT NULL DEFAULT 0')
    }
    if (!cols.has('system_prompt_id')) {
      await client.execute("ALTER TABLE ai_channels ADD COLUMN system_prompt_id TEXT NOT NULL DEFAULT 'auto'")
    }
    migratedClients.add(client)
  } catch {
    // Allow subsequent calls to retry cleanly if DB was temporarily unreachable.
  }
}

function normalizeProvider(raw: unknown): AgentProviderType {
  if (typeof raw === 'string' && VALID_PROVIDERS.has(raw)) {
    return raw as AgentProviderType
  }
  return 'custom'
}

function mapPublicRow(row: Record<string, unknown>): PublicAiChannel {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    name: String(row.name),
    provider: normalizeProvider(row.provider),
    baseUrl: String(row.base_url),
    modelsEndpoint: row.models_endpoint == null || row.models_endpoint === '' ? null : String(row.models_endpoint),
    defaultModel: String(row.default_model),
    hasApiKey: Boolean(row.api_key_enc),
    syncKey: Boolean(Number(row.sync_key)),
    isDeviceLocal: Boolean(Number(row.is_device_local)),
    isSmallModel: Boolean(Number(row.is_small_model ?? 0)),
    systemPromptId: normalizePromptId(row.system_prompt_id),
    enabled: Boolean(Number(row.enabled)),
    sortOrder: Number(row.sort_order ?? 0),
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  }
}

export async function listAiChannels(db?: Client): Promise<PublicAiChannel[]> {
  const client = getDb(db)
  await ensureAiChannelsColumns(client)
  const res = await client.execute({
    sql: `SELECT id, user_id, name, provider, base_url, models_endpoint, default_model,
                 api_key_enc, sync_key, is_device_local, is_small_model, system_prompt_id, enabled, sort_order, created_at, updated_at
          FROM ai_channels
          ORDER BY sort_order ASC, created_at ASC`,
    args: [],
  })
  return res.rows.map((row) => mapPublicRow(row as Record<string, unknown>))
}

export async function getPublicAiChannelById(id: string, db?: Client): Promise<PublicAiChannel | null> {
  const client = getDb(db)
  await ensureAiChannelsColumns(client)
  const res = await client.execute({
    sql: `SELECT id, user_id, name, provider, base_url, models_endpoint, default_model,
                 api_key_enc, sync_key, is_device_local, is_small_model, system_prompt_id, enabled, sort_order, created_at, updated_at
          FROM ai_channels WHERE id = ? LIMIT 1`,
    args: [id],
  })
  return res.rows.length > 0 ? mapPublicRow(res.rows[0] as Record<string, unknown>) : null
}

export async function getResolvedAiChannelById(id: string, db?: Client): Promise<ResolvedAiChannel | null> {
  const client = getDb(db)
  await ensureAiChannelsColumns(client)
  const res = await client.execute({
    sql: `SELECT * FROM ai_channels WHERE id = ? LIMIT 1`,
    args: [id],
  })
  if (res.rows.length === 0) return null
  const row = res.rows[0] as Record<string, unknown>
  return {
    ...mapPublicRow(row),
    apiKey: typeof row.api_key_enc === 'string' && row.api_key_enc ? decryptSecret(row.api_key_enc) : null,
  }
}

/**
 * Return the highest-priority enabled AI channel with its decrypted API key (for server-side AI calls).
 */
export async function getActiveResolvedAiChannel(db?: Client): Promise<ResolvedAiChannel | null> {
  const client = getDb(db)
  await ensureAiChannelsColumns(client)
  const res = await client.execute({
    sql: `SELECT * FROM ai_channels WHERE enabled = 1 ORDER BY sort_order ASC, created_at ASC LIMIT 1`,
    args: [],
  })
  if (res.rows.length === 0) return null
  const row = res.rows[0] as Record<string, unknown>
  return {
    ...mapPublicRow(row),
    apiKey: typeof row.api_key_enc === 'string' && row.api_key_enc ? decryptSecret(row.api_key_enc) : null,
  }
}

export async function createAiChannel(actorUserId: string, input: CreateAiChannelInput, db?: Client): Promise<PublicAiChannel> {
  const client = getDb(db)
  await ensureAiChannelsColumns(client)
  const baseUrl = input.baseUrl.trim()
  const defaultModel = input.defaultModel.trim()
  if (!baseUrl) {
    throw new Error('Base URL is required.')
  }
  if (!defaultModel) {
    throw new Error('Default model is required.')
  }

  const provider = normalizeProvider(input.provider)
  const name = input.name.trim() || defaultModel
  const modelsEndpoint = input.modelsEndpoint?.trim() || null
  const apiKeyEnc = input.apiKey?.trim() ? encryptSecret(input.apiKey.trim()) : null
  const syncKey = input.syncKey ? 1 : 0
  const isDeviceLocal = AGENT_PRESETS[provider]?.isLocal ? 1 : 0
  const isSmallModel = input.isSmallModel ? 1 : 0
  const systemPromptId = normalizePromptId(input.systemPromptId)
  const enabled = input.enabled === false ? 0 : 1
  const sortOrder = Number.isFinite(input.sortOrder) ? Math.floor(input.sortOrder!) : 0
  const now = Date.now()
  const id = randomUUID()

  await client.batch(
    [
      {
        sql: `INSERT INTO ai_channels (
                id, user_id, name, provider, base_url, models_endpoint, default_model,
                api_key_enc, sync_key, is_device_local, is_small_model, system_prompt_id, enabled, sort_order, created_at, updated_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        args: [
          id,
          actorUserId,
          name,
          provider,
          baseUrl,
          modelsEndpoint,
          defaultModel,
          apiKeyEnc,
          syncKey,
          isDeviceLocal,
          isSmallModel,
          systemPromptId,
          enabled,
          sortOrder,
          now,
          now,
        ],
      },
      {
        sql: `INSERT INTO audit_logs (id, user_id, actor_kind, action, target_type, target_id, meta_json, created_at)
              VALUES (?, ?, 'user', 'ai_channel.create', 'ai_channel', ?, ?, ?)`,
        args: [randomUUID(), actorUserId, id, JSON.stringify({ name, provider, baseUrl, defaultModel, enabled: Boolean(enabled) }), now],
      },
    ],
    'write'
  )

  const created = await getPublicAiChannelById(id, client)
  if (!created) {
    throw new Error('Failed to load created AI channel.')
  }
  return created
}

export async function updateAiChannel(actorUserId: string, id: string, patch: UpdateAiChannelInput, db?: Client): Promise<PublicAiChannel> {
  const client = getDb(db)
  const existing = await getPublicAiChannelById(id, client)
  if (!existing) {
    throw new Error('AI channel not found.')
  }

  const nextProvider = patch.provider !== undefined ? normalizeProvider(patch.provider) : existing.provider
  const nextBaseUrl = patch.baseUrl !== undefined ? patch.baseUrl.trim() : existing.baseUrl
  const nextDefaultModel = patch.defaultModel !== undefined ? patch.defaultModel.trim() : existing.defaultModel
  if (!nextBaseUrl) {
    throw new Error('Base URL is required.')
  }
  if (!nextDefaultModel) {
    throw new Error('Default model is required.')
  }

  const nextName = patch.name !== undefined ? patch.name.trim() || nextDefaultModel : existing.name
  const nextModelsEndpoint = patch.modelsEndpoint !== undefined ? patch.modelsEndpoint?.trim() || null : existing.modelsEndpoint
  const nextSyncKey = patch.syncKey !== undefined ? (patch.syncKey ? 1 : 0) : existing.syncKey ? 1 : 0
  const nextIsSmallModel = patch.isSmallModel !== undefined ? (patch.isSmallModel ? 1 : 0) : existing.isSmallModel ? 1 : 0
  const nextSystemPromptId = patch.systemPromptId !== undefined ? normalizePromptId(patch.systemPromptId) : existing.systemPromptId
  const nextEnabled = patch.enabled !== undefined ? (patch.enabled ? 1 : 0) : existing.enabled ? 1 : 0
  const nextSortOrder = patch.sortOrder !== undefined && Number.isFinite(patch.sortOrder) ? Math.floor(patch.sortOrder) : existing.sortOrder
  const nextIsDeviceLocal = AGENT_PRESETS[nextProvider]?.isLocal ? 1 : 0
  const now = Date.now()

  const sets = [
    'name = ?',
    'provider = ?',
    'base_url = ?',
    'models_endpoint = ?',
    'default_model = ?',
    'sync_key = ?',
    'is_device_local = ?',
    'is_small_model = ?',
    'system_prompt_id = ?',
    'enabled = ?',
    'sort_order = ?',
    'updated_at = ?',
  ]
  const args: Array<string | number | null> = [
    nextName,
    nextProvider,
    nextBaseUrl,
    nextModelsEndpoint,
    nextDefaultModel,
    nextSyncKey,
    nextIsDeviceLocal,
    nextIsSmallModel,
    nextSystemPromptId,
    nextEnabled,
    nextSortOrder,
    now,
  ]

  if (patch.clearApiKey) {
    sets.push('api_key_enc = ?')
    args.push(null)
  } else if (patch.apiKey !== undefined && patch.apiKey.trim()) {
    sets.push('api_key_enc = ?')
    args.push(encryptSecret(patch.apiKey.trim()))
  }

  args.push(id)

  await client.batch(
    [
      { sql: `UPDATE ai_channels SET ${sets.join(', ')} WHERE id = ?`, args },
      {
        sql: `INSERT INTO audit_logs (id, user_id, actor_kind, action, target_type, target_id, meta_json, created_at)
              VALUES (?, ?, 'user', 'ai_channel.update', 'ai_channel', ?, ?, ?)`,
        args: [randomUUID(), actorUserId, id, JSON.stringify({ name: nextName, provider: nextProvider, defaultModel: nextDefaultModel, enabled: Boolean(nextEnabled) }), now],
      },
    ],
    'write'
  )

  const updated = await getPublicAiChannelById(id, client)
  if (!updated) {
    throw new Error('Failed to load updated AI channel.')
  }
  return updated
}

export async function deleteAiChannel(actorUserId: string, id: string, db?: Client): Promise<boolean> {
  const client = getDb(db)
  const existing = await getPublicAiChannelById(id, client)
  if (!existing) {
    return false
  }
  const now = Date.now()
  await client.batch(
    [
      { sql: 'DELETE FROM ai_channels WHERE id = ?', args: [id] },
      {
        sql: `INSERT INTO audit_logs (id, user_id, actor_kind, action, target_type, target_id, meta_json, created_at)
              VALUES (?, ?, 'user', 'ai_channel.delete', 'ai_channel', ?, ?, ?)`,
        args: [randomUUID(), actorUserId, id, JSON.stringify({ name: existing.name, provider: existing.provider }), now],
      },
    ],
    'write'
  )
  return true
}
