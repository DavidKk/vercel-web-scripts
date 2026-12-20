/**
 * Background OAuth Authorization Code + PKCE S256 login flow for the Chrome extension.
 * Uses `chrome.tabs.create` + `chrome.tabs.onUpdated` (no extra manifest permissions required).
 */

import { clearServiceAuth, generatePkcePair, loadServiceAuth, saveServiceAuth } from '../shared/extension-auth'
import { normalizeBaseUrl } from '../shared/extension-services'
import { extensionLogger } from '../shared/logger'

const PENDING_AUTH_STORAGE_KEY = 'vws_ext_auth_pending'
const PENDING_AUTH_MAX_AGE_MS = 10 * 60_000

interface PendingExtensionAuth {
  state: string
  serviceId: string
  baseUrl: string
  redirectUri: string
  codeVerifier: string
  tabId?: number
  createdAt: number
}

let tabListenerInstalled = false

/** Extension callback URL intercepted in background after consent. */
export function getExtensionAuthRedirectUri(): string {
  return `${chrome.runtime.getURL('admin.html')}?ext_auth=1`
}

function isExtensionAuthCallbackUrl(rawUrl: string): boolean {
  try {
    const expected = new URL(chrome.runtime.getURL('admin.html'))
    const actual = new URL(rawUrl)
    return actual.protocol === expected.protocol && actual.host === expected.host && actual.pathname === expected.pathname && actual.searchParams.get('ext_auth') === '1'
  } catch {
    return false
  }
}

async function readPendingAuth(): Promise<PendingExtensionAuth | null> {
  const data = await chrome.storage.session.get(PENDING_AUTH_STORAGE_KEY)
  const raw = data[PENDING_AUTH_STORAGE_KEY] as Partial<PendingExtensionAuth> | undefined
  if (!raw || typeof raw !== 'object' || !raw.state || !raw.serviceId || !raw.codeVerifier || !raw.baseUrl || !raw.redirectUri) {
    return null
  }
  return raw as PendingExtensionAuth
}

async function clearPendingAuth(): Promise<void> {
  await chrome.storage.session.remove(PENDING_AUTH_STORAGE_KEY)
}

function notifyAuthChanged(payload: { serviceId: string; authenticated?: boolean; error?: string }): void {
  void chrome.runtime.sendMessage({ type: 'EXT_AUTH_CHANGED', ...payload }).catch(() => undefined)
}

/**
 * Start an Authorization Code + PKCE sign-in tab against the selected Magky server.
 */
export async function startExtensionAuthLogin(serviceId: string, baseUrl: string, label?: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const origin = normalizeBaseUrl(baseUrl)
  if (!serviceId || !origin) {
    return { ok: false, error: 'Missing server URL or id.' }
  }

  const redirectUri = getExtensionAuthRedirectUri()
  const { codeVerifier, codeChallenge, state } = await generatePkcePair()
  const deviceName = label?.trim() ? `Magky Extension (${label.trim().slice(0, 40)})` : 'Magky Chrome Extension'

  const authorizeUrl = new URL(`${origin}/extension/authorize`)
  authorizeUrl.searchParams.set('redirect_uri', redirectUri)
  authorizeUrl.searchParams.set('state', state)
  authorizeUrl.searchParams.set('code_challenge', codeChallenge)
  authorizeUrl.searchParams.set('code_challenge_method', 'S256')
  authorizeUrl.searchParams.set('device_name', deviceName)

  const pending: PendingExtensionAuth = {
    state,
    serviceId,
    baseUrl: origin,
    redirectUri,
    codeVerifier,
    createdAt: Date.now(),
  }
  await chrome.storage.session.set({ [PENDING_AUTH_STORAGE_KEY]: pending })

  const tab = await chrome.tabs.create({ url: authorizeUrl.toString(), active: true })
  if (tab.id != null) {
    await chrome.storage.session.set({ [PENDING_AUTH_STORAGE_KEY]: { ...pending, tabId: tab.id } })
  }
  return { ok: true }
}

/**
 * Revoke the server session best-effort and clear local extension credentials.
 */
export async function logoutExtensionAuth(serviceId: string, baseUrl: string): Promise<void> {
  const origin = normalizeBaseUrl(baseUrl)
  const session = await loadServiceAuth(serviceId)
  if (session && origin) {
    await fetch(`${origin}/api/auth/extension/revoke`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.accessToken}`,
      },
      body: JSON.stringify({ refreshToken: session.refreshToken }),
      cache: 'no-store',
    }).catch(() => undefined)
  }
  await clearServiceAuth(serviceId)
  notifyAuthChanged({ serviceId, authenticated: false })
}

async function handleAuthCallback(tabId: number, callbackUrl: string): Promise<void> {
  const pending = await readPendingAuth()
  if (!pending) return

  const parsed = new URL(callbackUrl)
  const state = parsed.searchParams.get('state')?.trim() ?? ''
  if (state !== pending.state) {
    return
  }

  // Consume pending state immediately so duplicate tab events cannot replay the exchange.
  await clearPendingAuth()

  const closeTab = () => {
    void chrome.tabs.remove(tabId).catch(() => undefined)
  }

  if (Date.now() - pending.createdAt > PENDING_AUTH_MAX_AGE_MS) {
    notifyAuthChanged({ serviceId: pending.serviceId, authenticated: false, error: 'Authorization timed out. Please try again.' })
    closeTab()
    return
  }

  const oauthError = parsed.searchParams.get('error')?.trim()
  if (oauthError) {
    notifyAuthChanged({
      serviceId: pending.serviceId,
      authenticated: false,
      error: oauthError === 'access_denied' ? 'Authorization was denied.' : oauthError,
    })
    closeTab()
    return
  }

  const code = parsed.searchParams.get('code')?.trim() ?? ''
  if (!code) {
    notifyAuthChanged({ serviceId: pending.serviceId, authenticated: false, error: 'Missing authorization code.' })
    closeTab()
    return
  }

  try {
    const res = await fetch(`${pending.baseUrl}/api/auth/extension/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        grant_type: 'authorization_code',
        code,
        code_verifier: pending.codeVerifier,
        redirect_uri: pending.redirectUri,
      }),
      cache: 'no-store',
    })
    const json = (await res.json().catch(() => null)) as {
      message?: string
      data?: {
        sessionId?: string
        accessToken?: string
        refreshToken?: string
        expiresAt?: number
        scopes?: string[]
        user?: { id: string; username: string; role: 'admin' | 'user' }
      }
    } | null
    const issued = json?.data
    if (!res.ok || !issued?.sessionId || !issued.accessToken || !issued.refreshToken || !issued.user) {
      const message = json?.message || `HTTP ${res.status}`
      extensionLogger.warn('Extension OAuth code exchange failed', { serviceId: pending.serviceId, status: res.status })
      notifyAuthChanged({ serviceId: pending.serviceId, authenticated: false, error: message })
      closeTab()
      return
    }

    await saveServiceAuth(pending.serviceId, {
      sessionId: issued.sessionId,
      baseUrl: pending.baseUrl,
      accessToken: issued.accessToken,
      refreshToken: issued.refreshToken,
      expiresAt: typeof issued.expiresAt === 'number' ? issued.expiresAt : Date.now() + 14 * 60_000,
      scopes: Array.isArray(issued.scopes) ? issued.scopes : [],
      user: issued.user,
    })
    notifyAuthChanged({ serviceId: pending.serviceId, authenticated: true })
    closeTab()
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Network error'
    extensionLogger.warn('Extension OAuth code exchange error', message)
    notifyAuthChanged({ serviceId: pending.serviceId, authenticated: false, error: message })
    closeTab()
  }
}

/**
 * Register the tab listener that intercepts the PKCE redirect back to `admin.html?ext_auth=1`.
 */
export function initExtensionAuthTabListener(): void {
  if (tabListenerInstalled || typeof chrome === 'undefined' || !chrome.tabs?.onUpdated) {
    return
  }
  tabListenerInstalled = true
  chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    const candidateUrl = changeInfo.url ?? tab.url
    if (!candidateUrl || !isExtensionAuthCallbackUrl(candidateUrl)) {
      return
    }
    void handleAuthCallback(tabId, candidateUrl)
  })
}
