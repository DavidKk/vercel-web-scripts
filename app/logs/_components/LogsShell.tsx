'use client'

import Image from 'next/image'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import type { ReactNode } from 'react'
import { LuCpu, LuInfo, LuScrollText, LuSettings } from 'react-icons/lu'

import { WorkspaceAgentToggle } from '@/components/agent/workspace-agent'
import { UserMenu, type UserMenuUser } from '@/components/auth/UserMenu'
import { useT } from '@/components/i18n/LocaleProvider'
import { LocaleSwitcher } from '@/components/i18n/LocaleSwitcher'
import { NotificationProvider, NotificationStack } from '@/components/Notification'
import { ThemeSwitcher } from '@/components/theme/ThemeSwitcher'
import { Tooltip } from '@/components/Tooltip'

type LogsNavKey = 'operations' | 'agent' | 'settings'

function resolveActiveKey(pathname: string): LogsNavKey {
  if (pathname.startsWith('/logs/agent')) return 'agent'
  if (pathname.startsWith('/logs/settings')) return 'settings'
  return 'operations'
}

interface LogsShellProps {
  currentUser: UserMenuUser
  children: ReactNode
}

/**
 * Standalone full-screen shell for `/logs` (Operation Logs) and `/logs/agent` (Agent Logs),
 * separated from `/settings` — matching YGGIT's `/dev/logs` & `/dev/agent-logs` layout.
 */
export function LogsShell({ currentUser, children }: LogsShellProps) {
  const t = useT()
  const pathname = usePathname() || '/logs'
  const activeKey = resolveActiveKey(pathname)

  const items: Array<{ id: LogsNavKey; href: string; label: string; icon: ReactNode }> = [
    { id: 'operations', href: '/logs', label: t('settings.navLogs'), icon: <LuScrollText className="h-[18px] w-[18px]" aria-hidden="true" /> },
    { id: 'agent', href: '/logs/agent', label: t('settings.navAgentLogs'), icon: <LuCpu className="h-[18px] w-[18px]" aria-hidden="true" /> },
    { id: 'settings', href: '/logs/settings', label: t('logs.tabSettings'), icon: <LuSettings className="h-[18px] w-[18px]" aria-hidden="true" /> },
  ]

  return (
    <NotificationProvider maxNotifications={5}>
      <div className="flex h-screen w-full min-h-0 flex-col overflow-hidden bg-[var(--mm-canvas)] text-[var(--mm-ink)]">
        <header className="flex h-11 shrink-0 items-center justify-between gap-3 border-b border-[var(--mm-border)] bg-[var(--mm-header)] px-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Link href="/editor" className="flex items-center gap-2 min-w-0 shrink-0 rounded-sm hover:opacity-90 transition-opacity" aria-label="Magky home">
              <Image src="/logo.png" alt="Magky logo" width={24} height={24} className="rounded-sm shrink-0" priority />
              <span className="text-sm text-[var(--mm-ink-strong)] font-medium truncate hidden sm:inline">Magky</span>
            </Link>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <ThemeSwitcher compact />
            <LocaleSwitcher compact />
            <span className="mx-1.5 h-4 w-px bg-[var(--mm-border)]" aria-hidden="true" />
            <UserMenu user={currentUser} />
            <WorkspaceAgentToggle />
          </div>
        </header>

        <div className="flex min-h-0 flex-1 overflow-hidden">
          <aside aria-label="Logs Navigation" className="flex w-12 md:w-14 shrink-0 flex-col items-center border-r border-[var(--mm-border)] bg-[var(--mm-rail)] py-3 select-none">
            <nav className="flex min-h-0 w-full flex-1 flex-col items-center gap-1 overflow-y-auto overflow-x-hidden">
              {items.map((item) => {
                const isActive = activeKey === item.id
                return (
                  <Tooltip key={item.id} content={item.label} placement="right">
                    <Link
                      href={item.href}
                      aria-label={item.label}
                      aria-current={isActive ? 'page' : undefined}
                      className={`relative flex h-9 w-9 shrink-0 items-center justify-center rounded-md transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--mm-accent)] ${
                        isActive
                          ? 'bg-[var(--mm-accent-soft)] text-[var(--mm-accent-text)]'
                          : 'text-[var(--mm-ink-muted)] hover:bg-[var(--mm-hover)] hover:text-[var(--mm-ink-strong)]'
                      }`}
                    >
                      {isActive ? <span className="absolute left-0 top-1.5 bottom-1.5 w-0.5 rounded-r bg-[var(--mm-accent)]" aria-hidden="true" /> : null}
                      {item.icon}
                    </Link>
                  </Tooltip>
                )
              })}
            </nav>

            <div className="mt-1 flex shrink-0 flex-col items-center border-t border-[var(--mm-border)] pt-2">
              <Tooltip content={t('admin.navAbout')} placement="right">
                <Link
                  href="/settings/about"
                  aria-label={t('admin.navAbout')}
                  className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-[var(--mm-ink-muted)] transition-colors hover:bg-[var(--mm-hover)] hover:text-[var(--mm-ink-strong)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--mm-accent)]"
                >
                  <LuInfo className="h-[18px] w-[18px]" aria-hidden="true" />
                </Link>
              </Tooltip>
            </div>
          </aside>

          <main className="flex min-h-0 flex-1 flex-col overflow-hidden bg-[var(--mm-surface)]">{children}</main>
        </div>
      </div>
      <NotificationStack />
    </NotificationProvider>
  )
}
