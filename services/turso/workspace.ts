/**
 * Workspace-level identity stored in Turso `system_state`.
 * Defaults to `'personal'` for backward compatibility with existing initialized databases.
 */

import type { Client } from '@libsql/client'
import { randomUUID } from 'crypto'

import { isWorkspaceType, type WorkspaceType } from '@/shared/sync/extension-settings'

import { requireTursoClient } from './client'

export const WORKSPACE_TYPE_STATE_KEY = 'workspace_type'

function getDb(db?: Client): Client {
  return db ?? requireTursoClient()
}

/**
 * Read the instance workspace type (`personal` or `team`).
 * Returns `'personal'` if the key is missing or malformed.
 */
export async function getWorkspaceType(db?: Client): Promise<WorkspaceType> {
  const client = getDb(db)
  const res = await client.execute({
    sql: 'SELECT value_json FROM system_state WHERE key = ? LIMIT 1',
    args: [WORKSPACE_TYPE_STATE_KEY],
  })
  if (res.rows.length === 0) return 'personal'
  const raw = (res.rows[0] as Record<string, unknown>).value_json
  if (typeof raw !== 'string') return 'personal'
  try {
    const parsed = JSON.parse(raw) as unknown
    return isWorkspaceType(parsed) ? parsed : 'personal'
  } catch {
    return 'personal'
  }
}

/**
 * Update the instance workspace type and record an audit log entry inside a single write transaction.
 */
export async function setWorkspaceType(type: WorkspaceType, actorUserId: string, db?: Client): Promise<void> {
  if (!isWorkspaceType(type)) {
    throw new Error('Invalid workspace type. Must be "personal" or "team".')
  }
  const client = getDb(db)
  const now = Date.now()
  const tx = await client.transaction('write')
  try {
    const prevRes = await tx.execute({
      sql: 'SELECT value_json FROM system_state WHERE key = ? LIMIT 1',
      args: [WORKSPACE_TYPE_STATE_KEY],
    })
    let previousType: WorkspaceType = 'personal'
    if (prevRes.rows.length > 0) {
      const raw = (prevRes.rows[0] as Record<string, unknown>).value_json
      if (typeof raw === 'string') {
        try {
          const parsed = JSON.parse(raw) as unknown
          if (isWorkspaceType(parsed)) previousType = parsed
        } catch {
          // Fallback to personal
        }
      }
    }

    await tx.execute({
      sql: `INSERT INTO system_state (key, value_json, updated_at)
            VALUES (?, ?, ?)
            ON CONFLICT(key) DO UPDATE SET
              value_json = excluded.value_json,
              updated_at = excluded.updated_at`,
      args: [WORKSPACE_TYPE_STATE_KEY, JSON.stringify(type), now],
    })

    await tx.execute({
      sql: `INSERT INTO audit_logs (id, user_id, actor_kind, action, target_type, target_id, meta_json, created_at)
            VALUES (?, ?, 'user', 'workspace.type_changed', 'system_state', ?, ?, ?)`,
      args: [randomUUID(), actorUserId, WORKSPACE_TYPE_STATE_KEY, JSON.stringify({ previousType, workspaceType: type }), now],
    })

    await tx.commit()
  } catch (err) {
    try {
      await tx.rollback()
    } catch {
      // Ignore rollback error on closed tx
    }
    throw err
  }
}
