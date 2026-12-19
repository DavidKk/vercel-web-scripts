import { NextResponse } from 'next/server'

import { requireAdminUser } from '@/services/auth/session'
import { updateUser, type UserRole, type UserStatus } from '@/services/turso/users'

export const dynamic = 'force-dynamic'

/**
 * PATCH /api/admin/users/:id — update role, status, email, signetSub, or optional password (admin only).
 */
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const admin = await requireAdminUser()
  if (!admin) {
    return NextResponse.json({ code: 403, message: 'Admin privileges required.', data: null }, { status: 403 })
  }

  const { id } = await context.params
  const body = (await request.json().catch(() => null)) as {
    email?: unknown
    role?: unknown
    status?: unknown
    signetSub?: unknown
    password?: unknown
  } | null

  if (!body || typeof body !== 'object') {
    return NextResponse.json({ code: 400, message: 'Invalid JSON request body.', data: null }, { status: 400 })
  }

  const patch: {
    email?: string | null
    role?: UserRole
    status?: UserStatus
    signetSub?: string | null
    password?: string | null
  } = {}

  if (body.email !== undefined) {
    patch.email = typeof body.email === 'string' ? body.email : null
  }
  if (body.role === 'admin' || body.role === 'user') {
    patch.role = body.role
  }
  if (body.status === 'active' || body.status === 'disabled') {
    patch.status = body.status
  }
  if (body.signetSub !== undefined) {
    patch.signetSub = typeof body.signetSub === 'string' ? body.signetSub : null
  }
  if (body.password !== undefined) {
    patch.password = typeof body.password === 'string' ? body.password : null
  }

  try {
    const user = await updateUser(admin.id, id, patch)
    return NextResponse.json({ code: 0, message: 'User updated.', data: { user } })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to update user.'
    const status = /not found/i.test(message) ? 404 : 400
    return NextResponse.json({ code: status, message, data: null }, { status })
  }
}
