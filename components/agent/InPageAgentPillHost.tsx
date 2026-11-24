'use client'

import { useEffect } from 'react'

/**
 * Client component to mount the in-page Agent Pill element on web pages.
 * @returns null
 */
export function InPageAgentPillHost(): null {
  useEffect(() => {
    void import('@/preset/src/ui/agent-pill/index')
      .then(({ initAgentPill }) => {
        initAgentPill()
      })
      .catch(() => {
        // Ignore or handle silently in environments without DOM
      })
  }, [])

  return null
}
