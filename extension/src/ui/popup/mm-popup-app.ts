import { getExtensionVersion } from '@ext/bridge/extension-context'
import { formatDebugLogMessage } from '@ext/shared/debug-log-utils'
import {
  buildQuickRuleScriptSelectOptions,
  isShellEnabledForTab,
  loadExtensionConfig,
  loadGmScopeForScriptKey,
  readPresetProjectVersion,
  readRuntimeOtaStage,
} from '@ext/shared/extension-storage'
import { fetchExtensionUpdateInfo } from '@ext/shared/extension-update-check'
import { sendShellMessage } from '@ext/shared/messages'
import { connectOfficialDemoWorkspace, getDemoWorkspaceCopy } from '@ext/shared/official-demo-workspace'
import { reportDebugLog } from '@ext/shared/report-debug-log'
import { captureAdminPageForDevReload } from '@ext/shell/dev-admin-restore'
import { openAgentSidePanelFromUserGesture } from '@ext/shell/webmcp/webmcp-side-panel'
import { AGENT_INJECTED_DRAWER_STORAGE_KEY, AGENT_PILL_ENABLED_STORAGE_KEY } from '@shared/agent/web-storage-client'
import {
  autoLocalize,
  currentLocale,
  currentLocalePreference,
  detectSystemLocale,
  LOCALE_NATIVE_LABEL,
  type LocalePreference,
  LOCALES,
  setLocale,
  subscribeLocale,
  t,
} from '@shared/i18n'
import { currentThemePreference, setTheme, subscribeTheme, THEME_ICONS_SVG, themeIconSvg, type ThemePreference } from '@shared/theme'
import { createTraceId } from '@shared/trace-id'
import { showCustomConfirm } from '@shared/ui/confirm-dialog'

import { bindScrollIndicator, refreshScrollIndicator } from '../mm-form-components/scroll-indicator'
import { hydrateIconSlot, hydrateMmIcons, setIconSlotLoading } from '../mm-icons'
import { bindComboClickTrigger } from '../shared/combo-click-trigger'
import { formatRuntimeSummary } from './popup-runtime-summary'
import { formatPopupVersionFooter, POPUP_VERSION_FOOTER_COMBO_CLICKS } from './popup-version-footer'

declare const __EXTENSION_IS_STORE_BUILD__: boolean | undefined
const IS_STORE_BUILD = typeof __EXTENSION_IS_STORE_BUILD__ === 'boolean' && __EXTENSION_IS_STORE_BUILD__ === true

const GLOBE_SVG =
  '<svg class="mm-admin-nav-locale-icon" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"></circle><line x1="2" y1="12" x2="22" y2="12"></line><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"></path></svg>'
const CHECK_SVG =
  '<svg class="mm-admin-locale-check" viewBox="0 0 16 16" width="14" height="14" fill="currentColor" aria-hidden="true"><path d="M13.78 4.22a.75.75 0 0 1 0 1.06l-7.25 7.25a.75.75 0 0 1-1.06 0L2.22 9.28a.751.751 0 0 1 .018-1.042.751.751 0 0 1 1.042-.018L6 10.94l6.72-6.72a.75.75 0 0 1 1.06 0Z"/></svg>'

type SearchSelectOption = { value: string; label: string }
type SearchSelectElement = HTMLElement & {
  setOptions: (options: SearchSelectOption[]) => void
  setValue: (value: string) => void
  getValue: () => string
}

/**
 * Popup controller — light DOM only. Markup lives in src/html/pages/popup.ejs.
 */
export class MmPopupApp extends HTMLElement {
  private bound = false
  private toastTimer: ReturnType<typeof setTimeout> | undefined
  private quickRuleLastSelected = ''
  private quickRuleCurrentUrl = ''
  private extensionDownloadUrl: string | null = null
  private shellDisableMenuOpen = false
  private shellDisableMenuOutsideListener: ((event: MouseEvent) => void) | null = null
  private shellEnabledOnActiveTab = true
  private activeTabHost = ''
  private versionFooterComboCleanup: (() => void) | null = null
  private versionFooterDownloadPending = false
  private static readonly QUICK_RULE_RECENT_SCRIPT_KEY = 'vws_popup_quick_rule_recent_script'
  private defaultPopupSize: { width: number; height: number } | null = null
  private unsubscribeAutoLocalize: (() => void) | undefined
  private unsubscribeTheme: (() => void) | undefined
  private unsubscribeLocale: (() => void) | undefined
  private onDocClickBound = false

  connectedCallback(): void {
    if (this.bound) {
      return
    }
    this.bound = true
    this.unsubscribeAutoLocalize = autoLocalize(this)
    this.unsubscribeTheme = subscribeTheme(() => {
      this.updateThemeButton()
      this.renderThemeMenuItems()
    })
    this.unsubscribeLocale = subscribeLocale(() => {
      this.updateLocaleButton()
      this.renderLocaleMenuItems()
      this.updateThemeButton()
      this.renderThemeMenuItems()
      this.syncDemoOnboardingCopy()
    })
    hydrateMmIcons(this)
    this.updateThemeButton()
    this.renderThemeMenuItems()
    this.updateLocaleButton()
    this.renderLocaleMenuItems()

    const localeList = this.querySelector<HTMLElement>('[data-ref="locale-list"]')
    if (localeList) {
      bindScrollIndicator(localeList)
    }

    if (!this.onDocClickBound) {
      document.addEventListener('click', this.onDocClick)
      this.onDocClickBound = true
    }

    this.bindEvents()
    this.ensureVersionFooterInitial()
    void this.hydrateCachedPresetVersion()
    void this.syncInPageAgentToggle()
    void (async () => {
      await this.refresh({ network: false })
      requestAnimationFrame(() => {
        this.captureDefaultPopupSize()
        this.applyDefaultPopupSize()
      })
      await this.refresh({ network: true })
    })()
  }

  disconnectedCallback(): void {
    if (this.toastTimer) {
      clearTimeout(this.toastTimer)
    }
    if (this.onDocClickBound) {
      document.removeEventListener('click', this.onDocClick)
      this.onDocClickBound = false
    }
    this.versionFooterComboCleanup?.()
    this.versionFooterComboCleanup = null
    this.unsubscribeAutoLocalize?.()
    this.unsubscribeAutoLocalize = undefined
    this.unsubscribeTheme?.()
    this.unsubscribeTheme = undefined
    this.unsubscribeLocale?.()
    this.unsubscribeLocale = undefined
    this.closeAllHeaderMenus()
  }

  private onDocClick = (e: MouseEvent): void => {
    const target = e.target as Node | null
    if (!target) return

    const shellWrapper = this.querySelector('[data-ref="shell-master-wrapper"]')
    if (shellWrapper && !shellWrapper.contains(target)) {
      this.closeShellDisableMenu()
    }

    const themeWrapper = this.querySelector('[data-ref="theme-switcher"]')
    if (themeWrapper && !themeWrapper.contains(target)) {
      this.closeThemeMenu()
    }

    const localeWrapper = this.querySelector('[data-ref="locale-switcher"]')
    if (localeWrapper && !localeWrapper.contains(target)) {
      this.closeLocaleMenu()
    }
  }

  private closeAllHeaderMenus(): void {
    this.closeShellDisableMenu()
    this.closeThemeMenu()
    this.closeLocaleMenu()
  }

  private toggleThemeMenu(): void {
    this.closeShellDisableMenu()
    this.closeLocaleMenu()
    const themeWrapper = this.querySelector<HTMLElement>('[data-ref="theme-switcher"]')
    const menu = this.querySelector<HTMLElement>('[data-ref="theme-menu"]')
    const btn = this.querySelector<HTMLButtonElement>('[data-action="toggle-theme"]')
    if (!menu || !btn) return

    const isOpen = !menu.classList.contains('hidden')
    if (isOpen) {
      this.closeThemeMenu()
    } else {
      this.renderThemeMenuItems()
      menu.classList.remove('hidden')
      btn.setAttribute('aria-expanded', 'true')
      themeWrapper?.setAttribute('data-open', 'true')
    }
  }

  private closeThemeMenu(): void {
    const themeWrapper = this.querySelector<HTMLElement>('[data-ref="theme-switcher"]')
    const menu = this.querySelector<HTMLElement>('[data-ref="theme-menu"]')
    const btn = this.querySelector<HTMLButtonElement>('[data-action="toggle-theme"]')
    menu?.classList.add('hidden')
    btn?.setAttribute('aria-expanded', 'false')
    themeWrapper?.removeAttribute('data-open')
  }

  private toggleLocaleMenu(): void {
    this.closeShellDisableMenu()
    this.closeThemeMenu()
    const localeWrapper = this.querySelector<HTMLElement>('[data-ref="locale-switcher"]')
    const menu = this.querySelector<HTMLElement>('[data-ref="locale-menu"]')
    const btn = this.querySelector<HTMLButtonElement>('[data-action="toggle-locale"]')
    if (!menu || !btn) return

    const isOpen = !menu.classList.contains('hidden')
    if (isOpen) {
      this.closeLocaleMenu()
    } else {
      this.renderLocaleMenuItems()
      menu.classList.remove('hidden')
      btn.setAttribute('aria-expanded', 'true')
      localeWrapper?.setAttribute('data-open', 'true')
      const scroller = this.querySelector<HTMLElement>('[data-ref="locale-list"]')
      if (scroller) {
        scroller.scrollTop = 0
        refreshScrollIndicator(scroller)
      }
    }
  }

  private closeLocaleMenu(): void {
    const localeWrapper = this.querySelector<HTMLElement>('[data-ref="locale-switcher"]')
    const menu = this.querySelector<HTMLElement>('[data-ref="locale-menu"]')
    const btn = this.querySelector<HTMLButtonElement>('[data-action="toggle-locale"]')
    menu?.classList.add('hidden')
    btn?.setAttribute('aria-expanded', 'false')
    localeWrapper?.removeAttribute('data-open')
  }

  private updateThemeButton(): void {
    const btn = this.querySelector<HTMLButtonElement>('[data-action="toggle-theme"]')
    if (!btn) return
    const pref = currentThemePreference()
    const iconSpan = btn.querySelector<HTMLElement>('[data-ref="theme-icon"]')
    if (iconSpan) {
      iconSpan.innerHTML = themeIconSvg(pref)
    }
    const label = pref === 'auto' ? t('theme.auto') : pref === 'dark' ? t('theme.dark') : t('theme.light')
    btn.title = `${t('theme.switch')} (${label})`
    btn.setAttribute('aria-label', `${t('theme.switch')} (${label})`)
  }

  private renderThemeMenuItems(): void {
    const menu = this.querySelector<HTMLElement>('[data-ref="theme-menu"]')
    if (!menu) return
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

  private updateLocaleButton(): void {
    const btn = this.querySelector<HTMLButtonElement>('[data-action="toggle-locale"]')
    if (!btn) return
    const iconSpan = btn.querySelector<HTMLElement>('[data-ref="locale-icon"]')
    if (iconSpan && !iconSpan.innerHTML.trim()) {
      iconSpan.innerHTML = GLOBE_SVG
    }
    const currentLoc = currentLocale()
    const label = LOCALE_NATIVE_LABEL[currentLoc] || currentLoc
    btn.title = `${t('locale.switch')} (${label})`
    btn.setAttribute('aria-label', `${t('locale.switch')} (${label})`)
  }

  private renderLocaleMenuItems(): void {
    const menu = this.querySelector<HTMLElement>('[data-ref="locale-menu"]')
    if (!menu) return
    const list = menu.querySelector<HTMLElement>('[data-ref="locale-list"]') || menu
    list.innerHTML = ''
    const pref = currentLocalePreference()
    const sysLocale = detectSystemLocale()
    const sysLabel = LOCALE_NATIVE_LABEL[sysLocale] || 'English'
    const autoLabel = `${t('locale.auto')} (${sysLabel})`

    const autoItem = this.createLocaleItem('auto', autoLabel, pref === 'auto')
    list.appendChild(autoItem)

    const divider = document.createElement('div')
    divider.className = 'mm-admin-locale-divider'
    list.appendChild(divider)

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

  private bindEvents(): void {
    this.querySelector('[data-action="toggle-theme"]')?.addEventListener('click', (event) => {
      event.stopPropagation()
      this.toggleThemeMenu()
    })
    this.querySelector('[data-action="toggle-locale"]')?.addEventListener('click', (event) => {
      event.stopPropagation()
      this.toggleLocaleMenu()
    })
    this.querySelector('[data-action="options"]')?.addEventListener('click', () => {
      this.closeAllHeaderMenus()
      void sendShellMessage({ type: 'OPEN_OPTIONS' })
    })
    this.querySelector('[data-action="connect-official-demo"]')?.addEventListener('click', () => {
      void this.handleConnectOfficialDemo()
    })
    this.querySelector('[data-action="shell-master"]')?.addEventListener('click', (event) => {
      event.stopPropagation()
      this.closeThemeMenu()
      this.closeLocaleMenu()
      this.handleShellMasterClick()
    })
    this.querySelector('[data-action="shell-disable-tab"]')?.addEventListener('click', (event) => {
      event.stopPropagation()
      this.closeShellDisableMenu()
      void this.run(() => sendShellMessage({ type: 'SET_SHELL_ENABLED', enabled: false, scope: 'tab' }), 'shell-master')
    })
    this.querySelector('[data-action="shell-disable-domain"]')?.addEventListener('click', (event) => {
      event.stopPropagation()
      if (!this.activeTabHost) {
        return
      }
      this.closeShellDisableMenu()
      void this.run(() => sendShellMessage({ type: 'SET_SHELL_ENABLED', enabled: false, scope: 'domain' }), 'shell-master')
    })
    this.querySelector('[data-action="shell-disable-all"]')?.addEventListener('click', (event) => {
      event.stopPropagation()
      this.closeShellDisableMenu()
      void this.run(() => sendShellMessage({ type: 'SET_SHELL_ENABLED', enabled: false, scope: 'global' }), 'shell-master')
    })
    this.querySelector('[data-action="shell-disable-manage"]')?.addEventListener('click', (event) => {
      event.stopPropagation()
      this.closeShellDisableMenu()
      void sendShellMessage({ type: 'OPEN_ADMIN_PAGE', page: 'admin.html#settings' })
    })
    this.querySelector('[data-action="shell-reload"]')?.addEventListener('click', (event) => {
      event.stopPropagation()
      this.closeShellDisableMenu()
      void this.reloadExtension()
    })
    this.querySelector('[data-action="update"]')?.addEventListener('click', () => {
      void this.run((traceId) => sendShellMessage({ type: 'UPDATE_RUNTIME', traceId }), 'update')
    })
    this.querySelector('[data-action="reset"]')?.addEventListener('click', () => {
      void (async () => {
        const confirmed = await showCustomConfirm({
          title: t('popup.resetState'),
          message: t('popup.resetConfirm'),
          confirmLabel: t('common.confirm'),
          cancelLabel: t('common.cancel'),
          danger: true,
        })
        if (!confirmed) {
          return
        }
        void this.run((traceId) => sendShellMessage({ type: 'RESET_RUNTIME', traceId }), 'reset')
      })()
    })
    this.querySelector('[data-action="scripts"]')?.addEventListener('click', () => {
      void sendShellMessage({ type: 'OPEN_SCRIPTS_PAGE' })
    })
    this.querySelector('[data-action="vault"]')?.addEventListener('click', () => {
      void sendShellMessage({ type: 'OPEN_ADMIN_PAGE', page: 'admin.html#vault' })
    })
    this.querySelector('[data-action="vault-lock"]')?.addEventListener('click', (event) => {
      event.stopPropagation()
      void sendShellMessage({ type: 'VAULT_LOCK' }).then((res) => {
        if (!res.ok) {
          this.showToast(res.error, true)
          return
        }
        this.querySelector('[data-ref="vault-lock-btn"]')?.classList.add('hidden')
        this.showToast(t('popup.vaultLockedToast'))
      })
    })
    this.querySelector('[data-action="rules-page"]')?.addEventListener('click', () => {
      void sendShellMessage({ type: 'OPEN_RULES_PAGE' })
    })
    this.querySelector('[data-action="logs-page"]')?.addEventListener('click', () => {
      void sendShellMessage({ type: 'OPEN_ADMIN_PAGE', page: 'admin.html#logs' })
    })
    this.querySelector('[data-action="rules"]')?.addEventListener('click', () => {
      void this.openRulesView()
    })
    this.querySelector('[data-ref="inpage-agent-enabled"]')?.addEventListener('change', (e) => {
      const checked = (e.target as HTMLInputElement).checked
      void this.setInPageAgentEnabled(checked)
    })
    this.querySelector('[data-action="open-inpage-agent"]')?.addEventListener('click', () => {
      if (!this.shellEnabledOnActiveTab) {
        return
      }
      void chrome.tabs.query({ active: true, currentWindow: true }).then(async ([tab]) => {
        if (tab?.id && (await isShellEnabledForTab(tab.id, tab.url))) {
          chrome.tabs.sendMessage(tab.id, { type: 'MAGICKMONKEY_OPEN_AGENT_PILL' }).catch(() => undefined)
        }
        window.close()
      })
    })
    this.querySelector('[data-action="open-agent"]')?.addEventListener('click', () => {
      void (async () => {
        let useInjected = false
        if (this.shellEnabledOnActiveTab) {
          try {
            const data = await chrome.storage.local.get(AGENT_INJECTED_DRAWER_STORAGE_KEY)
            useInjected = data[AGENT_INJECTED_DRAWER_STORAGE_KEY] === true
          } catch {
            useInjected = false
          }
        }
        if (useInjected) {
          const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
          if (tab?.id && (await isShellEnabledForTab(tab.id, tab.url))) {
            chrome.tabs.sendMessage(tab.id, { type: 'MAGICKMONKEY_OPEN_AGENT_DRAWER' }).catch(() => undefined)
          }
          window.close()
          return
        }
        await openAgentSidePanelFromUserGesture()
        window.close()
      })().catch((error: unknown) => {
        const message = error instanceof Error ? error.message : 'Failed to open Agent panel'
        this.showToast(message, true)
      })
    })
    this.querySelector('[data-action="rules-back"]')?.addEventListener('click', () => {
      this.openMainView()
    })
    this.querySelector('[data-action="sync-rules"]')?.addEventListener('click', () => {
      void this.run(() => sendShellMessage({ type: 'SYNC_RULES' }), 'sync-rules')
    })
    if (!IS_STORE_BUILD) {
      this.querySelector('[data-ref="extension-update"]')?.addEventListener('click', () => {
        void this.downloadExtensionUpdate()
      })
      this.bindVersionFooterComboDownload()
    }
    this.querySelector('[data-ref="network"]')?.addEventListener('change', (e) => {
      const checked = (e.target as HTMLInputElement).checked
      void this.run(() => sendShellMessage({ type: 'SET_NETWORK', enabled: checked }), 'network')
    })
    this.querySelector('[data-action="quick-add-rule"]')?.addEventListener('click', () => {
      void this.submitQuickRule()
    })
    this.querySelector('[data-ref="quick-template"]')?.addEventListener('change', () => {
      this.applyQuickRuleTemplate()
    })
    this.querySelector('[data-ref="quick-pattern"]')?.addEventListener('input', () => {
      this.syncQuickTemplateFromPatternInput()
    })
  }

  private bindVersionFooterComboDownload(): void {
    const version = this.querySelector('[data-ref="version"]') as HTMLElement | null
    if (!version) {
      return
    }
    this.versionFooterComboCleanup?.()
    this.versionFooterComboCleanup = bindComboClickTrigger(version, {
      targetCount: POPUP_VERSION_FOOTER_COMBO_CLICKS,
      onTrigger: () => this.triggerExtensionDownloadFromVersionCombo(),
    })
  }

  /** Easter egg: rapid-click version footer to fetch and download the latest extension ZIP. */
  private async triggerExtensionDownloadFromVersionCombo(): Promise<void> {
    if (this.versionFooterDownloadPending) {
      return
    }
    this.versionFooterDownloadPending = true
    try {
      const config = await loadExtensionConfig()
      const baseUrl = config.baseUrl?.trim() ?? ''
      if (!baseUrl) {
        this.showToast(t('popup.configureServerFirstToast'), true)
        return
      }
      const info = await fetchExtensionUpdateInfo(baseUrl, getExtensionVersion(), { skipCache: true })
      if (info.updateAvailable && info.downloadUrl) {
        try {
          await chrome.tabs.create({ url: info.downloadUrl })
        } catch {
          this.showToast(t('popup.openDownloadFailedToast'), true)
        }
        return
      }
      if (info.latestVersion) {
        this.showToast(t('popup.extensionUpToDateToast'))
        return
      }
      this.showToast(t('popup.checkVersionFailedToast'), true)
    } finally {
      this.versionFooterDownloadPending = false
    }
  }

  private getActionIconSlot(action: string): HTMLElement | null {
    if (action === 'network') {
      return this.querySelector('.mm-switch-row [data-icon="network"]')
    }
    if (action === 'shell-master') {
      return this.querySelector('[data-ref="shell-master-icon"]')
    }
    return this.querySelector(`[data-action="${action}"] [data-icon]`)
  }

  private openRulesView(): void {
    this.closeAllHeaderMenus()
    const main = this.querySelector('[data-ref="main-view"]') as HTMLElement | null
    const rules = this.querySelector('[data-ref="rules-view"]') as HTMLElement | null
    if (!main || !rules) return
    main.classList.add('hidden')
    rules.classList.remove('hidden')
    this.syncPopupBottomLayout(true)
    this.applyDefaultPopupSize()
    this.applySubViewSizeFromDefault()
    void this.refreshQuickRuleContext()
  }

  private openMainView(): void {
    const main = this.querySelector('[data-ref="main-view"]') as HTMLElement | null
    const rules = this.querySelector('[data-ref="rules-view"]') as HTMLElement | null
    if (!main || !rules) return
    rules.classList.add('hidden')
    main.classList.remove('hidden')
    this.syncPopupBottomLayout(false)
    rules.style.removeProperty('height')
    this.applyDefaultPopupSize()
  }

  /** Footer visibility on rules sub-view; toast stays fixed to shell bottom. */
  private syncPopupBottomLayout(rulesOpen: boolean): void {
    const footer = this.querySelector('[data-ref="footer"]') as HTMLElement | null
    footer?.classList.toggle('hidden', rulesOpen)
  }

  private captureDefaultPopupSize(): void {
    if (this.defaultPopupSize) {
      return
    }
    const shell = this.querySelector('[data-ref="popup-shell"]') as HTMLElement | null
    if (!shell) {
      return
    }
    // Toast is absolute/out of flow — natural shell height excludes it (capture before applyDefaultPopupSize locks size).
    const rect = shell.getBoundingClientRect()
    if (rect.width > 0 && rect.height > 0) {
      this.defaultPopupSize = {
        width: Math.round(rect.width),
        height: Math.round(rect.height),
      }
    }
  }

  private applyDefaultPopupSize(): void {
    const shell = this.querySelector('[data-ref="popup-shell"]') as HTMLElement | null
    if (!shell) {
      return
    }
    if (!this.defaultPopupSize) {
      this.captureDefaultPopupSize()
    }
    if (!this.defaultPopupSize) {
      return
    }
    shell.style.width = `${this.defaultPopupSize.width}px`
    shell.style.height = `${this.defaultPopupSize.height}px`
  }

  private applySubViewSizeFromDefault(): void {
    if (!this.defaultPopupSize) {
      return
    }
    const rules = this.querySelector('[data-ref="rules-view"]') as HTMLElement | null
    if (!rules) {
      return
    }
    rules.style.height = `${this.defaultPopupSize.height}px`
  }

  private setActionLoading(action: string, loading: boolean): void {
    const iconSlot = this.getActionIconSlot(action)
    if (iconSlot) {
      setIconSlotLoading(iconSlot, loading)
    }

    if (action === 'network') {
      const input = this.querySelector('[data-ref="network"]') as HTMLInputElement | null
      if (input) {
        input.disabled = loading
      }
      return
    }

    if (action === 'shell-master') {
      const btn = this.querySelector('[data-action="shell-master"]') as HTMLButtonElement | null
      if (btn) {
        btn.disabled = loading
      }
      this.querySelectorAll(
        '[data-action="shell-disable-tab"], [data-action="shell-disable-domain"], [data-action="shell-disable-all"], [data-action="shell-disable-manage"], [data-action="shell-reload"]'
      ).forEach((el) => {
        ;(el as HTMLButtonElement).disabled = loading
      })
      return
    }

    const btn = this.querySelector(`[data-action="${action}"]`) as HTMLButtonElement | null
    if (btn) {
      btn.disabled = loading
    }
  }

  /**
   * Popup status toast — opacity overlay only.
   * Keep mm-popup-toast / mm-toast base classes (use classList, not className =).
   * Layout rules: popup.ejs + .mm-popup-toast in tailwind.css.
   */
  private showToast(text: string, isError = false): void {
    const toast = this.querySelector('[data-ref="toast"]') as HTMLElement | null
    if (!toast) {
      return
    }
    toast.textContent = text
    toast.classList.remove('mm-toast-visible', 'mm-toast-success', 'mm-toast-error')
    toast.classList.add('mm-toast-visible', isError ? 'mm-toast-error' : 'mm-toast-success')
    if (this.toastTimer) {
      clearTimeout(this.toastTimer)
    }
    this.toastTimer = setTimeout(() => {
      toast.classList.remove('mm-toast-visible', 'mm-toast-success', 'mm-toast-error')
      toast.textContent = ''
    }, 2500)
  }

  private logPopupAction(action: string, level: 'info' | 'warn' | 'error' = 'info', traceId?: string, ...args: unknown[]): void {
    reportDebugLog({
      source: 'popup',
      scope: 'Popup',
      level,
      message: formatDebugLogMessage(action, ...args),
      meta: traceId ? { traceId } : undefined,
    })
  }

  private async run(
    action: (traceId: string) => Promise<{ ok: boolean; error?: string; message?: string }>,
    loadingAction: string,
    options?: { refreshNetwork?: boolean }
  ): Promise<void> {
    const traceId = createTraceId()
    this.setActionLoading(loadingAction, true)
    try {
      const res = await action(traceId)
      if (!res.ok) {
        this.logPopupAction(loadingAction, 'error', traceId, res.error ?? 'Failed')
        this.showToast(res.error ?? t('popup.failedToast'), true)
        return
      }
      if (res.message) {
        this.logPopupAction(loadingAction, 'info', traceId, res.message)
        this.showToast(res.message)
      } else {
        this.logPopupAction(loadingAction, 'info', traceId, 'OK')
      }
      await this.refresh({ network: options?.refreshNetwork })
    } finally {
      this.setActionLoading(loadingAction, false)
    }
  }

  private async refresh(options?: { network?: boolean }): Promise<void> {
    const res = await sendShellMessage({ type: 'GET_STATUS', network: options?.network })
    if (!res.ok) {
      this.showToast(res.error, true)
      return
    }
    if (!('status' in res) || !res.status) {
      this.showToast(t('popup.noStatusToast'), true)
      return
    }
    const s = res.status
    const configured = s.enabledServiceCount > 0
    this.syncDemoOnboardingCard(!configured)

    const subtitle = this.querySelector('[data-ref="subtitle"]')
    if (subtitle) {
      if (!configured) {
        subtitle.textContent = 'Configure in Servers'
        subtitle.classList.remove('hidden')
      } else {
        subtitle.textContent = this.formatRuntimeSummary(s.enabledServiceCount, s.enabledScriptCount)
        subtitle.classList.remove('hidden')
      }
    }

    const network = this.querySelector('[data-ref="network"]') as HTMLInputElement | null
    if (network) {
      network.checked = s.networkEnabled
    }
    void this.syncInPageAgentToggle()
    void this.syncVaultLockButton()
    this.renderVersionFooter({ presetVersion: s.presetVersion, runtimeStage: s.runtimeStage, presetLoading: false })
    this.renderExtensionUpdateHint(s)
    this.syncShellMasterSwitch(s)
    this.quickRuleCurrentUrl = s.activeTabUrl || ''
  }

  private syncDemoOnboardingCopy(): void {
    const copy = getDemoWorkspaceCopy()
    const hint = this.querySelector<HTMLElement>('[data-ref="demo-onboarding-hint"]')
    const label = this.querySelector<HTMLElement>('[data-ref="demo-onboarding-label"]')
    if (hint) hint.textContent = copy.connectDemoHint
    if (label) label.textContent = copy.connectDemoBtn
  }

  private syncDemoOnboardingCard(show: boolean): void {
    const card = this.querySelector<HTMLElement>('[data-ref="demo-onboarding-card"]')
    if (!card) return
    this.syncDemoOnboardingCopy()
    card.classList.toggle('hidden', !show)
  }

  private async handleConnectOfficialDemo(): Promise<void> {
    const btn = this.querySelector<HTMLButtonElement>('[data-action="connect-official-demo"]')
    const labelEl = this.querySelector<HTMLElement>('[data-ref="demo-onboarding-label"]')
    const copy = getDemoWorkspaceCopy()
    if (btn) btn.disabled = true
    if (labelEl) labelEl.textContent = copy.connectingDemoBtn
    try {
      await connectOfficialDemoWorkspace()
      this.showToast(copy.connectedDemoToast)
      await this.refresh({ network: true })
    } catch (err) {
      this.showToast(err instanceof Error ? err.message : String(err), true)
    } finally {
      if (btn) btn.disabled = false
      if (labelEl) labelEl.textContent = getDemoWorkspaceCopy().connectDemoBtn
    }
  }

  private async syncInPageAgentToggle(): Promise<void> {
    const input = this.querySelector('[data-ref="inpage-agent-enabled"]') as HTMLInputElement | null
    if (!input) {
      return
    }
    try {
      const data = await chrome.storage.local.get(AGENT_PILL_ENABLED_STORAGE_KEY)
      input.checked = data[AGENT_PILL_ENABLED_STORAGE_KEY] !== false
    } catch {
      input.checked = true
    }
  }

  private async syncVaultLockButton(): Promise<void> {
    const btn = this.querySelector<HTMLElement>('[data-ref="vault-lock-btn"]')
    if (!btn) return
    try {
      const res = await sendShellMessage({ type: 'VAULT_GET_STATUS' })
      const unlocked = res.ok && 'vaultStatus' in res && res.vaultStatus?.state === 'unlocked'
      btn.classList.toggle('hidden', !unlocked)
    } catch {
      btn.classList.add('hidden')
    }
  }

  private async setInPageAgentEnabled(enabled: boolean): Promise<void> {
    const input = this.querySelector('[data-ref="inpage-agent-enabled"]') as HTMLInputElement | null
    if (input) {
      input.disabled = true
    }
    try {
      await chrome.storage.local.set({ [AGENT_PILL_ENABLED_STORAGE_KEY]: enabled })
      try {
        localStorage.setItem(AGENT_PILL_ENABLED_STORAGE_KEY, String(enabled))
      } catch {
        // Ignore quota errors
      }
      if (typeof chrome !== 'undefined' && chrome?.tabs?.query) {
        const tabs = await chrome.tabs.query({})
        for (const tab of tabs) {
          if (tab.id != null && (await isShellEnabledForTab(tab.id, tab.url))) {
            chrome.tabs
              .sendMessage(tab.id, {
                type: 'MAGICKMONKEY_PILL_CONFIG_CHANGED',
                payload: { enabled },
              })
              .catch(() => undefined)
          }
        }
      }
    } catch (error) {
      this.showToast(error instanceof Error ? error.message : String(error), true)
    } finally {
      if (input) {
        input.disabled = false
      }
    }
  }

  private syncShellMasterSwitch(status: { shellEnabledOnActiveTab: boolean; shellGloballyEnabled: boolean; shellDisabledByDomain: boolean; activeTabHost: string }): void {
    const enabled = status.shellEnabledOnActiveTab
    this.shellEnabledOnActiveTab = enabled
    this.activeTabHost = status.activeTabHost || ''
    const icon = this.querySelector('[data-ref="shell-master-icon"]') as HTMLElement | null
    const btn = this.querySelector('[data-action="shell-master"]') as HTMLButtonElement | null
    if (icon) {
      icon.dataset.icon = enabled ? 'serviceOn' : 'serviceOff'
      hydrateIconSlot(icon)
      icon.classList.toggle('mm-icon-slot-danger', !enabled)
    }
    if (btn) {
      btn.title = enabled
        ? 'Disable extension'
        : status.shellDisabledByDomain && this.activeTabHost
          ? `Extension disabled on ${this.activeTabHost} — click to enable`
          : 'Extension disabled — click to enable'
      btn.setAttribute('aria-expanded', this.shellDisableMenuOpen ? 'true' : 'false')
    }
    const domainBtn = this.querySelector('[data-action="shell-disable-domain"]') as HTMLButtonElement | null
    if (domainBtn) {
      domainBtn.disabled = !this.activeTabHost
      domainBtn.title = this.activeTabHost || ''
    }
    const summonInPageAgentBtn = this.querySelector('[data-action="open-inpage-agent"]') as HTMLButtonElement | null
    if (summonInPageAgentBtn) {
      summonInPageAgentBtn.disabled = !enabled
    }
    if (!enabled) {
      this.closeShellDisableMenu()
    }
  }

  private handleShellMasterClick(): void {
    if (!this.shellEnabledOnActiveTab) {
      void this.run(() => sendShellMessage({ type: 'SET_SHELL_ENABLED', enabled: true }), 'shell-master')
      return
    }
    if (this.shellDisableMenuOpen) {
      this.closeShellDisableMenu()
      return
    }
    this.openShellDisableMenu()
  }

  private openShellDisableMenu(): void {
    const menu = this.querySelector('[data-ref="shell-disable-menu"]') as HTMLElement | null
    const btn = this.querySelector('[data-action="shell-master"]') as HTMLButtonElement | null
    if (!menu) {
      return
    }
    menu.classList.remove('hidden')
    this.shellDisableMenuOpen = true
    btn?.setAttribute('aria-expanded', 'true')
    if (this.shellDisableMenuOutsideListener) {
      return
    }
    this.shellDisableMenuOutsideListener = (event: MouseEvent) => {
      const target = event.target
      if (!(target instanceof Node)) {
        return
      }
      if (menu.contains(target) || btn?.contains(target)) {
        return
      }
      this.closeShellDisableMenu()
    }
    window.setTimeout(() => {
      document.addEventListener('click', this.shellDisableMenuOutsideListener!)
    }, 0)
  }

  private closeShellDisableMenu(): void {
    const menu = this.querySelector('[data-ref="shell-disable-menu"]') as HTMLElement | null
    const btn = this.querySelector('[data-action="shell-master"]') as HTMLButtonElement | null
    menu?.classList.add('hidden')
    this.shellDisableMenuOpen = false
    btn?.setAttribute('aria-expanded', 'false')
    if (this.shellDisableMenuOutsideListener) {
      document.removeEventListener('click', this.shellDisableMenuOutsideListener)
      this.shellDisableMenuOutsideListener = null
    }
  }

  private async reloadExtension(): Promise<void> {
    this.closeShellDisableMenu()
    try {
      await captureAdminPageForDevReload()
    } catch {
      // ignore capture errors; reload should still proceed
    }
    try {
      await sendShellMessage({ type: 'RELOAD_ACTIVE_TAB' })
    } catch {
      // ignore tab reload errors (e.g. chrome://); extension reload should still proceed
    }
    chrome.runtime.reload()
  }

  private renderExtensionUpdateHint(status: { extensionUpdateAvailable: boolean; latestExtensionVersion: string | null; extensionDownloadUrl: string | null }): void {
    const button = this.querySelector('[data-ref="extension-update"]') as HTMLButtonElement | null
    if (!button) {
      return
    }
    const show = status.extensionUpdateAvailable && Boolean(status.extensionDownloadUrl)
    button.classList.toggle('hidden', !show)
    this.extensionDownloadUrl = show ? status.extensionDownloadUrl : null
    if (show && status.latestExtensionVersion) {
      button.title = `Download extension v${status.latestExtensionVersion}`
    } else {
      button.title = 'Download latest extension'
    }
  }

  private ensureVersionFooterInitial(): void {
    const version = this.querySelector('[data-ref="version"]') as HTMLElement | null
    if (!version?.textContent?.trim()) {
      this.renderVersionFooter({ presetLoading: true })
    }
  }

  private renderVersionFooter(options?: { presetVersion?: string | null; runtimeStage?: 'stable' | 'alpha' | null; presetLoading?: boolean }): void {
    const version = this.querySelector('[data-ref="version"]') as HTMLElement | null
    if (!version) {
      return
    }
    const presetVersion = options?.presetVersion
    const presetLoading = options?.presetLoading === true && !presetVersion?.trim()
    version.textContent = formatPopupVersionFooter(getExtensionVersion(), presetVersion, {
      presetLoading,
      runtimeStage: options?.runtimeStage ?? null,
    })
    version.classList.toggle('mm-popup-footer-version-loading', presetLoading)
  }

  /** Read last-known preset semver from local storage before background GET_STATUS returns. */
  private async hydrateCachedPresetVersion(): Promise<void> {
    try {
      const config = await loadExtensionConfig()
      const gmScope = config.scriptKey.trim() ? await loadGmScopeForScriptKey(config.scriptKey, config.baseUrl) : ''
      const [presetVersion, runtimeStage] = await Promise.all([readPresetProjectVersion(config, gmScope), readRuntimeOtaStage(config, gmScope)])
      if (presetVersion?.trim() || runtimeStage) {
        this.renderVersionFooter({ presetVersion, runtimeStage })
      }
    } catch {
      // Keep manifest + loading placeholder until refresh() resolves.
    }
  }

  private async downloadExtensionUpdate(): Promise<void> {
    const url = this.extensionDownloadUrl
    if (!url) {
      return
    }
    try {
      await chrome.tabs.create({ url })
    } catch {
      this.showToast(t('popup.openDownloadFailedToast'), true)
    }
  }

  private formatRuntimeSummary(serverCount: number, scriptCount: number): string {
    return formatRuntimeSummary(serverCount, scriptCount)
  }

  private deriveWildcardByTemplate(url: string, template: 'host' | 'path' | 'exact'): string {
    if (!url.startsWith('http://') && !url.startsWith('https://')) return ''
    try {
      const parsed = new URL(url)
      if (template === 'exact') return parsed.href
      if (template === 'path') {
        const cleanPath = parsed.pathname.endsWith('/') ? parsed.pathname : `${parsed.pathname}/`
        return `${parsed.protocol}//${parsed.host}${cleanPath}*`
      }
      return `${parsed.protocol}//${parsed.host}/*`
    } catch {
      return ''
    }
  }

  private applyQuickRuleTemplate(): void {
    const patternInput = this.querySelector('[data-ref="quick-pattern"]') as HTMLInputElement | null
    const templateInput = this.querySelector('[data-ref="quick-template"]') as HTMLInputElement | null
    if (!patternInput || !templateInput) return
    if (templateInput.value === 'custom') {
      return
    }
    const template = (templateInput.value === 'path' || templateInput.value === 'exact' ? templateInput.value : 'host') as 'host' | 'path' | 'exact'
    const next = this.deriveWildcardByTemplate(this.quickRuleCurrentUrl, template)
    if (next) patternInput.value = next
  }

  private setQuickTemplateValue(value: 'host' | 'path' | 'exact' | 'custom'): void {
    const templateInput = this.querySelector('[data-ref="quick-template"]') as HTMLInputElement | null
    const templateSelect = templateInput?.closest('mm-select') as HTMLElement | null
    if (!templateInput || !templateSelect) {
      return
    }

    const labelMap: Record<'host' | 'path' | 'exact' | 'custom', string> = {
      host: 'Current Host',
      path: 'Current Path',
      exact: 'Exact URL',
      custom: 'Custom',
    }
    templateInput.value = value
    const valueEl = templateSelect.querySelector('[data-ref="select-value"]') as HTMLElement | null
    if (valueEl) {
      valueEl.textContent = labelMap[value]
    }
    templateSelect.querySelectorAll<HTMLElement>('.mm-select-menu [data-value]').forEach((option) => {
      const selected = option.dataset.value === value
      option.setAttribute('aria-selected', String(selected))
      option.removeAttribute('hidden')
    })
  }

  private syncQuickTemplateFromPatternInput(): void {
    const patternInput = this.querySelector('[data-ref="quick-pattern"]') as HTMLInputElement | null
    if (!patternInput) {
      return
    }
    const value = patternInput.value.trim()
    const hostPattern = this.deriveWildcardByTemplate(this.quickRuleCurrentUrl, 'host')
    const pathPattern = this.deriveWildcardByTemplate(this.quickRuleCurrentUrl, 'path')
    const exactPattern = this.deriveWildcardByTemplate(this.quickRuleCurrentUrl, 'exact')
    if (value && value === hostPattern) {
      this.setQuickTemplateValue('host')
      return
    }
    if (value && value === pathPattern) {
      this.setQuickTemplateValue('path')
      return
    }
    if (value && value === exactPattern) {
      this.setQuickTemplateValue('exact')
      return
    }
    this.setQuickTemplateValue('custom')
  }

  private async refreshQuickRuleContext(): Promise<void> {
    const res = await sendShellMessage({ type: 'GET_QUICK_ADD_RULE_CONTEXT' })
    if (!res.ok || !('quickAddRuleContext' in res) || !res.quickAddRuleContext) {
      return
    }
    this.quickRuleCurrentUrl = res.quickAddRuleContext.activeTabUrl || this.quickRuleCurrentUrl
    const scriptSelect = this.querySelector('[data-ref="quick-script"]') as SearchSelectElement | null
    if (!scriptSelect) return
    const options = buildQuickRuleScriptSelectOptions(res.quickAddRuleContext.items)
    options.sort((a, b) => Number(b.matched) - Number(a.matched) || a.label.localeCompare(b.label))
    scriptSelect.setOptions(options.map((opt) => ({ value: opt.value, label: opt.matched ? `${opt.label} [match]` : opt.label })))
    const recent = await chrome.storage.local.get(MmPopupApp.QUICK_RULE_RECENT_SCRIPT_KEY)
    const recentValue = typeof recent[MmPopupApp.QUICK_RULE_RECENT_SCRIPT_KEY] === 'string' ? (recent[MmPopupApp.QUICK_RULE_RECENT_SCRIPT_KEY] as string) : ''
    const chosen = this.quickRuleLastSelected || recentValue
    if (chosen) {
      scriptSelect.setValue(chosen)
    }
    const patternInput = this.querySelector('[data-ref="quick-pattern"]') as HTMLInputElement | null
    if (patternInput && !patternInput.value.trim()) {
      this.applyQuickRuleTemplate()
    }
  }

  private async addQuickRule(): Promise<{ ok: boolean; error?: string; message?: string }> {
    const scriptSelect = this.querySelector('[data-ref="quick-script"]') as SearchSelectElement | null
    const selected = scriptSelect?.getValue().trim() ?? ''
    const wildcard = (this.querySelector('[data-ref="quick-pattern"]') as HTMLInputElement | null)?.value.trim() ?? ''
    const mode = ((this.querySelector('[data-ref="quick-mode"]') as HTMLInputElement | null)?.value === 'exclude' ? 'exclude' : 'include') as 'include' | 'exclude'
    if (!selected || !wildcard) {
      return { ok: false, error: 'Select script and wildcard first.' }
    }
    const separator = selected.indexOf('|')
    if (separator <= 0) {
      return { ok: false, error: 'Invalid script selection.' }
    }
    const scriptKey = selected.slice(0, separator)
    const script = selected.slice(separator + 1)
    this.quickRuleLastSelected = selected
    await chrome.storage.local.set({ [MmPopupApp.QUICK_RULE_RECENT_SCRIPT_KEY]: selected })
    const res = await sendShellMessage({ type: 'ADD_LOCAL_RULE', details: { scriptKey, script, wildcard, mode } })
    if (!res.ok) {
      return { ok: false, error: res.error }
    }
    return { ok: true, message: 'message' in res ? (res.message ?? 'Local rule added.') : 'Local rule added.' }
  }

  private async submitQuickRule(): Promise<void> {
    this.setActionLoading('quick-add-rule', true)
    try {
      const res = await this.addQuickRule()
      if (!res.ok) {
        this.showToast(res.error ?? t('popup.failedToast'), true)
        return
      }
      if (res.message) {
        this.showToast(res.message)
      }
      await this.refresh({ network: false })
    } finally {
      this.setActionLoading('quick-add-rule', false)
    }
  }
}
