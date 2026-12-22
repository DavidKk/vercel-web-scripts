/**
 * Key-value settings storage backed by Turso `user_settings`.
 * Replaces legacy Gist JSON config files (e.g. `tampermonkey.rules.json`).
 */

import type { Client } from '@libsql/client'

import type { ExtensionSyncEntry, ExtensionSyncKey, ExtensionSyncSnapshot } from '@/shared/sync/extension-settings'

import { requireTursoClient } from './client'

export const URL_RULES_SETTING_KEY = 'url_rules'

function getDb(db?: Client): Client {
  return db ?? requireTursoClient()
}

/**
 * Resolve the primary active admin user ID for system-scoped writes when no session is attached.
 */
export async function resolvePrimaryAdminUserId(db?: Client): Promise<string | null> {
  const client = getDb(db)
  const res = await client.execute({
    sql: "SELECT id FROM users WHERE role = 'admin' AND status = 'active' ORDER BY created_at ASC LIMIT 1",
    args: [],
  })
  return res.rows.length > 0 ? String((res.rows[0] as Record<string, unknown>).id) : null
}

/**
 * Read the most recently updated global setting value for `key` (returns `null` if absent or invalid JSON).
 */
export async function getGlobalUserSetting<T = unknown>(key: string, db?: Client): Promise<T | null> {
  const client = getDb(db)
  const res = await client.execute({
    sql: `SELECT value_json FROM user_settings
          WHERE key = ? AND scope = 'global' AND device_id = ''
          ORDER BY updated_at DESC LIMIT 1`,
    args: [key],
  })
  if (res.rows.length === 0) return null
  const raw = (res.rows[0] as Record<string, unknown>).value_json
  if (typeof raw !== 'string') return null
  try {
    return JSON.parse(raw) as T
  } catch {
    return null
  }
}

/**
 * Upsert a global setting value for `userId` and `key`.
 */
export async function setGlobalUserSetting(userId: string, key: string, value: unknown, db?: Client): Promise<void> {
  const client = getDb(db)
  const now = Date.now()
  await client.execute({
    sql: `INSERT INTO user_settings (user_id, key, scope, device_id, value_json, updated_at)
          VALUES (?, ?, 'global', '', ?, ?)
          ON CONFLICT(user_id, key, scope, device_id) DO UPDATE SET
            value_json = excluded.value_json,
            updated_at = excluded.updated_at`,
    args: [userId, key, JSON.stringify(value), now],
  })
}

export interface UpsertSettingResult {
  status: 'updated' | 'conflict'
  entry: ExtensionSyncEntry
}

/**
 * Read a user-scoped snapshot of global extension settings with timestamps.
 */
export async function getUserSettingsSnapshot(userId: string, keys: readonly ExtensionSyncKey[], db?: Client): Promise<ExtensionSyncSnapshot> {
  if (keys.length === 0) return {}
  const client = getDb(db)
  const placeholders = keys.map(() => '?').join(', ')
  const res = await client.execute({
    sql: `SELECT key, value_json, updated_at FROM user_settings
          WHERE user_id = ? AND scope = 'global' AND device_id = '' AND key IN (${placeholders})`,
    args: [userId, ...keys],
  })
  const snapshot: ExtensionSyncSnapshot = {}
  for (const row of res.rows) {
    const rec = row as Record<string, unknown>
    const key = String(rec.key) as ExtensionSyncKey
    const raw = rec.value_json
    if (typeof raw !== 'string') continue
    try {
      snapshot[key] = {
        value: JSON.parse(raw) as unknown,
        updatedAt: Number(rec.updated_at),
      }
    } catch {
      // Skip corrupted JSON rows rather than breaking the entire snapshot
    }
  }
  return snapshot
}

/**
 * Atomically upsert a user setting with optimistic timestamp concurrency check.
 * - `expectedUpdatedAt === undefined`: unconditional upsert.
 * - `expectedUpdatedAt === null`: insert only if absent; otherwise return `conflict`.
 * - `typeof expectedUpdatedAt === 'number'`: require exact match on existing `updated_at`;
 *   uses monotonic `Math.max(Date.now(), expectedUpdatedAt + 1)` so rapid updates always bump the revision.
 */
export async function upsertUserSettingWithTimestamp(
  userId: string,
  key: ExtensionSyncKey,
  value: unknown,
  expectedUpdatedAt?: number | null,
  db?: Client
): Promise<UpsertSettingResult> {
  const client = getDb(db)
  const serialized = JSON.stringify(value)

  const tx = await client.transaction('write')
  try {
    const existingRes = await tx.execute({
      sql: `SELECT value_json, updated_at FROM user_settings
            WHERE user_id = ? AND key = ? AND scope = 'global' AND device_id = '' LIMIT 1`,
      args: [userId, key],
    })

    const hasExisting = existingRes.rows.length > 0
    const existingRow = hasExisting ? (existingRes.rows[0] as Record<string, unknown>) : null
    const existingUpdatedAt = existingRow ? Number(existingRow.updated_at) : null

    const parseExistingEntry = (): ExtensionSyncEntry => {
      let parsed: unknown = null
      if (existingRow && typeof existingRow.value_json === 'string') {
        try {
          parsed = JSON.parse(existingRow.value_json) as unknown
        } catch {
          parsed = null
        }
      }
      return { value: parsed, updatedAt: existingUpdatedAt ?? 0 }
    }

    if (expectedUpdatedAt === null && hasExisting) {
      await tx.rollback()
      return { status: 'conflict', entry: parseExistingEntry() }
    }

    if (typeof expectedUpdatedAt === 'number' && (!hasExisting || existingUpdatedAt !== expectedUpdatedAt)) {
      await tx.rollback()
      return { status: 'conflict', entry: parseExistingEntry() }
    }

    const baseNow = Date.now()
    const nextUpdatedAt = Math.max(baseNow, (existingUpdatedAt ?? 0) + 1)

    await tx.execute({
      sql: `INSERT INTO user_settings (user_id, key, scope, device_id, value_json, updated_at)
            VALUES (?, ?, 'global', '', ?, ?)
            ON CONFLICT(user_id, key, scope, device_id) DO UPDATE SET
              value_json = excluded.value_json,
              updated_at = excluded.updated_at`,
      args: [userId, key, serialized, nextUpdatedAt],
    })

    await tx.commit()
    return { status: 'updated', entry: { value, updatedAt: nextUpdatedAt } }
  } catch (err) {
    try {
      await tx.rollback()
    } catch {
      // Ignore rollback error on closed tx
    }
    throw err
  }
}
