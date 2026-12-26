import type { NextRequest } from 'next/server'

import { resolveIntegrationContext } from '@/services/auth/integrationAuth'
import { requireTursoClient } from '@/services/turso/client'
import { resolvePrimaryAdminUserId } from '@/services/turso/userSettings'

/**
 * Resolve authenticated owner user ID for Vault zero-knowledge ciphertext sync endpoints.
 * Restricts access strictly to interactive cookie sessions and paired Chrome extensions
 * (never exposing Vault sync endpoints to third-party MCP `mm_...` API tokens).
 * @param req Incoming Next.js request
 * @param scope Required settings scope (`settings:read` or `settings:write`)
 * @returns Authenticated user ID or `null`
 */
export async function resolveVaultOwnerUserId(req: NextRequest, scope: 'settings:read' | 'settings:write'): Promise<string | null> {
  const auth = await resolveIntegrationContext(req, scope)
  if (!auth || (auth.source !== 'extension_session' && auth.source !== 'cookie')) {
    return null
  }
  if (auth.userId) {
    return auth.userId
  }
  const db = requireTursoClient()
  return resolvePrimaryAdminUserId(db)
}
