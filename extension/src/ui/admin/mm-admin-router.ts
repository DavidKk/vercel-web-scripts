import type { MmOptionsApp } from '../servers/mm-options-app'
import type { MmVaultApp } from '../vault/mm-vault-app'
import { type AdminRoute, type AdminTab, adminTabTitle, buildAdminHash, parseAdminHash } from './mm-admin-hash'
import { playAdminNavIndicatorEntrance, syncAdminNavIndicator } from './mm-admin-nav'
import { emitAdminViewActivated } from './mm-admin-view-lifecycle'

const VIEW_ATTR = 'data-admin-view'

let activeTab: AdminTab = 'servers'
let indicatorEntrancePlayed = false

function getOptionsApp(): MmOptionsApp | null {
  return document.querySelector('mm-options-app') as MmOptionsApp | null
}

function getVaultApp(): MmVaultApp | null {
  return document.querySelector('mm-vault-app') as MmVaultApp | null
}

function syncSubnavPane(tab: 'servers' | 'scripts' | 'vault' | 'agents' | 'logs' | 'settings', subview: string): void {
  const shell = document.querySelector(`[data-ref="${tab}-subnav-shell"]`)
  if (!shell) return

  const resolvedSubview = shell.querySelector(`[data-subview="${subview}"]`) ? subview : (shell.querySelector<HTMLElement>('[data-subview]')?.dataset.subview ?? subview)

  const buttons = shell.querySelectorAll<HTMLButtonElement>('[data-subnav-target]')
  for (const btn of buttons) {
    const isTarget = btn.dataset.subnavTarget === resolvedSubview
    if (isTarget) {
      btn.setAttribute('aria-current', 'page')
    } else {
      btn.removeAttribute('aria-current')
    }
  }

  const panes = shell.querySelectorAll<HTMLElement>('[data-subview]')
  for (const pane of panes) {
    const isTarget = pane.dataset.subview === resolvedSubview
    pane.hidden = !isTarget
  }
}

function setActiveView(route: AdminRoute): void {
  activeTab = route.tab
  const views = document.querySelectorAll<HTMLElement>(`[${VIEW_ATTR}]`)
  for (const view of views) {
    const tab = view.getAttribute(VIEW_ATTR) as AdminTab
    const isActive = tab === route.tab
    view.hidden = !isActive
    view.classList.toggle('is-active', isActive)
    view.setAttribute('aria-hidden', isActive ? 'false' : 'true')
  }

  if (route.tab === 'servers') {
    syncSubnavPane('servers', route.subview || 'servers')
  } else if (route.tab === 'scripts') {
    syncSubnavPane('scripts', route.subview || 'scripts')
  } else if (route.tab === 'vault') {
    syncSubnavPane('vault', route.subview || 'vault')
  } else if (route.tab === 'agents') {
    syncSubnavPane('agents', route.subview || 'models')
  } else if (route.tab === 'logs') {
    syncSubnavPane('logs', route.subview || 'logs')
  } else if (route.tab === 'settings') {
    syncSubnavPane('settings', route.subview || 'general')
  }

  document.querySelector('mm-admin-tabs')?.setAttribute('current', route.tab)
  if (!indicatorEntrancePlayed) {
    indicatorEntrancePlayed = true
    playAdminNavIndicatorEntrance(document)
  } else {
    syncAdminNavIndicator(document)
  }
  document.title = `Magky — ${adminTabTitle(route.tab)}`
  emitAdminViewActivated(route)
}

async function canLeaveActiveView(): Promise<boolean> {
  if (activeTab === 'servers') {
    return getOptionsApp()?.confirmDiscardDetailChanges() ?? true
  }
  if (activeTab === 'vault') {
    return getVaultApp()?.confirmDiscardDetailChanges() ?? true
  }
  return true
}

async function applyHash(hash: string): Promise<void> {
  const raw = (hash.startsWith('#') ? hash.slice(1) : hash).trim()
  if (raw === 'skills' || raw === 'scripts/skills' || raw.startsWith('agents/skills') || raw === 'capabilities') {
    history.replaceState(null, '', '#scripts')
  }
  const route = parseAdminHash(hash)
  if (route.tab !== activeTab && (activeTab === 'servers' || activeTab === 'vault')) {
    const allowed = await canLeaveActiveView()
    if (!allowed) {
      history.replaceState(null, '', buildAdminHash({ tab: activeTab }))
      return
    }
  }
  setActiveView(route)
}

function onTabClick(event: Event): void {
  const link = (event.target as HTMLElement).closest<HTMLAnchorElement>('.mm-admin-nav-link[data-admin-tab]')
  if (!link) {
    return
  }
  event.preventDefault()
  const tab = link.dataset.adminTab as AdminTab | undefined
  if (!tab) {
    return
  }
  const nextHash = buildAdminHash({ tab })
  if (location.hash === nextHash || (!location.hash && tab === 'servers')) {
    return
  }
  void (async () => {
    if (tab !== activeTab && (activeTab === 'servers' || activeTab === 'vault')) {
      const allowed = await canLeaveActiveView()
      if (!allowed) {
        return
      }
    }
    location.hash = nextHash.slice(1)
  })()
}

function onSubnavClick(event: Event): void {
  const btn = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-subnav-target]')
  if (!btn) return
  const shell = btn.closest<HTMLElement>('.mm-admin-subnav-shell')
  if (!shell) return
  const target = btn.dataset.subnavTarget
  if (!target) return

  event.preventDefault()
  if (shell.dataset.ref === 'servers-subnav-shell') {
    location.hash = 'servers'
  } else if (shell.dataset.ref === 'scripts-subnav-shell') {
    const nextHash = target === 'scripts' ? '#scripts' : `#scripts/${target}`
    location.hash = nextHash.slice(1)
  } else if (shell.dataset.ref === 'vault-subnav-shell') {
    const nextHash = target === 'vault' ? '#vault' : `#vault/${target}`
    location.hash = nextHash.slice(1)
  } else if (shell.dataset.ref === 'agents-subnav-shell') {
    const nextHash = target === 'models' ? '#agents/models' : `#agents/${target}`
    location.hash = nextHash.slice(1)
  } else if (shell.dataset.ref === 'logs-subnav-shell') {
    const nextHash = target === 'logs' ? '#logs' : `#logs/${target}`
    location.hash = nextHash.slice(1)
  } else if (shell.dataset.ref === 'settings-subnav-shell') {
    const nextHash = target === 'general' ? '#settings' : `#settings/${target}`
    location.hash = nextHash.slice(1)
  }
}

/** Boot CSR tab router for unified admin.html. */
export function initAdminRouter(): void {
  document.querySelector('.mm-admin-nav')?.addEventListener('click', onTabClick)
  document.addEventListener('click', onSubnavClick)
  window.addEventListener('hashchange', () => {
    void applyHash(location.hash)
  })

  if (!location.hash) {
    history.replaceState(null, '', buildAdminHash({ tab: 'servers' }))
  }
  void applyHash(location.hash || buildAdminHash({ tab: 'servers' }))
}
