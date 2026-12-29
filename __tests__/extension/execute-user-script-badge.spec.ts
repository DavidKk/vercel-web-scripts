import { SHELL_DISABLED_TAB_IDS_STORAGE_KEY } from '@ext/shared/extension-storage/constants'
import { getTabTriggerHasError, resetTabTriggerCountsForPageLoad, simulateTabTriggerServiceWorkerRestart, TAB_TRIGGER_SESSION_KEY } from '@ext/shared/tab-trigger-badge'
import { handleShellMessage } from '@ext/shell/background-message-handlers'

jest.mock('@ext/shell/csp-user-script-executor', () => ({
  executeInMainWorldScriptForTab: jest.fn().mockResolvedValue({
    ok: false,
    cspBlocked: false,
    message: 'User Scripts API unavailable — open chrome://extensions, click extension Details, and enable "Allow User Scripts"',
  }),
  CSP_RELOAD_SCHEDULED_MESSAGE: 'CSP_RELOAD_SCHEDULED',
}))

jest.mock('@ext/shell/background-status', () => ({
  buildStatus: jest.fn(),
  refreshAllBadges: jest.fn(),
  updateBadgeForTab: jest.fn().mockResolvedValue(undefined),
}))

describe('execute-user-script-badge', () => {
  const tabId = 101
  const tabUrl = 'https://www.baidu.com/'
  let sessionBlob: Record<string, unknown>

  beforeEach(async () => {
    sessionBlob = {}
    simulateTabTriggerServiceWorkerRestart()
    global.chrome = {
      storage: {
        local: {
          get: jest.fn(async () => ({})),
        },
        session: {
          get: jest.fn(async (key: string) => {
            if (key === TAB_TRIGGER_SESSION_KEY && sessionBlob[TAB_TRIGGER_SESSION_KEY] != null) {
              return { [TAB_TRIGGER_SESSION_KEY]: sessionBlob[TAB_TRIGGER_SESSION_KEY] }
            }
            if (key === SHELL_DISABLED_TAB_IDS_STORAGE_KEY && sessionBlob[SHELL_DISABLED_TAB_IDS_STORAGE_KEY] != null) {
              return { [SHELL_DISABLED_TAB_IDS_STORAGE_KEY]: sessionBlob[SHELL_DISABLED_TAB_IDS_STORAGE_KEY] }
            }
            return {}
          }),
          set: jest.fn(async (items: Record<string, unknown>) => {
            Object.assign(sessionBlob, items)
          }),
          remove: jest.fn(async (key: string) => {
            delete sessionBlob[key]
          }),
        },
      },
    } as unknown as typeof chrome

    await resetTabTriggerCountsForPageLoad(tabId, tabUrl)
  })

  it('should not mark tab trigger error when EXECUTE_USER_SCRIPT fails and falls back to in-page execution', async () => {
    const sender = { tab: { id: tabId, url: tabUrl } } as chrome.runtime.MessageSender
    const response = await handleShellMessage(
      {
        type: 'EXECUTE_USER_SCRIPT',
        details: { mode: 'preset', decls: 'var a=1;', presetCode: 'console.log(a);' },
      },
      sender
    )

    expect(response).toEqual({
      ok: false,
      error: expect.stringContaining('User Scripts API unavailable'),
    })
    expect(getTabTriggerHasError(tabId)).toBe(false)
  })

  it('should mark tab trigger error when SCRIPT_FAILED message is received', async () => {
    const sender = { tab: { id: tabId, url: tabUrl } } as chrome.runtime.MessageSender
    await handleShellMessage(
      {
        type: 'SCRIPT_FAILED',
        details: { file: 'broken-script.ts', runAt: 'failed', url: tabUrl },
      },
      sender
    )

    expect(getTabTriggerHasError(tabId)).toBe(true)
  })

  it('should block EXECUTE_USER_SCRIPT, RUNTIME_ENSURE_LOAD, and CSP strip reload when tab is disabled', async () => {
    sessionBlob[SHELL_DISABLED_TAB_IDS_STORAGE_KEY] = [tabId]
    const sender = { tab: { id: tabId, url: tabUrl } } as chrome.runtime.MessageSender

    await expect(
      handleShellMessage(
        {
          type: 'EXECUTE_USER_SCRIPT',
          details: { mode: 'preset', decls: 'var a=1;', presetCode: 'console.log(a);' },
        },
        sender
      )
    ).resolves.toEqual({
      ok: false,
      error: 'Extension is disabled on this tab.',
    })

    await expect(
      handleShellMessage(
        {
          type: 'RUNTIME_ENSURE_LOAD',
          details: { pageUrl: tabUrl, entries: [] },
        },
        sender
      )
    ).resolves.toEqual({
      ok: false,
      error: 'Extension is disabled on this tab.',
    })

    await expect(
      handleShellMessage(
        {
          type: 'ENSURE_CSP_STRIP_RELOAD_FOR_INJECTION',
          details: { pageUrl: tabUrl },
        },
        sender
      )
    ).resolves.toEqual({
      ok: true,
      cspReloadScheduled: false,
    })
  })
})
