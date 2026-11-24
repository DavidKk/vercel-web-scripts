import { AGENT_PILL_ENABLED_STORAGE_KEY, loadWebAgentPillEnabled, saveWebAgentPillEnabled } from '@shared/agent/web-storage-client'
import { autoLocalize, t } from '@shared/i18n'

import { subscribeAdminViewActivated } from '../admin/mm-admin-view-lifecycle'
import { bindScrollIndicator } from '../mm-form-components/scroll-indicator'
import { hydrateMmIcons } from '../mm-icons'

export const AGENT_PILL_POSITION_STORAGE_KEY = 'vws.agent.pill.position'
export const AGENT_PILL_THEME_STORAGE_KEY = 'vws.agent.pill.theme'
export const AGENT_PILL_WHITELIST_STORAGE_KEY = 'vws.agent.pill.whitelist'
export const AGENT_PILL_BLACKLIST_STORAGE_KEY = 'vws.agent.pill.blacklist'

export type PillPosition = 'bottom-right' | 'bottom-left' | 'top-right' | 'top-left'
export type PillTheme = 'auto' | 'light' | 'dark'

export interface InPageAgentConfig {
  enabled: boolean
  position: PillPosition
  theme: PillTheme
  whitelist: string
  blacklist: string
}

export class MmInpageAgentConfig extends HTMLElement {
  private bound = false
  private statusTimer: ReturnType<typeof setTimeout> | undefined
  private unsubscribeActivated: (() => void) | undefined
  private unsubscribeAutoLocalize: (() => void) | undefined

  connectedCallback(): void {
    if (!this.bound) {
      this.bound = true
      this.bindEvents()
      const scroller = this.querySelector<HTMLElement>('.mm-servers-detail-scroll')
      if (scroller) {
        bindScrollIndicator(scroller)
      }
    }

    this.unsubscribeAutoLocalize = autoLocalize(this)
    this.unsubscribeActivated = subscribeAdminViewActivated('agents', (route) => {
      if (route.subview === 'inpage') {
        void this.loadConfig()
      }
    })

    void this.loadConfig()
    hydrateMmIcons(this)
  }

  disconnectedCallback(): void {
    this.unsubscribeActivated?.()
    this.unsubscribeActivated = undefined
    this.unsubscribeAutoLocalize?.()
    this.unsubscribeAutoLocalize = undefined
    if (this.statusTimer) {
      clearTimeout(this.statusTimer)
      this.statusTimer = undefined
    }
  }

  private async loadConfig(): Promise<void> {
    try {
      let enabled = true
      let position: PillPosition = 'bottom-right'
      let theme: PillTheme = 'auto'
      let whitelist = ''
      let blacklist = ''

      if (typeof chrome !== 'undefined' && chrome?.storage?.local) {
        const data = await chrome.storage.local.get([
          AGENT_PILL_ENABLED_STORAGE_KEY,
          AGENT_PILL_POSITION_STORAGE_KEY,
          AGENT_PILL_THEME_STORAGE_KEY,
          AGENT_PILL_WHITELIST_STORAGE_KEY,
          AGENT_PILL_BLACKLIST_STORAGE_KEY,
        ])
        enabled = data[AGENT_PILL_ENABLED_STORAGE_KEY] !== false
        position = (data[AGENT_PILL_POSITION_STORAGE_KEY] as PillPosition) || 'bottom-right'
        theme = (data[AGENT_PILL_THEME_STORAGE_KEY] as PillTheme) || 'auto'
        whitelist = (data[AGENT_PILL_WHITELIST_STORAGE_KEY] as string) || ''
        blacklist = (data[AGENT_PILL_BLACKLIST_STORAGE_KEY] as string) || ''
      } else {
        enabled = await loadWebAgentPillEnabled()
        position = (localStorage.getItem(AGENT_PILL_POSITION_STORAGE_KEY) as PillPosition) || 'bottom-right'
        theme = (localStorage.getItem(AGENT_PILL_THEME_STORAGE_KEY) as PillTheme) || 'auto'
        whitelist = localStorage.getItem(AGENT_PILL_WHITELIST_STORAGE_KEY) || ''
        blacklist = localStorage.getItem(AGENT_PILL_BLACKLIST_STORAGE_KEY) || ''
      }

      this.populateForm({ enabled, position, theme, whitelist, blacklist })
    } catch {
      // Ignore load error
    }
  }

  private populateForm(config: InPageAgentConfig): void {
    const enabledInput = this.querySelector<HTMLInputElement>('[data-ref="pill-enabled"]')
    if (enabledInput) {
      enabledInput.checked = config.enabled
    }

    const posInput = this.querySelector<HTMLInputElement>('[data-ref="pill-position"]')
    if (posInput) {
      posInput.value = config.position
      const posSelect = posInput.closest('mm-select')
      if (posSelect) {
        const valEl = posSelect.querySelector('[data-ref="select-value"]')
        const selectedOpt = posSelect.querySelector<HTMLElement>(`.mm-select-option[data-value="${config.position}"]`)
        if (valEl && selectedOpt) {
          valEl.textContent = selectedOpt.dataset.label || selectedOpt.textContent?.trim() || config.position
        }
      }
    }

    const themeInput = this.querySelector<HTMLInputElement>('[data-ref="pill-theme"]')
    if (themeInput) {
      themeInput.value = config.theme
      const themeSelect = themeInput.closest('mm-select')
      if (themeSelect) {
        const valEl = themeSelect.querySelector('[data-ref="select-value"]')
        const selectedOpt = themeSelect.querySelector<HTMLElement>(`.mm-select-option[data-value="${config.theme}"]`)
        if (valEl && selectedOpt) {
          valEl.textContent = selectedOpt.dataset.label || selectedOpt.textContent?.trim() || config.theme
        }
      }
    }

    const whitelistInput = this.querySelector<HTMLInputElement>('[data-ref="pill-whitelist"]')
    if (whitelistInput) {
      whitelistInput.value = config.whitelist
    }

    const blacklistInput = this.querySelector<HTMLInputElement>('[data-ref="pill-blacklist"]')
    if (blacklistInput) {
      blacklistInput.value = config.blacklist
    }
  }

  private async saveConfig(): Promise<void> {
    const enabledInput = this.querySelector<HTMLInputElement>('[data-ref="pill-enabled"]')
    const posInput = this.querySelector<HTMLInputElement>('[data-ref="pill-position"]')
    const themeInput = this.querySelector<HTMLInputElement>('[data-ref="pill-theme"]')
    const whitelistInput = this.querySelector<HTMLInputElement>('[data-ref="pill-whitelist"]')
    const blacklistInput = this.querySelector<HTMLInputElement>('[data-ref="pill-blacklist"]')

    const enabled = enabledInput?.checked ?? true
    const position = (posInput?.value as PillPosition) || 'bottom-right'
    const theme = (themeInput?.value as PillTheme) || 'auto'
    const whitelist = (whitelistInput?.value ?? '').trim()
    const blacklist = (blacklistInput?.value ?? '').trim()

    try {
      if (typeof chrome !== 'undefined' && chrome?.storage?.local) {
        await chrome.storage.local.set({
          [AGENT_PILL_ENABLED_STORAGE_KEY]: enabled,
          [AGENT_PILL_POSITION_STORAGE_KEY]: position,
          [AGENT_PILL_THEME_STORAGE_KEY]: theme,
          [AGENT_PILL_WHITELIST_STORAGE_KEY]: whitelist,
          [AGENT_PILL_BLACKLIST_STORAGE_KEY]: blacklist,
        })
      }

      await saveWebAgentPillEnabled(enabled)
      try {
        localStorage.setItem(AGENT_PILL_POSITION_STORAGE_KEY, position)
        localStorage.setItem(AGENT_PILL_THEME_STORAGE_KEY, theme)
        localStorage.setItem(AGENT_PILL_WHITELIST_STORAGE_KEY, whitelist)
        localStorage.setItem(AGENT_PILL_BLACKLIST_STORAGE_KEY, blacklist)
      } catch {
        // Ignore quota
      }

      if (typeof chrome !== 'undefined' && chrome?.tabs?.query) {
        chrome.tabs
          .query({})
          .then((tabs) => {
            for (const tab of tabs) {
              if (tab.id) {
                chrome.tabs
                  .sendMessage(tab.id, {
                    type: 'MAGICKMONKEY_PILL_CONFIG_CHANGED',
                    payload: { enabled, position, theme },
                  })
                  .catch(() => undefined)
              }
            }
          })
          .catch(() => undefined)
      }

      this.setStatus(t('common.save') + ' ✓', false)
    } catch (err) {
      this.setStatus(err instanceof Error ? err.message : String(err), true)
    }
  }

  private setStatus(msg: string, isError: boolean): void {
    const statusEl = this.querySelector<HTMLElement>('[data-ref="inpage-status"]')
    if (!statusEl) return
    statusEl.textContent = msg
    statusEl.classList.toggle('text-mm-danger', isError)
    statusEl.classList.toggle('text-mm-success', !isError && Boolean(msg))

    if (this.statusTimer) {
      clearTimeout(this.statusTimer)
    }
    this.statusTimer = setTimeout(() => {
      statusEl.textContent = ''
      statusEl.classList.remove('text-mm-danger', 'text-mm-success')
    }, 3000)
  }

  private bindEvents(): void {
    this.querySelector('[data-action="save-inpage-config"]')?.addEventListener('click', () => {
      void this.saveConfig()
    })

    this.querySelector('[data-ref="pill-enabled"]')?.addEventListener('change', () => {
      void this.saveConfig()
    })
  }
}

export function defineMmInpageAgentConfig(): void {
  if (!customElements.get('mm-inpage-agent-config')) {
    customElements.define('mm-inpage-agent-config', MmInpageAgentConfig)
  }
}
