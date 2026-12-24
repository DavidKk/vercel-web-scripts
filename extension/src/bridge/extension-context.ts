/** Set after first invalidated chrome.* call — old content script survives extension reload until tab refresh. */
let extensionContextDead = false

export function markExtensionContextDead(): void {
  extensionContextDead = true
}

export function isExtensionContextInvalidated(error: unknown): boolean {
  if (error instanceof Error && error.message.includes('Extension context invalidated')) {
    markExtensionContextDead()
    return true
  }
  return false
}

export function getRuntimeId(): string | null {
  if (extensionContextDead) {
    return null
  }
  try {
    const id = chrome.runtime?.id ?? null
    if (!id) {
      return null
    }
    // `runtime.id` alone can still be truthy after reload; getManifest confirms the context.
    chrome.runtime.getManifest()
    return id
  } catch {
    markExtensionContextDead()
    return null
  }
}

export function getExtensionVersion(): string {
  if (extensionContextDead) {
    return '0.0.0'
  }
  try {
    return chrome.runtime.getManifest().version ?? '0.0.0'
  } catch {
    markExtensionContextDead()
    return '0.0.0'
  }
}

export function getExtensionResourceUrl(path: string): string | null {
  try {
    if (!getRuntimeId()) {
      return null
    }
    return chrome.runtime.getURL(path)
  } catch {
    return null
  }
}

let lastOpenAdminAt = 0
let lastOpenAdminPage = ''

/**
 * Safely ask the extension background to open or focus an Admin page (`admin.html#...`),
 * deduplicating multi-channel bursts (`vws:open_admin_page` + `postMessage`) and never throwing
 * when an orphaned content script's extension context has been invalidated.
 */
export function requestOpenAdminPage(page = 'admin.html#agents/inpage'): boolean {
  if (!getRuntimeId()) {
    return false
  }
  const now = Date.now()
  if (page === lastOpenAdminPage && now - lastOpenAdminAt < 300) {
    return true
  }
  lastOpenAdminAt = now
  lastOpenAdminPage = page
  try {
    void chrome.runtime.sendMessage({ type: 'OPEN_ADMIN_PAGE', page }).catch((error) => {
      isExtensionContextInvalidated(error)
    })
    return true
  } catch (error) {
    isExtensionContextInvalidated(error)
    return false
  }
}
