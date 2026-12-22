'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useRef, useState } from 'react'
import { LuPencil, LuShieldCheck, LuShieldOff, LuUser, LuUserCheck, LuUserX } from 'react-icons/lu'

import { useT } from '@/components/i18n/LocaleProvider'
import { useNotification } from '@/components/Notification'
import { Tooltip } from '@/components/Tooltip'
import { Button, CardList } from '@/components/ui'
import { usePageWebMcp } from '@/initializer/webmcp'
import type { DbUser } from '@/services/turso/users'

import { AdminPageFrame } from '../_components/AdminPageFrame'
import { LocalTime } from '../_components/LocalTime'

interface UsersPanelProps {
  currentUserId: string
  initialUsers: DbUser[]
}

/**
 * Admin accounts list card (`/admin/users`) modeled after YGGIT AdminTeamUsersPanel:
 * top-right Add button links to `/admin/users/new`; row actions are icon + tooltip only.
 */
export function UsersPanel({ currentUserId, initialUsers }: UsersPanelProps) {
  const t = useT()
  const router = useRouter()
  const { error: notifyError, success: notifySuccess } = useNotification()
  const [users, setUsers] = useState<DbUser[]>(initialUsers)
  const [query, setQuery] = useState('')
  const [busyId, setBusyId] = useState<string | null>(null)

  const trimmedQuery = query.trim().toLowerCase()
  const filteredUsers = trimmedQuery ? users.filter((u) => `${u.username} ${u.email ?? ''} ${u.role}`.toLowerCase().includes(trimmedQuery)) : users

  const webMcpRef = useRef<{
    users: DbUser[]
    setQuery: (q: string) => void
    refresh: () => Promise<void>
    navigate: (href: string) => void
  } | null>(null)
  webMcpRef.current = {
    users,
    setQuery,
    refresh: refreshUsers,
    navigate: (href) => router.push(href),
  }
  usePageWebMcp('users-list', () => [
    {
      name: 'mm_users_list',
      description: 'List admin/workspace user accounts.',
      annotations: { readOnlyHint: true },
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      execute() {
        const ctx = webMcpRef.current
        if (!ctx) return { ok: false, error: 'Users page inactive.' }
        return {
          ok: true,
          count: ctx.users.length,
          users: ctx.users.map((u) => ({ id: u.id, username: u.username, email: u.email, role: u.role, status: u.status })),
        }
      },
    },
    {
      name: 'mm_users_search',
      description: 'Filter the user accounts list by query text.',
      inputSchema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'], additionalProperties: false },
      execute(raw) {
        const ctx = webMcpRef.current
        if (!ctx) return { ok: false, error: 'Users page inactive.' }
        const next = typeof raw?.query === 'string' ? raw.query : ''
        ctx.setQuery(next)
        return { ok: true, query: next }
      },
    },
    {
      name: 'mm_users_refresh',
      description: 'Reload user accounts from server.',
      annotations: { readOnlyHint: true },
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      async execute() {
        const ctx = webMcpRef.current
        if (!ctx) return { ok: false, error: 'Users page inactive.' }
        await ctx.refresh()
        return { ok: true }
      },
    },
    {
      name: 'mm_users_navigate',
      description: 'Navigate to create a new user or edit an existing user by id.',
      inputSchema: { type: 'object', properties: { id: { type: 'string' } }, additionalProperties: false },
      execute(raw) {
        const ctx = webMcpRef.current
        if (!ctx) return { ok: false, error: 'Users page inactive.' }
        const id = typeof raw?.id === 'string' && raw.id.trim() ? raw.id.trim() : ''
        const href = id ? `/admin/users/${encodeURIComponent(id)}` : '/admin/users/new'
        ctx.navigate(href)
        return { ok: true, href }
      },
    },
  ])

  async function refreshUsers() {
    const res = await fetch('/api/admin/users', { cache: 'no-store' })
    const json = (await res.json().catch(() => null)) as { data?: { users?: DbUser[] } } | null
    if (res.ok && Array.isArray(json?.data?.users)) {
      setUsers(json.data.users)
    }
  }

  async function handlePatchUser(id: string, patch: { role?: 'admin' | 'user'; status?: 'active' | 'disabled' }) {
    setBusyId(id)
    try {
      const res = await fetch(`/api/admin/users/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      })
      const json = (await res.json().catch(() => null)) as { message?: string } | null
      if (!res.ok) {
        notifyError(json?.message || `HTTP ${res.status}`)
        return
      }
      notifySuccess(json?.message || 'OK')
      await refreshUsers()
    } catch (err) {
      notifyError(err instanceof Error ? err.message : 'Network error')
    } finally {
      setBusyId(null)
    }
  }

  return (
    <AdminPageFrame titleKey="admin.usersTitle" subtitleKey="admin.usersSubtitle">
      <CardList
        title={t('admin.accountsCount')}
        description={t('admin.accountsCardDesc')}
        count={filteredUsers.length}
        searchValue={query}
        onSearchChange={setQuery}
        searchPlaceholder={t('common.search')}
        addAction={{ href: '/admin/users/new', label: t('admin.addUserBtn') }}
        isEmpty={filteredUsers.length === 0}
        emptyTitle={trimmedQuery ? t('common.noData') : t('admin.noUsersYet')}
      >
        {filteredUsers.map((u) => {
          const isSelf = u.id === currentUserId
          const busy = busyId === u.id
          const roleLabel = u.role === 'admin' ? t('admin.demote') : t('admin.makeAdmin')
          const roleTooltip = isSelf ? t('admin.roleSelfDisabled') : busy ? t('admin.updatingUser') : roleLabel
          const statusLabel = u.status === 'active' ? t('admin.disable') : t('admin.enable')
          const statusTooltip = isSelf ? t('admin.disableSelfDisabled') : busy ? t('admin.updatingUser') : statusLabel

          return (
            <li key={u.id} className="flex items-center justify-between gap-3 px-3 py-2.5 transition-colors hover:bg-[var(--mm-hover)]/50">
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[var(--mm-border)] bg-[var(--mm-surface)] text-[var(--mm-ink-muted)]">
                  <LuUser className="h-4 w-4" aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href={`/admin/users/${encodeURIComponent(u.id)}`}
                      className="truncate text-xs font-semibold text-[var(--mm-ink-strong)] transition-colors hover:text-[var(--mm-accent-text)]"
                    >
                      {u.username}
                    </Link>
                    {isSelf ? <span className="text-[10px] font-medium text-[var(--mm-accent-text)]">{t('admin.youTag')}</span> : null}
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-medium uppercase leading-none ${
                        u.role === 'admin' ? 'bg-[var(--mm-accent-soft)] text-[var(--mm-accent-text)]' : 'bg-[var(--mm-surface-2)] text-[var(--mm-ink-muted)]'
                      }`}
                    >
                      {u.role}
                    </span>
                    <span
                      className="rounded px-1.5 py-0.5 text-[10px] font-medium uppercase leading-none"
                      style={{
                        backgroundColor: u.status === 'active' ? 'var(--mm-success-bg)' : 'var(--mm-danger-bg)',
                        color: u.status === 'active' ? 'var(--mm-success-text)' : 'var(--mm-danger-text)',
                      }}
                    >
                      {u.status}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[var(--mm-ink-muted)]">
                    <span className="truncate">{u.email || '—'}</span>
                    <span className="text-[var(--mm-ink-subtle)]">·</span>
                    <span>{u.signetSub ? `Signet: ${u.signetSub}` : 'No Signet'}</span>
                    <span className="text-[var(--mm-ink-subtle)]">·</span>
                    <span>{u.hasPassword ? 'Password' : 'SSO only'}</span>
                    <span className="text-[var(--mm-ink-subtle)]">·</span>
                    <span>
                      {t('admin.lastLogin')}: <LocalTime ts={u.lastLoginAt} />
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1">
                <Tooltip content={t('admin.editUser')} placement="top">
                  <Link
                    href={`/admin/users/${encodeURIComponent(u.id)}`}
                    aria-label={t('admin.editUser')}
                    className="box-border inline-flex h-8 w-8 items-center justify-center rounded-md border border-transparent text-[var(--mm-ink-muted)] transition-colors hover:border-[var(--mm-border)] hover:bg-[var(--mm-hover)] hover:text-[var(--mm-ink-strong)]"
                  >
                    <LuPencil className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                </Tooltip>

                {!isSelf && !busy ? (
                  <Tooltip content={roleTooltip} placement="top">
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={roleLabel}
                      className="w-8 px-0"
                      onClick={() => void handlePatchUser(u.id, { role: u.role === 'admin' ? 'user' : 'admin' })}
                    >
                      {u.role === 'admin' ? <LuShieldOff className="h-3.5 w-3.5" aria-hidden="true" /> : <LuShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />}
                    </Button>
                  </Tooltip>
                ) : (
                  <Button variant="ghost" size="sm" aria-label={roleLabel} disabled disabledReason={roleTooltip} className="w-8 px-0">
                    {u.role === 'admin' ? <LuShieldOff className="h-3.5 w-3.5" aria-hidden="true" /> : <LuShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />}
                  </Button>
                )}

                {!isSelf && !busy ? (
                  <Tooltip content={statusTooltip} placement="top">
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={statusLabel}
                      className="w-8 px-0"
                      onClick={() => void handlePatchUser(u.id, { status: u.status === 'active' ? 'disabled' : 'active' })}
                    >
                      {u.status === 'active' ? <LuUserX className="h-3.5 w-3.5" aria-hidden="true" /> : <LuUserCheck className="h-3.5 w-3.5" aria-hidden="true" />}
                    </Button>
                  </Tooltip>
                ) : (
                  <Button variant="ghost" size="sm" aria-label={statusLabel} disabled disabledReason={statusTooltip} className="w-8 px-0">
                    {u.status === 'active' ? <LuUserX className="h-3.5 w-3.5" aria-hidden="true" /> : <LuUserCheck className="h-3.5 w-3.5" aria-hidden="true" />}
                  </Button>
                )}
              </div>
            </li>
          )
        })}
      </CardList>
    </AdminPageFrame>
  )
}
