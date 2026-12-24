import { t } from '@shared/i18n'
import { type ScriptPermissionCapability, type ScriptPermissionDecision, type ScriptPermissionRemember } from '@shared/script-permission'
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

const MODAL_HOST_ID = 'vws-permission-modal-host'

let modalOpen = false
let activeBatchId: string | null = null

function ensureHost(): HTMLElement {
  let host = document.getElementById(MODAL_HOST_ID)
  if (host) {
    return host
  }
  host = document.createElement('div')
  host.id = MODAL_HOST_ID
  host.style.position = 'fixed'
  host.style.inset = '0'
  host.style.zIndex = '2147483646'
  host.style.pointerEvents = 'none'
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

/** Show permission modal (extension admin / relayed from background). */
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
  const style = document.createElement('style')
  style.textContent = `
    :host, * { box-sizing: border-box; font-family: system-ui, -apple-system, "Segoe UI", sans-serif; }
    .backdrop {
      position: fixed; inset: 0; background: rgba(15, 23, 42, 0.5);
      display: flex; align-items: center; justify-content: center; padding: 16px;
    }
    .panel {
      width: min(560px, 100%); max-height: min(78vh, 720px); overflow: auto;
      background: #fff; color: #0f172a; border-radius: 12px;
      border: 1px solid #e2e8f0;
      box-shadow: 0 20px 50px rgba(15,23,42,.25);
      padding: 20px;
    }
    h2 { margin: 0 0 8px; font-size: 16px; font-weight: 700; }
    p { margin: 0 0 14px; color: #475569; font-size: 13px; line-height: 1.5; }
    ul { margin: 0 0 14px; padding: 0; list-style: none; }
    li {
      border: 1px solid #e2e8f0; border-radius: 8px; padding: 10px 12px; margin-bottom: 8px;
      font-size: 13px; display: flex; flex-direction: column; gap: 8px;
      background: #fff;
    }
    li.risk-critical {
      border-color: #ef4444; background: #fef2f2;
    }
    li.risk-warn {
      border-color: #f59e0b; background: #fffbeb;
    }
    .row-top {
      display: flex; gap: 12px; align-items: center; justify-content: space-between;
    }
    li .meta { flex: 1; min-width: 0; }
    li strong { display: block; margin-bottom: 3px; word-break: break-all; font-size: 13px; }
    li .cap { color: #475569; font-size: 12px; word-break: break-all; font-family: ui-monospace, SFMono-Regular, monospace; }
    .risk-badge {
      display: inline-block; font-size: 11px; font-weight: 700; padding: 2px 6px; border-radius: 4px;
      margin-bottom: 4px;
    }
    .risk-badge.critical { background: #dc2626; color: #fff; }
    .risk-badge.warn { background: #d97706; color: #fff; }
    .risk-desc {
      margin: 0; font-size: 12px; line-height: 1.45;
    }
    .risk-desc.critical { color: #991b1b; }
    .risk-desc.warn { color: #92400e; }
    .row-decision { flex-shrink: 0; }
    .row-decision select, .remember select {
      border: 1px solid #cbd5e1; border-radius: 6px; padding: 5px 8px; font-size: 12px;
      background: #fff; color: #0f172a;
    }
    .remember { margin-bottom: 12px; font-size: 12px; color: #475569; display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
    .no-persist-warn {
      margin: 0 0 14px; font-size: 12px; font-weight: 600; color: #b91c1c;
      background: #fef2f2; border: 1px solid #fecaca; border-radius: 6px; padding: 8px 10px;
    }
    .actions { display: flex; flex-wrap: wrap; gap: 8px; justify-content: flex-end; }
    button {
      border: 1px solid #cbd5e1; background: #fff; color: #0f172a;
      border-radius: 8px; padding: 7px 12px; font-size: 12px; font-weight: 500; cursor: pointer;
    }
    button.primary { background: #2563eb; border-color: #2563eb; color: #fff; }
    button.always { background: #fff7ed; color: #c2410c; border-color: #fdba74; }
    button.danger { background: #fff; color: #b91c1c; border-color: #fecaca; }
    @media (prefers-color-scheme: dark) {
      .panel { background: #0f172a; color: #f8fafc; border-color: #334155; }
      p, li .cap, .remember { color: #cbd5e1; }
      li { background: #1e293b; border-color: #334155; }
      li.risk-critical { background: rgba(127, 29, 29, 0.35); border-color: #ef4444; }
      li.risk-warn { background: rgba(120, 53, 15, 0.32); border-color: #f59e0b; }
      .risk-desc.critical { color: #fecaca; }
      .risk-desc.warn { color: #fde68a; }
      .no-persist-warn { background: rgba(127, 29, 29, 0.35); border-color: #ef4444; color: #fecaca; }
      .row-decision select, .remember select, button { background: #1e293b; color: #f8fafc; border-color: #475569; }
      button.primary { background: #2563eb; border-color: #2563eb; color: #fff; }
      button.always { background: rgba(154, 52, 18, 0.28); color: #fdba74; border-color: #c2410c; }
      button.danger { background: #1e293b; color: #fca5a5; border-color: #7f1d1d; }
    }
  `

  const backdrop = document.createElement('div')
  backdrop.className = 'backdrop'

  const panel = document.createElement('div')
  panel.className = 'panel'
  panel.setAttribute('role', 'dialog')
  panel.setAttribute('aria-modal', 'true')

  const title = document.createElement('h2')
  title.textContent = t('permissions.modalTitle')

  const desc = document.createElement('p')
  desc.textContent = t('permissions.modalDesc')

  const list = document.createElement('ul')
  list.dataset.ref = 'items'

  const rememberRow = document.createElement('div')
  rememberRow.className = 'remember'
  rememberRow.dataset.ref = 'remember-row'

  const noPersistWarn = document.createElement('p')
  noPersistWarn.className = 'no-persist-warn'
  noPersistWarn.dataset.ref = 'no-persist-warn'
  noPersistWarn.textContent = t('permissions.modalNoPersistentWarn')

  const actions = document.createElement('div')
  actions.className = 'actions'

  const denyAllBtn = document.createElement('button')
  denyAllBtn.type = 'button'
  denyAllBtn.className = 'danger'
  denyAllBtn.textContent = t('permissions.modalDenyAll')
  denyAllBtn.addEventListener('click', () => {
    setAllDecisions(list, 'deny')
    void submitDecisions(shadow, payload, list, 'session')
  })

  const allowOnceBtn = document.createElement('button')
  allowOnceBtn.type = 'button'
  allowOnceBtn.textContent = t('permissions.modalAllowOnce')
  allowOnceBtn.addEventListener('click', () => {
    setAllDecisions(list, 'allow')
    void submitDecisions(shadow, payload, list, 'once')
  })

  const allowAlwaysBtn = document.createElement('button')
  allowAlwaysBtn.type = 'button'
  allowAlwaysBtn.className = 'always'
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
  confirmBtn.className = 'primary'
  confirmBtn.textContent = t('permissions.modalConfirm')
  confirmBtn.addEventListener('click', () => {
    const remember = readRemember(rememberRow)
    void submitDecisions(shadow, payload, list, remember)
  })

  actions.append(denyAllBtn, allowOnceBtn, allowAlwaysBtn, confirmBtn)
  panel.append(title, desc, list, rememberRow, noPersistWarn, actions)
  backdrop.appendChild(panel)
  shadow.append(style, backdrop)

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
    if (banner) {
      li.classList.add(`risk-${banner.level}`)
    }

    const topRow = document.createElement('div')
    topRow.className = 'row-top'

    const meta = document.createElement('div')
    meta.className = 'meta'
    if (banner) {
      const badge = document.createElement('span')
      badge.className = `risk-badge ${banner.level}`
      badge.textContent = banner.badge
      meta.appendChild(badge)
    }
    const strong = document.createElement('strong')
    strong.textContent = item.file
    const cap = document.createElement('span')
    cap.className = 'cap'
    cap.textContent = `${localizeCapability(item.capability)}：${item.resource}`
    meta.append(strong, cap)

    const decisionWrap = document.createElement('div')
    decisionWrap.className = 'row-decision'
    const select = document.createElement('select')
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
      riskDesc.className = `risk-desc ${banner.level}`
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

/** Wire permission modal display (content script + extension admin pages). */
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
