'use client'

import { useRouter } from 'next/navigation'
import { useEffect } from 'react'

import { useWorkspaceType } from '@/components/workspace/WorkspaceProvider'

import { useWorkspaceAgent } from './workspace-agent'

/**
 * Mounts the server-owned in-page Kiki pill (`<vws-agent-pill>`) immediately on Magky web pages
 * without waiting for Chrome extension initialization.
 *
 * Strictly follows YGGIT `GitAgentBar`: when the dock-right Agent sidebar is open,
 * the floating pill is removed (`null`); when collapsed, the pill mounts back immediately.
 * Clicking the pill's settings icon navigates to the Server's own model settings page
 * instead of opening the extension's admin tab.
 */
export function InPageAgentPillHost(): null {
  const { open: sidebarOpen } = useWorkspaceAgent()
  const router = useRouter()
  const workspaceType = useWorkspaceType()

  useEffect(() => {
    const settingsHref = workspaceType === 'team' ? '/admin/models' : '/settings/models'
    const handleOpenServerSettings = (event: Event) => {
      event.preventDefault()
      router.push(settingsHref)
    }
    window.addEventListener('vws:open_server_settings', handleOpenServerSettings)
    return () => {
      window.removeEventListener('vws:open_server_settings', handleOpenServerSettings)
    }
  }, [router, workspaceType])

  useEffect(() => {
    let cancelled = false

    document.documentElement.dataset.magkyServerAgent = '1'

    if (sidebarOpen) {
      document.querySelector('vws-agent-pill')?.remove()
      return
    }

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
  }, [sidebarOpen])

  return null
}
