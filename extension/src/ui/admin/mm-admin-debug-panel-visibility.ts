import { type AdminRoute, type AdminTab, parseAdminHash } from './mm-admin-hash'

type AdminViewActivatedDetail = {
  tab: AdminTab
  route?: AdminRoute
}

function matchesDebugPanelRoute(route: AdminRoute, tab: AdminTab): boolean {
  if (route.tab === tab) {
    return true
  }
  if (tab === 'models' && route.tab === 'agents' && (!route.subview || route.subview === 'models' || route.subview === 'inpage')) {
    return true
  }
  return false
}

/**
 * Show a floating debug panel only when the matching admin tab/subview is active.
 */
export function bindDebugPanelToAdminTab(panel: HTMLElement, tab: AdminTab): () => void {
  const sync = (route: AdminRoute): void => {
    panel.classList.toggle('hidden', !matchesDebugPanelRoute(route, tab))
  }
  sync(parseAdminHash(location.hash || '#servers'))
  const listener = (event: Event): void => {
    const detail = (event as CustomEvent<AdminViewActivatedDetail>).detail
    if (!detail?.tab) {
      return
    }
    sync(detail.route ?? { tab: detail.tab, rules: { kind: 'empty' }, scripts: { kind: 'empty' } })
  }
  document.addEventListener('mm-admin-view-activated', listener)
  return () => document.removeEventListener('mm-admin-view-activated', listener)
}
