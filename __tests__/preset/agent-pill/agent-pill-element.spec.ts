/**
 * @jest-environment jsdom
 */

import type { VwsAgentPillElement } from '@/preset/src/ui/agent-pill/agent-pill-element'
import { defineVwsAgentPill } from '@/preset/src/ui/agent-pill/agent-pill-element'
import { GME_registerCommandPaletteCommand } from '@/preset/src/ui/command-palette/index'
import { setLocale } from '@/shared/i18n'

function createPointerEvent(type: string, props: Record<string, unknown> = {}): Event {
  const { pointerId = 1, ...mouseProps } = props
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, ...mouseProps })
  Object.defineProperty(event, 'pointerId', { value: pointerId })
  return event
}

describe('VwsAgentPillElement', () => {
  let element: VwsAgentPillElement

  beforeAll(() => {
    defineVwsAgentPill()
  })

  beforeEach(() => {
    localStorage.clear()
    jest.useFakeTimers()
    element = document.createElement('magky-agent-pill') as VwsAgentPillElement
    document.body.appendChild(element)
  })

  afterEach(() => {
    element.remove()
    localStorage.clear()
    jest.useRealTimers()
  })

  it('mounts inside shadow DOM and starts typewriter effect after 350ms glide', () => {
    const shadow = element.shadowRoot
    expect(shadow).not.toBeNull()

    const bar = shadow!.querySelector('.agent-pill-bar') as HTMLElement
    expect(bar).not.toBeNull()

    const handle = shadow!.querySelector('.agent-handle-btn') as HTMLElement
    expect(handle.classList.contains('centered')).toBe(true)

    // Advance by 350ms for initial icon glide
    jest.advanceTimersByTime(350)
    expect(handle.classList.contains('slid')).toBe(true)

    // Advance for typewriter
    jest.advanceTimersByTime(140 + 40 * 15)
    const typewriter = shadow!.querySelector('.agent-typewriter-text') as HTMLElement
    expect(typewriter.textContent).toBe('Kiki')
  })

  it('should omit "Allow Once" in the bar and render model popover trigger plus sidebar toggle', () => {
    const shadow = element.shadowRoot!
    expect(shadow.querySelector('.agent-allow-all-label')).toBeNull()
    expect(shadow.querySelector('.cb-allow-all')).toBeNull()
    expect(shadow.textContent).not.toContain('允许本次')
    expect(shadow.textContent).not.toContain('Allow Once')

    expect(shadow.querySelector('.btn-model-popover')).not.toBeNull()
    expect(shadow.querySelector('.btn-open-sidebar')).not.toBeNull()
  })

  it('supports drag, pointermove threshold, and double-click to snap back', () => {
    const shadow = element.shadowRoot!
    const bar = shadow.querySelector('.agent-pill-bar') as HTMLFormElement
    const handle = shadow.querySelector('.agent-handle-btn') as HTMLButtonElement

    jest.spyOn(bar, 'getBoundingClientRect').mockReturnValue({
      left: 100,
      top: 200,
      right: 248,
      bottom: 240,
      width: 148,
      height: 40,
      x: 100,
      y: 200,
      toJSON: () => {},
    })

    // PointerDown
    handle.dispatchEvent(createPointerEvent('pointerdown', { button: 0, clientX: 110, clientY: 210 }))

    // Small move <= 4px should NOT trigger drag
    handle.dispatchEvent(createPointerEvent('pointermove', { clientX: 112, clientY: 212 }))
    expect(bar.classList.contains('is-dragging')).toBe(false)

    // Move > 4px triggers drag
    handle.dispatchEvent(createPointerEvent('pointermove', { clientX: 160, clientY: 260 }))
    expect(bar.classList.contains('is-dragging')).toBe(true)

    // PointerUp
    handle.dispatchEvent(createPointerEvent('pointerup'))
    expect(bar.classList.contains('is-dragging')).toBe(false)

    // Position updated
    expect(bar.style.left).not.toBe('50%')

    // Double-click resets to center with is-snapping animation
    handle.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    expect(bar.classList.contains('is-snapping')).toBe(true)

    jest.advanceTimersByTime(350)
    expect(bar.classList.contains('is-snapping')).toBe(false)
    expect(bar.style.left).toBe('50%')
    expect(bar.style.transform).toBe('translateX(-50%)')
  })

  it('uses dual-ghost animation when opening and closing from a remote position', () => {
    // Set custom remote position
    localStorage.setItem('vws.agent.pill.position.v1', JSON.stringify({ x: 80, y: 150 }))
    element.remove()
    element = document.createElement('magky-agent-pill') as VwsAgentPillElement
    document.body.appendChild(element)

    const newShadow = element.shadowRoot!
    const newBar = newShadow.querySelector('.agent-pill-bar') as HTMLFormElement
    const newVanishGhost = newShadow.querySelector('.agent-ghost-pill.vanish') as HTMLElement
    const newReappearGhost = newShadow.querySelector('.agent-ghost-pill.reappear') as HTMLElement

    expect(newBar.style.left).toBe('80px')
    expect(newBar.style.top).toBe('150px')

    // Open bar from remote position -> triggers vanishGhost and bar expand-anim
    element.openBar()
    expect(newVanishGhost.classList.contains('hidden')).toBe(false)
    expect(newBar.classList.contains('expand-anim')).toBe(true)
    expect(newBar.style.left).toBe('50%')

    // Advance 400ms to finish open animation
    jest.advanceTimersByTime(400)
    expect(newVanishGhost.classList.contains('hidden')).toBe(true)
    expect(newBar.classList.contains('expand-anim')).toBe(false)
    expect(newBar.classList.contains('is-expanded')).toBe(true)

    // Close bar -> triggers reappearGhost and bar is-closing
    element.closeBar()
    expect(newReappearGhost.classList.contains('hidden')).toBe(false)
    expect(newBar.classList.contains('is-closing')).toBe(true)

    // Advance 400ms to finish close animation
    jest.advanceTimersByTime(400)
    expect(newReappearGhost.classList.contains('hidden')).toBe(true)
    expect(newBar.classList.contains('is-closing')).toBe(false)
    expect(newBar.classList.contains('is-expanded')).toBe(false)
    // Live bar restored back at (80, 150)
    expect(newBar.style.left).toBe('80px')
    expect(newBar.style.top).toBe('150px')
  })

  it('closes bar on Escape', () => {
    const shadow = element.shadowRoot!
    element.openBar()
    jest.advanceTimersByTime(400)

    const bar = shadow.querySelector('.agent-pill-bar') as HTMLElement
    expect(bar.classList.contains('is-expanded')).toBe(true)

    // Press Escape closes bar
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    jest.advanceTimersByTime(350)
    expect(bar.classList.contains('is-expanded')).toBe(false)
  })

  it('starts in dormant mode when pill is disabled in settings, and does not show on page', async () => {
    localStorage.setItem('vws.agent.pill.enabled', 'false')
    element.remove()
    element = document.createElement('magky-agent-pill') as VwsAgentPillElement
    document.body.appendChild(element)

    // Wait for promise resolution
    await Promise.resolve()
    const shadow = element.shadowRoot!
    const bar = shadow.querySelector('.agent-pill-bar') as HTMLElement
    expect(bar.classList.contains('is-dormant')).toBe(true)

    // Advance timers - typewriter should not have run
    jest.advanceTimersByTime(500)
    const typewriter = shadow.querySelector('.agent-typewriter-text') as HTMLElement
    expect(typewriter.textContent).toBe('')
  })

  it('can be revealed and expanded via ⌘J hotkey when dormant, and hides again on close', async () => {
    localStorage.setItem('vws.agent.pill.enabled', 'false')
    element.remove()
    element = document.createElement('magky-agent-pill') as VwsAgentPillElement
    document.body.appendChild(element)

    await Promise.resolve()
    const shadow = element.shadowRoot!
    const bar = shadow.querySelector('.agent-pill-bar') as HTMLElement
    expect(bar.classList.contains('is-dormant')).toBe(true)

    // Press ⌘J to awaken dormant bar
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'j', metaKey: true }))
    expect(bar.classList.contains('is-dormant')).toBe(false)
    expect(bar.classList.contains('is-expanded')).toBe(true)

    jest.advanceTimersByTime(400)
    expect(bar.classList.contains('content-visible')).toBe(true)

    // Press ⌘J again to close bar
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'j', metaKey: true }))
    jest.advanceTimersByTime(350)

    // Because pill is disabled, closing should return to dormant mode
    expect(bar.classList.contains('is-dormant')).toBe(true)
    expect(bar.classList.contains('is-expanded')).toBe(false)
  })

  it('can be revealed and opened via vws:agent_open custom event and MAGICKMONKEY_OPEN_AGENT_PILL message', async () => {
    localStorage.setItem('vws.agent.pill.enabled', 'false')
    element.remove()
    element = document.createElement('magky-agent-pill') as VwsAgentPillElement
    document.body.appendChild(element)

    await Promise.resolve()
    const shadow = element.shadowRoot!
    const bar = shadow.querySelector('.agent-pill-bar') as HTMLElement
    expect(bar.classList.contains('is-dormant')).toBe(true)

    // Dispatch custom event
    window.dispatchEvent(new CustomEvent('vws:agent_open'))
    expect(bar.classList.contains('is-dormant')).toBe(false)
    expect(bar.classList.contains('is-expanded')).toBe(true)

    // Close
    element.closeBar()
    jest.advanceTimersByTime(350)
    expect(bar.classList.contains('is-dormant')).toBe(true)

    // Dispatch message
    window.dispatchEvent(new MessageEvent('message', { data: { type: 'MAGICKMONKEY_OPEN_AGENT_PILL' } }))
    expect(bar.classList.contains('is-dormant')).toBe(false)
    expect(bar.classList.contains('is-expanded')).toBe(true)
  })

  it('updates localized text when locale changes dynamically', () => {
    const shadow = element.shadowRoot!
    const promptInput = shadow.querySelector('.agent-prompt-input') as HTMLInputElement
    expect(promptInput.placeholder).toContain('Ask Kiki')

    setLocale('zh')
    expect(promptInput.placeholder).toContain('向 Kiki 提问')

    setLocale('en')
    expect(promptInput.placeholder).toContain('Ask Kiki')
  })

  it('sets data-theme attribute according to stored preference, storage events, and MAGICKMONKEY_PILL_CONFIG_CHANGED', () => {
    // Default without preference sets data-theme to dark or light based on system
    expect(element.getAttribute('data-theme')).toBeTruthy()

    // Explicit light mode via localStorage
    element.remove()
    localStorage.setItem('vws.agent.pill.theme', 'light')
    element = document.createElement('magky-agent-pill') as VwsAgentPillElement
    document.body.appendChild(element)
    expect(element.getAttribute('data-theme')).toBe('light')

    // Dynamic config changed via message
    window.dispatchEvent(
      new MessageEvent('message', {
        data: {
          type: 'MAGICKMONKEY_PILL_CONFIG_CHANGED',
          payload: { theme: 'dark' },
        },
      })
    )
    expect(element.getAttribute('data-theme')).toBe('dark')
    expect(localStorage.getItem('vws.agent.pill.theme')).toBe('dark')

    // Dynamic config changed via storage event
    window.dispatchEvent(
      new StorageEvent('storage', {
        key: 'vws.agent.pill.theme',
        newValue: 'light',
      })
    )
    expect(element.getAttribute('data-theme')).toBe('light')
  })

  it('toggles is-card-open class on bar when quick card is shown and minimized', () => {
    const shadow = element.shadowRoot!
    const bar = shadow.querySelector('.agent-pill-bar') as HTMLElement
    expect(bar.classList.contains('is-card-open')).toBe(false)

    // Open bar and simulate assistant response showing quick card
    element.openBar()
    const cardEl = shadow.querySelector('.agent-quick-card') as HTMLElement
    expect(cardEl).not.toBeNull()

    // Clicking restore answer sparkles button without content keeps quick card closed
    const restoreBtn = shadow.querySelector('.btn-restore-answer') as HTMLButtonElement
    restoreBtn.click()
    expect(bar.classList.contains('is-card-open')).toBe(false)

    // Populate assistant response so quick card has content, then restore it
    ;(element as unknown as { lastAssistantMessage: string }).lastAssistantMessage = 'Hello from Kiki'
    restoreBtn.click()
    expect(bar.classList.contains('is-card-open')).toBe(true)

    // Minimize card
    const minimizeBtn = shadow.querySelector('[data-action="minimize-card"]') as HTMLButtonElement
    minimizeBtn.click()
    jest.advanceTimersByTime(300)
    expect(bar.classList.contains('is-card-open')).toBe(false)
  })

  it('should open the Models & Platform popover on sliders click, open model settings on popover gear click, and toggle sidebar on sidebar button click', () => {
    const shadow = element.shadowRoot!
    const openAdminSpy = jest.spyOn(element, 'openExtensionAdmin').mockImplementation(() => {})
    const openSidebarSpy = jest.spyOn(element, 'openSidebar').mockImplementation(() => {})

    // Left-click on sliders button -> opens Models & Platform quick popover instead of navigating directly
    const popoverBtn = shadow.querySelector('.btn-model-popover') as HTMLButtonElement
    const popupEl = shadow.querySelector('.vws-qmp-popup') as HTMLElement
    expect(popoverBtn).not.toBeNull()
    expect(popupEl).not.toBeNull()
    expect(popupEl.hidden).toBe(true)

    popoverBtn.click()
    expect(popupEl.hidden).toBe(false)
    expect(openAdminSpy).not.toHaveBeenCalled()
    expect(popupEl.querySelector('[data-qmp-select="channel"]')).not.toBeNull()
    expect(popupEl.querySelector('[data-qmp-select="model"]')).not.toBeNull()

    // Clicking the gear icon inside the Models & Platform popover navigates to Model Channels
    const gearBtn = popupEl.querySelector('[data-action="qmp-open-settings"]') as HTMLButtonElement
    expect(gearBtn).not.toBeNull()
    gearBtn.click()
    expect(popupEl.hidden).toBe(true)
    expect(openAdminSpy).toHaveBeenCalledWith('admin.html#agents/models')

    // Sidebar button on the right side of the pill bar opens the sidebar
    const sidebarBtn = shadow.querySelector('.btn-open-sidebar') as HTMLButtonElement
    expect(sidebarBtn).not.toBeNull()
    sidebarBtn.click()
    expect(openSidebarSpy).toHaveBeenCalledTimes(1)

    // Right-click on bar -> still opens admin inpage config shortcut
    const bar = shadow.querySelector('.agent-pill-bar') as HTMLElement
    bar.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
    expect(openAdminSpy).toHaveBeenCalledWith('admin.html#agents/inpage')
  })

  it('dispatches custom event and window message when openExtensionAdmin is called', () => {
    const eventSpy = jest.fn()
    window.addEventListener('vws:open_admin_page', eventSpy)

    const postSpy = jest.spyOn(window, 'postMessage')

    element.openExtensionAdmin('admin.html#agents/inpage')

    expect(eventSpy).toHaveBeenCalled()
    expect(postSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        source: 'MAGICKMONKEY_PAGE_AGENT',
        type: 'MAGICKMONKEY_OPEN_ADMIN',
        payload: { page: 'admin.html#agents/inpage' },
      }),
      '*'
    )

    window.removeEventListener('vws:open_admin_page', eventSpy)
    postSpy.mockRestore()
  })

  it('auto-hides during fullscreen and restores when exiting fullscreen', () => {
    const originalFullscreen = Object.getOwnPropertyDescriptor(document, 'fullscreenElement')
    try {
      Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: document.documentElement })
      document.dispatchEvent(new Event('fullscreenchange'))
      expect(element.classList.contains('is-fullscreen-hidden')).toBe(true)

      Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: null })
      document.dispatchEvent(new Event('fullscreenchange'))
      expect(element.classList.contains('is-fullscreen-hidden')).toBe(false)
    } finally {
      if (originalFullscreen) {
        Object.defineProperty(document, 'fullscreenElement', originalFullscreen)
      } else {
        delete (document as unknown as { fullscreenElement?: unknown }).fullscreenElement
      }
    }
  })

  it('immediately closes and hides when disabled via MAGICKMONKEY_PILL_CONFIG_CHANGED', () => {
    const shadow = element.shadowRoot!
    const bar = shadow.querySelector('.agent-pill-bar') as HTMLElement

    element.openBar()
    jest.advanceTimersByTime(400)
    expect(bar.classList.contains('is-expanded')).toBe(true)

    window.dispatchEvent(
      new MessageEvent('message', {
        data: {
          type: 'MAGICKMONKEY_PILL_CONFIG_CHANGED',
          payload: { enabled: false },
        },
      })
    )
    expect(bar.classList.contains('is-expanded')).toBe(false)
    expect(bar.classList.contains('is-dormant')).toBe(true)
  })

  it('opens unified command mode on > / / prefix and executes selected command directly on Enter', () => {
    const actionSpy = jest.fn()
    GME_registerCommandPaletteCommand({
      id: 'test-unified-cmd',
      title: 'Test Unified Action',
      hint: 'Verify direct execution',
      keywords: ['unified'],
      action: actionSpy,
    })

    const shadow = element.shadowRoot!
    const input = shadow.querySelector('.agent-prompt-input') as HTMLInputElement
    const menu = shadow.querySelector('.agent-command-menu') as HTMLElement
    expect(menu.classList.contains('hidden')).toBe(true)

    // Opening via command event pre-fills `> ` and opens the dropdown
    window.dispatchEvent(new CustomEvent('vws:agent_open', { detail: { mode: 'command' } }))
    jest.advanceTimersByTime(450)
    expect(input.value).toBe('> ')
    expect(menu.classList.contains('hidden')).toBe(false)

    // Filter using `/` prefix and press Enter to execute directly
    input.value = '/unified'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    expect(shadow.querySelectorAll('.agent-command-item').length).toBeGreaterThanOrEqual(1)

    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
    expect(actionSpy).toHaveBeenCalledWith('unified')
    expect(menu.classList.contains('hidden')).toBe(true)
  })

  it('lists Skills in slash (/) mode and attaches a removable chip on selection', () => {
    const shadow = element.shadowRoot!
    const input = shadow.querySelector('.agent-prompt-input') as HTMLInputElement
    const menu = shadow.querySelector('.agent-command-menu') as HTMLElement
    const chip = shadow.querySelector('.agent-skill-chip') as HTMLElement

    element.openBar()
    jest.advanceTimersByTime(450)
    input.value = '/'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    expect(menu.classList.contains('hidden')).toBe(false)
    expect(shadow.querySelectorAll('.agent-menu-badge.is-skill').length).toBeGreaterThanOrEqual(1)

    // Pick first skill item (Enter) -> attaches chip and closes dropdown without submitting
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
    expect(menu.classList.contains('hidden')).toBe(true)
    expect(chip.classList.contains('hidden')).toBe(false)
    expect(input.value).toBe('')

    // Pressing Backspace on empty input removes the chip
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true, cancelable: true }))
    expect(chip.classList.contains('hidden')).toBe(true)
  })

  it('should display and deduplicate probe wake confirmation banner when vws:agent_wake arrives in ask mode', () => {
    const shadow = element.shadowRoot!
    const banner = shadow.querySelector('.agent-autorun-banner') as HTMLElement
    const bannerText = shadow.querySelector('.agent-autorun-text') as HTMLElement
    const dismissBtn = shadow.querySelector('.agent-autorun-dismiss') as HTMLButtonElement

    expect(banner.classList.contains('hidden')).toBe(true)

    const wakePayload = {
      wakeId: 'wake_test_001',
      key: 'video-auto-like:example.com',
      host: 'example.com',
      url: 'https://example.com/watch?v=123',
      skill: 'video-auto-like',
      reason: 'unadapted_video_with_like_button',
      intentMode: 'materialize' as const,
      mode: 'ask' as const,
      createdAt: Date.now(),
    }

    window.dispatchEvent(new CustomEvent('vws:agent_wake', { detail: wakePayload }))
    expect(banner.classList.contains('hidden')).toBe(false)
    expect(bannerText.textContent).toContain('unadapted_video_with_like_button')

    // Dismissing hides the banner
    dismissBtn.click()
    expect(banner.classList.contains('hidden')).toBe(true)

    // Duplicate wakeId is ignored
    window.dispatchEvent(new CustomEvent('vws:agent_wake', { detail: wakePayload }))
    expect(banner.classList.contains('hidden')).toBe(true)
  })
})
