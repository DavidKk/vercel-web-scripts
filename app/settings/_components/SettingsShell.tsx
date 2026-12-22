'use client'

import Image from 'next/image'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import type { ReactNode } from 'react'
import { DiAsterisk } from 'react-icons/di'
import { LuBookOpen, LuBot, LuGitBranch, LuInfo, LuKeyRound, LuLock } from 'react-icons/lu'

import { WorkspaceAgentToggle } from '@/components/agent/workspace-agent'
import { UserMenu, type UserMenuUser } from '@/components/auth/UserMenu'
import { useT } from '@/components/i18n/LocaleProvider'
import { LocaleSwitcher } from '@/components/i18n/LocaleSwitcher'
import { NotificationProvider, NotificationStack } from '@/components/Notification'
import { ThemeSwitcher } from '@/components/theme/ThemeSwitcher'
import { Tooltip } from '@/components/Tooltip'
import { ScrollArea } from '@/components/ui'
import type { WorkspaceType } from '@/shared/sync/extension-settings'

type SettingsNavKey = 'rules' | 'skills' | 'models' | 'git' | 'sso' | 'tokens' | 'about'

function resolveActiveKey(pathname: string): SettingsNavKey {
  if (pathname.startsWith('/settings/skills')) return 'skills'
  if (pathname.startsWith('/settings/models')) return 'models'
  if (pathname.startsWith('/settings/git')) return 'git'
  if (pathname.startsWith('/settings/sso')) return 'sso'
  if (pathname.startsWith('/settings/tokens')) return 'tokens'
  if (pathname.startsWith('/settings/about')) return 'about'
  return 'rules'
}

interface SettingsShellProps {
  currentUser: UserMenuUser
  workspaceType?: WorkspaceType
  children: ReactNode
}

/**
 * Persistent App Router layout shell for `/settings/*`, matching `/admin` and `/editor`.
 * On `personal` instances, all workspace configuration lives here (no separate `/admin` console).
 */
export function SettingsShell({ currentUser, workspaceType = 'personal', children }: SettingsShellProps) {
  const t = useT()
  const pathname = usePathname() || '/settings/rules'
  const activeKey = resolveActiveKey(pathname)
  const isPersonal = workspaceType === 'personal'

  const navGroups: Array<{ id: string; items: Array<{ id: SettingsNavKey; href: string; label: string; icon: ReactNode }> }> = isPersonal
    ? [
        {
          id: 'workspace',
          items: [
            { id: 'rules', href: '/settings/rules', label: t('settings.navRules'), icon: <DiAsterisk className="h-[18px] w-[18px]" aria-hidden="true" /> },
            { id: 'skills', href: '/settings/skills', label: t('settings.navSkills'), icon: <LuBookOpen className="h-[18px] w-[18px]" aria-hidden="true" /> },
          ],
        },
        {
          id: 'platform',
          items: [
            { id: 'models', href: '/settings/models', label: t('admin.navModels'), icon: <LuBot className="h-[18px] w-[18px]" aria-hidden="true" /> },
            { id: 'git', href: '/settings/git', label: t('admin.navGit'), icon: <LuGitBranch className="h-[18px] w-[18px]" aria-hidden="true" /> },
            { id: 'sso', href: '/settings/sso', label: t('admin.navSso'), icon: <LuLock className="h-[18px] w-[18px]" aria-hidden="true" /> },
            { id: 'tokens', href: '/settings/tokens', label: t('admin.navTokens'), icon: <LuKeyRound className="h-[18px] w-[18px]" aria-hidden="true" /> },
          ],
        },
      ]
    : [
        {
          id: 'workspace',
          items: [
            { id: 'rules', href: '/settings/rules', label: t('settings.navRules'), icon: <DiAsterisk className="h-[18px] w-[18px]" aria-hidden="true" /> },
            { id: 'skills', href: '/settings/skills', label: t('settings.navSkills'), icon: <LuBookOpen className="h-[18px] w-[18px]" aria-hidden="true" /> },
          ],
        },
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
          <aside
            aria-label="Settings Navigation"
            className="flex w-12 md:w-14 shrink-0 flex-col items-center justify-between border-r border-[var(--mm-border)] bg-[var(--mm-rail)] py-3 select-none"
          >
            <nav className="flex min-h-0 w-full flex-1 flex-col items-center gap-1 overflow-y-auto overflow-x-hidden">
              {navGroups.map((group, groupIndex) => (
                <div key={group.id} className="flex w-full flex-col items-center gap-1">
                  {groupIndex > 0 ? <span role="separator" aria-orientation="horizontal" className="my-1.5 h-px w-6 shrink-0 bg-[var(--mm-border)]" /> : null}
                  {group.items.map((item) => {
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
                </div>
              ))}
            </nav>

            {isPersonal ? (
              <div className="mt-1 flex shrink-0 flex-col items-center border-t border-[var(--mm-border)] pt-2">
                <Tooltip content={t('admin.navAbout')} placement="right">
                  <Link
                    href="/settings/about"
                    aria-label={t('admin.navAbout')}
                    aria-current={activeKey === 'about' ? 'page' : undefined}
                    className={`relative flex h-9 w-9 shrink-0 items-center justify-center rounded-md transition-colors ${
                      activeKey === 'about'
                        ? 'bg-[var(--mm-accent-soft)] text-[var(--mm-accent-text)]'
                        : 'text-[var(--mm-ink-muted)] hover:bg-[var(--mm-hover)] hover:text-[var(--mm-ink-strong)]'
                    }`}
                  >
                    {activeKey === 'about' ? <span className="absolute left-0 top-1.5 bottom-1.5 w-0.5 rounded-r bg-[var(--mm-accent)]" aria-hidden="true" /> : null}
                    <LuInfo className="h-[18px] w-[18px]" aria-hidden="true" />
                  </Link>
                </Tooltip>
              </div>
            ) : null}
          </aside>

          <ScrollArea className="flex-1 min-h-0">{children}</ScrollArea>
        </div>
      </div>
      <NotificationStack />
    </NotificationProvider>
  )
}
