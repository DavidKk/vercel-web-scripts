import {
  addShellDisabledDomain,
  getShellDisabledDomains,
  isShellEnabledForTab,
  removeShellDisabledDomain,
  setShellDisabledDomains,
} from '@ext/shared/extension-storage/shell-master-switch'

describe('shell disabled domains storage', () => {
  let localStore: Record<string, unknown>
  let sessionStore: Record<string, unknown>
  const tabsGetMock = jest.fn()

  beforeEach(() => {
    localStore = {}
    sessionStore = {}
    tabsGetMock.mockReset()
    ;(globalThis as { chrome?: unknown }).chrome = {
      storage: {
        local: {
          get: jest.fn(async (key: string) => ({ [key]: localStore[key] })),
          set: jest.fn(async (patch: Record<string, unknown>) => {
            Object.assign(localStore, patch)
          }),
          remove: jest.fn(async (key: string) => {
            delete localStore[key]
          }),
        },
        session: {
          get: jest.fn(async (key: string) => ({ [key]: sessionStore[key] })),
          set: jest.fn(async (patch: Record<string, unknown>) => {
            Object.assign(sessionStore, patch)
          }),
          remove: jest.fn(async (key: string) => {
            delete sessionStore[key]
          }),
        },
      },
      tabs: {
        get: tabsGetMock,
      },
    }
  })

  afterEach(() => {
    delete (globalThis as { chrome?: unknown }).chrome
  })

  it('should persist, deduplicate, and remove excluded domains', async () => {
    await addShellDisabledDomain('https://Mail.Google.com/mail/u/0')
    await addShellDisabledDomain('*.bank.com')
    await addShellDisabledDomain('mail.google.com')
    expect(await getShellDisabledDomains()).toEqual(['mail.google.com', '*.bank.com'])

    // Removing a subdomain matched by wildcard removes the wildcard pattern so the tab re-enables cleanly.
    await removeShellDisabledDomain('online.bank.com')
    expect(await getShellDisabledDomains()).toEqual(['mail.google.com'])

    await setShellDisabledDomains([])
    expect(await getShellDisabledDomains()).toEqual([])
  })

  it('should block tabs matching excluded domains both with explicit url and tabs.get fallback', async () => {
    await setShellDisabledDomains(['bank.com', '*.corp.internal'])

    expect(await isShellEnabledForTab(10, 'https://bank.com/account')).toBe(false)
    expect(await isShellEnabledForTab(10, 'https://docs.example.com/')).toBe(true)

    tabsGetMock.mockResolvedValueOnce({ id: 11, url: 'https://sso.corp.internal/login' })
    expect(await isShellEnabledForTab(11)).toBe(false)

    tabsGetMock.mockResolvedValueOnce({ id: 12, url: 'https://public.example.com/' })
    expect(await isShellEnabledForTab(12)).toBe(true)
  })
})
