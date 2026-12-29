import { isShellEnabledForTab } from '@ext/shared/extension-storage'
import {
  AGENT_INJECTED_DRAWER_STORAGE_KEY,
  AGENT_PILL_ENABLED_STORAGE_KEY,
  AGENT_SCRIPT_MODEL_POLICY_STORAGE_KEY,
  DEFAULT_SCRIPT_MODEL_POLICY,
  loadWebAgentPillEnabled,
  loadWebInjectedDrawerEnabled,
  normalizeScriptModelPolicy,
  saveWebAgentPillEnabled,
  saveWebInjectedDrawerEnabled,
  type ScriptModelInvocationPolicy,
} from '@shared/agent/web-storage-client'
import { autoLocalize, subscribeLocale, t } from '@shared/i18n'

import { subscribeAdminViewActivated } from '../admin/mm-admin-view-lifecycle'
import { bindScrollIndicator } from '../mm-form-components/scroll-indicator'
import { hydrateMmIcons } from '../mm-icons'
import { showMmNotification } from '../mm-notification'

export const AGENT_PILL_POSITION_STORAGE_KEY = 'vws.agent.pill.position'
export const AGENT_PILL_THEME_STORAGE_KEY = 'vws.agent.pill.theme'
export const AGENT_PILL_WHITELIST_STORAGE_KEY = 'vws.agent.pill.whitelist'
export const AGENT_PILL_BLACKLIST_STORAGE_KEY = 'vws.agent.pill.blacklist'

export type PillPosition = 'bottom-right' | 'bottom-left' | 'top-right' | 'top-left'
export type PillTheme = 'auto' | 'light' | 'dark'

export interface InPageAgentConfig {
  enabled: boolean
  injectedDrawerEnabled: boolean
  scriptModelPolicy: ScriptModelInvocationPolicy
  position: PillPosition
  theme: PillTheme
  whitelist: string
  blacklist: string
}

export class MmInpageAgentConfig extends HTMLElement {
  private bound = false
  private unsubscribeActivated: (() => void) | undefined
  private unsubscribeAutoLocalize: (() => void) | undefined
  private unsubscribeLocale: (() => void) | undefined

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
    this.unsubscribeLocale = subscribeLocale(() => {
      this.syncSelectLabels()
    })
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
    this.unsubscribeLocale?.()
    this.unsubscribeLocale = undefined
  }

  private syncSelectLabels(): void {
    for (const ref of ['script-model-policy', 'pill-position', 'pill-theme'] as const) {
      const hidden = this.querySelector<HTMLInputElement>(`[data-ref="${ref}"]`)
      const selectEl = hidden?.closest('mm-select')
      if (!hidden || !selectEl) continue
      const valEl = selectEl.querySelector('[data-ref="select-value"]')
      const selectedOpt = selectEl.querySelector<HTMLElement>(`.mm-select-option[data-value="${hidden.value}"]`)
      if (valEl && selectedOpt) {
        const label = selectedOpt.querySelector('.mm-select-option-label')?.textContent?.trim() || selectedOpt.textContent?.trim() || hidden.value
        valEl.textContent = label
        selectEl.querySelectorAll<HTMLElement>('.mm-select-option').forEach((opt) => {
          opt.setAttribute('aria-selected', String(opt === selectedOpt))
        })
      }
    }
  }

  private async loadConfig(): Promise<void> {
    try {
      let enabled = true
      let injectedDrawerEnabled = false
      let scriptModelPolicy: ScriptModelInvocationPolicy = DEFAULT_SCRIPT_MODEL_POLICY
      let position: PillPosition = 'bottom-right'
      let theme: PillTheme = 'auto'
      let whitelist = ''
      let blacklist = ''

      if (typeof chrome !== 'undefined' && chrome?.storage?.local) {
        const data = await chrome.storage.local.get([
          AGENT_PILL_ENABLED_STORAGE_KEY,
          AGENT_INJECTED_DRAWER_STORAGE_KEY,
          AGENT_SCRIPT_MODEL_POLICY_STORAGE_KEY,
          AGENT_PILL_POSITION_STORAGE_KEY,
          AGENT_PILL_THEME_STORAGE_KEY,
          AGENT_PILL_WHITELIST_STORAGE_KEY,
          AGENT_PILL_BLACKLIST_STORAGE_KEY,
        ])
        enabled = data[AGENT_PILL_ENABLED_STORAGE_KEY] !== false
        injectedDrawerEnabled = data[AGENT_INJECTED_DRAWER_STORAGE_KEY] === true
        scriptModelPolicy = normalizeScriptModelPolicy(data[AGENT_SCRIPT_MODEL_POLICY_STORAGE_KEY])
        position = (data[AGENT_PILL_POSITION_STORAGE_KEY] as PillPosition) || 'bottom-right'
        theme = (data[AGENT_PILL_THEME_STORAGE_KEY] as PillTheme) || 'auto'
        whitelist = (data[AGENT_PILL_WHITELIST_STORAGE_KEY] as string) || ''
        blacklist = (data[AGENT_PILL_BLACKLIST_STORAGE_KEY] as string) || ''
      } else {
        enabled = await loadWebAgentPillEnabled()
        injectedDrawerEnabled = await loadWebInjectedDrawerEnabled()
        scriptModelPolicy = normalizeScriptModelPolicy(localStorage.getItem(AGENT_SCRIPT_MODEL_POLICY_STORAGE_KEY))
        position = (localStorage.getItem(AGENT_PILL_POSITION_STORAGE_KEY) as PillPosition) || 'bottom-right'
        theme = (localStorage.getItem(AGENT_PILL_THEME_STORAGE_KEY) as PillTheme) || 'auto'
        whitelist = localStorage.getItem(AGENT_PILL_WHITELIST_STORAGE_KEY) || ''
        blacklist = localStorage.getItem(AGENT_PILL_BLACKLIST_STORAGE_KEY) || ''
      }

      this.populateForm({ enabled, injectedDrawerEnabled, scriptModelPolicy, position, theme, whitelist, blacklist })
    } catch {
      // Ignore load error
    }
  }

  private populateForm(config: InPageAgentConfig): void {
    const enabledInput = this.querySelector<HTMLInputElement>('[data-ref="pill-enabled"]')
    if (enabledInput) {
      enabledInput.checked = config.enabled
    }

    const injectedDrawerInput = this.querySelector<HTMLInputElement>('[data-ref="injected-drawer-enabled"]')
    if (injectedDrawerInput) {
      injectedDrawerInput.checked = config.injectedDrawerEnabled
    }

    const policyInput = this.querySelector<HTMLInputElement>('[data-ref="script-model-policy"]')
    if (policyInput) {
      policyInput.value = config.scriptModelPolicy
    }

    const posInput = this.querySelector<HTMLInputElement>('[data-ref="pill-position"]')
    if (posInput) {
      posInput.value = config.position
    }

    const themeInput = this.querySelector<HTMLInputElement>('[data-ref="pill-theme"]')
    if (themeInput) {
      themeInput.value = config.theme
    }
    this.syncSelectLabels()

    const whitelistInput = this.querySelector<HTMLInputElement>('[data-ref="pill-whitelist"]')
    if (whitelistInput) {
      whitelistInput.value = config.whitelist
      this.syncTagInputFromHidden('pill-whitelist')
    }

    const blacklistInput = this.querySelector<HTMLInputElement>('[data-ref="pill-blacklist"]')
    if (blacklistInput) {
      blacklistInput.value = config.blacklist
      this.syncTagInputFromHidden('pill-blacklist')
    }
  }

  private parseDomainTags(raw: string): string[] {
    const seen = new Set<string>()
    const tags: string[] = []
    for (const part of raw.split(/[,，\s\n]+/)) {
      const cleaned = part.trim()
      if (!cleaned) continue
      const key = cleaned.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      tags.push(cleaned)
    }
    return tags
  }

  private syncTagInputFromHidden(refName: 'pill-whitelist' | 'pill-blacklist'): void {
    const container = this.querySelector<HTMLElement>(`[data-tag-input="${refName}"]`)
    const hidden = container?.querySelector<HTMLInputElement>(`[data-ref="${refName}"]`)
    const list = container?.querySelector<HTMLElement>('[data-ref="tag-list"]')
    if (!container || !hidden || !list) {
      return
    }
    const tags = this.parseDomainTags(hidden.value)
    hidden.value = tags.join(', ')
    list.replaceChildren()
    for (const tag of tags) {
      const pill = document.createElement('span')
      pill.className = 'mm-tag-pill'
      const text = document.createElement('span')
      text.className = 'mm-tag-pill-text'
      text.textContent = tag
      const remove = document.createElement('button')
      remove.type = 'button'
      remove.className = 'mm-tag-pill-remove'
      remove.setAttribute('aria-label', `${t('common.delete')} ${tag}`)
      remove.textContent = '×'
      remove.addEventListener('click', (event) => {
        event.stopPropagation()
        const next = this.parseDomainTags(hidden.value).filter((item) => item.toLowerCase() !== tag.toLowerCase())
        hidden.value = next.join(', ')
        this.syncTagInputFromHidden(refName)
      })
      pill.append(text, remove)
      list.appendChild(pill)
    }
  }

  private commitTagEntry(refName: 'pill-whitelist' | 'pill-blacklist'): void {
    const container = this.querySelector<HTMLElement>(`[data-tag-input="${refName}"]`)
    const hidden = container?.querySelector<HTMLInputElement>(`[data-ref="${refName}"]`)
    const entry = container?.querySelector<HTMLInputElement>('[data-ref="tag-entry"]')
    if (!hidden || !entry) {
      return
    }
    const raw = entry.value.trim()
    if (!raw) {
      return
    }
    const merged = this.parseDomainTags(`${hidden.value}, ${raw}`)
    hidden.value = merged.join(', ')
    entry.value = ''
    this.syncTagInputFromHidden(refName)
  }

  private bindTagInput(refName: 'pill-whitelist' | 'pill-blacklist'): void {
    const container = this.querySelector<HTMLElement>(`[data-tag-input="${refName}"]`)
    const hidden = container?.querySelector<HTMLInputElement>(`[data-ref="${refName}"]`)
    const entry = container?.querySelector<HTMLInputElement>('[data-ref="tag-entry"]')
    if (!container || !hidden || !entry) {
      return
    }
    container.addEventListener('click', (event) => {
      if ((event.target as HTMLElement).closest('button')) return
      entry.focus()
    })
    entry.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ',' || event.key === '，') {
        event.preventDefault()
        this.commitTagEntry(refName)
        return
      }
      if (event.key === 'Backspace' && !entry.value) {
        const current = this.parseDomainTags(hidden.value)
        if (current.length > 0) {
          current.pop()
          hidden.value = current.join(', ')
          this.syncTagInputFromHidden(refName)
        }
      }
    })
    entry.addEventListener('paste', (event) => {
      const text = event.clipboardData?.getData('text') ?? ''
      if (/[,，\n\r]/.test(text)) {
        event.preventDefault()
        const merged = this.parseDomainTags(`${hidden.value}, ${entry.value}, ${text}`)
        hidden.value = merged.join(', ')
        entry.value = ''
        this.syncTagInputFromHidden(refName)
      }
    })
    entry.addEventListener('blur', () => {
      this.commitTagEntry(refName)
    })
  }

  private async saveConfig(): Promise<void> {
    this.commitTagEntry('pill-whitelist')
    this.commitTagEntry('pill-blacklist')
    const enabledInput = this.querySelector<HTMLInputElement>('[data-ref="pill-enabled"]')
    const injectedDrawerInput = this.querySelector<HTMLInputElement>('[data-ref="injected-drawer-enabled"]')
    const policyInput = this.querySelector<HTMLInputElement>('[data-ref="script-model-policy"]')
    const posInput = this.querySelector<HTMLInputElement>('[data-ref="pill-position"]')
    const themeInput = this.querySelector<HTMLInputElement>('[data-ref="pill-theme"]')
    const whitelistInput = this.querySelector<HTMLInputElement>('[data-ref="pill-whitelist"]')
    const blacklistInput = this.querySelector<HTMLInputElement>('[data-ref="pill-blacklist"]')

    const enabled = enabledInput?.checked ?? true
    const injectedDrawerEnabled = injectedDrawerInput?.checked === true
    const scriptModelPolicy = normalizeScriptModelPolicy(policyInput?.value)
    const position = (posInput?.value as PillPosition) || 'bottom-right'
    const theme = (themeInput?.value as PillTheme) || 'auto'
    const whitelist = (whitelistInput?.value ?? '').trim()
    const blacklist = (blacklistInput?.value ?? '').trim()

    try {
      if (typeof chrome !== 'undefined' && chrome?.storage?.local) {
        await chrome.storage.local.set({
          [AGENT_PILL_ENABLED_STORAGE_KEY]: enabled,
          [AGENT_INJECTED_DRAWER_STORAGE_KEY]: injectedDrawerEnabled,
          [AGENT_SCRIPT_MODEL_POLICY_STORAGE_KEY]: scriptModelPolicy,
          [AGENT_PILL_POSITION_STORAGE_KEY]: position,
          [AGENT_PILL_THEME_STORAGE_KEY]: theme,
          [AGENT_PILL_WHITELIST_STORAGE_KEY]: whitelist,
          [AGENT_PILL_BLACKLIST_STORAGE_KEY]: blacklist,
        })
      }

      await saveWebAgentPillEnabled(enabled)
      saveWebInjectedDrawerEnabled(injectedDrawerEnabled)
      try {
        localStorage.setItem(AGENT_SCRIPT_MODEL_POLICY_STORAGE_KEY, scriptModelPolicy)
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
          .then(async (tabs) => {
            for (const tab of tabs) {
              if (tab.id != null && (await isShellEnabledForTab(tab.id, tab.url))) {
                chrome.tabs
                  .sendMessage(tab.id, {
                    type: 'MAGICKMONKEY_PILL_CONFIG_CHANGED',
                    payload: { enabled, injectedDrawerEnabled, position, theme },
                  })
                  .catch(() => undefined)
              }
            }
          })
          .catch(() => undefined)
      }

      showMmNotification(t('agents.saved'), 'success')
    } catch (err) {
      showMmNotification(err instanceof Error ? err.message : String(err), 'error')
    }
  }

  private bindEvents(): void {
    this.bindTagInput('pill-whitelist')
    this.bindTagInput('pill-blacklist')
    this.querySelector('[data-action="save-inpage-config"]')?.addEventListener('click', () => {
      void this.saveConfig()
    })

    this.querySelector('[data-ref="pill-enabled"]')?.addEventListener('change', () => {
      void this.saveConfig()
    })

    this.querySelector('[data-ref="injected-drawer-enabled"]')?.addEventListener('change', () => {
      void this.saveConfig()
    })
  }
}

export function defineMmInpageAgentConfig(): void {
  if (!customElements.get('mm-inpage-agent-config')) {
    customElements.define('mm-inpage-agent-config', MmInpageAgentConfig)
  }
}
