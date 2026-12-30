/**
 * Multi-user management and one-time admin bootstrap service backed by Turso (libSQL).
 *
 * Security guarantees:
 * - Initial admin creation requires `ADMIN_BOOTSTRAP_TOKEN` (verified with `timingSafeEqual`).
 * - Once bootstrapped, `system_state.admin_bootstrapped_at` is set atomically inside a transaction
 *   and future bootstrap calls are permanently rejected (HTTP 410 semantics), even if the env var stays set.
 * - Optional local passwords are hashed with Node's built-in `crypto.scrypt` + per-user random salt.
 * - Admins cannot disable themselves or demote the last active admin (anti-lockout).
 */

import type { Client, InStatement } from '@libsql/client'
import { randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'crypto'

import { isWorkspaceType, type WorkspaceType } from '@/shared/sync/extension-settings'

import { requireTursoClient } from './client'
import { ensureCoreTursoSchema, isMissingTableError } from './schema'
import { getWorkspaceType, WORKSPACE_TYPE_STATE_KEY } from './workspace'

export type UserRole = 'admin' | 'user'
export type UserStatus = 'active' | 'disabled'

export interface DbUser {
  id: string
  signetSub: string | null
  username: string
  email: string | null
  avatarUrl: string | null
  role: UserRole
  status: UserStatus
  hasPassword: boolean
  lastLoginAt: number | null
  createdAt: number
  updatedAt: number
}

export interface BootstrapAdminInput {
  setupToken: string
  username: string
  email?: string
  password?: string
  signetSub?: string
  workspaceType?: WorkspaceType
}

export interface CreateUserInput {
  username: string
  email?: string
  role?: UserRole
  password?: string
  signetSub?: string
}

export interface UpdateUserInput {
  email?: string | null
  role?: UserRole
  status?: UserStatus
  signetSub?: string | null
  password?: string | null
}

const BOOTSTRAP_STATE_KEY = 'admin_bootstrapped_at'
const USERNAME_PATTERN = /^[a-zA-Z0-9._-]{2,64}$/

export class BootstrapError extends Error {
  constructor(
    message: string,
    public readonly code: 'ALREADY_BOOTSTRAPPED' | 'NOT_CONFIGURED' | 'INVALID_TOKEN' | 'INVALID_INPUT'
  ) {
    super(message)
    this.name = 'BootstrapError'
  }
}

export function normalizeUsername(raw: string): string {
  return raw.trim().toLowerCase()
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex')
  const derived = scryptSync(password, salt, 64).toString('hex')
  return `scrypt:${salt}:${derived}`
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':')
  if (parts.length !== 3 || parts[0] !== 'scrypt') {
    return false
  }
  const salt = parts[1]
  const expectedHex = parts[2]
  const derived = scryptSync(password, salt, 64)
  const expected = Buffer.from(expectedHex, 'hex')
  if (derived.length !== expected.length) {
    return false
  }
  return timingSafeEqual(derived, expected)
}

function constantTimeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8')
  const bufB = Buffer.from(b, 'utf8')
  if (bufA.length !== bufB.length) {
    return false
  }
  return timingSafeEqual(bufA, bufB)
}

function mapUserRow(row: Record<string, unknown>): DbUser {
  return {
    id: String(row.id),
    signetSub: row.signet_sub == null ? null : String(row.signet_sub),
    username: String(row.username),
    email: row.email == null ? null : String(row.email),
    avatarUrl: row.avatar_url == null ? null : String(row.avatar_url),
    role: row.role === 'admin' ? 'admin' : 'user',
    status: row.status === 'disabled' ? 'disabled' : 'active',
    hasPassword: Boolean(row.password_hash),
    lastLoginAt: row.last_login_at == null ? null : Number(row.last_login_at),
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  }
}

function getDb(db?: Client): Client {
  return db ?? requireTursoClient()
}

/**
 * Check whether the one-time admin bootstrap is already completed (permanent).
 * Automatically initializes the core Turso schema when invoked against a brand-new empty database.
 * @param db Optional libSQL client override
 * @returns True when an admin account has already been bootstrapped
 */
export async function isAdminBootstrapped(db?: Client): Promise<boolean> {
  const client = getDb(db)
  let stateRes
  try {
    stateRes = await client.execute({
      sql: 'SELECT 1 FROM system_state WHERE key = ? LIMIT 1',
      args: [BOOTSTRAP_STATE_KEY],
    })
  } catch (err) {
    if (!isMissingTableError(err)) {
      throw err
    }
    await ensureCoreTursoSchema(client)
    stateRes = await client.execute({
      sql: 'SELECT 1 FROM system_state WHERE key = ? LIMIT 1',
      args: [BOOTSTRAP_STATE_KEY],
    })
  }
  if (stateRes.rows.length > 0) {
    return true
  }

  const adminRes = await client.execute({
    sql: "SELECT 1 FROM users WHERE role = 'admin' LIMIT 1",
    args: [],
  })
  return adminRes.rows.length > 0
}

/**
 * Return setup readiness metadata without exposing secrets.
 */
export async function getAdminBootstrapStatus(db?: Client): Promise<{
  bootstrapped: boolean
  tokenConfigured: boolean
  workspaceType: WorkspaceType
}> {
  const bootstrapped = await isAdminBootstrapped(db)
  const tokenConfigured = Boolean(process.env.ADMIN_BOOTSTRAP_TOKEN?.trim())
  const workspaceType = await getWorkspaceType(db)
  return { bootstrapped, tokenConfigured, workspaceType }
}

/**
 * Initialize the first admin user using the one-time `ADMIN_BOOTSTRAP_TOKEN`.
 * Marks `system_state.admin_bootstrapped_at` atomically so the token can never be reused.
 */
export async function bootstrapInitialAdmin(input: BootstrapAdminInput, db?: Client): Promise<DbUser> {
  const client = getDb(db)

  if (await isAdminBootstrapped(client)) {
    throw new BootstrapError('Admin bootstrap has already been completed and is permanently disabled.', 'ALREADY_BOOTSTRAPPED')
  }

  const expectedToken = process.env.ADMIN_BOOTSTRAP_TOKEN?.trim()
  if (!expectedToken) {
    throw new BootstrapError('ADMIN_BOOTSTRAP_TOKEN is not configured on the server.', 'NOT_CONFIGURED')
  }

  const providedToken = input.setupToken?.trim() ?? ''
  if (!providedToken || !constantTimeEquals(providedToken, expectedToken)) {
    throw new BootstrapError('Invalid bootstrap setup token.', 'INVALID_TOKEN')
  }

  const username = normalizeUsername(input.username)
  if (!USERNAME_PATTERN.test(username)) {
    throw new BootstrapError('Username must be 2–64 chars (letters, numbers, ., _, -).', 'INVALID_INPUT')
  }

  const password = input.password?.trim()
  const signetSub = input.signetSub?.trim() || null
  if (!password && !signetSub) {
    throw new BootstrapError('Provide either an initial password or a Signet subject (signetSub).', 'INVALID_INPUT')
  }
  if (password && password.length < 8) {
    throw new BootstrapError('Initial password must be at least 8 characters.', 'INVALID_INPUT')
  }

  const now = Date.now()
  const id = randomUUID()
  const email = input.email?.trim() || null
  const passwordHash = password ? hashPassword(password) : null
  const workspaceType: WorkspaceType = input.workspaceType === undefined ? 'personal' : input.workspaceType
  if (!isWorkspaceType(workspaceType)) {
    throw new BootstrapError('Workspace type must be "personal" or "team".', 'INVALID_INPUT')
  }

  const tx = await client.transaction('write')
  try {
    const stateCheck = await tx.execute({
      sql: 'SELECT 1 FROM system_state WHERE key = ? LIMIT 1',
      args: [BOOTSTRAP_STATE_KEY],
    })
    const adminCheck = await tx.execute({
      sql: "SELECT 1 FROM users WHERE role = 'admin' LIMIT 1",
      args: [],
    })
    if (stateCheck.rows.length > 0 || adminCheck.rows.length > 0) {
      await tx.rollback()
      throw new BootstrapError('Admin bootstrap has already been completed and is permanently disabled.', 'ALREADY_BOOTSTRAPPED')
    }

    await tx.execute({
      sql: `INSERT INTO users (id, signet_sub, username, email, role, status, password_hash, created_at, updated_at)
            VALUES (?, ?, ?, ?, 'admin', 'active', ?, ?, ?)`,
      args: [id, signetSub, username, email, passwordHash, now, now],
    })

    await tx.execute({
      sql: 'INSERT INTO system_state (key, value_json, updated_at) VALUES (?, ?, ?)',
      args: [BOOTSTRAP_STATE_KEY, JSON.stringify({ bootstrappedByUserId: id, bootstrappedAt: now, workspaceType }), now],
    })

    await tx.execute({
      sql: `INSERT INTO system_state (key, value_json, updated_at)
            VALUES (?, ?, ?)
            ON CONFLICT(key) DO UPDATE SET
              value_json = excluded.value_json,
              updated_at = excluded.updated_at`,
      args: [WORKSPACE_TYPE_STATE_KEY, JSON.stringify(workspaceType), now],
    })

    await tx.execute({
      sql: `INSERT INTO audit_logs (id, user_id, actor_kind, action, target_type, target_id, meta_json, created_at)
            VALUES (?, ?, 'system', 'admin.bootstrap', 'user', ?, ?, ?)`,
      args: [randomUUID(), id, id, JSON.stringify({ username, workspaceType }), now],
    })

    await tx.commit()
  } catch (err) {
    if (err instanceof BootstrapError) {
      throw err
    }
    try {
      await tx.rollback()
    } catch {
      // Ignore rollback failure after closed tx
    }
    throw err
  }

  const user = await getUserById(id, client)
  if (!user) {
    throw new Error('Failed to load bootstrapped admin user.')
  }
  return user
}

export async function listUsers(db?: Client): Promise<DbUser[]> {
  const client = getDb(db)
  const res = await client.execute({
    sql: `SELECT id, signet_sub, username, email, avatar_url, role, status, password_hash, last_login_at, created_at, updated_at
          FROM users
          ORDER BY CASE WHEN role = 'admin' THEN 0 ELSE 1 END, created_at ASC`,
    args: [],
  })
  return res.rows.map((row) => mapUserRow(row as Record<string, unknown>))
}

export async function getUserById(id: string, db?: Client): Promise<DbUser | null> {
  const client = getDb(db)
  const res = await client.execute({
    sql: `SELECT id, signet_sub, username, email, avatar_url, role, status, password_hash, last_login_at, created_at, updated_at
          FROM users WHERE id = ? LIMIT 1`,
    args: [id],
  })
  return res.rows.length > 0 ? mapUserRow(res.rows[0] as Record<string, unknown>) : null
}

export async function getUserBySignetSub(signetSub: string, db?: Client): Promise<DbUser | null> {
  const client = getDb(db)
  const res = await client.execute({
    sql: `SELECT id, signet_sub, username, email, avatar_url, role, status, password_hash, last_login_at, created_at, updated_at
          FROM users WHERE signet_sub = ? LIMIT 1`,
    args: [signetSub],
  })
  return res.rows.length > 0 ? mapUserRow(res.rows[0] as Record<string, unknown>) : null
}

export async function getUserByUsername(username: string, db?: Client): Promise<DbUser | null> {
  const client = getDb(db)
  const res = await client.execute({
    sql: `SELECT id, signet_sub, username, email, avatar_url, role, status, password_hash, last_login_at, created_at, updated_at
          FROM users WHERE username = ? LIMIT 1`,
    args: [normalizeUsername(username)],
  })
  return res.rows.length > 0 ? mapUserRow(res.rows[0] as Record<string, unknown>) : null
}

export async function verifyUserPassword(username: string, password: string, db?: Client): Promise<DbUser | null> {
  const client = getDb(db)
  const res = await client.execute({
    sql: `SELECT id, signet_sub, username, email, avatar_url, role, status, password_hash, last_login_at, created_at, updated_at
          FROM users WHERE username = ? LIMIT 1`,
    args: [normalizeUsername(username)],
  })
  if (res.rows.length === 0) return null
  const row = res.rows[0] as Record<string, unknown>
  if (row.status === 'disabled' || typeof row.password_hash !== 'string') return null
  if (!verifyPassword(password, row.password_hash)) return null
  return mapUserRow(row)
}

export async function createUser(actorUserId: string, input: CreateUserInput, db?: Client): Promise<DbUser> {
  const client = getDb(db)
  const username = normalizeUsername(input.username)
  if (!USERNAME_PATTERN.test(username)) {
    throw new Error('Username must be 2–64 chars (letters, numbers, ., _, -).')
  }

  const password = input.password?.trim()
  if (password && password.length < 8) {
    throw new Error('Password must be at least 8 characters.')
  }

  const now = Date.now()
  const id = randomUUID()
  const role: UserRole = input.role === 'admin' ? 'admin' : 'user'
  const email = input.email?.trim() || null
  const signetSub = input.signetSub?.trim() || null
  const passwordHash = password ? hashPassword(password) : null

  const statements: InStatement[] = [
    {
      sql: `INSERT INTO users (id, signet_sub, username, email, role, status, password_hash, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, 'active', ?, ?, ?)`,
      args: [id, signetSub, username, email, role, passwordHash, now, now],
    },
    {
      sql: `INSERT INTO audit_logs (id, user_id, actor_kind, action, target_type, target_id, meta_json, created_at)
            VALUES (?, ?, 'user', 'user.create', 'user', ?, ?, ?)`,
      args: [randomUUID(), actorUserId, id, JSON.stringify({ username, role }), now],
    },
  ]

  await client.batch(statements, 'write')
  const created = await getUserById(id, client)
  if (!created) {
    throw new Error('Failed to load created user.')
  }
  return created
}

export async function updateUser(actorUserId: string, targetUserId: string, patch: UpdateUserInput, db?: Client): Promise<DbUser> {
  const client = getDb(db)
  const existing = await getUserById(targetUserId, client)
  if (!existing) {
    throw new Error('User not found.')
  }

  if (actorUserId === targetUserId && patch.status === 'disabled') {
    throw new Error('You cannot disable your own admin account.')
  }

  const nextRole: UserRole = patch.role ?? existing.role
  const nextStatus: UserStatus = patch.status ?? existing.status

  if (existing.role === 'admin' && existing.status === 'active' && (nextRole !== 'admin' || nextStatus !== 'active')) {
    const countRes = await client.execute({
      sql: "SELECT COUNT(*) AS cnt FROM users WHERE role = 'admin' AND status = 'active'",
      args: [],
    })
    const activeAdmins = Number((countRes.rows[0] as Record<string, unknown>)?.cnt ?? 0)
    if (activeAdmins <= 1) {
      throw new Error('Cannot demote or disable the last active admin.')
    }
  }

  const now = Date.now()
  const sets: string[] = ['role = ?', 'status = ?', 'updated_at = ?']
  const args: Array<string | number | null> = [nextRole, nextStatus, now]

  if (patch.email !== undefined) {
    sets.push('email = ?')
    args.push(patch.email?.trim() || null)
  }
  if (patch.signetSub !== undefined) {
    sets.push('signet_sub = ?')
    args.push(patch.signetSub?.trim() || null)
  }
  if (patch.password !== undefined) {
    if (patch.password === null || patch.password.trim() === '') {
      sets.push('password_hash = ?')
      args.push(null)
    } else {
      if (patch.password.trim().length < 8) {
        throw new Error('Password must be at least 8 characters.')
      }
      sets.push('password_hash = ?')
      args.push(hashPassword(patch.password.trim()))
    }
  }

  args.push(targetUserId)

  await client.batch(
    [
      { sql: `UPDATE users SET ${sets.join(', ')} WHERE id = ?`, args },
      {
        sql: `INSERT INTO audit_logs (id, user_id, actor_kind, action, target_type, target_id, meta_json, created_at)
              VALUES (?, ?, 'user', 'user.update', 'user', ?, ?, ?)`,
        args: [randomUUID(), actorUserId, targetUserId, JSON.stringify({ role: nextRole, status: nextStatus }), now],
      },
    ],
    'write'
  )

  const updated = await getUserById(targetUserId, client)
  if (!updated) {
    throw new Error('Failed to load updated user.')
  }
  return updated
}

export async function listRecentAuditLogs(
  limit = 50,
  db?: Client
): Promise<
  Array<{
    id: string
    userId: string
    actorKind: string
    action: string
    targetType: string | null
    targetId: string | null
    traceId: string | null
    metaJson: string
    createdAt: number
  }>
> {
  const client = getDb(db)
  const capped = Math.max(1, Math.min(200, Math.floor(limit)))
  const res = await client.execute({
    sql: `SELECT id, user_id, actor_kind, action, target_type, target_id, trace_id, meta_json, created_at
          FROM audit_logs
          ORDER BY created_at DESC
          LIMIT ?`,
    args: [capped],
  })
  return res.rows.map((row) => {
    const r = row as Record<string, unknown>
    return {
      id: String(r.id),
      userId: String(r.user_id),
      actorKind: String(r.actor_kind),
      action: String(r.action),
      targetType: r.target_type == null ? null : String(r.target_type),
      targetId: r.target_id == null ? null : String(r.target_id),
      traceId: r.trace_id == null ? null : String(r.trace_id),
      metaJson: String(r.meta_json ?? '{}'),
      createdAt: Number(r.created_at),
    }
  })
}
