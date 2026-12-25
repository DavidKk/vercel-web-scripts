import { setSafeInnerHtml } from '../dom/safe-html'
import { currentLocale, subscribeLocale, t } from './current'
import { LOCALE_HTML_LANG } from './locales'
import type { MessageKey } from './t'

/**
 * Localize all DOM nodes in `root` decorated with `data-i18n*` attributes.
 */
export function localizeDocument(root: ParentNode = document): void {
  // Update document language attribute if root is document
  if (root === document && document.documentElement) {
    document.documentElement.lang = LOCALE_HTML_LANG[currentLocale()] ?? 'en'
  }

  // 1. textContent
  for (const el of root.querySelectorAll<HTMLElement>('[data-i18n]')) {
    const key = el.dataset.i18n as MessageKey | undefined
    if (key) {
      el.textContent = t(key)
    }
  }

  // 2. HTML markup (supports tags like <strong>+</strong> without violating Trusted Types)
  for (const el of root.querySelectorAll<HTMLElement>('[data-i18n-html]')) {
    const key = el.dataset.i18nHtml as MessageKey | undefined
    if (key) {
      setSafeInnerHtml(el, t(key))
    }
  }

  // 3. placeholder on inputs and textareas
  for (const el of root.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('[data-i18n-placeholder]')) {
    const key = el.dataset.i18nPlaceholder as MessageKey | undefined
    if (key) {
      el.placeholder = t(key)
    }
  }

  // 4. title and aria-label
  for (const el of root.querySelectorAll<HTMLElement>('[data-i18n-title]')) {
    const key = el.dataset.i18nTitle as MessageKey | undefined
    if (key) {
      const val = t(key)
      el.title = val
      if (!el.getAttribute('aria-label')) {
        el.setAttribute('aria-label', val)
      }
    }
  }

  // 5. aria-label specifically
  for (const el of root.querySelectorAll<HTMLElement>('[data-i18n-aria]')) {
    const key = el.dataset.i18nAria as MessageKey | undefined
    if (key) {
      el.setAttribute('aria-label', t(key))
    }
  }

  // 6. data-mm-tooltip
  for (const el of root.querySelectorAll<HTMLElement>('[data-i18n-tooltip]')) {
    const key = el.dataset.i18nTooltip as MessageKey | undefined
    if (key) {
      el.dataset.mmTooltip = t(key)
    }
  }
}

/**
 * Automatically localize the root element immediately and re-run on subsequent locale changes.
 * Returns an unsubscribe cleanup callback.
 */
export function autoLocalize(root: ParentNode = document): () => void {
  localizeDocument(root)
  return subscribeLocale(() => {
    localizeDocument(root)
  })
}
