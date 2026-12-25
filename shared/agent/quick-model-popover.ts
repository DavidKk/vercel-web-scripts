/**
 * Shared YGGIT-aligned "Models & Platform" (`模型与平台`) quick popover controller.
 * Replicates YGGIT's `AgentQuickModelPopover` 1:1 (Sliders trigger -> header with Bot title + Settings gear,
 * custom Channel Select + custom Model Select) across Shadow DOM (`<magky-agent-pill>`, `<magky-agent-drawer>`)
 * and Light DOM (`mm-sidepanel-app`) using shared Tailwind `mm-*` tokens and zero inline CSS blocks.
 */

import { setSafeInnerHtml } from '@shared/dom/safe-html'
import { t } from '@shared/i18n'
import { applyMagkyShadowStyles } from '@shared/styles/injected-styles'

/** Sliders trigger SVG icon matching YGGIT `AgentQuickModelPopover`. */
export const QMP_SLIDERS_ICON_SVG =
  '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<line x1="21" x2="14" y1="4" y2="4"/><line x1="10" x2="3" y1="4" y2="4"/>' +
  '<line x1="21" x2="12" y1="12" y2="12"/><line x1="8" x2="3" y1="12" y2="12"/>' +
  '<line x1="21" x2="16" y1="20" y2="20"/><line x1="12" x2="3" y1="20" y2="20"/>' +
  '<line x1="14" x2="14" y1="2" y2="6"/><line x1="8" x2="8" y1="10" y2="14"/><line x1="16" x2="16" y1="18" y2="22"/></svg>'

const BOT_ICON_SVG =
  '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<path d="M12 8V4H8"/><rect width="16" height="12" x="4" y="8" rx="2"/>' +
  '<path d="M2 14h2"/><path d="M20 14h2"/><path d="M15 13v2"/><path d="M9 13v2"/></svg>'

const SETTINGS_ICON_SVG =
  '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<circle cx="12" cy="12" r="3"/>' +
  '<path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>'

const CHEVRON_DOWN_SVG =
  '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<path d="m6 9 6 6 6-6"/></svg>'

const CHECK_SVG =
  '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<path d="M20 6 9 17l-5-5"/></svg>'

const SPINNER_SVG =
  '<svg class="vws-qmp-spin animate-spin text-mm-accent" viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" aria-hidden="true">' +
  '<path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>'

/** Single option entry for custom Channel or Model listbox. */
export interface QuickModelSelectOption {
  /** Option identifier value. */
  value: string
  /** Visible option label. */
  label: string
  /** Whether selecting this option is disabled. */
  disabled?: boolean
}

/** Snapshot of channels, models, loading spinner, and theme for the quick popover. */
export interface QuickModelPopoverState {
  /** Available model channels. */
  channels: QuickModelSelectOption[]
  /** Currently selected channel ID. */
  selectedChannelId: string
  /** Available models under the selected channel. */
  models: QuickModelSelectOption[]
  /** Currently selected model ID. */
  selectedModelId: string
  /** Whether remote models are currently being fetched. */
  loadingModels?: boolean
  /** Optional policy/block warning banner text. */
  blockedNotice?: string
  /** Optional explicit theme override. */
  theme?: 'light' | 'dark'
}

/** Construction options for `QuickModelPopoverController`. */
export interface QuickModelPopoverOptions {
  /** Root container to mount the popover into (`ShadowRoot` or `HTMLElement`). */
  mountRoot: ShadowRoot | HTMLElement
  /** Trigger button element used to position the popover (`top` or `bottom`, `align: end`). */
  triggerEl: HTMLElement
  /** Preferred placement relative to `triggerEl`. */
  side: 'top' | 'bottom'
  /** Called right before opening (can asynchronously refresh state and call `controller.update(...)`). */
  onBeforeOpen?: () => void | Promise<void>
  /** Retrieve current state synchronously for initial render. */
  getState: () => QuickModelPopoverState
  /** Called when the user selects a channel. */
  onSelectChannel: (channelId: string) => void | Promise<void>
  /** Called when the user selects a model within the active channel. */
  onSelectModel: (modelId: string) => void | Promise<void>
  /** Called when the user clicks the top-right gear icon inside the popover. */
  onOpenSettings: () => void
  /** Optional open-state observer. */
  onOpenChange?: (open: boolean) => void
}

function resolveEffectiveTheme(explicit?: 'light' | 'dark'): 'light' | 'dark' {
  if (explicit === 'light' || explicit === 'dark') return explicit
  if (typeof document !== 'undefined') {
    const docTheme = document.documentElement?.getAttribute('data-theme')
    if (docTheme === 'dark' || docTheme === 'light') return docTheme
    if (document.documentElement?.classList.contains('dark')) return 'dark'
  }
  try {
    return typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  } catch {
    return 'dark'
  }
}

/**
 * Controller managing the YGGIT-aligned Models & Platform quick popover across Shadow DOM and Light DOM.
 */
export class QuickModelPopoverController {
  private readonly opts: QuickModelPopoverOptions
  private popupEl: HTMLDivElement | null = null
  private channelSelectWrap: HTMLDivElement | null = null
  private channelTriggerBtn: HTMLButtonElement | null = null
  private channelValueEl: HTMLSpanElement | null = null
  private channelChevronEl: HTMLSpanElement | null = null
  private channelListboxEl: HTMLDivElement | null = null
  private modelSelectWrap: HTMLDivElement | null = null
  private modelTriggerBtn: HTMLButtonElement | null = null
  private modelValueEl: HTMLSpanElement | null = null
  private modelChevronEl: HTMLSpanElement | null = null
  private modelListboxEl: HTMLDivElement | null = null
  private modelSpinnerEl: HTMLSpanElement | null = null
  private titleTextEl: HTMLSpanElement | null = null
  private gearBtnEl: HTMLButtonElement | null = null
  private channelLabelEl: HTMLSpanElement | null = null
  private modelLabelEl: HTMLSpanElement | null = null
  private blockedEl: HTMLDivElement | null = null
  private isOpen = false
  private openMenuKind: 'channel' | 'model' | null = null

  private readonly handleOutsidePointerDown = (event: Event): void => {
    if (!this.isOpen || !this.popupEl) return
    const path = typeof event.composedPath === 'function' ? event.composedPath() : []
    const target = event.target as Node | null
    const insideTrigger = path.includes(this.opts.triggerEl) || (target ? this.opts.triggerEl.contains(target) : false)
    const insidePopup = path.includes(this.popupEl) || (target ? this.popupEl.contains(target) : false)

    if (this.openMenuKind) {
      const activeWrap = this.openMenuKind === 'channel' ? this.channelSelectWrap : this.modelSelectWrap
      const insideSelect = activeWrap ? path.includes(activeWrap) || (target ? activeWrap.contains(target) : false) : false
      if (!insideSelect) {
        this.closeSubListbox()
        if (insidePopup) {
          return
        }
      }
    }

    if (!insideTrigger && !insidePopup) {
      this.close()
    }
  }

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    if (!this.isOpen) return
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      if (this.openMenuKind) {
        this.closeSubListbox()
      } else {
        this.close()
      }
    }
  }

  private readonly handleViewportChange = (): void => {
    if (!this.isOpen) return
    this.positionPopup()
    if (this.openMenuKind) {
      this.positionSubListbox(this.openMenuKind)
    }
  }

  constructor(options: QuickModelPopoverOptions) {
    this.opts = options
    this.ensureMounted()
  }

  /** Whether the popover is currently open. */
  get openState(): boolean {
    return this.isOpen
  }

  /**
   * Return true if a DOM event originated inside the popover or its trigger.
   * @param event DOM event to inspect
   * @returns True when inside popover or trigger
   */
  containsEvent(event: Event): boolean {
    const path = typeof event.composedPath === 'function' ? event.composedPath() : []
    const target = event.target as Node | null
    if (path.includes(this.opts.triggerEl) || (target && this.opts.triggerEl.contains(target))) {
      return true
    }
    if (this.popupEl && (path.includes(this.popupEl) || (target && this.popupEl.contains(target)))) {
      return true
    }
    return false
  }

  /** Toggle open/closed state of the popover. */
  toggle(): void {
    if (this.isOpen) {
      this.close()
    } else {
      this.open()
    }
  }

  /** Open and position the popover. */
  open(): void {
    if (this.isOpen) return
    this.ensureMounted()
    if (!this.popupEl) return
    this.isOpen = true
    this.opts.triggerEl.setAttribute('aria-expanded', 'true')
    this.opts.triggerEl.setAttribute('data-popup-open', '')
    this.render()
    this.popupEl.hidden = false
    this.positionPopup()

    document.addEventListener('pointerdown', this.handleOutsidePointerDown, true)
    window.addEventListener('keydown', this.handleKeyDown, true)
    window.addEventListener('resize', this.handleViewportChange)
    window.addEventListener('scroll', this.handleViewportChange, true)
    this.opts.onOpenChange?.(true)

    if (this.opts.onBeforeOpen) {
      void Promise.resolve(this.opts.onBeforeOpen()).then(() => {
        if (this.isOpen) {
          this.render()
          this.positionPopup()
        }
      })
    }
  }

  /** Close the popover and any open sub-listbox. */
  close(): void {
    if (!this.isOpen) return
    this.closeSubListbox()
    this.isOpen = false
    this.opts.triggerEl.setAttribute('aria-expanded', 'false')
    this.opts.triggerEl.removeAttribute('data-popup-open')
    if (this.popupEl) {
      this.popupEl.hidden = true
    }
    document.removeEventListener('pointerdown', this.handleOutsidePointerDown, true)
    window.removeEventListener('keydown', this.handleKeyDown, true)
    window.removeEventListener('resize', this.handleViewportChange)
    window.removeEventListener('scroll', this.handleViewportChange, true)
    this.opts.onOpenChange?.(false)
  }

  /** Re-render and re-position while open. */
  update(): void {
    if (!this.isOpen) return
    this.render()
    this.positionPopup()
    if (this.openMenuKind) {
      this.positionSubListbox(this.openMenuKind)
    }
  }

  /** Tear down DOM and listeners. */
  destroy(): void {
    this.close()
    this.popupEl?.remove()
    this.popupEl = null
  }

  private ensureMounted(): void {
    if (this.popupEl) return
    const root = this.opts.mountRoot
    if (root instanceof ShadowRoot) {
      applyMagkyShadowStyles(root)
    }

    const popup = document.createElement('div')
    popup.className =
      'vws-qmp-popup fixed z-[2147483645] flex w-72 max-w-[calc(100vw-24px)] flex-col gap-2.5 rounded-[10px] border border-solid border-mm-border bg-mm-surface p-3 font-sans text-mm-ui leading-[1.4] text-mm-ink shadow-mm select-none pointer-events-auto'
    popup.setAttribute('role', 'dialog')
    popup.setAttribute('data-agent-popover', 'true')
    popup.hidden = true

    // Header
    const head = document.createElement('div')
    head.className = 'vws-qmp-head flex items-center justify-between gap-2 border-0 border-b border-solid border-mm-border-light pb-2'
    const titleWrap = document.createElement('div')
    titleWrap.className = 'vws-qmp-title flex min-w-0 items-center gap-1.5 text-mm-ui font-semibold text-mm-ink'
    const botIcon = document.createElement('span')
    botIcon.className = 'vws-qmp-title-icon inline-flex shrink-0 text-mm-accent'
    setSafeInnerHtml(botIcon, BOT_ICON_SVG)
    const titleText = document.createElement('span')
    titleWrap.append(botIcon, titleText)

    const gearBtn = document.createElement('button')
    gearBtn.type = 'button'
    gearBtn.className =
      'vws-qmp-gear-btn inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border-0 bg-transparent p-0 text-mm-icon cursor-pointer transition-colors hover:bg-mm-muted hover:text-mm-accent'
    gearBtn.setAttribute('data-action', 'qmp-open-settings')
    setSafeInnerHtml(gearBtn, SETTINGS_ICON_SVG)
    gearBtn.addEventListener('click', (e) => {
      e.preventDefault()
      e.stopPropagation()
      this.close()
      this.opts.onOpenSettings()
    })
    head.append(titleWrap, gearBtn)

    // Field 1: Channel
    const channelField = document.createElement('div')
    channelField.className = 'vws-qmp-field flex flex-col gap-1'
    const channelLabel = document.createElement('span')
    channelLabel.className = 'vws-qmp-label text-mm-caption font-medium text-mm-text-muted'
    const channelSelect = this.createSelectDom('channel')
    channelField.append(channelLabel, channelSelect.wrap)

    // Field 2: Model
    const modelField = document.createElement('div')
    modelField.className = 'vws-qmp-field flex flex-col gap-1'
    const modelLabelRow = document.createElement('div')
    modelLabelRow.className = 'vws-qmp-label-row flex items-center justify-between gap-1.5'
    const modelLabel = document.createElement('span')
    modelLabel.className = 'vws-qmp-label text-mm-caption font-medium text-mm-text-muted'
    const modelSpinner = document.createElement('span')
    modelSpinner.className = 'inline-flex items-center'
    setSafeInnerHtml(modelSpinner, SPINNER_SVG)
    modelSpinner.hidden = true
    modelLabelRow.append(modelLabel, modelSpinner)
    const modelSelect = this.createSelectDom('model')
    modelField.append(modelLabelRow, modelSelect.wrap)

    // Blocked alert
    const blocked = document.createElement('div')
    blocked.className = 'vws-qmp-blocked rounded-md border border-solid border-mm-danger/35 bg-mm-danger-soft px-2 py-1.5 text-mm-caption font-medium text-mm-danger'
    blocked.hidden = true

    popup.append(head, channelField, modelField, blocked)
    popup.addEventListener('click', (e) => e.stopPropagation())
    root.appendChild(popup)

    this.popupEl = popup
    this.titleTextEl = titleText
    this.gearBtnEl = gearBtn
    this.channelLabelEl = channelLabel
    this.modelLabelEl = modelLabel
    this.modelSpinnerEl = modelSpinner
    this.blockedEl = blocked

    this.channelSelectWrap = channelSelect.wrap
    this.channelTriggerBtn = channelSelect.trigger
    this.channelValueEl = channelSelect.valueEl
    this.channelChevronEl = channelSelect.chev
    this.channelListboxEl = channelSelect.listbox

    this.modelSelectWrap = modelSelect.wrap
    this.modelTriggerBtn = modelSelect.trigger
    this.modelValueEl = modelSelect.valueEl
    this.modelChevronEl = modelSelect.chev
    this.modelListboxEl = modelSelect.listbox
  }

  private createSelectDom(kind: 'channel' | 'model') {
    const wrap = document.createElement('div')
    wrap.className = 'vws-qmp-select relative w-full'
    wrap.dataset.qmpSelect = kind

    const trigger = document.createElement('button')
    trigger.type = 'button'
    trigger.className =
      'vws-qmp-select-trigger flex h-8 w-full items-center justify-between gap-2 rounded-[7px] border border-solid border-mm-border bg-mm-surface px-2.5 text-left font-sans text-mm-ui text-mm-ink outline-none cursor-pointer transition-colors enabled:hover:border-mm-accent enabled:hover:bg-mm-muted/50 disabled:opacity-55 disabled:cursor-not-allowed'
    trigger.setAttribute('aria-haspopup', 'listbox')
    trigger.setAttribute('aria-expanded', 'false')

    const valueEl = document.createElement('span')
    valueEl.className = 'vws-qmp-select-value min-w-0 flex-1 truncate'

    const chev = document.createElement('span')
    chev.className = 'vws-qmp-select-chevron inline-flex shrink-0 text-mm-icon transition-transform duration-150'
    setSafeInnerHtml(chev, CHEVRON_DOWN_SVG)

    trigger.append(valueEl, chev)

    const listbox = document.createElement('div')
    listbox.className = 'vws-qmp-listbox fixed z-[2147483646] max-h-52 overflow-y-auto rounded-lg border border-solid border-mm-border bg-mm-surface p-1 text-mm-ink shadow-mm'
    listbox.setAttribute('role', 'listbox')
    listbox.setAttribute('data-listbox-panel', 'true')
    listbox.hidden = true

    trigger.addEventListener('click', (e) => {
      e.preventDefault()
      e.stopPropagation()
      if (trigger.disabled) return
      if (this.openMenuKind === kind) {
        this.closeSubListbox()
      } else {
        this.openSubListbox(kind)
      }
    })

    wrap.append(trigger, listbox)
    return { wrap, trigger, valueEl, chev, listbox }
  }

  private openSubListbox(kind: 'channel' | 'model'): void {
    this.closeSubListbox()
    this.openMenuKind = kind
    const wrap = kind === 'channel' ? this.channelSelectWrap : this.modelSelectWrap
    const trigger = kind === 'channel' ? this.channelTriggerBtn : this.modelTriggerBtn
    const chev = kind === 'channel' ? this.channelChevronEl : this.modelChevronEl
    const listbox = kind === 'channel' ? this.channelListboxEl : this.modelListboxEl
    if (!wrap || !trigger || !listbox) return
    wrap.dataset.open = 'true'
    chev?.classList.add('rotate-180')
    trigger.setAttribute('aria-expanded', 'true')
    listbox.hidden = false
    this.positionSubListbox(kind)
  }

  private closeSubListbox(): void {
    this.openMenuKind = null
    for (const [wrap, trigger, chev, listbox] of [
      [this.channelSelectWrap, this.channelTriggerBtn, this.channelChevronEl, this.channelListboxEl],
      [this.modelSelectWrap, this.modelTriggerBtn, this.modelChevronEl, this.modelListboxEl],
    ] as const) {
      if (wrap) delete wrap.dataset.open
      chev?.classList.remove('rotate-180')
      trigger?.setAttribute('aria-expanded', 'false')
      if (listbox) listbox.hidden = true
    }
  }

  private positionPopup(): void {
    if (!this.popupEl) return
    const rect = this.opts.triggerEl.getBoundingClientRect()
    const popupRect = this.popupEl.getBoundingClientRect()
    const width = popupRect.width || 288
    const height = popupRect.height || 184
    const pad = 12
    const offset = 8

    let left = rect.right - width
    left = Math.max(pad, Math.min(window.innerWidth - width - pad, left))

    let top: number
    if (this.opts.side === 'top') {
      top = rect.top - height - offset
      if (top < pad && rect.bottom + height + offset <= window.innerHeight - pad) {
        top = rect.bottom + offset
      }
    } else {
      top = rect.bottom + offset
      if (top + height > window.innerHeight - pad && rect.top - height - offset >= pad) {
        top = rect.top - height - offset
      }
    }
    top = Math.max(pad, Math.min(window.innerHeight - height - pad, top))

    this.popupEl.style.left = `${Math.round(left)}px`
    this.popupEl.style.top = `${Math.round(top)}px`
  }

  private positionSubListbox(kind: 'channel' | 'model'): void {
    const trigger = kind === 'channel' ? this.channelTriggerBtn : this.modelTriggerBtn
    const listbox = kind === 'channel' ? this.channelListboxEl : this.modelListboxEl
    if (!trigger || !listbox) return
    const tRect = trigger.getBoundingClientRect()
    const pad = 10
    const gap = 4
    listbox.style.width = `${Math.round(tRect.width)}px`
    listbox.style.left = `${Math.round(Math.max(pad, Math.min(window.innerWidth - tRect.width - pad, tRect.left)))}px`

    const lHeight = listbox.getBoundingClientRect().height || 160
    const spaceBelow = window.innerHeight - tRect.bottom - pad
    if (spaceBelow >= lHeight || spaceBelow >= tRect.top - pad) {
      listbox.style.top = `${Math.round(tRect.bottom + gap)}px`
    } else {
      listbox.style.top = `${Math.round(Math.max(pad, tRect.top - lHeight - gap))}px`
    }
  }

  private render(): void {
    if (!this.popupEl) return
    const state = this.opts.getState()
    const theme = resolveEffectiveTheme(state.theme)
    this.popupEl.setAttribute('data-theme', theme)

    const popoverTitle = t('agent.quickSwitchModel')
    const channelTitle = t('agent.modelProvider')
    const modelTitle = t('agent.modelName')
    const settingsTitle = t('agents.modelsNav')

    this.popupEl.setAttribute('aria-label', popoverTitle)
    if (this.titleTextEl) this.titleTextEl.textContent = popoverTitle
    if (this.gearBtnEl) {
      this.gearBtnEl.title = settingsTitle
      this.gearBtnEl.setAttribute('aria-label', settingsTitle)
    }
    if (this.channelLabelEl) this.channelLabelEl.textContent = channelTitle
    if (this.modelLabelEl) this.modelLabelEl.textContent = modelTitle
    if (this.modelSpinnerEl) this.modelSpinnerEl.hidden = !state.loadingModels

    // Populate Channel Select
    const selectedChannel = state.channels.find((c) => c.value === state.selectedChannelId) ?? state.channels[0]
    if (this.channelTriggerBtn && this.channelValueEl && this.channelListboxEl) {
      this.channelTriggerBtn.setAttribute('aria-label', channelTitle)
      this.channelTriggerBtn.disabled = state.channels.length === 0
      this.channelValueEl.textContent = selectedChannel?.label || settingsTitle
      this.populateListbox(this.channelListboxEl, state.channels, selectedChannel?.value ?? '', (val) => {
        this.closeSubListbox()
        void Promise.resolve(this.opts.onSelectChannel(val)).then(() => this.update())
      })
    }

    // Populate Model Select
    const selectedModel = state.models.find((m) => m.value === state.selectedModelId) ?? state.models[0]
    if (this.modelTriggerBtn && this.modelValueEl && this.modelListboxEl) {
      this.modelTriggerBtn.setAttribute('aria-label', modelTitle)
      this.modelTriggerBtn.disabled = state.models.length === 0 && !state.selectedModelId
      this.modelValueEl.textContent = selectedModel?.label || state.selectedModelId || '—'
      this.populateListbox(this.modelListboxEl, state.models, selectedModel?.value ?? state.selectedModelId, (val) => {
        this.closeSubListbox()
        void Promise.resolve(this.opts.onSelectModel(val)).then(() => this.update())
      })
    }

    if (this.blockedEl) {
      if (state.blockedNotice) {
        this.blockedEl.textContent = state.blockedNotice
        this.blockedEl.hidden = false
      } else {
        this.blockedEl.hidden = true
      }
    }
  }

  private populateListbox(listbox: HTMLDivElement, options: QuickModelSelectOption[], selectedValue: string, onPick: (value: string) => void): void {
    listbox.replaceChildren()
    if (options.length === 0) {
      const empty = document.createElement('div')
      empty.className = 'vws-qmp-empty px-2.5 py-2 text-center text-mm-caption text-mm-text-muted'
      empty.textContent = '—'
      listbox.appendChild(empty)
      return
    }
    for (const opt of options) {
      const isSelected = opt.value === selectedValue
      const stateCls = isSelected ? 'bg-mm-accent-soft text-mm-accent font-medium' : 'bg-transparent text-mm-ink enabled:hover:bg-mm-muted'
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = `vws-qmp-option flex min-h-[28px] w-full items-center justify-between gap-2 rounded-[5px] border-0 px-2 py-[5px] text-left font-sans text-mm-ui cursor-pointer transition-colors disabled:opacity-45 disabled:cursor-not-allowed ${stateCls}`
      btn.setAttribute('role', 'option')
      btn.setAttribute('aria-selected', String(isSelected))
      btn.disabled = Boolean(opt.disabled)

      const label = document.createElement('span')
      label.className = 'vws-qmp-option-label min-w-0 flex-1 truncate'
      label.textContent = opt.label
      btn.appendChild(label)

      if (isSelected) {
        const check = document.createElement('span')
        check.className = 'vws-qmp-option-check inline-flex shrink-0 text-mm-accent'
        setSafeInnerHtml(check, CHECK_SVG)
        btn.appendChild(check)
      }

      btn.addEventListener('click', (e) => {
        e.preventDefault()
        e.stopPropagation()
        if (opt.disabled) return
        onPick(opt.value)
      })
      listbox.appendChild(btn)
    }
  }
}

/**
 * Helper building `QuickModelSelectOption[]` for models of a given `ModelChannelStore` profile.
 * @param provider Provider key identifier
 * @param currentModel Currently selected model ID
 * @param presetModels Built-in preset model options for the provider
 * @param remoteModels Optional dynamically discovered model options
 * @param allowCheck Optional predicate filtering allowable model IDs
 * @returns Deduplicated list of selectable model options
 */
export function buildProfileModelSelectOptions(
  provider: string,
  currentModel: string | undefined,
  presetModels: ReadonlyArray<{ id: string; name: string }>,
  remoteModels?: ReadonlyArray<{ id: string; name: string }>,
  allowCheck?: (modelId: string) => boolean
): QuickModelSelectOption[] {
  const list: QuickModelSelectOption[] = []
  const seen = new Set<string>()
  const source = remoteModels && remoteModels.length > 0 ? remoteModels : presetModels
  for (const m of source) {
    if (!m.id || seen.has(m.id)) continue
    if (allowCheck && !allowCheck(m.id)) continue
    seen.add(m.id)
    list.push({ value: m.id, label: m.name || m.id })
  }
  const trimmed = currentModel?.trim()
  if (trimmed && !seen.has(trimmed) && (!allowCheck || allowCheck(trimmed))) {
    list.unshift({ value: trimmed, label: trimmed })
  }
  if (list.length === 0 && provider) {
    list.push({ value: trimmed || provider, label: trimmed || provider })
  }
  return list
}
