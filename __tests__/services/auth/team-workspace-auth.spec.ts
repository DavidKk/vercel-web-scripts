import type { NextRequest } from 'next/server'

const mockValidateCookie = jest.fn<Promise<boolean>, []>()
const mockGetCurrentSessionUser = jest.fn()
const mockGetTampermonkeyScriptKey = jest.fn<string, []>()
const mockVerifyApiToken = jest.fn()
const mockGetTursoClient = jest.fn()
const mockVerifyExtensionAccessToken = jest.fn()
const mockGetUserById = jest.fn()
const mockGetWorkspaceType = jest.fn()

jest.mock('@/services/auth/access', () => ({
  validateCookie: () => mockValidateCookie(),
}))
jest.mock('@/services/auth/session', () => ({
  getCurrentSessionUser: () => mockGetCurrentSessionUser(),
}))
jest.mock('@/services/runtime/scriptKey', () => ({
  getTampermonkeyScriptKey: () => mockGetTampermonkeyScriptKey(),
}))
jest.mock('@/services/turso/apiTokens', () => ({
  verifyApiToken: (...args: unknown[]) => mockVerifyApiToken(...args),
}))
jest.mock('@/services/turso/client', () => ({
  getTursoClient: () => mockGetTursoClient(),
}))
jest.mock('@/services/turso/extensionSessions', () => ({
  verifyExtensionAccessToken: (...args: unknown[]) => mockVerifyExtensionAccessToken(...args),
}))
jest.mock('@/services/turso/users', () => ({
  getUserById: (...args: unknown[]) => mockGetUserById(...args),
}))
jest.mock('@/services/turso/workspace', () => ({
  getWorkspaceType: (...args: unknown[]) => mockGetWorkspaceType(...args),
}))

import { authorizeWorkspaceReadIntegration, authorizeWorkspaceWriteIntegration } from '@/services/auth/integrationAuth'

function makeRequest(headers: Record<string, string> = {}): NextRequest {
  const h = new Headers(headers)
  return { headers: h } as unknown as NextRequest
}

describe('team vs personal workspace integration authorization', () => {
  const DEMO_SCRIPT_KEY = 'ee29a905e1b9811c5b285a14e35ba38614a27d1e387d2df14d1b1271e24be588'

  beforeEach(() => {
    jest.clearAllMocks()
    mockGetTursoClient.mockReturnValue({ execute: jest.fn() })
    mockValidateCookie.mockResolvedValue(false)
    mockGetCurrentSessionUser.mockResolvedValue(null)
    mockGetTampermonkeyScriptKey.mockReturnValue(DEMO_SCRIPT_KEY)
  })

  it('should allow unauthenticated x-script-key read sync on team workspaces', async () => {
    mockGetWorkspaceType.mockResolvedValue('team')

    const allowed = await authorizeWorkspaceReadIntegration(makeRequest({ 'x-script-key': DEMO_SCRIPT_KEY }), 'skills:read')
    expect(allowed).toBe(true)

    const wrongKey = await authorizeWorkspaceReadIntegration(makeRequest({ 'x-script-key': '0'.repeat(64) }), 'skills:read')
    expect(wrongKey).toBe(false)
  })

  it('should reject unauthenticated x-script-key read sync on personal workspaces', async () => {
    mockGetWorkspaceType.mockResolvedValue('personal')

    const allowed = await authorizeWorkspaceReadIntegration(makeRequest({ 'x-script-key': DEMO_SCRIPT_KEY }), 'skills:read')
    expect(allowed).toBe(false)
  })

  it('should block extension session writes and non-admin cookie writes on team workspaces', async () => {
    mockGetWorkspaceType.mockResolvedValue('team')
    mockVerifyExtensionAccessToken.mockResolvedValue({
      userId: 'u-admin',
      role: 'admin',
      scopes: ['settings:read', 'settings:write'],
      sessionId: 'sess-1',
    })

    const extWrite = await authorizeWorkspaceWriteIntegration(makeRequest({ authorization: 'Bearer a.b.c' }), 'scripts:write')
    expect(extWrite).toEqual({
      allowed: false,
      status: 403,
      message: expect.stringContaining('Team workspace is read-only for connected extensions'),
    })

    mockValidateCookie.mockResolvedValue(true)
    mockGetCurrentSessionUser.mockResolvedValue({
      user: { id: 'u-member', username: 'member', role: 'user' },
    })
    const memberCookieWrite = await authorizeWorkspaceWriteIntegration(makeRequest(), 'skills:write')
    expect(memberCookieWrite.allowed).toBe(false)
    if (!memberCookieWrite.allowed) {
      expect(memberCookieWrite.status).toBe(403)
    }
  })

  it('should allow admin cookie writes on team workspaces and extension session writes on personal workspaces', async () => {
    mockGetWorkspaceType.mockResolvedValue('team')
    mockValidateCookie.mockResolvedValue(true)
    mockGetCurrentSessionUser.mockResolvedValue({
      user: { id: 'u-admin', username: 'admin', role: 'admin' },
    })

    const adminWrite = await authorizeWorkspaceWriteIntegration(makeRequest(), 'skills:write')
    expect(adminWrite.allowed).toBe(true)

    mockGetWorkspaceType.mockResolvedValue('personal')
    mockValidateCookie.mockResolvedValue(false)
    mockVerifyExtensionAccessToken.mockResolvedValue({
      userId: 'u-owner',
      role: 'admin',
      scopes: ['settings:read', 'settings:write'],
      sessionId: 'sess-personal',
    })
    const personalExtWrite = await authorizeWorkspaceWriteIntegration(makeRequest({ authorization: 'Bearer x.y.z' }), 'scripts:write')
    expect(personalExtWrite.allowed).toBe(true)
  })
})
