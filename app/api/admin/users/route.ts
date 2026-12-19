import { NextResponse } from 'next/server'

import { requireAdminUser } from '@/services/auth/session'
import { getTursoClient } from '@/services/turso/client'
import { createUser, listRecentAuditLogs, listUsers, type UserRole } from '@/services/turso/users'
import { getWorkspaceType } from '@/services/turso/workspace'

export const dynamic = 'force-dynamic'

/**
 * GET /api/admin/users — list all users and recent audit logs (admin only).
 */
export async function GET() {
  const admin = await requireAdminUser()
  if (!admin) {
    return NextResponse.json({ code: 403, message: 'Admin privileges required.', data: null }, { status: 403 })
  }

  const [users, auditLogs] = await Promise.all([listUsers(), listRecentAuditLogs(40)])
  return NextResponse.json({ code: 0, message: 'ok', data: { users, auditLogs } })
}

/**
 * POST /api/admin/users — create a new user account (admin only).
 */
export async function POST(request: Request) {
  const admin = await requireAdminUser()
  if (!admin) {
    return NextResponse.json({ code: 403, message: 'Admin privileges required.', data: null }, { status: 403 })
  }

  const db = getTursoClient()
  if (db && (await getWorkspaceType(db)) !== 'team') {
    return NextResponse.json({ code: 403, message: 'Personal workspace allows only a single owner account.', data: null }, { status: 403 })
  }

  const body = (await request.json().catch(() => null)) as {
    username?: unknown
    email?: unknown
    role?: unknown
    password?: unknown
    signetSub?: unknown
  } | null

  if (!body || typeof body.username !== 'string') {
    return NextResponse.json({ code: 400, message: 'username is required.', data: null }, { status: 400 })
  }

  const role: UserRole = body.role === 'admin' ? 'admin' : 'user'

  try {
    const user = await createUser(admin.id, {
      username: body.username,
      email: typeof body.email === 'string' ? body.email : undefined,
      role,
      password: typeof body.password === 'string' && body.password.trim() ? body.password : undefined,
      signetSub: typeof body.signetSub === 'string' && body.signetSub.trim() ? body.signetSub : undefined,
    })
    return NextResponse.json({ code: 0, message: 'User created.', data: { user } }, { status: 201 })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to create user.'
    const status = /UNIQUE constraint/i.test(message) ? 409 : 400
    return NextResponse.json({ code: status, message, data: null }, { status })
  }
}
