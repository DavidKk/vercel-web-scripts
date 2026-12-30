import { timingSafeEqual } from 'node:crypto'

import type { NextRequest } from 'next/server'

import { validateCookie } from '@/services/auth/access'
import { getCurrentSessionUser } from '@/services/auth/session'
import { getTampermonkeyScriptKey } from '@/services/runtime/scriptKey'
import { type ApiTokenScope, verifyApiToken } from '@/services/turso/apiTokens'
import { getTursoClient } from '@/services/turso/client'
import { verifyExtensionAccessToken } from '@/services/turso/extensionSessions'
import { getUserById } from '@/services/turso/users'
import { getWorkspaceType } from '@/services/turso/workspace'

/**
 * Parse MCP headers from env SCRIPTS_MCP_HEADERS.
 */
export function getConfiguredMCPHeaders(): Record<string, string> {
  const rawHeaders = process.env.SCRIPTS_MCP_HEADERS?.trim()
  if (rawHeaders) {
    try {
      const parsed = JSON.parse(rawHeaders) as unknown
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const normalized = Object.entries(parsed).reduce<Record<string, string>>((acc, [key, value]) => {
          if (typeof value === 'string') {
            const headerKey = key.trim()
            const headerValue = value.trim()
            if (headerKey && headerValue) {
              acc[headerKey] = headerValue
            }
          }
          return acc
        }, {})
        if (Object.keys(normalized).length > 0) {
          return normalized
        }
      }
    } catch {
      // Ignore invalid JSON and treat as unconfigured.
    }
  }

  return {}
}

/**
 * Compare two strings in constant time to reduce timing leaks on API keys.
 * @param a First secret string
 * @param b Second secret string
 * @returns True when lengths match and bytes are equal
 */
function timingSafeStringEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a, 'utf8')
  const bb = Buffer.from(b, 'utf8')
  if (ba.length !== bb.length) {
    return false
  }
  return timingSafeEqual(ba, bb)
}

export interface IntegrationAuthContext {
  ok: true
  source: 'cookie' | 'api_token' | 'extension_session' | 'legacy_header'
  userId?: string
  userRole?: 'admin' | 'user'
  scopes?: ApiTokenScope[]
  sessionId?: string
}

/**
 * Resolve caller identity and scopes for REST v1 / MCP / extension Tier 1 routes.
 * Supports: Turso scoped `Authorization: Bearer mm_...`, revocable extension session JWT (`ext_access`),
 * web session cookie, and legacy `x-api-key`.
 * @param req Incoming Next.js request
 * @param requiredScope Optional scope checked for Turso API tokens and extension sessions
 * @returns Resolved auth context or null when unauthenticated
 */
export async function resolveIntegrationContext(req: NextRequest, requiredScope?: ApiTokenScope): Promise<IntegrationAuthContext | null> {
  // 1. Bearer credentials (scoped API token or short-lived revocable extension session JWT)
  const authHeader = req.headers.get('authorization')?.trim() ?? ''
  if (authHeader.toLowerCase().startsWith('bearer ')) {
    const rawToken = authHeader.slice(7).trim()
    const db = getTursoClient()
    if (rawToken.startsWith('mm_')) {
      if (!db) {
        return null
      }
      const verified = await verifyApiToken(rawToken, requiredScope, db)
      if (verified) {
        const tokenUser = await getUserById(verified.userId, db).catch(() => null)
        return {
          ok: true,
          source: 'api_token',
          userId: verified.userId,
          userRole: tokenUser?.role,
          scopes: verified.scopes,
        }
      }
      return null
    }
    if (rawToken.split('.').length === 3) {
      if (!db) {
        return null
      }
      const verified = await verifyExtensionAccessToken(rawToken, requiredScope, db)
      if (verified) {
        return {
          ok: true,
          source: 'extension_session',
          userId: verified.userId,
          userRole: verified.role,
          scopes: verified.scopes,
          sessionId: verified.sessionId,
        }
      }
      return null
    }
    return null
  }

  // 2. Web session cookie
  if (await validateCookie()) {
    const session = await getCurrentSessionUser()
    return {
      ok: true,
      source: 'cookie',
      userId: session?.user.id,
      userRole: session?.user.role,
    }
  }

  // 3. Legacy SCRIPTS_MCP_HEADERS x-api-key fallback
  const configuredHeaders = getConfiguredMCPHeaders()
  const configuredApiKey = Object.entries(configuredHeaders).find(([headerName]) => headerName.toLowerCase() === 'x-api-key')?.[1]
  if (!configuredApiKey) {
    return null
  }

  const headerKey = req.headers.get('x-api-key')?.trim() ?? ''
  if (!headerKey || !timingSafeStringEqual(headerKey, configuredApiKey)) {
    return null
  }

  return { ok: true, source: 'legacy_header' }
}

/**
 * Authorize script integration routes (REST v1, MCP): scoped Bearer token, session cookie, or x-api-key.
 * @param req Incoming Next.js request
 * @param requiredScope Optional scope checked for Turso API tokens
 * @returns True when the caller may use script CRUD integration APIs
 */
export async function authorizeScriptIntegration(req: NextRequest, requiredScope?: ApiTokenScope): Promise<boolean> {
  return Boolean(await resolveIntegrationContext(req, requiredScope))
}

/**
 * Authorize read-only capability endpoints (`GET /api/v1/skills*`, `GET /api/v1/scripts*`, `GET /api/settings/rules`).
 * On `team` workspaces, also allows unauthenticated read-only sync when `x-script-key` matches the workspace script key
 * so external Demo users can consume shared Team Skills and Scripts without needing an account.
 * @param req Incoming Next.js request
 * @param requiredScope Optional read scope for authenticated tokens
 * @returns True when read access is permitted
 */
export async function authorizeWorkspaceReadIntegration(req: NextRequest, requiredScope?: ApiTokenScope): Promise<boolean> {
  const ctx = await resolveIntegrationContext(req, requiredScope)
  if (ctx) {
    return true
  }

  const providedScriptKey = req.headers.get('x-script-key')?.trim() ?? ''
  if (!providedScriptKey) {
    return false
  }

  const db = getTursoClient()
  if (!db) {
    return false
  }
  const workspaceType = await getWorkspaceType(db).catch(() => 'personal' as const)
  if (workspaceType !== 'team') {
    return false
  }

  try {
    const expectedKey = getTampermonkeyScriptKey()
    return Boolean(expectedKey && timingSafeStringEqual(providedScriptKey, expectedKey))
  } catch {
    return false
  }
}

export type WorkspaceWriteAuthResult = { allowed: true; ctx: IntegrationAuthContext } | { allowed: false; status: 401 | 403; message: string }

/**
 * Authorize write mutations (`PUT` / `POST` / `PATCH` / `DELETE`) on scripts, skills, and URL rules.
 * - On `personal` workspaces: permits authenticated owner sessions and scoped tokens.
 * - On `team` workspaces: strictly enforces read-only protection for connected extensions and non-admin members,
 *   permitting writes only from `admin` web sessions or admin-issued `mm_...` API tokens with explicit write scope.
 * @param req Incoming Next.js request
 * @param writeScope Required write scope (`scripts:write`, `skills:write`, or `settings:write`)
 * @returns Structured authorization outcome with status code and error message when denied
 */
export async function authorizeWorkspaceWriteIntegration(req: NextRequest, writeScope: ApiTokenScope): Promise<WorkspaceWriteAuthResult> {
  const db = getTursoClient()
  const workspaceType = db ? await getWorkspaceType(db).catch(() => 'personal' as const) : ('personal' as const)

  // Resolve without scope first so personal extension sessions (default scopes) keep working on personal servers
  const ctx = await resolveIntegrationContext(req)
  if (!ctx) {
    return { allowed: false, status: 401, message: 'Authentication required.' }
  }

  if (ctx.source === 'api_token' && !(ctx.scopes ?? []).includes(writeScope)) {
    return { allowed: false, status: 403, message: `Missing required API token scope: ${writeScope}.` }
  }

  if (workspaceType === 'team') {
    if (ctx.source === 'extension_session') {
      return {
        allowed: false,
        status: 403,
        message: 'Team workspace is read-only for connected extensions. Connect a Personal server to save custom scripts, skills, or rules.',
      }
    }
    if (ctx.source === 'cookie' && ctx.userRole !== 'admin') {
      return {
        allowed: false,
        status: 403,
        message: 'Read-only team workspace: only administrators can modify shared scripts, skills, or rules.',
      }
    }
    if (ctx.source === 'api_token' && ctx.userRole !== 'admin') {
      return {
        allowed: false,
        status: 403,
        message: 'Read-only team workspace: only administrator API tokens can modify shared assets.',
      }
    }
  }

  return { allowed: true, ctx }
}
