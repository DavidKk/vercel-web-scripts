/**
 * Single source of truth determining whether the Server Kiki pill, drawer, and UI Debug ball
 * are allowed on the current route & auth state.
 */

const ALWAYS_BLOCKED_PREFIXES = ['/login', '/setup', '/register']

/**
 * Return true when Server Kiki pill/drawer/UI Debug must be disabled on this page.
 * - Logged out (`!isAuthenticated`): always disabled (extension owns pill & sidebar).
 * - Public landing `/` and auth pages (`/login`, `/setup`, `/register`): always disabled even when a session cookie exists.
 */
export function isAgentBlockedRoute(pathname: string | null | undefined, isAuthenticated: boolean): boolean {
  if (!isAuthenticated) {
    return true
  }
  const path = (pathname || '/').split('?')[0].split('#')[0] || '/'
  if (path === '/') {
    return true
  }
  if (ALWAYS_BLOCKED_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`))) {
    return true
  }
  return false
}
