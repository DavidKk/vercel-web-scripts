/**
 * @jest-environment jsdom
 */

import type { MmAdminTabs } from '@ext/ui/admin/mm-admin-tabs'
import { defineMmAdminTabs } from '@ext/ui/admin/mm-admin-tabs'
import { setLocale } from '@shared/i18n'

describe('MmAdminTabs', () => {
  beforeAll(() => {
    defineMmAdminTabs()
  })

  beforeEach(() => {
    localStorage.clear()
    setLocale('en')
    document.body.innerHTML = ''
  })

  afterEach(() => {
    localStorage.clear()
    setLocale('en')
    document.body.innerHTML = ''
  })

  it('renders admin tabs without github link', () => {
    const tabs = document.createElement('mm-admin-tabs') as MmAdminTabs
    tabs.setAttribute('current', 'servers')
    document.body.appendChild(tabs)

    const nav = tabs.querySelector('.mm-admin-nav')
    expect(nav).not.toBeNull()

    // GitHub link must NOT exist
    const githubLink = tabs.querySelector('.mm-admin-nav-github')
    expect(githubLink).toBeNull()

    // Six tab links must exist
    const links = tabs.querySelectorAll<HTMLAnchorElement>('.mm-admin-nav-link')
    expect(links.length).toBe(6)
    expect(links[0].textContent).toBe('Servers')
    expect(links[1].textContent).toBe('Capabilities')
    expect(links[2].textContent).toBe('Vault')
    expect(links[3].textContent).toBe('Agents')
    expect(links[4].textContent).toBe('Logs')
    expect(links[5].textContent).toBe('Settings')
  })

  it('renders language switcher and toggles menu', () => {
    const tabs = document.createElement('mm-admin-tabs') as MmAdminTabs
    document.body.appendChild(tabs)

    const switcher = tabs.querySelector('.mm-admin-nav-locale')
    expect(switcher).not.toBeNull()

    const btn = switcher?.querySelector<HTMLButtonElement>('.mm-admin-nav-locale-btn')
    expect(btn).not.toBeNull()
    expect(btn?.getAttribute('title')).toContain('English')

    const menu = switcher?.querySelector<HTMLElement>('.mm-admin-locale-menu')
    expect(menu?.classList.contains('hidden')).toBe(true)

    // Click to open
    btn?.click()
    expect(menu?.classList.contains('hidden')).toBe(false)
    expect(btn?.getAttribute('aria-expanded')).toBe('true')
    expect(menu?.querySelector('.mm-scroll-indicator-shell')).not.toBeNull()
    expect(menu?.querySelector('.mm-scroll-indicator-track')).not.toBeNull()
    expect(menu?.querySelector('.mm-admin-locale-list')).not.toBeNull()

    // Escape closes menu
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    expect(menu?.classList.contains('hidden')).toBe(true)
  })

  it('switches language and updates tab labels', () => {
    const tabs = document.createElement('mm-admin-tabs') as MmAdminTabs
    tabs.setAttribute('current', 'models')
    document.body.appendChild(tabs)

    // Switch to Chinese via switcher menu item
    const switcher = tabs.querySelector('.mm-admin-nav-locale')
    const btn = switcher?.querySelector<HTMLButtonElement>('.mm-admin-nav-locale-btn')
    btn?.click()

    const zhItem = switcher?.querySelector<HTMLButtonElement>('.mm-admin-locale-item[data-locale="zh"]')
    expect(zhItem).not.toBeNull()
    zhItem?.click()

    // Tab links should now be translated
    const links = tabs.querySelectorAll<HTMLAnchorElement>('.mm-admin-nav-link')
    expect(links[0].textContent).toBe('服务')
    expect(links[1].textContent).toBe('能力')
    expect(links[2].textContent).toBe('凭据')
    expect(links[3].textContent).toBe('智能体')
    expect(links[4].textContent).toBe('日志')
    expect(links[5].textContent).toBe('设置')

    // Icon-only switcher title should reflect Chinese
    expect(btn?.getAttribute('title')).toContain('简体中文')
  })

  it('renders theme switcher and switches theme', () => {
    const tabs = document.createElement('mm-admin-tabs') as MmAdminTabs
    document.body.appendChild(tabs)

    const switcher = tabs.querySelector('.mm-admin-nav-theme')
    expect(switcher).not.toBeNull()

    const btn = switcher?.querySelector<HTMLButtonElement>('.mm-admin-nav-theme-btn')
    expect(btn).not.toBeNull()

    const menu = switcher?.querySelector<HTMLElement>('.mm-admin-theme-menu')
    expect(menu?.classList.contains('hidden')).toBe(true)

    // Click to open
    btn?.click()
    expect(menu?.classList.contains('hidden')).toBe(false)
    expect(btn?.getAttribute('aria-expanded')).toBe('true')

    // Click dark option
    const darkItem = menu?.querySelector<HTMLButtonElement>('.mm-admin-theme-item[data-theme-pref="dark"]')
    expect(darkItem).not.toBeNull()
    darkItem?.click()

    expect(menu?.classList.contains('hidden')).toBe(true)
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark')
    expect(document.documentElement.classList.contains('dark')).toBe(true)
  })
})
