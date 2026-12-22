import { NextResponse } from 'next/server'

import { getCurrentSessionUser } from '@/services/auth/session'
import { ALL_API_TOKEN_SCOPES, type ApiTokenScope, createApiToken, listApiTokensForUser, revokeApiToken, updateApiToken } from '@/services/turso/apiTokens'

export const dynamic = 'force-dynamic'

/**
 * GET /api/admin/tokens — list the current user's API tokens (prefixes & metadata only).
 */
export async function GET() {
  const session = await getCurrentSessionUser()
  if (!session) {
    return NextResponse.json({ code: 401, message: 'Authentication required.', data: null }, { status: 401 })
  }

  const tokens = await listApiTokensForUser(session.user.id)
  return NextResponse.json({ code: 0, message: 'ok', data: { tokens } })
}

/**
 * POST /api/admin/tokens — issue a new scoped API token (raw token returned ONCE).
 */
export async function POST(request: Request) {
  const session = await getCurrentSessionUser()
  if (!session) {
    return NextResponse.json({ code: 401, message: 'Authentication required.', data: null }, { status: 401 })
  }

  const body = (await request.json().catch(() => null)) as {
    name?: unknown
    scopes?: unknown
    expiresInDays?: unknown
  } | null

  const name = typeof body?.name === 'string' ? body.name : ''
  const rawScopes = Array.isArray(body?.scopes) ? body.scopes : []
  const scopes = rawScopes.filter((s): s is ApiTokenScope => typeof s === 'string' && ALL_API_TOKEN_SCOPES.includes(s as ApiTokenScope))
  const expiresInDays = typeof body?.expiresInDays === 'number' && Number.isFinite(body.expiresInDays) ? body.expiresInDays : undefined

  try {
    const result = await createApiToken(session.user.id, { name, scopes, expiresInDays })
    return NextResponse.json({ code: 0, message: 'Token created. Copy it now — it will not be shown again.', data: result }, { status: 201 })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to create token.'
    return NextResponse.json({ code: 400, message, data: null }, { status: 400 })
  }
}

/**
 * PATCH /api/admin/tokens — update an active API token's name and/or scopes.
 */
export async function PATCH(request: Request) {
  const session = await getCurrentSessionUser()
  if (!session) {
    return NextResponse.json({ code: 401, message: 'Authentication required.', data: null }, { status: 401 })
  }

  const body = (await request.json().catch(() => null)) as {
    id?: unknown
    name?: unknown
    scopes?: unknown
  } | null

  const id = typeof body?.id === 'string' ? body.id.trim() : ''
  if (!id) {
    return NextResponse.json({ code: 400, message: 'Token id is required.', data: null }, { status: 400 })
  }

  const rawScopes = Array.isArray(body?.scopes) ? body.scopes : undefined
  const scopes = rawScopes?.filter((s): s is ApiTokenScope => typeof s === 'string' && ALL_API_TOKEN_SCOPES.includes(s as ApiTokenScope))

  try {
    const record = await updateApiToken(session.user.id, id, {
      name: typeof body?.name === 'string' ? body.name : undefined,
      scopes,
    })
    return NextResponse.json({ code: 0, message: 'Token updated.', data: { record } })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to update token.'
    const status = /not found/i.test(message) ? 404 : 400
    return NextResponse.json({ code: status, message, data: null }, { status })
  }
}

/**
 * DELETE /api/admin/tokens?id=... — revoke an API token owned by the current user.
 */
export async function DELETE(request: Request) {
  const session = await getCurrentSessionUser()
  if (!session) {
    return NextResponse.json({ code: 401, message: 'Authentication required.', data: null }, { status: 401 })
  }

  const url = new URL(request.url)
  const id = url.searchParams.get('id')?.trim() || ''
  if (!id) {
    return NextResponse.json({ code: 400, message: 'Token id is required.', data: null }, { status: 400 })
  }

  const revoked = await revokeApiToken(session.user.id, id)
  if (!revoked) {
    return NextResponse.json({ code: 404, message: 'Token not found or already revoked.', data: null }, { status: 404 })
  }

  return NextResponse.json({ code: 0, message: 'Token revoked.', data: { id } })
}
