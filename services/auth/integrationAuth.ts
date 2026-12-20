import { timingSafeEqual } from 'node:crypto'

import type { NextRequest } from 'next/server'

import { validateCookie } from '@/services/auth/access'
import { getCurrentSessionUser } from '@/services/auth/session'
import { type ApiTokenScope, verifyApiToken } from '@/services/turso/apiTokens'
import { getTursoClient } from '@/services/turso/client'
import { verifyExtensionAccessToken } from '@/services/turso/extensionSessions'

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
  scopes?: ApiTokenScope[]
  sessionId?: string
}

/**
 * Resolve caller identity and scopes for REST v1 / MCP / extension Tier 1 routes.
 * Supports: Turso scoped `Authorization: Bearer mm_...`, revocable extension session JWT (`ext_access`),
 * web session cookie, and legacy `x-api-key`.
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
        return { ok: true, source: 'api_token', userId: verified.userId, scopes: verified.scopes }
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
    return { ok: true, source: 'cookie', userId: session?.user.id }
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
