'use client'

import { useEffect } from 'react'

import { fetchExtensionPillStatus } from '@/shared/agent/web-storage-client'

/**
 * Mounts the server-hosted in-page Agent Pill ONLY as a fallback when the Chrome extension
 * is not installed or its master switch is turned off.
 *
 * Decision table:
 * - Extension installed & master switch ON (`shellEnabled === true`): extension owns the pill
 *   (respects the extension's own `pillEnabled` toggle — never renders a duplicate server pill).
 * - Extension NOT installed (or timed out) OR master switch OFF (`shellEnabled === false`):
 *   web app dynamically imports and mounts the server's own `<vws-agent-pill>`.
 */
export function InPageAgentPillHost(): null {
  useEffect(() => {
    let cancelled = false

    void (async () => {
      const extStatus = await fetchExtensionPillStatus()
      if (cancelled) return

      // Extension is installed and turned on — let the extension own the pill experience.
      if (extStatus?.installed && extStatus.shellEnabled) {
        return
      }

      // If preset already mounted `<vws-agent-pill>`, do not duplicate.
      if (document.querySelector('vws-agent-pill')) {
        return
      }

      try {
        const { initAgentPill } = await import('@/preset/src/ui/agent-pill/index')
        if (!cancelled) {
          initAgentPill()
        }
      } catch {
        // Ignore in environments without DOM support
      }
    })()

    return () => {
      cancelled = true
    }
  }, [])

  return null
}
