import { redactLogString } from '@shared/logging/redact'
import { PERMISSION_DENIED_CODE } from '@shared/script-permission'
import { applyVaultTemplateReplacements, extractVaultTemplateMatches } from '@shared/vault/vault-types'

const mockEnsureScriptPermissionForTab = jest.fn<Promise<boolean>, unknown[]>()
const mockRemoveSessionPermissionByKey = jest.fn()

jest.mock('@ext/shell/permission-manager', () => ({
  ensureScriptPermissionForTab: (...args: unknown[]) => mockEnsureScriptPermissionForTab(...args),
  removeSessionPermissionByKey: (...args: unknown[]) => mockRemoveSessionPermissionByKey(...args),
}))

jest.mock('@ext/shared/credential-vault', () => ({
  sealExtensionSecret: jest.fn(async (plain: string) => ({ v: 1, iv: 'mock', ct: `sealed:${plain}` })),
  openExtensionSecret: jest.fn(async (sealed: { ct?: string } | string) => {
    if (typeof sealed === 'string') return sealed
    if (sealed && typeof sealed.ct === 'string' && sealed.ct.startsWith('sealed:')) {
      return sealed.ct.slice('sealed:'.length)
    }
    return ''
  }),
}))

jest.mock('@ext/shared/extension-storage', () => ({
  ensureExtensionServicesState: jest.fn(async () => ({ services: [] })),
}))

jest.mock('@ext/shared/extension-auth', () => ({
  fetchWithServiceAuth: jest.fn(),
}))

import {
  consumeVaultSecretForTab,
  deleteVaultSecretItem,
  ensureVaultSecretForTab,
  getPendingVaultSidepanelPrompt,
  getVaultStatus,
  lockVaultSession,
  readVaultItemForAdmin,
  resetVaultCompletely,
  resolvePendingVaultSidepanelPrompt,
  setupNewVault,
  unlockVaultSession,
  upsertVaultSecretItem,
  VAULT_UNLOCK_MODAL_HIDE_MESSAGE_TYPE,
  VAULT_UNLOCK_MODAL_MESSAGE_TYPE,
} from '@ext/shell/vault-manager'

describe('vault-manager and template runtime gates', () => {
  let localStore: Record<string, unknown>
  let sessionStore: Record<string, unknown>
  let mockTabsSendMessage: jest.Mock

  beforeEach(() => {
    localStore = {}
    sessionStore = {}
    mockEnsureScriptPermissionForTab.mockReset()
    mockEnsureScriptPermissionForTab.mockResolvedValue(true)
    mockRemoveSessionPermissionByKey.mockReset()
    mockTabsSendMessage = jest.fn(async () => undefined)

    const makeStorageArea = (bag: Record<string, unknown>) => ({
      get: jest.fn(async (key?: string | string[]) => {
        if (typeof key === 'string') {
          return { [key]: bag[key] }
        }
        return { ...bag }
      }),
      set: jest.fn(async (items: Record<string, unknown>) => {
        Object.assign(bag, items)
      }),
      remove: jest.fn(async (key: string | string[]) => {
        const keys = Array.isArray(key) ? key : [key]
        for (const k of keys) {
          delete bag[k]
        }
      }),
    })

    ;(globalThis as unknown as { chrome: unknown }).chrome = {
      storage: {
        local: makeStorageArea(localStore),
        session: makeStorageArea(sessionStore),
      },
      tabs: {
        sendMessage: mockTabsSendMessage,
      },
    }
  })

  afterEach(async () => {
    await lockVaultSession()
  })

  describe('extractVaultTemplateMatches and applyVaultTemplateReplacements', () => {
    it('should extract and replace {{vault:key}} and {{vault:key.username}} tokens across headers and body', () => {
      const headers = {
        Authorization: 'Bearer {{vault:github.pat}}',
        'X-Account': '{{vault:erp_login.username}}',
      }
      const body = '{"user":"{{vault:erp_login.username}}","pass":"{{vault:erp_login.value}}"}'

      const matches = extractVaultTemplateMatches(headers, body)
      expect(matches).toEqual([
        { rawToken: '{{vault:github.pat}}', key: 'github.pat', field: 'value' },
        { rawToken: '{{vault:erp_login.username}}', key: 'erp_login', field: 'username' },
        { rawToken: '{{vault:erp_login.value}}', key: 'erp_login', field: 'value' },
      ])

      const replacements = new Map<string, string>([
        ['{{vault:github.pat}}', 'ghp_live_token_12345'],
        ['{{vault:erp_login.username}}', 'alice@corp.com'],
        ['{{vault:erp_login.value}}', 'Sup3rS3cret!'],
      ])

      expect(applyVaultTemplateReplacements(headers.Authorization, replacements)).toBe('Bearer ghp_live_token_12345')
      expect(applyVaultTemplateReplacements(body, replacements)).toBe('{"user":"alice@corp.com","pass":"Sup3rS3cret!"}')
    })
  })

  describe('Vault lifecycle, domain allowlist, first-unlock gate, and runtime log masking', () => {
    it('should initialize a 2SKD vault, enforce allowedHosts and permissions, scrub logs, and wipe session on lock', async () => {
      const initial = await getVaultStatus()
      expect(initial.state).toBe('uninitialized')

      const { vaultKey, status: created } = await setupNewVault('CorrectHorse99!')
      expect(vaultKey).toMatch(/^MKV1-/)
      expect(created.state).toBe('unlocked')

      await upsertVaultSecretItem({
        key: 'corp.erp',
        type: 'login',
        allowedHosts: ['*.corp.example.com'],
        syncEnabled: false,
        payload: {
          username: 'david',
          value: 'TopSecretErpPassword2026!',
        },
      })

      // Admin decryption succeeds while unlocked
      const adminRead = await readVaultItemForAdmin('corp.erp')
      expect(adminRead.payload.username).toBe('david')
      expect(adminRead.payload.value).toBe('TopSecretErpPassword2026!')

      // Cross-domain access MUST fail with VAULT_HOST_DENIED before permission or decryption
      await expect(
        consumeVaultSecretForTab({
          tabId: 101,
          tabUrl: 'https://evil.attacker.org/login',
          secretKey: 'corp.erp',
          permission: {
            scriptKey: 'sk1',
            file: 'erp.ts',
            contentHash: 'h1',
            capability: 'vault',
            resource: 'corp.erp',
          },
        })
      ).rejects.toThrow(/VAULT_HOST_DENIED/)

      // Allowed subdomain succeeds and registers runtime secret masking
      const consumed = await consumeVaultSecretForTab({
        tabId: 101,
        tabUrl: 'https://portal.corp.example.com/auth',
        secretKey: 'corp.erp',
        permission: {
          scriptKey: 'sk1',
          file: 'erp.ts',
          contentHash: 'h1',
          capability: 'vault',
          resource: 'corp.erp',
        },
      })
      expect(consumed.secret).toEqual({
        key: 'corp.erp',
        type: 'login',
        username: 'david',
        value: 'TopSecretErpPassword2026!',
      })

      // Runtime log redaction scrubs the decrypted secret dynamically
      expect(redactLogString('Login payload leaked TopSecretErpPassword2026! in error')).toBe('Login payload leaked [MASKED_VAULT_SECRET] in error')

      // Permission denial blocks script access
      mockEnsureScriptPermissionForTab.mockResolvedValueOnce(false)
      await expect(
        consumeVaultSecretForTab({
          tabId: 101,
          tabUrl: 'https://portal.corp.example.com/auth',
          secretKey: 'corp.erp',
          permission: {
            scriptKey: 'sk1',
            file: 'erp.ts',
            contentHash: 'h1',
            capability: 'vault',
            resource: 'corp.erp',
          },
        })
      ).rejects.toThrow(PERMISSION_DENIED_CODE)

      // Locking wipes volatile DEK and purges secret substrings from memory
      const locked = await lockVaultSession()
      expect(locked.state).toBe('locked')
      await expect(readVaultItemForAdmin('corp.erp')).rejects.toThrow(/Vault is locked/)

      // First-Unlock modal gate triggers when script consumes a secret while Vault is locked
      mockTabsSendMessage.mockImplementationOnce(async (_tabId: number, msg: { type?: string }) => {
        if (msg.type === VAULT_UNLOCK_MODAL_MESSAGE_TYPE) {
          await unlockVaultSession('CorrectHorse99!')
        }
      })

      const unlockedOnDemand = await consumeVaultSecretForTab({
        tabId: 101,
        tabUrl: 'https://portal.corp.example.com/auth',
        secretKey: 'corp.erp',
      })
      expect(mockTabsSendMessage).toHaveBeenCalledWith(101, expect.objectContaining({ type: VAULT_UNLOCK_MODAL_MESSAGE_TYPE }))
      expect(mockTabsSendMessage).toHaveBeenCalledWith(101, { type: VAULT_UNLOCK_MODAL_HIDE_MESSAGE_TYPE })
      expect(unlockedOnDemand.secret.value).toBe('TopSecretErpPassword2026!')

      const afterDelete = await deleteVaultSecretItem('corp.erp')
      expect(afterDelete.items).toHaveLength(0)
    }, 20_000)

    it('should enforce exponential lockout cooldown after 5 consecutive wrong passphrases', async () => {
      await setupNewVault('ValidMasterPass1!')
      await lockVaultSession()

      for (let attempt = 1; attempt <= 4; attempt += 1) {
        await expect(unlockVaultSession(`WrongPass-${attempt}`)).rejects.toThrow('Invalid Master Passphrase.')
      }

      // 5th consecutive failure triggers 30s lockout cooldown
      await expect(unlockVaultSession('WrongPass-5')).rejects.toThrow(/Vault locked for 30s/)

      const status = await getVaultStatus()
      expect(status.failedAttempts).toBe(5)
      expect(status.lockedUntil).toBeGreaterThan(Date.now())

      // Even the valid passphrase is rejected while cooldown is active
      await expect(unlockVaultSession('ValidMasterPass1!')).rejects.toThrow(/Too many failed attempts/)

      // Full reset wipes local store, lockout cooldown, and session so a brand-new Vault can be created immediately
      const resetStatus = await resetVaultCompletely({ purgeCloud: false })
      expect(resetStatus.state).toBe('uninitialized')
      expect(resetStatus.failedAttempts).toBe(0)
      expect(resetStatus.lockedUntil).toBe(0)
      expect(resetStatus.items).toHaveLength(0)

      const fresh = await setupNewVault('BrandNewPass123!')
      expect(fresh.status.state).toBe('unlocked')
    }, 25_000)

    it('should keep consumeVaultSecretForTab non-prompting on missing keys while ensureVaultSecretForTab captures via Side Panel locked to tab host', async () => {
      await setupNewVault('SidePanelPass99!')

      // Original GME_getSecret behavior stays unchanged: missing key rejects immediately without prompting
      await expect(
        consumeVaultSecretForTab({
          tabId: 202,
          tabUrl: 'https://oa.internal.example.com/login',
          secretKey: 'oa.account',
        })
      ).rejects.toThrow(/VAULT_KEY_NOT_FOUND/)
      expect(mockTabsSendMessage).not.toHaveBeenCalled()

      // Lock the Vault first to verify combined unlock + capture in Side Panel
      await lockVaultSession()

      mockTabsSendMessage.mockImplementationOnce(async (_tabId: number, msg: { type?: string }) => {
        if (msg.type === VAULT_UNLOCK_MODAL_MESSAGE_TYPE) {
          const pending = await getPendingVaultSidepanelPrompt(202)
          expect(pending).not.toBeNull()
          expect(pending?.kind).toBe('capture')
          expect(pending?.needsUnlock).toBe(true)
          expect(pending?.host).toBe('oa.internal.example.com')

          await resolvePendingVaultSidepanelPrompt({
            requestId: pending!.requestId,
            passphrase: 'SidePanelPass99!',
            type: 'login',
            username: 'kiki_ops',
            value: 'SidePanelCapturedSecret77!',
            syncEnabled: false,
          })
        }
      })

      const captured = await ensureVaultSecretForTab({
        tabId: 202,
        tabUrl: 'https://oa.internal.example.com/login',
        secretKey: 'oa.account',
        options: {
          type: 'login',
          label: 'OA Login',
        },
        permission: {
          scriptKey: 'sk1',
          file: 'oa-login.ts',
          contentHash: 'h2',
          capability: 'vault',
          resource: 'oa.account',
        },
      })

      expect(captured).toEqual({
        key: 'oa.account',
        type: 'login',
        username: 'kiki_ops',
        value: 'SidePanelCapturedSecret77!',
      })

      // Subsequent ensureVaultSecretForTab on the same domain reads without re-prompting
      mockTabsSendMessage.mockClear()
      const cached = await ensureVaultSecretForTab({
        tabId: 202,
        tabUrl: 'https://oa.internal.example.com/dashboard',
        secretKey: 'oa.account',
        options: { returnValue: false },
      })
      expect(mockTabsSendMessage).not.toHaveBeenCalled()
      expect(cached).toEqual({
        key: 'oa.account',
        type: 'login',
        username: 'kiki_ops',
        value: '',
      })

      // Another domain attempting to read or forceUpdate the same key is blocked by allowedHosts
      await expect(
        ensureVaultSecretForTab({
          tabId: 202,
          tabUrl: 'https://phishing.attacker.net/login',
          secretKey: 'oa.account',
          options: { forceUpdate: true },
        })
      ).rejects.toThrow(/VAULT_HOST_DENIED/)

      // Requested secretType is fixed by the caller and cannot be overridden by the prompt submission
      mockTabsSendMessage.mockImplementationOnce(async (_tabId: number, msg: { type?: string }) => {
        if (msg.type === VAULT_UNLOCK_MODAL_MESSAGE_TYPE) {
          const pending = await getPendingVaultSidepanelPrompt(202)
          expect(pending?.secretType).toBe('secret')
          await resolvePendingVaultSidepanelPrompt({
            requestId: pending!.requestId,
            type: 'login',
            username: 'should-be-ignored',
            value: 'tok_fixed_secret_value',
            syncEnabled: false,
          })
        }
      })

      const capturedSecret = await ensureVaultSecretForTab({
        tabId: 202,
        tabUrl: 'https://oa.internal.example.com/settings',
        secretKey: 'oa.api_token',
        options: {
          type: 'secret',
          label: 'OA API Token',
        },
        permission: {
          scriptKey: 'sk1',
          file: 'oa-token.ts',
          contentHash: 'h3',
          capability: 'vault',
          resource: 'oa.api_token',
        },
      })

      expect(capturedSecret).toEqual({
        key: 'oa.api_token',
        type: 'secret',
        value: 'tok_fixed_secret_value',
      })
    }, 25_000)
  })
})
