'use client'

import { useEffect } from 'react'

/**
 * Mounts the server-owned in-page Kiki pill (`<vws-agent-pill>`) immediately on Magky web pages
 * without waiting for Chrome extension initialization.
 *
 * The root layout marks `document.documentElement.dataset.magkyServerAgent = '1'`, which tells
 * the extension / `preset-ui.js` bundle to skip injecting a duplicate assistant on Server pages.
 */
export function InPageAgentPillHost(): null {
  useEffect(() => {
    let cancelled = false

    document.documentElement.dataset.magkyServerAgent = '1'

    if (document.querySelector('vws-agent-pill')) {
      return
    }

    void (async () => {
      try {
        const { initAgentPill } = await import('@/preset/src/ui/agent-pill/index')
        if (!cancelled) {
          initAgentPill({ force: true })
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
