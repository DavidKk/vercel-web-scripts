'use client'

import Link from 'next/link'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { LuCode, LuLogOut, LuScrollText, LuSettings, LuShieldCheck, LuUser } from 'react-icons/lu'

import { useT } from '@/components/i18n/LocaleProvider'
import { useNotification } from '@/components/Notification'
import { useWorkspaceType } from '@/components/workspace/WorkspaceProvider'

export interface UserMenuUser {
  username: string
  email?: string | null
  role: 'admin' | 'user'
  avatarUrl?: string | null
}

interface UserMenuProps {
  user: UserMenuUser
  /** Optional contextual status section rendered below the user header (e.g. OTA stage in /editor). */
  extraInfo?: ReactNode
  /** Optional contextual menu actions rendered between navigation links and Sign Out. */
  extraItems?: ReactNode
}

/**
 * Compact header user avatar dropdown: displays user role, links to Editor & Admin Console, and signs out.
 */
export function UserMenu({ user, extraInfo, extraItems }: UserMenuProps) {
  const t = useT()
  const workspaceType = useWorkspaceType()
  const { error: notifyError } = useNotification()
  const [open, setOpen] = useState(false)
  const [loggingOut, setLoggingOut] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onPointerDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  async function handleLogout() {
    if (loggingOut) return
    setLoggingOut(true)
    try {
      const res = await fetch('/api/auth/logout', { method: 'POST' })
      if (!res.ok) {
        notifyError(`HTTP ${res.status}`)
        return
      }
      window.location.href = '/login'
    } catch (err) {
      notifyError(err instanceof Error ? err.message : 'Network error')
    } finally {
      setLoggingOut(false)
    }
  }

  const badgeLabel = workspaceType === 'personal' ? 'personal' : user.role

  return (
    <div ref={rootRef} className="relative inline-flex">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-label={user.username}
        aria-haspopup="menu"
        aria-expanded={open}
        title={`${user.username} (${badgeLabel})`}
        className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-md border border-transparent text-[var(--mm-ink-muted)] transition-colors hover:bg-[var(--mm-hover)] hover:text-[var(--mm-ink-strong)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--mm-accent)]"
      >
        {user.avatarUrl ? <img src={user.avatarUrl} alt={user.username} className="h-5 w-5 rounded-full object-cover" /> : <LuUser className="h-4 w-4" aria-hidden="true" />}
      </button>

      {open ? (
        <div
          role="menu"
          aria-label={user.username}
          className="absolute right-0 top-full z-[70] mt-2 w-56 overflow-hidden rounded-lg border border-[var(--mm-border)] bg-[var(--mm-surface)] shadow-xl"
          style={{ boxShadow: 'var(--mm-shadow)' }}
        >
          <div className="border-b border-[var(--mm-border-subtle)] bg-[var(--mm-surface-2)]/50 px-3 py-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-xs font-semibold text-[var(--mm-ink-strong)]">{user.username}</span>
              <span
                className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium uppercase leading-none ${
                  workspaceType === 'personal' || user.role === 'admin'
                    ? 'bg-[var(--mm-accent-soft)] text-[var(--mm-accent-text)]'
                    : 'bg-[var(--mm-surface-2)] text-[var(--mm-ink-muted)]'
                }`}
              >
                {badgeLabel}
              </span>
            </div>
            {user.email ? <div className="mt-0.5 truncate text-[11px] text-[var(--mm-ink-muted)]">{user.email}</div> : null}
          </div>

          {extraInfo ? <div className="border-b border-[var(--mm-border-subtle)] px-3 py-2 text-[11px] text-[var(--mm-ink-muted)]">{extraInfo}</div> : null}

          <div className="p-1">
            <Link
              href="/editor"
              role="menuitem"
              onClick={() => setOpen(false)}
              className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-xs text-[var(--mm-ink)] transition-colors hover:bg-[var(--mm-hover)]"
            >
              <LuCode className="h-3.5 w-3.5 shrink-0 text-[var(--mm-ink-muted)]" aria-hidden="true" />
              <span>{t('admin.openWorkbench')}</span>
            </Link>

            <Link
              href="/settings/rules"
              role="menuitem"
              onClick={() => setOpen(false)}
              className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-xs text-[var(--mm-ink)] transition-colors hover:bg-[var(--mm-hover)]"
            >
              <LuSettings className="h-3.5 w-3.5 shrink-0 text-[var(--mm-ink-muted)]" aria-hidden="true" />
              <span>{t('editor.settings')}</span>
            </Link>

            <Link
              href="/logs"
              role="menuitem"
              onClick={() => setOpen(false)}
              className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-xs text-[var(--mm-ink)] transition-colors hover:bg-[var(--mm-hover)]"
            >
              <LuScrollText className="h-3.5 w-3.5 shrink-0 text-[var(--mm-ink-muted)]" aria-hidden="true" />
              <span>{t('nav.logs')}</span>
            </Link>

            {workspaceType === 'team' && user.role === 'admin' ? (
              <Link
                href="/admin/models"
                role="menuitem"
                onClick={() => setOpen(false)}
                className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-xs text-[var(--mm-ink)] transition-colors hover:bg-[var(--mm-hover)]"
              >
                <LuShieldCheck className="h-3.5 w-3.5 shrink-0 text-[var(--mm-ink-muted)]" aria-hidden="true" />
                <span>{t('admin.openAdmin')}</span>
              </Link>
            ) : null}
          </div>

          {extraItems ? <div className="border-t border-[var(--mm-border-subtle)] p-1">{extraItems}</div> : null}

          <div className="border-t border-[var(--mm-border-subtle)] p-1">
            <button
              type="button"
              role="menuitem"
              disabled={loggingOut}
              onClick={() => void handleLogout()}
              className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-xs text-[var(--mm-danger-text)] transition-colors hover:bg-[var(--mm-danger-bg)] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <LuLogOut className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{loggingOut ? t('admin.signingOut') : t('admin.signOut')}</span>
            </button>
          </div>
        </div>
      ) : null}
    </div>
  )
}
