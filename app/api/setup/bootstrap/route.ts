import { NextResponse } from 'next/server'

import { shouldUseSecureCookie } from '@/services/auth/requestOrigin'
import { createSessionCookieForUser } from '@/services/auth/session'
import { getTursoClient } from '@/services/turso/client'
import { BootstrapError, bootstrapInitialAdmin, getAdminBootstrapStatus } from '@/services/turso/users'
import { isWorkspaceType } from '@/shared/sync/extension-settings'

export const dynamic = 'force-dynamic'

/**
 * GET /api/setup/bootstrap — check whether one-time admin initialization is still open.
 */
export async function GET() {
  const db = getTursoClient()
  if (!db) {
    return NextResponse.json({ code: 503, message: 'Turso database is not configured.', data: null }, { status: 503 })
  }

  const status = await getAdminBootstrapStatus(db)
  return NextResponse.json({ code: 0, message: 'ok', data: status })
}

/**
 * POST /api/setup/bootstrap — initialize the first admin user with the one-time `ADMIN_BOOTSTRAP_TOKEN`.
 * Permanently returns 410 Gone after completion.
 */
export async function POST(request: Request) {
  const db = getTursoClient()
  if (!db) {
    return NextResponse.json({ code: 503, message: 'Turso database is not configured.', data: null }, { status: 503 })
  }

  const body = (await request.json().catch(() => null)) as {
    setupToken?: unknown
    username?: unknown
    email?: unknown
    password?: unknown
    signetSub?: unknown
    workspaceType?: unknown
  } | null

  if (!body || typeof body !== 'object') {
    return NextResponse.json({ code: 400, message: 'Invalid JSON request body.', data: null }, { status: 400 })
  }

  if (body.workspaceType !== undefined && !isWorkspaceType(body.workspaceType)) {
    return NextResponse.json({ code: 400, message: 'workspaceType must be "personal" or "team".', data: null }, { status: 400 })
  }

  try {
    const admin = await bootstrapInitialAdmin(
      {
        setupToken: typeof body.setupToken === 'string' ? body.setupToken : '',
        username: typeof body.username === 'string' ? body.username : '',
        email: typeof body.email === 'string' ? body.email : undefined,
        password: typeof body.password === 'string' ? body.password : undefined,
        signetSub: typeof body.signetSub === 'string' ? body.signetSub : undefined,
        workspaceType: body.workspaceType,
      },
      db
    )

    const authCookie = await createSessionCookieForUser(admin, true, shouldUseSecureCookie(request))
    const headers = new Headers()
    headers.append('Set-Cookie', authCookie)

    return NextResponse.json({ code: 0, message: 'Admin initialized and bootstrap token retired.', data: { user: admin } }, { status: 201, headers })
  } catch (err) {
    if (err instanceof BootstrapError) {
      const status = err.code === 'ALREADY_BOOTSTRAPPED' ? 410 : err.code === 'NOT_CONFIGURED' ? 503 : err.code === 'INVALID_TOKEN' ? 403 : 400
      return NextResponse.json({ code: status, message: err.message, data: { reason: err.code } }, { status })
    }
    const message = err instanceof Error ? err.message : 'Failed to initialize admin.'
    return NextResponse.json({ code: 500, message, data: null }, { status: 500 })
  }
}
