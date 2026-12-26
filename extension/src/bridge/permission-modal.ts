import { t } from '@shared/i18n'
import { type ScriptPermissionCapability, type ScriptPermissionDecision, type ScriptPermissionRemember } from '@shared/script-permission'
import { applyMagkyShadowStyles } from '@shared/styles/injected-styles'
import { showCustomConfirm } from '@shared/ui/confirm-dialog'

import { permissionLogger } from '../shared/logger'
import {
  PERMISSION_MODAL_MESSAGE_TYPE,
  PERMISSION_MODAL_RESULT_MESSAGE_TYPE,
  PERMISSION_MODAL_WINDOW_EVENT,
  type PermissionModalItem,
  type PermissionModalShowPayload,
} from '../shell/permission-manager'
import { getRuntimeId, isExtensionContextInvalidated } from './extension-context'

const MODAL_HOST_ID = 'magky-permission-modal-host'

const BASE_BTN_CLS = 'rounded-lg border border-solid px-3 py-[7px] font-sans text-mm-ui font-medium leading-none cursor-pointer transition-colors'
const SELECT_CLS = 'rounded-md border border-solid border-mm-border bg-mm-surface px-2 py-[5px] font-sans text-mm-ui text-mm-ink outline-none focus:border-mm-accent'

let modalOpen = false
let activeBatchId: string | null = null

function syncHostTheme(host: HTMLElement): void {
  const docTheme = document.documentElement?.getAttribute('data-theme')
  if (docTheme === 'dark' || docTheme === 'light') {
    host.setAttribute('data-theme', docTheme)
  } else if (document.documentElement?.classList.contains('dark')) {
    host.setAttribute('data-theme', 'dark')
  }
}

function ensureHost(): HTMLElement {
  let host = document.getElementById(MODAL_HOST_ID)
  if (host) {
    syncHostTheme(host)
    return host
  }
  host = document.createElement('div')
  host.id = MODAL_HOST_ID
  host.style.position = 'fixed'
  host.style.inset = '0'
  host.style.zIndex = '2147483646'
  host.style.pointerEvents = 'none'
  syncHostTheme(host)
  document.documentElement.appendChild(host)
  return host
}

function removeHost(): void {
  document.getElementById(MODAL_HOST_ID)?.remove()
  modalOpen = false
  activeBatchId = null
}

function localizeCapability(capability: ScriptPermissionCapability): string {
  switch (capability) {
    case 'network':
      return t('permissions.capNetwork')
    case 'clipboard-write':
      return t('permissions.capClipboardWrite')
    case 'open-tab':
      return t('permissions.capOpenTab')
    case 'download':
      return t('permissions.capDownload')
    case 'capture-screenshot':
      return t('permissions.capCaptureScreenshot')
    case 'unsafe-window':
      return t('permissions.capUnsafeWindow')
    case 'vault':
      return t('permissions.capVault')
    default:
      return capability
  }
}

function isCriticalRiskItem(item: PermissionModalItem): boolean {
  return item.disallowPersistent === true || item.riskKind === 'loopback' || item.riskKind === 'private' || item.riskKind === 'redirect-local'
}

function hasCriticalRiskItems(payload: PermissionModalShowPayload): boolean {
  return payload.items.some((item) => isCriticalRiskItem(item))
}

function resolveRiskBanner(item: PermissionModalItem): { level: 'critical' | 'warn'; badge: string; desc: string } | null {
  switch (item.riskKind) {
    case 'redirect-local':
      return {
        level: 'critical',
        badge: t('permissions.riskBadgeRedirectLocal'),
        desc: t('permissions.riskDescRedirectLocal', { from: item.redirectFromHost || 'external', to: item.resource }),
      }
    case 'loopback':
      return {
        level: 'critical',
        badge: t('permissions.riskBadgeLoopback'),
        desc: t('permissions.riskDescLoopback'),
      }
    case 'private':
      return {
        level: 'critical',
        badge: t('permissions.riskBadgePrivate'),
        desc: t('permissions.riskDescPrivate'),
      }
    case 'same-origin':
      return {
        level: 'warn',
        badge: t('permissions.riskBadgeSameOrigin'),
        desc: t('permissions.riskDescSameOrigin'),
      }
    default:
      return null
  }
}

/**
 * Show permission modal (extension admin / relayed from background).
 * @param payload Batch permission request payload to display
 */
export function showPermissionModal(payload: PermissionModalShowPayload): void {
  permissionLogger.info('modal:render', {
    batchId: payload.batchId,
    itemCount: payload.items.length,
    items: payload.items.map((item) => `${item.file}:${item.capability}:${item.resource}${item.riskKind ? `:${item.riskKind}` : ''}`),
  })
  renderModal(payload)
}

function renderModal(payload: PermissionModalShowPayload): void {
  const host = ensureHost()
  host.style.pointerEvents = 'auto'
  modalOpen = true

  if (activeBatchId === payload.batchId && host.shadowRoot) {
    updateModalItems(host.shadowRoot, payload)
    return
  }

  if (modalOpen) {
    removeHost()
  }
  activeBatchId = payload.batchId
  modalOpen = true
  const freshHost = ensureHost()
  freshHost.style.pointerEvents = 'auto'

  const shadow = freshHost.attachShadow({ mode: 'open' })
  mountModalShell(shadow, payload)
}

function mountModalShell(shadow: ShadowRoot, payload: PermissionModalShowPayload): void {
  applyMagkyShadowStyles(shadow)

  const backdrop = document.createElement('div')
  backdrop.className = 'backdrop fixed inset-0 flex items-center justify-center p-4 font-sans bg-[var(--mm-overlay)]'

  const panel = document.createElement('div')
  panel.className = 'panel w-full max-w-[560px] max-h-[min(78vh,720px)] overflow-auto rounded-2xl border border-solid border-mm-border bg-mm-surface text-mm-ink shadow-mm p-5'
  panel.setAttribute('role', 'dialog')
  panel.setAttribute('aria-modal', 'true')

  const title = document.createElement('h2')
  title.className = 'm-0 mb-2 text-xl font-bold text-mm-ink'
  title.textContent = t('permissions.modalTitle')

  const desc = document.createElement('p')
  desc.className = 'm-0 mb-3.5 text-mm-body leading-[1.5] text-mm-text-muted'
  desc.textContent = t('permissions.modalDesc')

  const list = document.createElement('ul')
  list.className = 'm-0 mb-3.5 p-0 list-none flex flex-col gap-2'
  list.dataset.ref = 'items'

  const rememberRow = document.createElement('div')
  rememberRow.className = 'remember mb-3 flex flex-wrap items-center gap-2 text-mm-ui text-mm-text-muted'
  rememberRow.dataset.ref = 'remember-row'

  const noPersistWarn = document.createElement('p')
  noPersistWarn.className = 'no-persist-warn m-0 mb-3.5 rounded-md border border-solid border-mm-danger/40 bg-mm-danger-soft px-2.5 py-2 text-mm-ui font-semibold text-mm-danger'
  noPersistWarn.dataset.ref = 'no-persist-warn'
  noPersistWarn.textContent = t('permissions.modalNoPersistentWarn')

  const actions = document.createElement('div')
  actions.className = 'actions flex flex-wrap justify-end gap-2'

  const denyAllBtn = document.createElement('button')
  denyAllBtn.type = 'button'
  denyAllBtn.className = `danger ${BASE_BTN_CLS} border-mm-danger/40 bg-mm-surface text-mm-danger hover:bg-mm-danger-soft`
  denyAllBtn.textContent = t('permissions.modalDenyAll')
  denyAllBtn.addEventListener('click', () => {
    setAllDecisions(list, 'deny')
    void submitDecisions(shadow, payload, list, 'session')
  })

  const allowOnceBtn = document.createElement('button')
  allowOnceBtn.type = 'button'
  allowOnceBtn.className = `${BASE_BTN_CLS} border-mm-border bg-mm-surface text-mm-ink hover:bg-mm-muted`
  allowOnceBtn.textContent = t('permissions.modalAllowOnce')
  allowOnceBtn.addEventListener('click', () => {
    setAllDecisions(list, 'allow')
    void submitDecisions(shadow, payload, list, 'once')
  })

  const allowAlwaysBtn = document.createElement('button')
  allowAlwaysBtn.type = 'button'
  allowAlwaysBtn.className = `always ${BASE_BTN_CLS} border-mm-warn/50 bg-mm-warn-soft text-mm-warn-hover hover:opacity-90`
  allowAlwaysBtn.textContent = t('permissions.modalAllowAlways')
  allowAlwaysBtn.addEventListener('click', () => {
    setAllDecisions(list, 'allow')
    const select = rememberRow.querySelector<HTMLSelectElement>('select[data-ref="remember"]')
    if (select) {
      select.value = 'persistent'
    }
    void submitDecisions(shadow, payload, list, 'persistent')
  })

  const confirmBtn = document.createElement('button')
  confirmBtn.type = 'button'
  confirmBtn.className = `primary ${BASE_BTN_CLS} border-mm-accent bg-mm-accent text-white hover:bg-mm-accent-hover hover:border-mm-accent-hover`
  confirmBtn.textContent = t('permissions.modalConfirm')
  confirmBtn.addEventListener('click', () => {
    const remember = readRemember(rememberRow)
    void submitDecisions(shadow, payload, list, remember)
  })

  actions.append(denyAllBtn, allowOnceBtn, allowAlwaysBtn, confirmBtn)
  panel.append(title, desc, list, rememberRow, noPersistWarn, actions)
  backdrop.appendChild(panel)
  shadow.appendChild(backdrop)

  syncRememberControls(shadow, payload)
  populateItems(list, payload)
}

function syncRememberControls(shadow: ShadowRoot, payload: PermissionModalShowPayload): void {
  const rememberRow = shadow.querySelector<HTMLElement>('[data-ref="remember-row"]')
  const noPersistWarn = shadow.querySelector<HTMLElement>('[data-ref="no-persist-warn"]')
  if (!rememberRow) {
    return
  }
  const hasCritical = hasCriticalRiskItems(payload)
  const prevSelect = rememberRow.querySelector<HTMLSelectElement>('select[data-ref="remember"]')
  const prevVal = prevSelect?.value ?? 'once'

  const label = document.createElement('span')
  label.textContent = t('permissions.modalRememberLabel')

  const select = document.createElement('select')
  select.className = SELECT_CLS
  select.dataset.ref = 'remember'

  const optOnce = document.createElement('option')
  optOnce.value = 'once'
  optOnce.textContent = t('permissions.modalRememberOnce')

  const optSession = document.createElement('option')
  optSession.value = 'session'
  optSession.textContent = t('permissions.modalRememberTab')

  const optPersistent = document.createElement('option')
  optPersistent.value = 'persistent'
  optPersistent.textContent = t('permissions.modalRememberAlways')

  select.append(optOnce, optSession, optPersistent)

  select.value = prevVal === 'session' || prevVal === 'persistent' ? prevVal : 'once'
  rememberRow.replaceChildren(label, select)

  if (noPersistWarn) {
    noPersistWarn.style.display = hasCritical ? 'block' : 'none'
  }
}

function updateModalItems(shadow: ShadowRoot, payload: PermissionModalShowPayload): void {
  const list = shadow.querySelector<HTMLUListElement>('ul[data-ref="items"]')
  if (!list) {
    return
  }
  syncRememberControls(shadow, payload)
  populateItems(list, payload)
}

function populateItems(list: HTMLUListElement, payload: PermissionModalShowPayload): void {
  const existing = new Map<string, HTMLSelectElement>()
  for (const select of list.querySelectorAll<HTMLSelectElement>('select[data-request-id]')) {
    const id = select.dataset.requestId
    if (id) {
      existing.set(id, select)
    }
  }

  list.replaceChildren()
  for (const item of payload.items) {
    const banner = resolveRiskBanner(item)
    const li = document.createElement('li')
    const riskItemCls =
      banner?.level === 'critical'
        ? 'risk-critical border-mm-danger bg-mm-danger-soft'
        : banner?.level === 'warn'
          ? 'risk-warn border-mm-warn bg-mm-warn-soft'
          : 'border-mm-border bg-mm-surface'
    li.className = `flex flex-col gap-2 rounded-lg border border-solid px-3 py-2.5 text-mm-body ${riskItemCls}`

    const topRow = document.createElement('div')
    topRow.className = 'row-top flex items-center justify-between gap-3'

    const meta = document.createElement('div')
    meta.className = 'meta min-w-0 flex-1'
    if (banner) {
      const badge = document.createElement('span')
      badge.className =
        banner.level === 'critical'
          ? 'risk-badge critical mb-1 inline-block rounded-sm bg-mm-danger px-1.5 py-0.5 text-mm-caption font-bold text-white'
          : 'risk-badge warn mb-1 inline-block rounded-sm bg-mm-warn px-1.5 py-0.5 text-mm-caption font-bold text-white'
      badge.textContent = banner.badge
      meta.appendChild(badge)
    }
    const strong = document.createElement('strong')
    strong.className = 'mb-[3px] block break-all text-mm-body font-semibold text-mm-ink'
    strong.textContent = item.file
    const cap = document.createElement('span')
    cap.className = 'cap block break-all font-mono text-mm-ui text-mm-text-muted'
    cap.textContent = `${localizeCapability(item.capability)}：${item.resource}`
    meta.append(strong, cap)

    const decisionWrap = document.createElement('div')
    decisionWrap.className = 'row-decision shrink-0'
    const select = document.createElement('select')
    select.className = SELECT_CLS
    select.dataset.requestId = item.requestId
    const optAllow = document.createElement('option')
    optAllow.value = 'allow'
    optAllow.textContent = t('permissions.modalAllow')
    const optDeny = document.createElement('option')
    optDeny.value = 'deny'
    optDeny.textContent = t('permissions.modalDeny')
    select.append(optAllow, optDeny)
    const prev = existing.get(item.requestId)
    if (prev) {
      select.value = prev.value
    } else if (banner?.level === 'critical') {
      // Default high-risk local/private/redirect items to Deny until user explicitly chooses Allow.
      select.value = 'deny'
    }
    decisionWrap.appendChild(select)

    topRow.append(meta, decisionWrap)
    li.appendChild(topRow)

    if (banner) {
      const riskDesc = document.createElement('p')
      riskDesc.className =
        banner.level === 'critical' ? 'risk-desc critical m-0 text-mm-ui leading-[1.45] text-mm-danger' : 'risk-desc warn m-0 text-mm-ui leading-[1.45] text-mm-warn-hover'
      riskDesc.textContent = banner.desc
      li.appendChild(riskDesc)
    }

    list.appendChild(li)
  }
}

function setAllDecisions(list: HTMLUListElement, decision: ScriptPermissionDecision): void {
  for (const select of list.querySelectorAll<HTMLSelectElement>('select[data-request-id]')) {
    select.value = decision
  }
}

function readRemember(rememberRow: HTMLElement): ScriptPermissionRemember {
  const select = rememberRow.querySelector<HTMLSelectElement>('select[data-ref="remember"]')
  const value = select?.value
  if (value === 'persistent') {
    return 'persistent'
  }
  if (value === 'session') {
    return 'session'
  }
  return 'once'
}

function formatAllowedItemsSummary(items: readonly PermissionModalItem[]): string {
  const maxShown = 4
  const lines = items.slice(0, maxShown).map((item) => `• ${item.file} — ${localizeCapability(item.capability)}：${item.resource}`)
  if (items.length > maxShown) {
    lines.push(`• … (+${items.length - maxShown})`)
  }
  return lines.join('\n')
}

async function submitDecisions(shadow: ShadowRoot, payload: PermissionModalShowPayload, list: HTMLUListElement, remember: ScriptPermissionRemember): Promise<void> {
  const decisions = payload.items.map((item) => {
    const select = list.querySelector<HTMLSelectElement>(`select[data-request-id="${item.requestId}"]`)
    const decision: ScriptPermissionDecision = select?.value === 'deny' ? 'deny' : 'allow'
    return { item, requestId: item.requestId, decision, remember }
  })

  const allowedPersistentItems = remember === 'persistent' ? decisions.filter((d) => d.decision === 'allow').map((d) => d.item) : []
  if (allowedPersistentItems.length > 0) {
    const isCritical = allowedPersistentItems.some((item) => isCriticalRiskItem(item))
    const itemsSummary = formatAllowedItemsSummary(allowedPersistentItems)
    const confirmed = await showCustomConfirm({
      title: t(isCritical ? 'permissions.confirmAlwaysCriticalTitle' : 'permissions.confirmAlwaysTitle'),
      message: t(isCritical ? 'permissions.confirmAlwaysCriticalDesc' : 'permissions.confirmAlwaysDesc', { items: itemsSummary }),
      confirmLabel: t('permissions.modalAllowAlways'),
      cancelLabel: t('common.cancel'),
      danger: true,
    })
    if (!confirmed) {
      return
    }
  }

  if (!getRuntimeId()) {
    removeHost()
    return
  }

  try {
    await chrome.runtime.sendMessage({
      type: PERMISSION_MODAL_RESULT_MESSAGE_TYPE,
      payload: {
        batchId: payload.batchId,
        decisions: decisions.map(({ requestId, decision, remember: rem }) => ({ requestId, decision, remember: rem })),
      },
    })
  } catch (error) {
    isExtensionContextInvalidated(error)
  } finally {
    removeHost()
    void shadow
  }
}

/**
 * Wire permission modal display listeners (content script + extension admin pages).
 */
export function installPermissionModalListener(): void {
  window.addEventListener(PERMISSION_MODAL_WINDOW_EVENT, ((event: Event) => {
    const detail = (event as CustomEvent<PermissionModalShowPayload>).detail
    if (!detail?.batchId || !Array.isArray(detail.items)) {
      return
    }
    showPermissionModal(detail)
  }) as EventListener)

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || typeof message !== 'object') {
      return undefined
    }
    const typed = message as { type?: unknown; payload?: unknown; targetTabId?: unknown }
    if (typed.type !== PERMISSION_MODAL_MESSAGE_TYPE) {
      return undefined
    }
    const payload = typed.payload as PermissionModalShowPayload
    if (!payload?.batchId || !Array.isArray(payload.items)) {
      sendResponse({ ok: false })
      return false
    }

    const targetTabId = typeof typed.targetTabId === 'number' ? typed.targetTabId : null
    if (targetTabId != null) {
      const isExtensionDocument = typeof location !== 'undefined' && location.href.startsWith(chrome.runtime.getURL(''))
      if (!isExtensionDocument) {
        return undefined
      }
      void chrome.tabs.getCurrent((tab) => {
        if (tab?.id !== targetTabId) {
          return
        }
        renderModal(payload)
        sendResponse({ ok: true })
      })
      return true
    }

    renderModal(payload)
    sendResponse({ ok: true })
    return false
  })
}
