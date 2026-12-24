/**
 * @jest-environment jsdom
 */

import { showPermissionModal } from '@ext/bridge/permission-modal'
import { SCRIPT_PERMISSION_HISTORY_KEY } from '@ext/shared/extension-storage/script-permission-history'
import { SCRIPT_PERMISSION_REGISTRY_KEY } from '@ext/shared/extension-storage/script-permission-registry'
import { invalidateExtensionServicesStateCache } from '@ext/shared/extension-storage/services-state'
import {
  applyPermissionModalResult,
  clearAllScriptPermissions,
  ensureScriptPermissionForTab,
  PERMISSION_MODAL_RESULT_MESSAGE_TYPE,
  type PermissionModalShowPayload,
} from '@ext/shell/permission-manager'
import { SERVICES_MIGRATION_FLAG_KEY, SERVICES_STORAGE_KEY } from '@ext/types'
import { setLocale } from '@shared/i18n'

function installChromeMock() {
  const localStore = new Map<string, unknown>([
    [SERVICES_STORAGE_KEY, { services: [], scriptKeyMeta: [{ scriptKey: 'key-local', gmScope: 'L', permissionMode: 'trust' }] }],
    [SERVICES_MIGRATION_FLAG_KEY, 1],
    [SCRIPT_PERMISSION_REGISTRY_KEY, { version: 1, entries: {} }],
    [SCRIPT_PERMISSION_HISTORY_KEY, { version: 1, entries: [] }],
  ])
  const sessionStore = new Map<string, unknown>()
  const sendMessage = jest.fn().mockResolvedValue({ ok: true })
  const tabsSendMessage = jest.fn().mockResolvedValue({ ok: true })

  global.chrome = {
    storage: {
      local: {
        get: jest.fn(async (keys: string | string[] | null) => {
          if (keys === null) return Object.fromEntries(localStore)
          const list = Array.isArray(keys) ? keys : [keys]
          const out: Record<string, unknown> = {}
          for (const k of list) {
            if (localStore.has(k)) out[k] = localStore.get(k)
          }
          return out
        }),
        set: jest.fn(async (items: Record<string, unknown>) => {
          for (const [k, v] of Object.entries(items)) localStore.set(k, v)
        }),
      },
      session: {
        get: jest.fn(async (keys: string | string[] | null) => {
          if (keys === null) return Object.fromEntries(sessionStore)
          const list = Array.isArray(keys) ? keys : [keys]
          const out: Record<string, unknown> = {}
          for (const k of list) {
            if (sessionStore.has(k)) out[k] = sessionStore.get(k)
          }
          return out
        }),
        set: jest.fn(async (items: Record<string, unknown>) => {
          for (const [k, v] of Object.entries(items)) sessionStore.set(k, v)
        }),
      },
    },
    runtime: {
      id: 'test-ext-id',
      getManifest: () => ({ version: '0.2.3' }),
      getURL: (path = '') => `chrome-extension://test-ext-id/${path}`,
      sendMessage,
    },
    tabs: {
      get: jest.fn().mockResolvedValue({ id: 9, url: 'https://example.com' }),
      sendMessage: tabsSendMessage,
    },
  } as unknown as typeof chrome

  return { sendMessage, tabsSendMessage, localStore }
}

describe('permission-modal always-allow secondary confirmation', () => {
  beforeEach(async () => {
    document.body.innerHTML = ''
    document.getElementById('vws-permission-modal-host')?.remove()
    document.getElementById('vws-custom-confirm-host')?.remove()
    setLocale('zh')
    invalidateExtensionServicesStateCache()
    installChromeMock()
    await clearAllScriptPermissions()
  })

  it('should show Always allow button on critical local loopback modal and require secondary SSRF confirmation', async () => {
    const { sendMessage } = installChromeMock()
    const payload: PermissionModalShowPayload = {
      batchId: 'perm-loopback-1',
      items: [
        {
          requestId: 'req-1',
          scriptKey: 'key-local',
          file: 'local-probe.ts',
          capability: 'network',
          resource: '127.0.0.1:8080',
          label: 'local-probe.ts — network — 127.0.0.1:8080',
          riskKind: 'loopback',
          disallowPersistent: true,
        },
      ],
    }

    showPermissionModal(payload)

    const modalShadow = document.getElementById('vws-permission-modal-host')?.shadowRoot
    expect(modalShadow).toBeTruthy()

    const alwaysBtn = modalShadow?.querySelector<HTMLButtonElement>('button.always')
    expect(alwaysBtn?.textContent).toBe('始终允许')

    const rememberSelect = modalShadow?.querySelector<HTMLSelectElement>('select[data-ref="remember"]')
    const optionValues = Array.from(rememberSelect?.options ?? []).map((o) => o.value)
    expect(optionValues).toContain('persistent')

    // Click Always allow -> secondary confirmation must appear without submitting yet
    alwaysBtn?.click()
    const confirmHost = document.getElementById('vws-custom-confirm-host')
    expect(confirmHost).toBeTruthy()
    const confirmMsg = confirmHost?.shadowRoot?.querySelector('.message')?.textContent ?? ''
    expect(confirmMsg).toContain('SSRF')
    expect(confirmMsg).toContain('127.0.0.1:8080')
    expect(sendMessage).not.toHaveBeenCalledWith(expect.objectContaining({ type: PERMISSION_MODAL_RESULT_MESSAGE_TYPE }))

    // Cancel secondary confirm -> main permission modal stays open
    const cancelBtn = confirmHost?.shadowRoot?.querySelectorAll<HTMLButtonElement>('button')[0]
    cancelBtn?.click()
    await Promise.resolve()
    expect(document.getElementById('vws-permission-modal-host')).toBeTruthy()
    expect(sendMessage).not.toHaveBeenCalledWith(expect.objectContaining({ type: PERMISSION_MODAL_RESULT_MESSAGE_TYPE }))

    // Click Always allow again and confirm secondary dialog -> submits persistent allow
    alwaysBtn?.click()
    const confirmHost2 = document.getElementById('vws-custom-confirm-host')
    const dangerConfirmBtn = confirmHost2?.shadowRoot?.querySelector<HTMLButtonElement>('button.danger')
    expect(dangerConfirmBtn).toBeTruthy()
    dangerConfirmBtn?.click()
    await Promise.resolve()
    await Promise.resolve()

    expect(sendMessage).toHaveBeenCalledWith({
      type: PERMISSION_MODAL_RESULT_MESSAGE_TYPE,
      payload: {
        batchId: 'perm-loopback-1',
        decisions: [{ requestId: 'req-1', decision: 'allow', remember: 'persistent' }],
      },
    })
  })

  it('should persist secondary-confirmed loopback Always allow and honor it on subsequent checks while still bypassing trust auto-allow', async () => {
    const { tabsSendMessage } = installChromeMock()
    const loopbackReq = {
      scriptKey: 'key-local',
      file: 'local-probe.ts',
      capability: 'network' as const,
      resource: '127.0.0.1:8080',
    }

    // Even under Full trust mode, unapproved loopback target must prompt first
    const pendingPromise = ensureScriptPermissionForTab(9, loopbackReq, {
      riskKind: 'loopback',
      disallowPersistent: true,
    })

    await new Promise((r) => setTimeout(r, 20))
    expect(tabsSendMessage).toHaveBeenCalledTimes(1)
    const delivered = tabsSendMessage.mock.calls[0]?.[1]?.payload as PermissionModalShowPayload
    expect(delivered.items).toHaveLength(1)

    await applyPermissionModalResult({
      batchId: delivered.batchId,
      decisions: [{ requestId: delivered.items[0]!.requestId, decision: 'allow', remember: 'persistent' }],
    })
    await expect(pendingPromise).resolves.toBe(true)

    // Subsequent check for the exact same loopback host now resolves from persistent registry without re-prompting
    tabsSendMessage.mockClear()
    const secondAllowed = await ensureScriptPermissionForTab(9, loopbackReq, {
      riskKind: 'loopback',
      disallowPersistent: true,
    })
    expect(secondAllowed).toBe(true)
    expect(tabsSendMessage).not.toHaveBeenCalled()
  })
})
