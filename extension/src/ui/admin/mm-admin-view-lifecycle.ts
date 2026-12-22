import { invalidateExtensionServicesStateCache } from '@ext/shared/extension-storage'

import { type AdminRoute, type AdminTab, parseAdminHash } from './mm-admin-hash'

type AdminViewActivatedDetail = {
  tab: AdminTab
  route: AdminRoute
}

/**
 * Notify panel apps to reload data for the active admin route.
 * @param route Optional route; defaults to current location hash
 */
export function emitAdminViewActivated(route?: AdminRoute): void {
  const resolved = route ?? parseAdminHash(location.hash || '#servers')
  document.dispatchEvent(new CustomEvent('mm-admin-view-activated', { detail: { tab: resolved.tab, route: resolved } satisfies AdminViewActivatedDetail }))
}

const FOCUS_REFRESH_THROTTLE_MS = 1500

/**
 * Reload the active panel when the admin tab or window regains focus (e.g. after web Connect or cache change).
 */
export function initAdminPageFocusRefresh(): void {
  let wasHidden = document.visibilityState === 'hidden'
  let lastRefreshAt = 0

  const triggerRefresh = (): void => {
    const now = Date.now()
    if (now - lastRefreshAt < FOCUS_REFRESH_THROTTLE_MS) {
      return
    }
    lastRefreshAt = now
    invalidateExtensionServicesStateCache()
    emitAdminViewActivated()
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      wasHidden = true
      return
    }
    if (!wasHidden) {
      return
    }
    wasHidden = false
    triggerRefresh()
  })

  window.addEventListener('focus', () => {
    if (document.visibilityState === 'visible') {
      triggerRefresh()
    }
  })
}

/**
 * Run a handler whenever the admin CSR router activates a tab panel.
 * @param tab Panel to listen for
 * @param handler Called with the parsed route when the panel becomes active
 * @returns Unsubscribe function
 */
export function subscribeAdminViewActivated(tab: AdminTab, handler: (route: AdminRoute) => void): () => void {
  const listener = (event: Event): void => {
    const detail = (event as CustomEvent<AdminViewActivatedDetail>).detail
    if (!detail) {
      return
    }

    // Direct tab match
    if (detail.tab === tab) {
      handler(detail.route)
      return
    }

    // Subview match for consolidated scripts views
    if (detail.tab === 'scripts') {
      if (tab === 'permissions' && detail.route.subview === 'permissions') {
        handler(detail.route)
        return
      }
      if (tab === 'rules' && detail.route.subview === 'rules') {
        handler(detail.route)
        return
      }
      if (tab === 'scripts' && (!detail.route.subview || detail.route.subview === 'scripts')) {
        handler(detail.route)
        return
      }
    }

    // Subview match for consolidated agents views
    if (detail.tab === 'agents') {
      if ((tab === 'models' || tab === 'agents') && (!detail.route.subview || detail.route.subview === 'models')) {
        handler(detail.route)
        return
      }
    }
  }
  document.addEventListener('mm-admin-view-activated', listener)
  return () => document.removeEventListener('mm-admin-view-activated', listener)
}
