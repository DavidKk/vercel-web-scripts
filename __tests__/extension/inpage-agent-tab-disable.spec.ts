/**
 * @jest-environment jsdom
 * @jest-environment-options {"url": "https://example.com/"}
 */

import { installUniversalInPageAgentHost, teardownUniversalInPageAgentHost } from '@ext/bridge/inpage-agent-host'

import { EXT_AGENT_HOST_DATASET_KEY, MAGKY_AGENT_PILL_TAG } from '@/preset/src/ui/agent-pill/index'

describe('inpage-agent-host tab disable isolation', () => {
  const sendMessageMock = jest.fn()

  beforeEach(() => {
    localStorage.clear()
    localStorage.setItem('vws.agent.pill.enabled', 'true')
    sendMessageMock.mockReset()
    ;(globalThis as { chrome?: unknown }).chrome = {
      runtime: {
        id: 'test-ext-id',
        getManifest: () => ({ version: '0.2.3' }),
        sendMessage: sendMessageMock,
        onMessage: {
          addListener: jest.fn(),
          removeListener: jest.fn(),
        },
      },
      storage: {
        local: {
          get: jest.fn().mockResolvedValue({ 'vws.agent.pill.enabled': true }),
          set: jest.fn().mockResolvedValue(undefined),
        },
        session: {
          get: jest.fn().mockResolvedValue({}),
          set: jest.fn().mockResolvedValue(undefined),
        },
      },
    }
    teardownUniversalInPageAgentHost()
    document.querySelectorAll(MAGKY_AGENT_PILL_TAG).forEach((el) => el.remove())
    document.querySelectorAll('magky-agent-drawer').forEach((el) => el.remove())
    delete document.documentElement.dataset[EXT_AGENT_HOST_DATASET_KEY]
  })

  afterEach(() => {
    teardownUniversalInPageAgentHost()
    document.querySelectorAll(MAGKY_AGENT_PILL_TAG).forEach((el) => el.remove())
    document.querySelectorAll('magky-agent-drawer').forEach((el) => el.remove())
    delete (globalThis as { chrome?: unknown }).chrome
    localStorage.clear()
  })

  it('should not inject agent pill on DOMContentLoaded, respond to Cmd+J, or inject when pill toggle is enabled on a disabled tab', async () => {
    sendMessageMock.mockResolvedValue({ ok: true, shellEnabled: false })

    // Simulate DOMContentLoaded firing when content-bridge imports agent-pill modules on a disabled tab
    document.dispatchEvent(new Event('DOMContentLoaded'))
    await installUniversalInPageAgentHost()

    expect(document.querySelector(MAGKY_AGENT_PILL_TAG)).toBeNull()
    expect(document.documentElement.dataset[EXT_AGENT_HOST_DATASET_KEY]).toBeUndefined()

    // Enabling "Show In-Page Agent" toggle below must still not inject on the disabled tab
    window.dispatchEvent(
      new MessageEvent('message', {
        data: {
          type: 'MAGICKMONKEY_PILL_CONFIG_CHANGED',
          payload: { enabled: true },
        },
      })
    )
    expect(document.querySelector(MAGKY_AGENT_PILL_TAG)).toBeNull()

    // Pressing Cmd+J must not be intercepted or trigger any Agent UI on the disabled tab
    const cmdJEvent = new KeyboardEvent('keydown', { key: 'j', metaKey: true, bubbles: true, cancelable: true })
    window.dispatchEvent(cmdJEvent)
    expect(cmdJEvent.defaultPrevented).toBe(false)
    expect(document.querySelector(MAGKY_AGENT_PILL_TAG)).toBeNull()
  })

  it('should immediately unmount agent pill and release Cmd+J when an active tab is disabled dynamically', async () => {
    sendMessageMock.mockResolvedValue({ ok: true, shellEnabled: true })

    await installUniversalInPageAgentHost({ preverifiedShellEnabled: true })
    expect(document.querySelector(MAGKY_AGENT_PILL_TAG)).not.toBeNull()
    expect(document.documentElement.dataset[EXT_AGENT_HOST_DATASET_KEY]).toBe('1')

    // Disable extension for this tab dynamically
    teardownUniversalInPageAgentHost()

    expect(document.querySelector(MAGKY_AGENT_PILL_TAG)).toBeNull()
    expect(document.documentElement.dataset[EXT_AGENT_HOST_DATASET_KEY]).toBeUndefined()

    // Subsequent DOM mutations or pill config messages must not re-mount the pill
    const child = document.createElement('div')
    document.body.appendChild(child)
    await Promise.resolve()
    child.remove()

    window.dispatchEvent(
      new MessageEvent('message', {
        data: {
          type: 'MAGICKMONKEY_PILL_CONFIG_CHANGED',
          payload: { enabled: true },
        },
      })
    )
    expect(document.querySelector(MAGKY_AGENT_PILL_TAG)).toBeNull()

    // Cmd+J must no longer be captured after teardown
    const cmdJEvent = new KeyboardEvent('keydown', { key: 'j', metaKey: true, bubbles: true, cancelable: true })
    window.dispatchEvent(cmdJEvent)
    expect(cmdJEvent.defaultPrevented).toBe(false)
  })
})
