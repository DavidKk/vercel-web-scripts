import { createClient } from '@libsql/client'
import { readFileSync } from 'fs'
import { join } from 'path'

import {
  computePkceS256Challenge,
  createExtensionAuthCode,
  DEFAULT_EXTENSION_SESSION_SCOPES,
  exchangeExtensionAuthCode,
  isValidExtensionRedirectUri,
  listExtensionSessionsForUser,
  refreshExtensionSession,
  resetExtensionAuthTablesCacheForTests,
  revokeExtensionSessionById,
  revokeExtensionSessionByRefreshToken,
  sanitizeExtensionScopes,
  verifyExtensionAccessToken,
} from '@/services/turso/extensionSessions'
import { bootstrapInitialAdmin } from '@/services/turso/users'

async function createInMemoryTestDb() {
  const db = createClient({ url: ':memory:' })
  const schema = readFileSync(join(process.cwd(), 'sql/schema.sql'), 'utf8')
  await db.executeMultiple(schema)
  return db
}

describe('turso extension_sessions PKCE OAuth flow', () => {
  const originalEnv = process.env
  const redirectUri = 'chrome-extension://abcdefghijklmnopabcdefghijklmnop/admin.html?ext_auth=1'
  const codeVerifier = 'a'.repeat(48)

  beforeEach(() => {
    resetExtensionAuthTablesCacheForTests()
    process.env = {
      ...originalEnv,
      ADMIN_BOOTSTRAP_TOKEN: 'test-bootstrap-token-for-ext-auth',
      JWT_SECRET: 'test-jwt-secret-key-for-extension-sessions-32b',
    }
  })

  afterAll(() => {
    process.env = originalEnv
  })

  it('should validate redirect URIs and sanitize requested scopes', () => {
    expect(isValidExtensionRedirectUri(redirectUri)).toBe(true)
    expect(isValidExtensionRedirectUri('https://evil.example/callback')).toBe(false)
    expect(isValidExtensionRedirectUri('chrome-extension://invalid-id/admin.html')).toBe(false)
    expect(sanitizeExtensionScopes(undefined)).toEqual(DEFAULT_EXTENSION_SESSION_SCOPES)
    expect(sanitizeExtensionScopes(['settings:read', 'bogus:scope', 'settings:read'])).toEqual(['settings:read'])
  })

  it('should issue a PKCE auth code, exchange once, verify JWT, rotate refresh token, and revoke immediately', async () => {
    const db = await createInMemoryTestDb()
    const admin = await bootstrapInitialAdmin({ setupToken: 'test-bootstrap-token-for-ext-auth', username: 'admin', password: 'strong-admin-pass-123' }, db)
    const challenge = computePkceS256Challenge(codeVerifier)

    const { code } = await createExtensionAuthCode(
      {
        userId: admin.id,
        redirectUri,
        codeChallenge: challenge,
        deviceName: 'Test Chrome',
        scopes: ['settings:read', 'settings:write'],
      },
      db
    )

    // Wrong verifier fails without consuming the code.
    const wrongVerifier = await exchangeExtensionAuthCode({ code, codeVerifier: 'b'.repeat(48), redirectUri }, db)
    expect(wrongVerifier).toBeNull()

    // Valid exchange succeeds.
    const issued = await exchangeExtensionAuthCode({ code, codeVerifier, redirectUri }, db)
    expect(issued).not.toBeNull()
    expect(issued!.refreshToken.startsWith('mmr_')).toBe(true)
    expect(issued!.scopes).toEqual(['settings:read', 'settings:write'])

    // Replay of the same single-use code fails.
    const replay = await exchangeExtensionAuthCode({ code, codeVerifier, redirectUri }, db)
    expect(replay).toBeNull()

    // Access token passes verification with matching scope and rejects missing scope.
    const verifiedOk = await verifyExtensionAccessToken(issued!.accessToken, 'settings:read', db)
    expect(verifiedOk).toMatchObject({ userId: admin.id, sessionId: issued!.sessionId, role: 'admin' })
    const verifiedMissingScope = await verifyExtensionAccessToken(issued!.accessToken, 'skills:write', db)
    expect(verifiedMissingScope).toBeNull()

    // Refresh rotates the token and invalidates the old refresh token.
    const rotated = await refreshExtensionSession(issued!.refreshToken, db)
    expect(rotated).not.toBeNull()
    expect(rotated!.refreshToken).not.toBe(issued!.refreshToken)
    const oldRefreshReplay = await refreshExtensionSession(issued!.refreshToken, db)
    expect(oldRefreshReplay).toBeNull()

    // Listing shows the active session.
    const list = await listExtensionSessionsForUser(admin.id, db)
    expect(list).toHaveLength(1)
    expect(list[0].revokedAt).toBeNull()

    // Revocation immediately invalidates the access JWT.
    const revoked = await revokeExtensionSessionById(issued!.sessionId, admin.id, db)
    expect(revoked).toBe(true)
    const afterRevoke = await verifyExtensionAccessToken(rotated!.accessToken, 'settings:read', db)
    expect(afterRevoke).toBeNull()
  })

  it('should support revoking a session by refresh token', async () => {
    const db = await createInMemoryTestDb()
    const admin = await bootstrapInitialAdmin({ setupToken: 'test-bootstrap-token-for-ext-auth', username: 'admin', password: 'strong-admin-pass-123' }, db)
    const { code } = await createExtensionAuthCode({ userId: admin.id, redirectUri, codeChallenge: computePkceS256Challenge(codeVerifier) }, db)
    const issued = await exchangeExtensionAuthCode({ code, codeVerifier, redirectUri }, db)
    expect(issued).not.toBeNull()

    expect(await revokeExtensionSessionByRefreshToken(issued!.refreshToken, db)).toBe(true)
    expect(await verifyExtensionAccessToken(issued!.accessToken, undefined, db)).toBeNull()
    expect(await refreshExtensionSession(issued!.refreshToken, db)).toBeNull()
  })
})
