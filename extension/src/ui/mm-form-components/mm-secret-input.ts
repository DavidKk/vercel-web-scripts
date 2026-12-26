/**
 * Shared write-only secret/token Web Component for Magky extension forms (modeled after YGGIT).
 * - Sealed state (already saved): shows fixed fake mask dots (`••••••••`), NO eye button, NO clear button.
 * - Editing state (user types a new value): returns to input mode with an eye toggle (color-only hover,
 *   no background) to show/hide ONLY the newly typed value during this edit session.
 * - Combobox mode (`class="mm-input-combobox"` with a light-DOM `.mm-input-trailing-group` child):
 *   merges the masked secret input, eye toggle, and inline trailing action button(s) (e.g. Unlock)
 *   into a single unified `h-8` form control matching `<mm-input class="mm-input-combobox">`.
 * - Uses `type="text"` + `-webkit-text-security: disc` to avoid browser password-manager popups.
 */

import { subscribeLocale, t } from '@shared/i18n'

const MASK_PLACEHOLDER = '••••••••'
const EYE_SVG =
  '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/></svg>'
const EYE_OFF_SVG =
  '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49"/><path d="M14.084 14.158a3 3 0 0 1-4.242-4.242"/><path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143"/><path d="m2 2 20 20"/></svg>'

export class MmSecretInput extends HTMLElement {
  static get observedAttributes(): string[] {
    return ['placeholder']
  }

  private inputEl: HTMLInputElement | null = null
  private eyeBtn: HTMLButtonElement | null = null
  private configured = false
  private editing = false
  private revealed = false
  private pendingValue = ''
  private isCombobox = false
  private initialized = false
  private unsubscribeLocale: (() => void) | undefined

  connectedCallback(): void {
    if (this.initialized) return
    this.initialized = true

    const inputId = this.getAttribute('input-id') || this.getAttribute('id') || 'mm-secret-input'
    const placeholder = this.getAttribute('placeholder') || 'sk-...'
    const ariaLabel = this.getAttribute('aria-label') || 'Secret Token'

    // Never expose any pre-supplied value / defaultValue attribute in plaintext.
    const hadPresetValue = this.hasAttribute('value') && Boolean(this.getAttribute('value')?.trim())
    const hadPresetDefault = this.hasAttribute('default-value') && Boolean(this.getAttribute('default-value')?.trim())
    this.configured = this.hasAttribute('configured') || hadPresetValue || hadPresetDefault
    this.removeAttribute('value')
    this.removeAttribute('default-value')

    const existingTrailingGroup = this.querySelector<HTMLElement>('.mm-input-trailing-group')
    if (existingTrailingGroup) {
      existingTrailingGroup.remove()
      this.classList.add('mm-input-combobox')
    }
    this.isCombobox = this.classList.contains('mm-input-combobox') || Boolean(existingTrailingGroup)

    this.classList.add('mm-secret-input-component')

    const eyeButtonHtml = `<button
      type="button"
      class="${this.isCombobox ? 'mm-input-inline-chevron mm-secret-eye-btn hidden' : 'mm-input-action mm-secret-eye-btn hidden'}"
      aria-label="${t('models.toggleApiKey')}"
      data-mm-tooltip="${t('models.toggleApiKey')}"
      data-mm-tooltip-placement="bottom"
    >${EYE_SVG}</button>`

    this.innerHTML = `
      <input
        type="text"
        id="${inputId}"
        class="mm-secret-input-field"
        name="custom_api_secret_token"
        autocomplete="off"
        spellcheck="false"
        data-webmcp-sensitive=""
        data-1p-ignore="true"
        data-lpignore="true"
        data-bwignore="true"
        data-form-type="other"
        aria-label="${ariaLabel}"
        placeholder="${placeholder}"
      />
      ${this.isCombobox ? '' : eyeButtonHtml}
    `

    if (this.isCombobox) {
      const group = existingTrailingGroup ?? document.createElement('div')
      group.classList.add('mm-input-trailing-group')
      group.insertAdjacentHTML('afterbegin', eyeButtonHtml)
      this.appendChild(group)
    }

    this.inputEl = this.querySelector<HTMLInputElement>('input.mm-secret-input-field')
    this.eyeBtn = this.querySelector<HTMLButtonElement>('.mm-secret-eye-btn')

    this.inputEl?.addEventListener('focus', () => {
      if (this.inputEl?.disabled) return
      if (!this.editing) {
        this.editing = true
        this.syncView()
      }
    })

    this.inputEl?.addEventListener('blur', () => {
      if (!this.pendingValue.trim()) {
        this.editing = false
        this.revealed = false
        this.syncView()
      }
    })

    this.inputEl?.addEventListener('input', () => {
      if (!this.inputEl) return
      if (!this.editing) this.editing = true
      this.pendingValue = this.inputEl.value
      if (!this.pendingValue) {
        this.revealed = false
      }
      this.syncEyeButton()
      this.syncMaskStyle()
      this.dispatchEvent(new Event('change', { bubbles: true }))
    })

    this.eyeBtn?.addEventListener('click', (event) => {
      event.preventDefault()
      event.stopPropagation()
      if (!this.pendingValue) return
      this.revealed = !this.revealed
      this.syncEyeButton()
      this.syncMaskStyle()
      this.inputEl?.focus()
    })

    this.unsubscribeLocale = subscribeLocale(() => {
      if (!this.eyeBtn) return
      const label = t('models.toggleApiKey')
      this.eyeBtn.setAttribute('aria-label', label)
      this.eyeBtn.setAttribute('data-mm-tooltip', label)
    })

    this.syncView()
  }

  get placeholder(): string {
    return this.getAttribute('placeholder') || ''
  }

  set placeholder(value: string) {
    this.setAttribute('placeholder', value)
  }

  attributeChangedCallback(name: string): void {
    if (name === 'placeholder') {
      this.syncView()
    }
  }

  disconnectedCallback(): void {
    this.unsubscribeLocale?.()
    this.unsubscribeLocale = undefined
  }

  /**
   * Reset secret display state for a newly selected or created record.
   * Only accepts a boolean flag — never takes or stores plaintext secrets.
   * @param configured Whether an existing secret is already saved
   * @returns Void
   */
  reset(configured: boolean): void {
    this.configured = Boolean(configured)
    this.editing = false
    this.revealed = false
    this.pendingValue = ''
    this.syncView()
  }

  /**
   * Populate an editable secret value during an active edit/capture session (e.g. unlocked Vault item editor).
   * @param value Editable secret value string
   * @returns Void
   */
  setEditableValue(value: string): void {
    this.configured = false
    this.editing = Boolean(value)
    this.revealed = false
    this.pendingValue = value
    this.syncView()
  }

  /**
   * Return the raw untrimmed value typed in the input during this session.
   * @returns Raw input string
   */
  getRawValue(): string {
    return this.pendingValue
  }

  /**
   * Return ONLY a newly entered secret value during this edit session (never a saved one).
   * @returns Trimmed secret string
   */
  getPendingValue(): string {
    return this.pendingValue.trim()
  }

  /**
   * Always false (write-only UX matches YGGIT: no explicit clear button).
   * @returns False
   */
  isCleared(): boolean {
    return false
  }

  /**
   * Whether a saved secret remains intact or a new secret has been entered.
   * @returns True when configured or pending value is non-empty
   */
  hasEffectiveValue(): boolean {
    return this.configured || Boolean(this.pendingValue.trim())
  }

  private isSealed(): boolean {
    return this.configured && !this.editing && !this.pendingValue
  }

  private syncMaskStyle(): void {
    if (!this.inputEl) return
    const sealed = this.isSealed()
    const shouldMask = sealed || (Boolean(this.pendingValue) && !this.revealed)
    ;(this.inputEl.style as CSSStyleDeclaration & { webkitTextSecurity?: string }).webkitTextSecurity = shouldMask ? 'disc' : 'none'
  }

  private syncEyeButton(): void {
    const showEye = Boolean(this.pendingValue)
    if (!this.eyeBtn) return
    this.eyeBtn.classList.toggle('hidden', !showEye)
    this.eyeBtn.innerHTML = this.revealed ? EYE_OFF_SVG : EYE_SVG
    if (!this.isCombobox) {
      this.inputEl?.classList.toggle('has-trailing-action', showEye)
    }
  }

  private syncView(): void {
    if (!this.inputEl) return
    const sealed = this.isSealed()
    const basePlaceholder = this.getAttribute('placeholder') || 'sk-...'
    this.inputEl.value = sealed ? MASK_PLACEHOLDER : this.pendingValue
    this.inputEl.placeholder = this.configured && this.editing ? MASK_PLACEHOLDER : basePlaceholder
    this.syncMaskStyle()
    this.syncEyeButton()
  }
}
