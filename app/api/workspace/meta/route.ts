import { NextResponse } from 'next/server'

import { getTursoClient } from '@/services/turso/client'
import { isAdminBootstrapped } from '@/services/turso/users'
import { getWorkspaceType } from '@/services/turso/workspace'
import { EXTENSION_SYNC_KEYS } from '@/shared/sync/extension-settings'

export const dynamic = 'force-dynamic'

/**
 * GET /api/workspace/meta — expose non-sensitive instance identity for Chrome extension discovery.
 */
export async function GET() {
  const db = getTursoClient()
  if (!db) {
    return NextResponse.json({ code: 503, message: 'Turso database is not configured.', data: null }, { status: 503 })
  }

  const [workspaceType, bootstrapped] = await Promise.all([getWorkspaceType(db), isAdminBootstrapped(db)])

  return NextResponse.json({
    code: 0,
    message: 'ok',
    data: {
      workspaceType,
      bootstrapped,
      syncKeys: [...EXTENSION_SYNC_KEYS],
      apiVersion: 1,
    },
  })
}
