/**
 * Log Viewer UI - Shadow DOM modal aligned with Magky extension light/dark theme,
 * live i18n locale sync, and custom chip / search / switch controls.
 * DEBUG is off by default.
 */

import { applySyncedLocale, subscribeLocale, t } from '@shared/i18n'

import { appendToDocumentElement } from '@/helpers/dom'
import { adoptTemplateContent, GME_clearElement, GME_setInnerHTML, mountUiTemplateShell } from '@/helpers/safe-inner-html'
import { getSharedLogStore } from '@/services/log-store/global-access'
import type { LogStore } from '@/services/log-store/LogStore'
import type { LogLevel } from '@/services/log-store/types'
import { applyLogPersistSetting, isLogPersistEnabled } from '@/services/shell-log-settings'
import { GME_registerCommandPaletteCommand } from '@/ui/command-palette/index'
import iconWarn from '~icons/mdi/alert?raw'
import iconDebug from '~icons/mdi/bug?raw'
import iconOk from '~icons/mdi/check-circle?raw'
import iconLogViewer from '~icons/mdi/clipboard-text?raw'
import iconClose from '~icons/mdi/close?raw'
import iconFail from '~icons/mdi/close-circle?raw'
import iconCopy from '~icons/mdi/content-copy?raw'
import iconHistory from '~icons/mdi/history?raw'
import iconInfo from '~icons/mdi/information?raw'
import iconTrash from '~icons/mdi/trash-can-outline?raw'

import { bindScrollIndicator, refreshScrollIndicator } from '../shared/scroll-indicator'
import { wrapUiStyles } from '../shared/wrap-ui-styles'
import logViewerCss from './index.css?raw'
import logViewerHtml from './index.html?raw'

const TAG = 'magky-log-viewer'
const PILL_THEME_STORAGE_KEY = 'vws.agent.pill.theme'
const EXT_THEME_STORAGE_KEY = 'magickmonkey.themePref'

const LEVEL_ICONS: Record<LogLevel, string> = {
  info: iconInfo,
  ok: iconOk,
  warn: iconWarn,
  fail: iconFail,
  debug: iconDebug,
}

interface LogEntry {
  level: LogLevel
  message: string
  timestamp: number
  traceId?: string
}

function escapeHtml(s: string): string {
  const div = document.createElement('div')
  div.textContent = s
  return div.innerHTML
}

function resolveEffectiveLogViewerTheme(): 'light' | 'dark' {
  if (typeof document !== 'undefined') {
    const docTheme = document.documentElement?.getAttribute('data-theme')
    if (docTheme === 'light' || docTheme === 'dark') {
      return docTheme
    }
  }
  if (typeof window !== 'undefined') {
    try {
      const extPref = window.localStorage.getItem(EXT_THEME_STORAGE_KEY)
      if (extPref === 'light' || extPref === 'dark') {
        return extPref
      }
      const stored = window.localStorage.getItem(PILL_THEME_STORAGE_KEY)
      if (stored === 'light' || stored === 'dark') {
        return stored
      }
    } catch {
      // Ignore storage access errors
    }
    try {
      if (window.matchMedia?.('(prefers-color-scheme: dark)').matches) {
        return 'dark'
      }
      return 'light'
    } catch {
      // Ignore matchMedia errors
    }
  }
  return 'light'
}

/**
 * Copy plain text to the system clipboard (with execCommand fallback).
 * @param text Text to copy
 * @returns Whether copy likely succeeded
 */
async function copyPlainTextToClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    /* fall through */
  }
  try {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.setAttribute('readonly', '')
    ta.style.position = 'fixed'
    ta.style.left = '-9999px'
    document.body.appendChild(ta)
    ta.select()
    const ok = document.execCommand('copy')
    document.body.removeChild(ta)
    return ok
  } catch {
    return false
  }
}

export class LogViewerUI extends HTMLElement {
  static TAG_NAME = TAG
  #shadowRoot: ShadowRoot | null = null
  #unsubscribe: (() => void) | null = null
  #unsubscribeLocale: (() => void) | null = null
  #themeObserver: MutationObserver | null = null
  #mediaQuery: MediaQueryList | null = null
  #mediaListener: (() => void) | null = null
  #localeMessageListener: ((event: MessageEvent) => void) | null = null
  #storageListener: ((event: StorageEvent) => void) | null = null
  #store: LogStore | null = null
  /** When false, only logs from current page session are shown; when true, include persisted history */
  #includePrevious = false
  #copyFlashTimer: ReturnType<typeof setTimeout> | null = null

  connectedCallback() {
    const template = this.querySelector('template')
    this.#shadowRoot = this.attachShadow({ mode: 'open' })
    if (template instanceof HTMLTemplateElement) {
      adoptTemplateContent(this.#shadowRoot, template)
      template.remove()
    }

    this.#store = getSharedLogStore()
    this.#syncTheme()

    const titleIcon = this.#shadowRoot.querySelector('.log-viewer__title-icon')
    const backdrop = this.#shadowRoot.querySelector('.log-viewer__backdrop')
    const closeBtn = this.#shadowRoot.querySelector('.log-viewer__icon-btn--close')
    const copyBtn = this.#shadowRoot.querySelector('[data-action="copy"]')
    const includePreviousBtn = this.#shadowRoot.querySelector('[data-action="include-previous"]')
    const clearBtn = this.#shadowRoot.querySelector('[data-action="clear"]')
    const persistBtn = this.#shadowRoot.querySelector('[data-action="persist"]') as HTMLButtonElement | null
    const searchInput = this.#shadowRoot.querySelector('.log-viewer__search') as HTMLInputElement | null
    const clearSearchBtn = this.#shadowRoot.querySelector('[data-action="clear-search"]') as HTMLButtonElement | null
    const chipButtons = this.#shadowRoot.querySelectorAll<HTMLButtonElement>('.log-viewer__chip')

    if (titleIcon) GME_setInnerHTML(titleIcon, iconLogViewer)
    if (closeBtn) GME_setInnerHTML(closeBtn, iconClose)
    if (copyBtn) GME_setInnerHTML(copyBtn, iconCopy)
    if (includePreviousBtn) GME_setInnerHTML(includePreviousBtn, iconHistory)
    if (clearBtn) GME_setInnerHTML(clearBtn, iconTrash)
    chipButtons.forEach((btn) => {
      const thumb = btn.querySelector('.log-viewer__chip-thumb')
      const level = btn.dataset.level as LogLevel | undefined
      if (thumb && level && LEVEL_ICONS[level]) {
        GME_setInnerHTML(thumb, LEVEL_ICONS[level])
      }
      btn.addEventListener('click', () => {
        const next = btn.getAttribute('aria-pressed') !== 'true'
        btn.setAttribute('aria-pressed', String(next))
        this.#render()
      })
    })

    backdrop?.addEventListener('click', () => this.close())
    closeBtn?.addEventListener('click', () => this.close())
    copyBtn?.addEventListener('click', () => void this.#onCopy())
    clearBtn?.addEventListener('click', () => this.#onClear())
    includePreviousBtn?.addEventListener('click', () => this.#onToggleIncludePrevious())
    persistBtn?.addEventListener('click', () => this.#onPersistToggle())
    searchInput?.addEventListener('input', () => {
      if (clearSearchBtn) {
        clearSearchBtn.classList.toggle('hidden', !searchInput.value)
      }
      this.#render()
    })
    clearSearchBtn?.addEventListener('click', () => {
      if (!searchInput) return
      searchInput.value = ''
      clearSearchBtn.classList.add('hidden')
      searchInput.focus()
      this.#render()
    })

    const listScroller = this.#shadowRoot.querySelector('.log-viewer__list') as HTMLElement | null
    if (listScroller) {
      bindScrollIndicator(listScroller)
    }

    this.#applyTranslations()
    this.#unsubscribeLocale = subscribeLocale(() => {
      this.#applyTranslations()
      this.#render()
    })

    if (typeof window !== 'undefined') {
      this.#localeMessageListener = (event: MessageEvent) => {
        const data = event.data as { source?: string; type?: string; payload?: { locale?: string } } | undefined
        if (data?.source === 'MAGICKMONKEY_EXTENSION' && data.type === 'MAGICKMONKEY_LOCALE_CHANGED' && data.payload?.locale) {
          applySyncedLocale(data.payload.locale)
        }
      }
      window.addEventListener('message', this.#localeMessageListener)
      this.#storageListener = (event: StorageEvent) => {
        if (event.key === PILL_THEME_STORAGE_KEY || event.key === EXT_THEME_STORAGE_KEY) {
          this.#syncTheme()
        }
      }
      window.addEventListener('storage', this.#storageListener)
      try {
        this.#mediaQuery = window.matchMedia?.('(prefers-color-scheme: dark)') ?? null
        if (this.#mediaQuery) {
          this.#mediaListener = () => this.#syncTheme()
          this.#mediaQuery.addEventListener?.('change', this.#mediaListener)
        }
      } catch {
        // Ignore matchMedia errors
      }
    }

    if (typeof document !== 'undefined' && document.documentElement && typeof MutationObserver !== 'undefined') {
      this.#themeObserver = new MutationObserver(() => this.#syncTheme())
      this.#themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    }
  }

  disconnectedCallback() {
    this.#unsubscribe?.()
    this.#unsubscribe = null
    this.#unsubscribeLocale?.()
    this.#unsubscribeLocale = null
    this.#themeObserver?.disconnect()
    this.#themeObserver = null
    if (this.#mediaQuery && this.#mediaListener) {
      this.#mediaQuery.removeEventListener?.('change', this.#mediaListener)
    }
    this.#mediaQuery = null
    this.#mediaListener = null
    if (this.#localeMessageListener && typeof window !== 'undefined') {
      window.removeEventListener('message', this.#localeMessageListener)
    }
    this.#localeMessageListener = null
    if (this.#storageListener && typeof window !== 'undefined') {
      window.removeEventListener('storage', this.#storageListener)
    }
    this.#storageListener = null
    if (this.#copyFlashTimer != null) {
      clearTimeout(this.#copyFlashTimer)
      this.#copyFlashTimer = null
    }
  }

  open() {
    this.#syncTheme()
    this.#applyTranslations()
    this.classList.add('log-viewer--open')
    this.#store = getSharedLogStore()
    this.#includePrevious = false
    this.#syncPersistToggle()
    this.#syncIncludePreviousAvailability()
    this.#updateIncludePreviousButton()
    this.#unsubscribe?.()
    if (this.#store?.subscribe) {
      this.#unsubscribe = this.#store.subscribe(() => this.#render())
    }
    this.#render()
  }

  close() {
    this.classList.remove('log-viewer--open')
    this.#unsubscribe?.()
    this.#unsubscribe = null
  }

  #syncTheme() {
    this.setAttribute('data-theme', resolveEffectiveLogViewerTheme())
  }

  #applyTranslations() {
    if (!this.#shadowRoot) return
    const textMap: Record<string, string> = {
      title: t('logs.title'),
      levelInfo: t('logs.chipInfo'),
      levelOk: t('logs.chipOk'),
      levelWarn: t('logs.chipWarn'),
      levelFail: t('logs.chipError'),
      levelDebug: t('logs.chipDebug'),
      persist: t('logs.viewerPersist'),
      persistHint: t('logs.viewerPersistHint'),
    }
    this.#shadowRoot.querySelectorAll<HTMLElement>('[data-lv-text]').forEach((el) => {
      const key = el.dataset.lvText
      if (key && textMap[key]) {
        el.textContent = textMap[key]
      }
    })

    const closeBtn = this.#shadowRoot.querySelector<HTMLButtonElement>('.log-viewer__icon-btn--close')
    if (closeBtn) {
      closeBtn.title = t('common.close')
      closeBtn.setAttribute('aria-label', t('common.close'))
    }
    const copyBtn = this.#shadowRoot.querySelector<HTMLButtonElement>('[data-action="copy"]')
    if (copyBtn) {
      copyBtn.title = t('logs.copyAll')
      copyBtn.setAttribute('aria-label', t('logs.copyAll'))
    }
    const clearBtn = this.#shadowRoot.querySelector<HTMLButtonElement>('[data-action="clear"]')
    if (clearBtn) {
      clearBtn.title = t('logs.clearAll')
      clearBtn.setAttribute('aria-label', t('logs.clearAll'))
    }
    const searchInput = this.#shadowRoot.querySelector<HTMLInputElement>('.log-viewer__search')
    if (searchInput) {
      searchInput.placeholder = t('logs.searchLogs')
      searchInput.title = t('logs.searchLogsTip')
    }
    const clearSearchBtn = this.#shadowRoot.querySelector<HTMLButtonElement>('[data-action="clear-search"]')
    if (clearSearchBtn) {
      clearSearchBtn.setAttribute('aria-label', t('logs.clearFilters'))
    }
    const persistBtn = this.#shadowRoot.querySelector<HTMLButtonElement>('[data-action="persist"]')
    if (persistBtn) {
      persistBtn.setAttribute('aria-label', t('logs.viewerPersist'))
    }
    const chipTips: Record<string, string> = {
      info: t('logs.toggleInfoTip'),
      ok: t('logs.toggleOkTip'),
      warn: t('logs.toggleWarnTip'),
      fail: t('logs.toggleErrorTip'),
      debug: t('logs.toggleDebugTip'),
    }
    this.#shadowRoot.querySelectorAll<HTMLButtonElement>('.log-viewer__chip').forEach((btn) => {
      const level = btn.dataset.level
      if (level && chipTips[level]) {
        btn.title = chipTips[level]
      }
    })
    this.#updateIncludePreviousButton()
  }

  #onClear() {
    this.#store?.clearLogs()
    this.#render()
  }

  #onToggleIncludePrevious() {
    if (!isLogPersistEnabled()) {
      return
    }
    this.#includePrevious = !this.#includePrevious
    this.#updateIncludePreviousButton()
    this.#render()
  }

  #onPersistToggle() {
    const btn = this.#shadowRoot?.querySelector('[data-action="persist"]') as HTMLButtonElement | null
    if (!btn) {
      return
    }
    const enabled = btn.getAttribute('aria-checked') !== 'true'
    btn.setAttribute('aria-checked', String(enabled))
    applyLogPersistSetting(enabled)
    if (!enabled) {
      this.#includePrevious = false
    }
    this.#syncIncludePreviousAvailability()
    this.#updateIncludePreviousButton()
    this.#render()
  }

  #syncPersistToggle() {
    const btn = this.#shadowRoot?.querySelector('[data-action="persist"]') as HTMLButtonElement | null
    if (!btn) {
      return
    }
    btn.setAttribute('aria-checked', String(isLogPersistEnabled()))
  }

  #syncIncludePreviousAvailability() {
    const btn = this.#shadowRoot?.querySelector('[data-action="include-previous"]') as HTMLButtonElement | null
    if (!btn) {
      return
    }
    const persistOn = isLogPersistEnabled()
    btn.disabled = !persistOn
    btn.classList.toggle('log-viewer__icon-btn--disabled', !persistOn)
    if (!persistOn) {
      this.#includePrevious = false
    }
  }

  async #onCopy() {
    const filtered = this.#getFilteredLogEntries()
    if (filtered.length === 0) {
      return
    }
    const lines = filtered.map((e) => this.#formatLinePlain(e))
    const text = lines.join('\n')
    const ok = await copyPlainTextToClipboard(text)
    const btn = this.#shadowRoot?.querySelector('[data-action="copy"]') as HTMLButtonElement | null
    if (!btn) {
      return
    }
    if (this.#copyFlashTimer != null) {
      clearTimeout(this.#copyFlashTimer)
    }
    btn.classList.toggle('log-viewer__icon-btn--copied', ok)
    btn.title = ok ? t('logs.viewerCopied') : t('logs.viewerCopyFailed')
    this.#copyFlashTimer = setTimeout(() => {
      btn.classList.remove('log-viewer__icon-btn--copied')
      btn.title = t('logs.copyAll')
      this.#copyFlashTimer = null
    }, 1600)
  }

  #updateIncludePreviousButton() {
    const btn = this.#shadowRoot?.querySelector('[data-action="include-previous"]') as HTMLButtonElement | null
    if (btn) {
      if (!isLogPersistEnabled()) {
        btn.title = t('logs.viewerIncludePreviousDisabled')
        btn.setAttribute('aria-label', t('logs.viewerIncludePreviousDisabled'))
        btn.setAttribute('aria-pressed', 'false')
        btn.classList.remove('log-viewer__icon-btn--active')
        return
      }
      const label = this.#includePrevious ? t('logs.viewerIncludePreviousActive') : t('logs.viewerIncludePrevious')
      btn.title = label
      btn.setAttribute('aria-label', label)
      btn.setAttribute('aria-pressed', this.#includePrevious ? 'true' : 'false')
      btn.classList.toggle('log-viewer__icon-btn--active', this.#includePrevious)
    }
  }

  #getSelectedLevels(): Set<LogLevel> {
    const set = new Set<LogLevel>()
    const chips = this.#shadowRoot?.querySelectorAll<HTMLButtonElement>('.log-viewer__chip[aria-pressed="true"]')
    chips?.forEach((chip) => {
      const level = chip.getAttribute('data-level') as LogLevel
      if (level) set.add(level)
    })
    return set
  }

  #getSearchKeyword(): string {
    const input = this.#shadowRoot?.querySelector('.log-viewer__search') as HTMLInputElement | null
    return (input?.value ?? '').trim().toLowerCase()
  }

  #formatTime(ts: number): string {
    const d = new Date(ts)
    return d.toLocaleTimeString('en-GB', { hour12: false }) + '.' + String(d.getMilliseconds()).padStart(3, '0')
  }

  /**
   * One line for clipboard (plain text).
   */
  #formatLinePlain(e: LogEntry): string {
    const trace = e.traceId ? ` trace=${e.traceId}` : ''
    return `${this.#formatTime(e.timestamp)} [${e.level.toUpperCase()}]${trace} ${e.message}`
  }

  /**
   * Entries after level + search filter (same as rendered list).
   */
  #getFilteredLogEntries(): LogEntry[] {
    if (!this.#store) {
      return []
    }
    const levels = this.#getSelectedLevels()
    const keyword = this.#getSearchKeyword()
    const scope = this.#includePrevious ? 'all' : 'current'
    const entries = this.#store.getLogs(scope)
    return entries.filter((e) => {
      if (!levels.has(e.level)) return false
      if (keyword) {
        const haystack = `${e.message} ${e.traceId ?? ''}`.toLowerCase()
        if (!haystack.includes(keyword)) return false
      }
      return true
    })
  }

  #render() {
    if (!this.#shadowRoot) return

    const listEl = this.#shadowRoot.querySelector('.log-viewer__list') as HTMLElement
    if (!listEl) return

    const copyBtn = this.#shadowRoot.querySelector('[data-action="copy"]') as HTMLButtonElement | null

    if (!this.#store) {
      GME_clearElement(listEl)
      const empty = document.createElement('div')
      empty.className = 'log-viewer__empty flex min-h-[120px] flex-1 items-center justify-center px-3 py-6 text-center text-[12px]'
      empty.textContent = t('logs.viewerStoreUnavailable')
      listEl.appendChild(empty)
      if (copyBtn) copyBtn.disabled = true
      refreshScrollIndicator(listEl)
      return
    }

    const filtered = this.#getFilteredLogEntries()
    const entries: LogEntry[] = this.#store.getLogs(this.#includePrevious ? 'all' : 'current')

    if (copyBtn) {
      copyBtn.disabled = filtered.length === 0
    }

    GME_clearElement(listEl)

    if (filtered.length === 0) {
      const empty = document.createElement('div')
      empty.className = 'log-viewer__empty flex min-h-[120px] flex-1 items-center justify-center px-3 py-6 text-center text-[12px]'
      if (entries.length === 0) {
        empty.textContent = this.#includePrevious ? t('logs.viewerNoLogsYet') : t('logs.viewerNoLogsSession')
      } else {
        empty.textContent = t('logs.viewerNoMatching')
      }
      listEl.appendChild(empty)
      refreshScrollIndicator(listEl)
      return
    }

    const icons: Record<LogLevel, string> = {
      info: iconInfo,
      ok: iconOk,
      warn: iconWarn,
      fail: iconFail,
      debug: iconDebug,
    }

    filtered.forEach((e) => {
      const row = document.createElement('div')
      row.className = `log-viewer__entry log-viewer__entry--${e.level} mb-[1px] flex items-start gap-2 rounded px-2 py-1 text-[11px] leading-[1.45] break-words`
      const shortTrace = e.traceId ? e.traceId.replace(/-/g, '').slice(0, 8) : ''
      const traceHtml = shortTrace
        ? `<span class="log-viewer__entry-trace shrink-0 font-mono text-[10px] tabular-nums opacity-85" title="${escapeHtml(e.traceId ?? '')}">${escapeHtml(shortTrace)}</span>`
        : ''
      GME_setInnerHTML(
        row,
        `
        <span class="log-viewer__entry-time shrink-0 font-mono text-[10px] tabular-nums mt-[1px]">${this.#formatTime(e.timestamp)}</span>
        <span class="log-viewer__entry-icon mt-[2px] inline-flex shrink-0 items-center justify-center">${icons[e.level] ?? ''}</span>
        ${traceHtml}
        <span class="log-viewer__entry-msg min-w-0 flex-1">${escapeHtml(e.message)}</span>
      `
      )
      listEl.appendChild(row)
    })

    listEl.scrollTop = listEl.scrollHeight
    refreshScrollIndicator(listEl)
  }
}

if (typeof customElements !== 'undefined' && customElements != null && !customElements.get(TAG)) {
  customElements.define(TAG, LogViewerUI)
}

if (typeof document !== 'undefined' && !document.querySelector(TAG)) {
  const container = document.createElement(TAG)
  mountUiTemplateShell(container, wrapUiStyles(logViewerCss), logViewerHtml)
  appendToDocumentElement(container)
}

GME_registerCommandPaletteCommand({
  id: 'log',
  keywords: ['log', 'logs', 'viewer'],
  title: 'Open Log Viewer',
  iconHtml: iconLogViewer,
  hint: 'View script logs',
  action: () => GME_openLogViewer(),
})

export function GME_openLogViewer(): void {
  const el = document.querySelector(TAG) as LogViewerUI | null
  if (el?.open) el.open()
}
