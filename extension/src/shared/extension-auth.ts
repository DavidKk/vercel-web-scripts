/**
 * Per-service OAuth PKCE session storage & single-flight token refresh for the Chrome extension.
 *
 * Security notes:
 * - Stored exclusively in `chrome.storage.local` under `vws_extension_service_auth`.
 * - Never synced to servers and never written to debug/operation logs.
 * - Access tokens are short-lived JWTs; refresh tokens rotate on each use with a per-service single-flight lock.
 */

import { isSealedExtensionSecret, openExtensionSecret, type SealedExtensionSecret, sealExtensionSecret } from './credential-vault'
import { normalizeBaseUrl } from './extension-services'

export const EXTENSION_SERVICE_AUTH_STORAGE_KEY = 'vws_extension_service_auth'
export const EXTENSION_ACCESS_REFRESH_BUFFER_MS = 60_000

export interface ExtensionServiceAuthUser {
  id: string
  username: string
  role: 'admin' | 'user'
}

export interface ExtensionServiceAuthSession {
  sessionId: string
  baseUrl: string
  accessToken: string
  refreshToken: string
  expiresAt: number
  scopes: string[]
  user: ExtensionServiceAuthUser
}

export interface PublicExtensionServiceAuthSession {
  sessionId: string
  baseUrl: string
  expiresAt: number
  scopes: string[]
  user: ExtensionServiceAuthUser
}

export interface PkcePair {
  codeVerifier: string
  codeChallenge: string
  state: string
}

const refreshInFlight = new Map<string, Promise<ExtensionServiceAuthSession | null>>()

/** Strip sensitive token material before returning auth state to extension UI pages. */
export function toPublicAuthSession(session: ExtensionServiceAuthSession | null): PublicExtensionServiceAuthSession | null {
  if (!session) return null
  return {
    sessionId: session.sessionId,
    baseUrl: session.baseUrl,
    expiresAt: session.expiresAt,
    scopes: session.scopes,
    user: session.user,
  }
}

/** Encode arbitrary bytes into URL-safe Base64 without padding (RFC 7636). */
export function base64UrlEncode(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i])
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** Generate a PKCE S256 verifier/challenge pair and CSRF state value via Web Crypto. */
export async function generatePkcePair(): Promise<PkcePair> {
  const verifierBytes = new Uint8Array(32)
  const stateBytes = new Uint8Array(24)
  crypto.getRandomValues(verifierBytes)
  crypto.getRandomValues(stateBytes)

  const codeVerifier = base64UrlEncode(verifierBytes)
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(codeVerifier))
  const codeChallenge = base64UrlEncode(new Uint8Array(digest))
  const state = base64UrlEncode(stateBytes)

  return { codeVerifier, codeChallenge, state }
}

interface StoredExtensionServiceAuthSession {
  sessionId: string
  baseUrl: string
  accessToken: string | SealedExtensionSecret
  refreshToken: string | SealedExtensionSecret
  expiresAt: number
  scopes: string[]
  user: ExtensionServiceAuthUser
}

async function readRawAuthMap(): Promise<Record<string, StoredExtensionServiceAuthSession>> {
  const data = await chrome.storage.local.get(EXTENSION_SERVICE_AUTH_STORAGE_KEY)
  const raw = data[EXTENSION_SERVICE_AUTH_STORAGE_KEY]
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {}
  }
  return raw as Record<string, StoredExtensionServiceAuthSession>
}

/** Load and decrypt all stored per-service auth sessions (auto-migrates legacy plaintext when Vault is active). */
export async function loadAllServiceAuth(): Promise<Record<string, ExtensionServiceAuthSession>> {
  const rawMap = await readRawAuthMap()
  const out: Record<string, ExtensionServiceAuthSession> = {}
  let needsMigration = false
  for (const [serviceId, entry] of Object.entries(rawMap)) {
    if (!entry || typeof entry !== 'object') continue
    if (!isSealedExtensionSecret(entry.accessToken) || !isSealedExtensionSecret(entry.refreshToken)) {
      needsMigration = true
    }
    const [accessToken, refreshToken] = await Promise.all([
      openExtensionSecret(entry.accessToken, `ext-auth:${serviceId}:access`),
      openExtensionSecret(entry.refreshToken, `ext-auth:${serviceId}:refresh`),
    ])
    if (!accessToken || !refreshToken) continue
    out[serviceId] = {
      sessionId: entry.sessionId,
      baseUrl: entry.baseUrl,
      accessToken,
      refreshToken,
      expiresAt: entry.expiresAt,
      scopes: entry.scopes,
      user: entry.user,
    }
  }
  if (needsMigration) {
    void migrateLegacyServiceAuthEntries(rawMap, out)
  }
  return out
}

async function migrateLegacyServiceAuthEntries(rawMap: Record<string, StoredExtensionServiceAuthSession>, decrypted: Record<string, ExtensionServiceAuthSession>): Promise<void> {
  let changed = false
  const nextMap: Record<string, StoredExtensionServiceAuthSession> = { ...rawMap }
  for (const [serviceId, session] of Object.entries(decrypted)) {
    const prev = rawMap[serviceId]
    if (!prev) continue
    const nextAccess = isSealedExtensionSecret(prev.accessToken) ? prev.accessToken : await sealExtensionSecret(session.accessToken, `ext-auth:${serviceId}:access`)
    const nextRefresh = isSealedExtensionSecret(prev.refreshToken) ? prev.refreshToken : await sealExtensionSecret(session.refreshToken, `ext-auth:${serviceId}:refresh`)
    const accessSealed = isSealedExtensionSecret(nextAccess) && !isSealedExtensionSecret(prev.accessToken)
    const refreshSealed = isSealedExtensionSecret(nextRefresh) && !isSealedExtensionSecret(prev.refreshToken)
    if (accessSealed || refreshSealed) {
      nextMap[serviceId] = { ...prev, accessToken: nextAccess, refreshToken: nextRefresh }
      changed = true
    }
  }
  if (changed) {
    await chrome.storage.local.set({ [EXTENSION_SERVICE_AUTH_STORAGE_KEY]: nextMap }).catch(() => undefined)
  }
}

/** Load and decrypt the stored auth session for a single service id (auto-migrates legacy plaintext when Vault is active). */
export async function loadServiceAuth(serviceId: string): Promise<ExtensionServiceAuthSession | null> {
  const rawMap = await readRawAuthMap()
  const entry = rawMap[serviceId]
  if (!entry || typeof entry !== 'object') {
    return null
  }
  const [accessToken, refreshToken] = await Promise.all([
    openExtensionSecret(entry.accessToken, `ext-auth:${serviceId}:access`),
    openExtensionSecret(entry.refreshToken, `ext-auth:${serviceId}:refresh`),
  ])
  if (!accessToken || !refreshToken) {
    return null
  }
  const session: ExtensionServiceAuthSession = {
    sessionId: entry.sessionId,
    baseUrl: entry.baseUrl,
    accessToken,
    refreshToken,
    expiresAt: entry.expiresAt,
    scopes: entry.scopes,
    user: entry.user,
  }
  if (!isSealedExtensionSecret(entry.accessToken) || !isSealedExtensionSecret(entry.refreshToken)) {
    void migrateLegacyServiceAuthEntries(rawMap, { [serviceId]: session })
  }
  return session
}

/** Persist an auth session for a service id with tokens sealed via AES-256-GCM. */
export async function saveServiceAuth(serviceId: string, session: ExtensionServiceAuthSession): Promise<void> {
  const rawMap = await readRawAuthMap()
  const [accessToken, refreshToken] = await Promise.all([
    sealExtensionSecret(session.accessToken, `ext-auth:${serviceId}:access`),
    sealExtensionSecret(session.refreshToken, `ext-auth:${serviceId}:refresh`),
  ])
  rawMap[serviceId] = {
    sessionId: session.sessionId,
    baseUrl: normalizeBaseUrl(session.baseUrl),
    accessToken,
    refreshToken,
    expiresAt: session.expiresAt,
    scopes: session.scopes,
    user: session.user,
  }
  await chrome.storage.local.set({ [EXTENSION_SERVICE_AUTH_STORAGE_KEY]: rawMap })
}

/** Remove the stored auth session for a service id. */
export async function clearServiceAuth(serviceId: string): Promise<void> {
  const rawMap = await readRawAuthMap()
  if (!(serviceId in rawMap)) return
  delete rawMap[serviceId]
  await chrome.storage.local.set({ [EXTENSION_SERVICE_AUTH_STORAGE_KEY]: rawMap })
}

interface TokenApiResponse {
  data?: {
    sessionId?: string
    accessToken?: string
    refreshToken?: string
    expiresAt?: number
    scopes?: string[]
    user?: ExtensionServiceAuthUser
  }
}

/**
 * Rotate the refresh token and obtain a fresh access JWT using a per-service single-flight lock.
 * Clears local credentials when the server rejects the refresh token (401/403).
 */
export async function refreshServiceAuthToken(serviceId: string, baseUrl: string, fetchImpl: typeof fetch = fetch): Promise<ExtensionServiceAuthSession | null> {
  const existingPromise = refreshInFlight.get(serviceId)
  if (existingPromise) {
    return existingPromise
  }

  const origin = normalizeBaseUrl(baseUrl)
  const task = (async (): Promise<ExtensionServiceAuthSession | null> => {
    const current = await loadServiceAuth(serviceId)
    if (!current || !origin || normalizeBaseUrl(current.baseUrl) !== origin) {
      return null
    }

    try {
      const res = await fetchImpl(`${origin}/api/auth/extension/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          grant_type: 'refresh_token',
          refresh_token: current.refreshToken,
        }),
        cache: 'no-store',
      })
      if (res.status === 401 || res.status === 403) {
        await clearServiceAuth(serviceId)
        return null
      }
      if (!res.ok) {
        return null
      }
      const json = (await res.json().catch(() => null)) as TokenApiResponse | null
      const issued = json?.data
      if (!issued?.accessToken || !issued?.refreshToken || !issued?.sessionId || !issued?.user) {
        return null
      }
      const next: ExtensionServiceAuthSession = {
        sessionId: issued.sessionId,
        baseUrl: origin,
        accessToken: issued.accessToken,
        refreshToken: issued.refreshToken,
        expiresAt: typeof issued.expiresAt === 'number' ? issued.expiresAt : Date.now() + 14 * 60_000,
        scopes: Array.isArray(issued.scopes) ? issued.scopes : current.scopes,
        user: issued.user,
      }
      await saveServiceAuth(serviceId, next)
      return next
    } catch {
      return null
    }
  })()

  refreshInFlight.set(serviceId, task)
  try {
    return await task
  } finally {
    refreshInFlight.delete(serviceId)
  }
}

/**
 * Return a valid access JWT for the given service, transparently refreshing when close to expiry.
 */
export async function getValidExtensionAccessToken(serviceId: string, baseUrl: string, options?: { forceRefresh?: boolean; fetchImpl?: typeof fetch }): Promise<string | null> {
  const origin = normalizeBaseUrl(baseUrl)
  if (!serviceId || !origin) return null

  const session = await loadServiceAuth(serviceId)
  if (!session || normalizeBaseUrl(session.baseUrl) !== origin) {
    return null
  }

  const stillFresh = !options?.forceRefresh && session.expiresAt - Date.now() > EXTENSION_ACCESS_REFRESH_BUFFER_MS
  if (stillFresh) {
    return session.accessToken
  }

  const refreshed = await refreshServiceAuthToken(serviceId, origin, options?.fetchImpl)
  return refreshed?.accessToken ?? null
}

/**
 * Perform an authenticated `fetch` against a Magky service using its stored Extension OAuth PKCE
 * access token (`Authorization: Bearer ...`) when present, with automatic single-flight refresh
 * on HTTP 401 and cookie (`credentials: 'include'`) fallback.
 * When `service.scriptKey` is provided, also attaches `x-script-key` so public read-only Team Demo
 * workspaces can serve Skills and Scripts without requiring user sign-in.
 * @param service Target service descriptor containing `id`, `baseUrl`, and optional `scriptKey`
 * @param path Relative API path starting with `/` (e.g. `/api/v1/scripts/foo.ts`)
 * @param init Standard `RequestInit` options
 * @returns Fetch `Response` from the target service
 */
export async function fetchWithServiceAuth(service: { id: string; baseUrl: string; scriptKey?: string }, path: string, init: RequestInit = {}): Promise<Response> {
  const origin = normalizeBaseUrl(service.baseUrl)
  const url = `${origin}${path.startsWith('/') ? path : `/${path}`}`
  const baseHeaders = new Headers(init.headers ?? {})
  const trimmedScriptKey = service.scriptKey?.trim() ?? ''

  if (trimmedScriptKey && !baseHeaders.has('x-script-key')) {
    baseHeaders.set('x-script-key', trimmedScriptKey)
  }

  const token = service.id ? await getValidExtensionAccessToken(service.id, origin).catch(() => null) : null
  if (token && !baseHeaders.has('Authorization')) {
    baseHeaders.set('Authorization', `Bearer ${token}`)
  }

  let res = await fetch(url, {
    ...init,
    credentials: init.credentials ?? 'include',
    headers: baseHeaders,
  })

  if (res.status === 401 && token && service.id) {
    const refreshed = await getValidExtensionAccessToken(service.id, origin, { forceRefresh: true }).catch(() => null)
    const retryHeaders = new Headers(init.headers ?? {})
    if (trimmedScriptKey && !retryHeaders.has('x-script-key')) {
      retryHeaders.set('x-script-key', trimmedScriptKey)
    }
    if (refreshed) {
      retryHeaders.set('Authorization', `Bearer ${refreshed}`)
    }
    res = await fetch(url, {
      ...init,
      credentials: init.credentials ?? 'include',
      headers: retryHeaders,
    })
  }

  return res
}
