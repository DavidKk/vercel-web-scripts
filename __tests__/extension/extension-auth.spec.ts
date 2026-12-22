import { webcrypto } from 'node:crypto'

import {
  EXTENSION_SERVICE_AUTH_STORAGE_KEY,
  type ExtensionServiceAuthSession,
  generatePkcePair,
  getValidExtensionAccessToken,
  saveServiceAuth,
  toPublicAuthSession,
} from '../../extension/src/shared/extension-auth'

describe('extension-auth helpers', () => {
  const store: Record<string, unknown> = {}

  beforeAll(() => {
    if (!globalThis.crypto?.subtle) {
      Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true })
    }
    ;(globalThis as unknown as { chrome: unknown }).chrome = {
      storage: {
        local: {
          get: jest.fn(async (key: string) => ({ [key]: store[key] })),
          set: jest.fn(async (patch: Record<string, unknown>) => {
            Object.assign(store, patch)
          }),
        },
      },
    }
  })

  beforeEach(() => {
    delete store[EXTENSION_SERVICE_AUTH_STORAGE_KEY]
  })

  it('should generate PKCE S256 verifier, challenge, and state and strip tokens from public session', async () => {
    const pair = await generatePkcePair()
    expect(pair.codeVerifier.length).toBeGreaterThanOrEqual(43)
    expect(pair.codeChallenge.length).toBeGreaterThanOrEqual(43)
    expect(pair.state.length).toBeGreaterThanOrEqual(32)

    const session: ExtensionServiceAuthSession = {
      sessionId: 'sess-1',
      baseUrl: 'https://magky.example',
      accessToken: 'jwt.secret.token',
      refreshToken: 'mmr_secret',
      expiresAt: Date.now() + 600_000,
      scopes: ['settings:read'],
      user: { id: 'u1', username: 'alice', role: 'user' },
    }
    const pub = toPublicAuthSession(session)
    expect(pub).toEqual({
      sessionId: 'sess-1',
      baseUrl: 'https://magky.example',
      expiresAt: session.expiresAt,
      scopes: ['settings:read'],
      user: { id: 'u1', username: 'alice', role: 'user' },
    })
    expect('accessToken' in (pub as object)).toBe(false)
    expect('refreshToken' in (pub as object)).toBe(false)
  })

  it('should deduplicate concurrent refreshes and clear session on 401', async () => {
    await saveServiceAuth('svc-1', {
      sessionId: 'sess-1',
      baseUrl: 'https://magky.example',
      accessToken: 'old.jwt.token',
      refreshToken: 'mmr_old',
      expiresAt: Date.now() - 1000,
      scopes: ['settings:read'],
      user: { id: 'u1', username: 'alice', role: 'user' },
    })

    const fetchMock = jest.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        data: {
          sessionId: 'sess-1',
          accessToken: 'new.jwt.token',
          refreshToken: 'mmr_new',
          expiresAt: Date.now() + 900_000,
          scopes: ['settings:read'],
          user: { id: 'u1', username: 'alice', role: 'user' },
        },
      }),
    }))

    const [t1, t2] = await Promise.all([
      getValidExtensionAccessToken('svc-1', 'https://magky.example', { fetchImpl: fetchMock as unknown as typeof fetch }),
      getValidExtensionAccessToken('svc-1', 'https://magky.example', { fetchImpl: fetchMock as unknown as typeof fetch }),
    ])
    expect(t1).toBe('new.jwt.token')
    expect(t2).toBe('new.jwt.token')
    expect(fetchMock).toHaveBeenCalledTimes(1)

    const unauthorizedFetch = jest.fn(async () => ({ ok: false, status: 401, json: async () => ({}) }))
    const after401 = await getValidExtensionAccessToken('svc-1', 'https://magky.example', {
      forceRefresh: true,
      fetchImpl: unauthorizedFetch as unknown as typeof fetch,
    })
    expect(after401).toBeNull()
    expect((store[EXTENSION_SERVICE_AUTH_STORAGE_KEY] as Record<string, unknown>)['svc-1']).toBeUndefined()
  })
})
