'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useMemo } from 'react'

import { type DebugRegistration, useDebugMenuRegistration } from '@/components/debug'
import { useWorkspaceType } from '@/components/workspace/WorkspaceProvider'
import type { DrawerUiDebugPreset } from '@/preset/src/ui/agent-pill/agent-drawer-element'

import { useWorkspaceAgent } from './workspace-agent'

/**
 * Mounts the server-owned in-page Kiki pill (`<magky-agent-pill>`) immediately on Magky web pages
 * without waiting for Chrome extension initialization.
 *
 * Strictly follows YGGIT `GitAgentBar`: when the dock-right Agent sidebar is open,
 * the floating pill is removed (`null`); when collapsed, the pill mounts back immediately.
 * Clicking the pill's settings icon navigates to the Server's own model settings page
 * instead of opening the extension's admin tab.
 */
export function InPageAgentPillHost(): null {
  const { canUseAgent, open: sidebarOpen, setOpen: setSidebarOpen } = useWorkspaceAgent()
  const router = useRouter()
  const workspaceType = useWorkspaceType()

  const uiDebugEntry = useMemo<DebugRegistration | null>(
    () =>
      canUseAgent
        ? {
            id: 'kiki-ui-debug',
            order: 10,
            title: 'Kiki UI Debug',
            description: 'Preview drawer UI states with zero Agent calls',
            actions: (
              [
                { id: 'empty', label: 'Empty state', preset: 'empty' },
                { id: 'markdown', label: 'Markdown sample', preset: 'markdown-sample' },
                { id: 'upgrade-multi', label: 'Upgrade banner (Multi-step)', preset: 'upgrade-multi' },
                { id: 'upgrade-complex', label: 'Upgrade banner (Complex)', preset: 'upgrade-complex' },
                { id: 'think-running', label: 'Thinking: Running', preset: 'thinking-running' },
                { id: 'think-done', label: 'Thinking: Done', preset: 'thinking-done' },
                { id: 'think-error', label: 'Thinking: Error', preset: 'thinking-error' },
                { id: 'clear', label: 'Clear UI preview', preset: 'clear' },
              ] satisfies Array<{ id: string; label: string; preset: DrawerUiDebugPreset }>
            ).map((item) => ({
              id: item.id,
              label: item.label,
              closeOnRun: true,
              run: () => {
                if (item.preset !== 'clear') {
                  setSidebarOpen(true)
                }
                window.dispatchEvent(new CustomEvent('mm:kiki_ui_debug', { detail: item.preset }))
              },
            })),
          }
        : null,
    [canUseAgent, setSidebarOpen]
  )
  useDebugMenuRegistration(uiDebugEntry)

  useEffect(() => {
    if (!canUseAgent) {
      return
    }
    const settingsHref = workspaceType === 'team' ? '/admin/models' : '/settings/models'
    const handleOpenServerSettings = (event: Event) => {
      event.preventDefault()
      router.push(settingsHref)
    }
    window.addEventListener('vws:open_server_settings', handleOpenServerSettings)
    return () => {
      window.removeEventListener('vws:open_server_settings', handleOpenServerSettings)
    }
  }, [canUseAgent, router, workspaceType])

  useEffect(() => {
    let cancelled = false

    if (!canUseAgent) {
      // Logged-out / public pages belong to the Chrome extension pill (not Server Kiki).
      delete document.documentElement.dataset.magkyServerAgent
      return
    }

    document.documentElement.dataset.magkyServerAgent = '1'

    if (sidebarOpen) {
      document.querySelector('magky-agent-pill')?.remove()
      return
    }

    if (document.querySelector('magky-agent-pill')) {
      return
    }

    void (async () => {
      try {
        const { initAgentPill } = await import('@/preset/src/ui/agent-pill/index')
        if (!cancelled) {
          initAgentPill({ force: true, ownerTag: 'server' })
        }
      } catch {
        // Ignore in environments without DOM support
      }
    })()

    return () => {
      cancelled = true
    }
  }, [canUseAgent, sidebarOpen])

  return null
}
