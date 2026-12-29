import { AGENT_INJECTED_DRAWER_STORAGE_KEY } from '@shared/agent/web-storage-client'
import {
  currentLocale,
  currentLocalePreference,
  detectSystemLocale,
  LOCALE_NATIVE_LABEL,
  type LocalePreference,
  LOCALES,
  type MessageKey,
  setLocale,
  subscribeLocale,
  t,
} from '@shared/i18n'
import { currentThemePreference, setTheme, subscribeTheme, THEME_ICONS_SVG, themeIconSvg, type ThemePreference } from '@shared/theme'

import { openAgentSidePanelFromUserGesture } from '../../shell/webmcp/webmcp-side-panel'
import { bindScrollIndicator, refreshScrollIndicator } from '../mm-form-components/scroll-indicator'
import { showMmNotification } from '../mm-notification'
import { type AdminTab, parseAdminHash } from './mm-admin-hash'
import { bindAdminNavIndicator, syncAdminNavIndicator } from './mm-admin-nav'

type AdminTabKey = AdminTab

const TAB_CONFIG: Array<{ key: AdminTabKey; hash: string }> = [
  { key: 'servers', hash: '#servers' },
  { key: 'scripts', hash: '#scripts' },
  { key: 'vault', hash: '#vault' },
  { key: 'agents', hash: '#agents' },
  { key: 'logs', hash: '#logs' },
  { key: 'settings', hash: '#settings' },
]

function tabLabelKey(tab: AdminTabKey): MessageKey {
  return (tab === 'scripts' ? 'nav.capabilities' : `nav.${tab}`) as MessageKey
}

const GLOBE_SVG =
  '<svg class="mm-admin-nav-locale-icon" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"></circle><line x1="2" y1="12" x2="22" y2="12"></line><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"></path></svg>'
const CHECK_SVG =
  '<svg class="mm-admin-locale-check" viewBox="0 0 16 16" width="14" height="14" fill="currentColor" aria-hidden="true"><path d="M13.78 4.22a.75.75 0 0 1 0 1.06l-7.25 7.25a.75.75 0 0 1-1.06 0L2.22 9.28a.751.751 0 0 1 .018-1.042.751.751 0 0 1 1.042-.018L6 10.94l6.72-6.72a.75.75 0 0 1 1.06 0Z"/></svg>'

export class MmAdminTabs extends HTMLElement {
  static get observedAttributes(): string[] {
    return ['current']
  }

  private unsubscribeLocale: (() => void) | undefined
  private unsubscribeTheme: (() => void) | undefined

  private onDocClick = (e: MouseEvent): void => {
    const localeWrapper = this.querySelector<HTMLElement>('.mm-admin-nav-locale')
    if (localeWrapper && !localeWrapper.contains(e.target as Node)) {
      this.closeLocaleMenu()
    }
    const themeWrapper = this.querySelector<HTMLElement>('.mm-admin-nav-theme')
    if (themeWrapper && !themeWrapper.contains(e.target as Node)) {
      this.closeThemeMenu()
    }
  }

  private onDocKeyDown = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') {
      this.closeLocaleMenu()
      this.closeThemeMenu()
    }
  }

  connectedCallback(): void {
    if (location.hash) {
      this.setAttribute('current', parseAdminHash(location.hash).tab)
    }
    if (!this.querySelector('.mm-admin-nav')) {
      this.buildNav()
    }
    this.syncCurrentTab()
    this.updateTranslations()

    this.unsubscribeLocale = subscribeLocale(() => {
      this.updateTranslations()
    })
    this.unsubscribeTheme = subscribeTheme(() => {
      this.updateThemeButton()
      const themeMenu = this.querySelector<HTMLElement>('.mm-admin-theme-menu')
      if (themeMenu) {
        this.renderThemeMenuItems(themeMenu)
      }
    })
    document.addEventListener('click', this.onDocClick)
    document.addEventListener('keydown', this.onDocKeyDown)
  }

  disconnectedCallback(): void {
    this.unsubscribeLocale?.()
    this.unsubscribeLocale = undefined
    this.unsubscribeTheme?.()
    this.unsubscribeTheme = undefined
    document.removeEventListener('click', this.onDocClick)
    document.removeEventListener('keydown', this.onDocKeyDown)
  }

  attributeChangedCallback(name: string): void {
    if (name !== 'current') {
      return
    }
    this.syncCurrentTab()
  }

  private getCurrentTab(): AdminTabKey {
    const currentAttr = (this.getAttribute('current') || 'servers').toLowerCase()
    const validTabs: readonly string[] = ['servers', 'scripts', 'vault', 'agents', 'logs', 'settings']
    return validTabs.includes(currentAttr) ? (currentAttr as AdminTabKey) : 'servers'
  }

  private closeLocaleMenu(): void {
    const localeWrapper = this.querySelector<HTMLElement>('.mm-admin-nav-locale')
    const menu = this.querySelector<HTMLElement>('.mm-admin-locale-menu')
    const btn = this.querySelector<HTMLButtonElement>('.mm-admin-nav-locale-btn')
    if (menu) menu.classList.add('hidden')
    if (btn) btn.setAttribute('aria-expanded', 'false')
    localeWrapper?.removeAttribute('data-open')
  }

  private toggleLocaleMenu(): void {
    this.closeThemeMenu()
    const localeWrapper = this.querySelector<HTMLElement>('.mm-admin-nav-locale')
    const menu = this.querySelector<HTMLElement>('.mm-admin-locale-menu')
    const btn = this.querySelector<HTMLButtonElement>('.mm-admin-nav-locale-btn')
    if (!menu || !btn) return

    const isOpen = !menu.classList.contains('hidden')
    if (isOpen) {
      this.closeLocaleMenu()
    } else {
      menu.classList.remove('hidden')
      btn.setAttribute('aria-expanded', 'true')
      localeWrapper?.setAttribute('data-open', 'true')
      const scroller = menu.querySelector<HTMLElement>('.mm-admin-locale-list')
      if (scroller) {
        scroller.scrollTop = 0
        refreshScrollIndicator(scroller)
      }
    }
  }

  private closeThemeMenu(): void {
    const themeWrapper = this.querySelector<HTMLElement>('.mm-admin-nav-theme')
    const menu = this.querySelector<HTMLElement>('.mm-admin-theme-menu')
    const btn = this.querySelector<HTMLButtonElement>('.mm-admin-nav-theme-btn')
    if (menu) menu.classList.add('hidden')
    if (btn) btn.setAttribute('aria-expanded', 'false')
    themeWrapper?.removeAttribute('data-open')
  }

  private toggleThemeMenu(): void {
    this.closeLocaleMenu()
    const themeWrapper = this.querySelector<HTMLElement>('.mm-admin-nav-theme')
    const menu = this.querySelector<HTMLElement>('.mm-admin-theme-menu')
    const btn = this.querySelector<HTMLButtonElement>('.mm-admin-nav-theme-btn')
    if (!menu || !btn) return

    const isOpen = !menu.classList.contains('hidden')
    if (isOpen) {
      this.closeThemeMenu()
    } else {
      menu.classList.remove('hidden')
      btn.setAttribute('aria-expanded', 'true')
      themeWrapper?.setAttribute('data-open', 'true')
    }
  }

  private buildNav(): void {
    const navLabel = this.getAttribute('nav-label') || 'Extension pages'

    this.innerHTML = ''
    const nav = document.createElement('nav')
    nav.className = 'mm-admin-nav'
    nav.setAttribute('aria-label', navLabel)

    for (const tab of TAB_CONFIG) {
      const link = document.createElement('a')
      link.href = tab.hash
      link.className = 'mm-admin-nav-link'
      link.dataset.adminTab = tab.key
      link.textContent = t(tabLabelKey(tab.key))
      nav.appendChild(link)
    }

    // Divider separating navigation tabs from compact utility actions (matching service header)
    const divider = document.createElement('span')
    divider.className = 'mm-admin-header-divider'
    divider.setAttribute('aria-hidden', 'true')

    // Compact utility actions wrapper
    const actions = document.createElement('div')
    actions.className = 'mm-admin-header-actions'

    // Theme switcher (compact icon button matching service ThemeSwitcher)
    const themeWrapper = document.createElement('div')
    themeWrapper.className = 'mm-admin-nav-theme'
    themeWrapper.dataset.ref = 'theme-switcher'

    const themeBtn = document.createElement('button')
    themeBtn.type = 'button'
    themeBtn.className = 'mm-admin-nav-theme-btn'
    themeBtn.setAttribute('aria-haspopup', 'listbox')
    themeBtn.setAttribute('aria-expanded', 'false')
    themeBtn.setAttribute('aria-label', t('theme.switch'))
    themeBtn.title = t('theme.switch')
    themeBtn.innerHTML = themeIconSvg(currentThemePreference())

    themeBtn.addEventListener('click', (e) => {
      e.stopPropagation()
      this.toggleThemeMenu()
    })

    const themeMenu = document.createElement('div')
    themeMenu.className = 'mm-admin-theme-menu hidden'
    themeMenu.setAttribute('role', 'listbox')
    themeMenu.setAttribute('aria-label', t('theme.switch'))

    this.renderThemeMenuItems(themeMenu)

    themeWrapper.appendChild(themeBtn)
    themeWrapper.appendChild(themeMenu)
    actions.appendChild(themeWrapper)

    // Locale switcher (compact icon button matching service LocaleSwitcher)
    const localeWrapper = document.createElement('div')
    localeWrapper.className = 'mm-admin-nav-locale'
    localeWrapper.dataset.ref = 'locale-switcher'

    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'mm-admin-nav-locale-btn'
    btn.setAttribute('aria-haspopup', 'listbox')
    btn.setAttribute('aria-expanded', 'false')
    btn.setAttribute('aria-label', t('locale.switch'))
    btn.title = LOCALE_NATIVE_LABEL[currentLocale()] || t('locale.switch')
    btn.innerHTML = GLOBE_SVG

    btn.addEventListener('click', (e) => {
      e.stopPropagation()
      this.toggleLocaleMenu()
    })

    const menu = document.createElement('div')
    menu.className = 'mm-admin-locale-menu hidden'
    menu.setAttribute('role', 'listbox')
    menu.setAttribute('aria-label', t('locale.switch'))

    const shell = document.createElement('div')
    shell.className = 'mm-scroll-indicator-shell mm-admin-locale-shell'

    const list = document.createElement('div')
    list.className = 'mm-admin-locale-list mm-scroll-indicator-scroller'
    shell.appendChild(list)

    const track = document.createElement('div')
    track.className = 'mm-scroll-indicator-track'
    track.setAttribute('aria-hidden', 'true')
    const thumb = document.createElement('span')
    thumb.className = 'mm-scroll-indicator-thumb'
    track.appendChild(thumb)
    shell.appendChild(track)

    menu.appendChild(shell)

    this.renderLocaleMenuItems(menu)

    localeWrapper.appendChild(btn)
    localeWrapper.appendChild(menu)
    actions.appendChild(localeWrapper)

    // Kiki Agent Side Panel button (rightmost item matching service WorkspaceAgentToggle)
    const agentBtn = document.createElement('button')
    agentBtn.type = 'button'
    agentBtn.className = 'mm-admin-nav-agent-btn'
    agentBtn.dataset.ref = 'open-agent-sidepanel'
    agentBtn.setAttribute('aria-label', t('popup.agentSidePanel'))
    agentBtn.title = t('popup.agentSidePanel')
    agentBtn.innerHTML =
      '<picture class="inline-flex h-6 w-6 shrink-0 items-center justify-center">' +
      '<source srcset="./icons/kiki-idle.png" media="(prefers-reduced-motion: reduce)" />' +
      '<img src="./icons/kiki-idle.webp" width="24" height="24" alt="Kiki" draggable="false" />' +
      '</picture>'
    agentBtn.addEventListener('click', (e) => {
      e.stopPropagation()
      this.closeLocaleMenu()
      this.closeThemeMenu()
      const useInjected = (() => {
        try {
          return window.localStorage.getItem(AGENT_INJECTED_DRAWER_STORAGE_KEY) === 'true'
        } catch {
          return false
        }
      })()
      const openInjected = (globalThis as Record<string, unknown>).GME_openAgentDrawer
      if (useInjected && typeof openInjected === 'function') {
        ;(openInjected as (mode?: 'open' | 'close' | 'toggle') => void)('toggle')
        return
      }
      void openAgentSidePanelFromUserGesture().catch((error: unknown) => {
        void chrome.runtime.sendMessage({ type: 'OPEN_SIDE_PANEL' }).catch(() => {
          const message = error instanceof Error ? error.message : t('popup.openAgentFailedToast')
          showMmNotification(message, 'error')
        })
      })
    })
    actions.appendChild(agentBtn)

    bindScrollIndicator(list)

    this.appendChild(nav)
    this.appendChild(divider)
    this.appendChild(actions)
    bindAdminNavIndicator(nav)
  }

  private renderThemeMenuItems(menu: HTMLElement): void {
    menu.innerHTML = ''
    const pref = currentThemePreference()

    const options: Array<{ value: ThemePreference; label: string; icon: string }> = [
      { value: 'auto', label: t('theme.auto'), icon: THEME_ICONS_SVG.monitor },
      { value: 'light', label: t('theme.light'), icon: THEME_ICONS_SVG.sun },
      { value: 'dark', label: t('theme.dark'), icon: THEME_ICONS_SVG.moon },
    ]

    for (const opt of options) {
      const isSelected = pref === opt.value
      const item = document.createElement('button')
      item.type = 'button'
      item.className = 'mm-admin-theme-item'
      item.dataset.themePref = opt.value
      item.setAttribute('role', 'option')
      item.setAttribute('aria-selected', String(isSelected))
      item.innerHTML = `<span class="mm-admin-theme-item-left">${opt.icon}<span>${opt.label}</span></span>${isSelected ? CHECK_SVG : ''}`

      item.addEventListener('click', (e) => {
        e.stopPropagation()
        setTheme(opt.value)
        this.closeThemeMenu()
      })

      menu.appendChild(item)
    }
  }

  private updateThemeButton(): void {
    const btn = this.querySelector<HTMLButtonElement>('.mm-admin-nav-theme-btn')
    if (!btn) return
    const pref = currentThemePreference()
    btn.innerHTML = themeIconSvg(pref)
    const label = pref === 'auto' ? t('theme.auto') : pref === 'dark' ? t('theme.dark') : t('theme.light')
    btn.title = `${t('theme.switch')} (${label})`
    btn.setAttribute('aria-label', `${t('theme.switch')} (${label})`)
  }

  private renderLocaleMenuItems(menu: HTMLElement): void {
    const list = menu.querySelector<HTMLElement>('.mm-admin-locale-list') || menu
    list.innerHTML = ''
    const pref = currentLocalePreference()
    const sysLocale = detectSystemLocale()
    const sysLabel = LOCALE_NATIVE_LABEL[sysLocale] || 'English'
    const autoLabel = `${t('locale.auto')} (${sysLabel})`

    // Auto option
    const autoItem = this.createLocaleItem('auto', autoLabel, pref === 'auto')
    list.appendChild(autoItem)

    // Divider
    const divider = document.createElement('div')
    divider.className = 'mm-admin-locale-divider'
    list.appendChild(divider)

    // Specific locales
    for (const loc of LOCALES) {
      const item = this.createLocaleItem(loc, LOCALE_NATIVE_LABEL[loc], pref === loc)
      list.appendChild(item)
    }
  }

  private createLocaleItem(value: LocalePreference, label: string, isSelected: boolean): HTMLButtonElement {
    const item = document.createElement('button')
    item.type = 'button'
    item.className = 'mm-admin-locale-item'
    item.dataset.locale = value
    item.setAttribute('role', 'option')
    item.setAttribute('aria-selected', String(isSelected))
    item.innerHTML = `<span>${label}</span>${isSelected ? CHECK_SVG : ''}`

    item.addEventListener('click', (e) => {
      e.stopPropagation()
      setLocale(value)
      this.closeLocaleMenu()
    })

    return item
  }

  private updateTranslations(): void {
    // 1. Tab links
    for (const link of this.querySelectorAll<HTMLAnchorElement>('.mm-admin-nav-link[data-admin-tab]')) {
      const tabKey = link.dataset.adminTab as AdminTabKey | undefined
      if (tabKey) {
        link.textContent = t(tabLabelKey(tabKey))
      }
    }

    // 2. Document Title
    const current = this.getCurrentTab()
    document.title = `Magky — ${t(tabLabelKey(current))}`

    // 3. Locale Button & Menu
    const btn = this.querySelector<HTMLButtonElement>('.mm-admin-nav-locale-btn')
    if (btn) {
      btn.setAttribute('aria-label', t('locale.switch'))
      btn.title = LOCALE_NATIVE_LABEL[currentLocale()] || t('locale.switch')
    }

    const menu = this.querySelector<HTMLElement>('.mm-admin-locale-menu')
    if (menu) {
      this.renderLocaleMenuItems(menu)
    }

    // 5. Theme Button & Menu
    this.updateThemeButton()
    const themeMenu = this.querySelector<HTMLElement>('.mm-admin-theme-menu')
    if (themeMenu) {
      this.renderThemeMenuItems(themeMenu)
    }

    // 6. Kiki Agent Side Panel Button
    const agentBtn = this.querySelector<HTMLButtonElement>('.mm-admin-nav-agent-btn')
    if (agentBtn) {
      agentBtn.setAttribute('aria-label', t('popup.agentSidePanel'))
      agentBtn.title = t('popup.agentSidePanel')
    }

    // 7. Re-align indicator for newly sized tab labels
    syncAdminNavIndicator(this)
  }

  private syncCurrentTab(): void {
    const current = this.getCurrentTab()

    for (const link of this.querySelectorAll<HTMLAnchorElement>('.mm-admin-nav-link[data-admin-tab]')) {
      if (link.dataset.adminTab === current) {
        link.setAttribute('aria-current', 'page')
      } else {
        link.removeAttribute('aria-current')
      }
    }

    this.dispatchEvent(new CustomEvent('mm-admin-tabs-current-changed', { detail: { tab: current } }))
  }
}

export function defineMmAdminTabs(): void {
  if (!customElements.get('mm-admin-tabs')) {
    customElements.define('mm-admin-tabs', MmAdminTabs)
  }
}
