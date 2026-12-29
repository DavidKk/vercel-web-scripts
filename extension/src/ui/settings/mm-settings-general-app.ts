import { normalizeDisabledDomainsList } from '@ext/shared/extension-storage/shell-master-switch-pure'
import { sendShellMessage } from '@ext/shared/messages'
import { autoLocalize, t } from '@shared/i18n'

import { subscribeAdminViewActivated } from '../admin/mm-admin-view-lifecycle'
import { hydrateMmIcons } from '../mm-icons'
import { bindTagInput, commitTagEntry, syncTagInputFromHidden } from '../shared/mm-tag-input'
import { MmToast } from '../shared/mm-toast'

/**
 * General settings sub-page (`#settings` / `#settings/general`) managing
 * extension-wide site exclusion rules (persistent disabled domains).
 */
export class MmSettingsGeneralApp extends HTMLElement {
  private bound = false
  private unsubscribeAutoLocalize: (() => void) | undefined
  private unsubscribeAdminView: (() => void) | undefined
  private readonly toast = new MmToast(document)

  /**
   * Bind tag input listeners, load stored excluded domains, and refresh on activation.
   * @returns Nothing
   */
  connectedCallback(): void {
    if (this.bound) return
    this.bound = true
    this.unsubscribeAutoLocalize = autoLocalize(this)
    hydrateMmIcons(this)
    bindTagInput(this, 'shell-disabled-domains')
    this.querySelector('[data-action="clear-disabled-domains"]')?.addEventListener('click', () => {
      void this.clearDisabledDomains()
    })
    this.querySelector('[data-action="save-disabled-domains"]')?.addEventListener('click', () => {
      void this.saveDisabledDomains()
    })
    void this.loadDisabledDomains()
    this.unsubscribeAdminView = subscribeAdminViewActivated('settings', (route) => {
      if (!route.subview || route.subview === 'general') {
        void this.loadDisabledDomains()
      }
    })
  }

  /**
   * Tear down localization and view-lifecycle subscriptions.
   * @returns Nothing
   */
  disconnectedCallback(): void {
    this.unsubscribeAutoLocalize?.()
    this.unsubscribeAutoLocalize = undefined
    this.unsubscribeAdminView?.()
    this.unsubscribeAdminView = undefined
  }

  private async loadDisabledDomains(): Promise<void> {
    try {
      const res = await sendShellMessage({ type: 'GET_SHELL_DISABLED_DOMAINS' })
      if (res.ok && 'disabledDomains' in res && Array.isArray(res.disabledDomains)) {
        this.setDisabledDomainsInput(res.disabledDomains)
      }
    } catch {
      // Ignore storage read errors while loading view
    }
  }

  private setDisabledDomainsInput(domains: readonly string[]): void {
    const hidden = this.querySelector<HTMLInputElement>('[data-ref="shell-disabled-domains"]')
    if (!hidden) return
    hidden.value = domains.join(', ')
    syncTagInputFromHidden(this, 'shell-disabled-domains')
  }

  private async clearDisabledDomains(): Promise<void> {
    this.setDisabledDomainsInput([])
    await this.persistDisabledDomains([])
  }

  private async saveDisabledDomains(): Promise<void> {
    commitTagEntry(this, 'shell-disabled-domains')
    const hidden = this.querySelector<HTMLInputElement>('[data-ref="shell-disabled-domains"]')
    const normalized = normalizeDisabledDomainsList(hidden?.value ?? '')
    await this.persistDisabledDomains(normalized)
  }

  private async persistDisabledDomains(domains: string[]): Promise<void> {
    const res = await sendShellMessage({ type: 'SET_SHELL_DISABLED_DOMAINS', domains })
    if (!res.ok) {
      this.toast.show(res.error || t('popup.failedToast'), 'warn')
      return
    }
    const saved = 'disabledDomains' in res && Array.isArray(res.disabledDomains) ? res.disabledDomains : domains
    this.setDisabledDomainsInput(saved)
    this.toast.show(t('logs.excludedDomainsSaved'), 'success')
  }
}

/**
 * Register the `<mm-settings-general-app>` custom element once.
 * @returns Nothing
 */
export function defineMmSettingsGeneralApp(): void {
  if (!customElements.get('mm-settings-general-app')) {
    customElements.define('mm-settings-general-app', MmSettingsGeneralApp)
  }
}
