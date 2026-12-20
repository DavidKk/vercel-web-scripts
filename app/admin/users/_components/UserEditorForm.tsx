'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { LuArrowLeft, LuLoaderCircle, LuSave } from 'react-icons/lu'

import { useT } from '@/components/i18n/LocaleProvider'
import { useNotification } from '@/components/Notification'
import { Button, Input, Select } from '@/components/ui'
import type { DbUser, UserRole, UserStatus } from '@/services/turso/users'

import { AdminPageFrame } from '../../_components/AdminPageFrame'

interface UserEditorFormProps {
  mode: 'create' | 'edit'
  currentUserId: string
  initialUser?: DbUser | null
}

/**
 * Shared create/edit detail form for `/admin/users/new` and `/admin/users/[id]`,
 * aligned with YGGIT AdminTeamUserEditor (left-right settings card rows).
 */
export function UserEditorForm({ mode, currentUserId, initialUser }: UserEditorFormProps) {
  const t = useT()
  const router = useRouter()
  const { error: notifyError, success: notifySuccess } = useNotification()
  const isCreate = mode === 'create'
  const isSelf = !isCreate && Boolean(initialUser && initialUser.id === currentUserId)

  const [username, setUsername] = useState(initialUser?.username ?? '')
  const [email, setEmail] = useState(initialUser?.email ?? '')
  const [signetSub, setSignetSub] = useState(initialUser?.signetSub ?? '')
  const [password, setPassword] = useState('')
  const [role, setRole] = useState<UserRole>(initialUser?.role ?? 'user')
  const [status, setStatus] = useState<UserStatus>(initialUser?.status ?? 'active')
  const [saving, setSaving] = useState(false)

  if (!isCreate && !initialUser) {
    return (
      <AdminPageFrame titleKey="admin.userEditTitle" subtitleKey="admin.userEditSubtitle" backHref="/admin/users">
        <section className="rounded-lg border border-[var(--mm-border)] bg-[var(--mm-surface)] p-6 space-y-4">
          <p className="text-sm text-[var(--mm-ink-muted)]">{t('admin.userNotFound')}</p>
          <Link
            href="/admin/users"
            className="box-border inline-flex h-9 items-center gap-1.5 rounded-md border border-[var(--mm-border)] bg-[var(--mm-surface-2)] px-3.5 text-xs font-medium text-[var(--mm-ink)] transition-colors hover:border-[var(--mm-border-hover)] hover:bg-[var(--mm-hover)]"
          >
            <LuArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t('admin.backToUsers')}</span>
          </Link>
        </section>
      </AdminPageFrame>
    )
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (saving) return
    setSaving(true)
    try {
      const res = isCreate
        ? await fetch('/api/admin/users', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              username: username.trim(),
              email: email.trim() || undefined,
              role,
              password: password.trim() || undefined,
              signetSub: signetSub.trim() || undefined,
            }),
          })
        : await fetch(`/api/admin/users/${encodeURIComponent(initialUser!.id)}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              email: email.trim() || null,
              signetSub: signetSub.trim() || null,
              ...(isSelf ? {} : { role, status }),
              ...(password.trim() ? { password: password.trim() } : {}),
            }),
          })

      const json = (await res.json().catch(() => null)) as { message?: string } | null
      if (!res.ok) {
        notifyError(json?.message || `HTTP ${res.status}`)
        return
      }
      notifySuccess(json?.message || (isCreate ? t('admin.addUserBtn') : t('admin.saveUserBtn')))
      router.push('/admin/users')
      router.refresh()
    } catch (err) {
      notifyError(err instanceof Error ? err.message : 'Network error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <AdminPageFrame
      titleKey={isCreate ? 'admin.userNewTitle' : 'admin.userEditTitle'}
      subtitleKey={isCreate ? 'admin.userNewSubtitle' : 'admin.userEditSubtitle'}
      backHref="/admin/users"
    >
      <section className="rounded-lg border border-[var(--mm-border)] bg-[var(--mm-surface)] p-5">
        <form onSubmit={(e) => void handleSubmit(e)} className="divide-y divide-[var(--mm-border-subtle)]">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 py-3.5 first:pt-0">
            <div className="min-w-0">
              <div className="text-xs font-medium text-[var(--mm-ink-strong)]">
                {t('admin.username')} {isCreate ? <span className="text-[var(--mm-danger-text)]">*</span> : null}
              </div>
              <p className="mt-0.5 text-[11px] text-[var(--mm-ink-muted)]">{isCreate ? 'alice' : t('admin.usernameImmutableReason')}</p>
            </div>
            <div className="w-full sm:w-80 shrink-0">
              <Input
                type="text"
                required={isCreate}
                disabled={!isCreate}
                disabledReason={!isCreate ? t('admin.usernameImmutableReason') : undefined}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="alice"
                className="font-mono"
              />
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 py-3.5">
            <div className="min-w-0">
              <div className="text-xs font-medium text-[var(--mm-ink-strong)]">{t('admin.email')}</div>
              <p className="mt-0.5 text-[11px] text-[var(--mm-ink-muted)]">{t('admin.optional')}</p>
            </div>
            <div className="w-full sm:w-80 shrink-0">
              <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="alice@example.com" />
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 py-3.5">
            <div className="min-w-0">
              <div className="text-xs font-medium text-[var(--mm-ink-strong)]">{t('admin.signetSub')}</div>
              <p className="mt-0.5 text-[11px] text-[var(--mm-ink-muted)]">{t('admin.ssoSubtitle')}</p>
            </div>
            <div className="w-full sm:w-80 shrink-0">
              <Input type="text" value={signetSub} onChange={(e) => setSignetSub(e.target.value)} placeholder={t('admin.optional')} className="font-mono" />
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 py-3.5">
            <div className="min-w-0">
              <div className="text-xs font-medium text-[var(--mm-ink-strong)]">{t('admin.password')}</div>
              <p className="mt-0.5 text-[11px] text-[var(--mm-ink-muted)]">{isCreate ? t('admin.min8Chars') : t('admin.passwordKeepHint')}</p>
            </div>
            <div className="w-full sm:w-80 shrink-0">
              <Input
                type="password"
                minLength={8}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={isCreate ? t('admin.min8Chars') : t('admin.optional')}
              />
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 py-3.5">
            <div className="min-w-0">
              <div className="text-xs font-medium text-[var(--mm-ink-strong)]">{t('admin.role')}</div>
              <p className="mt-0.5 text-[11px] text-[var(--mm-ink-muted)]">user / admin</p>
            </div>
            <div className="w-full sm:w-80 shrink-0">
              <Select<UserRole>
                value={role}
                ariaLabel={t('admin.role')}
                disabled={isSelf}
                disabledReason={isSelf ? t('admin.roleSelfDisabled') : undefined}
                onChange={(val) => setRole(val)}
                options={[
                  { value: 'user', label: 'user' },
                  { value: 'admin', label: 'admin' },
                ]}
              />
            </div>
          </div>

          {!isCreate ? (
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 py-3.5">
              <div className="min-w-0">
                <div className="text-xs font-medium text-[var(--mm-ink-strong)]">{t('admin.status')}</div>
                <p className="mt-0.5 text-[11px] text-[var(--mm-ink-muted)]">active / disabled</p>
              </div>
              <div className="w-full sm:w-80 shrink-0">
                <Select<UserStatus>
                  value={status}
                  ariaLabel={t('admin.status')}
                  disabled={isSelf}
                  disabledReason={isSelf ? t('admin.disableSelfDisabled') : undefined}
                  onChange={(val) => setStatus(val)}
                  options={[
                    { value: 'active', label: 'active' },
                    { value: 'disabled', label: 'disabled' },
                  ]}
                />
              </div>
            </div>
          ) : null}

          <div className="flex items-center justify-between gap-2.5 pt-4">
            <Link
              href="/admin/users"
              className="box-border inline-flex h-9 items-center gap-1.5 rounded-md border border-[var(--mm-border)] bg-[var(--mm-surface-2)] px-3.5 text-xs font-medium text-[var(--mm-ink)] transition-colors hover:border-[var(--mm-border-hover)] hover:bg-[var(--mm-hover)]"
            >
              <LuArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t('admin.backToUsers')}</span>
            </Link>
            <div className="flex items-center gap-2.5">
              <Button
                type="submit"
                disabled={saving || (isCreate && !username.trim())}
                disabledReason={saving ? t('admin.waitPending') : isCreate && !username.trim() ? `${t('admin.username')} *` : undefined}
              >
                {saving ? <LuLoaderCircle className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden="true" /> : <LuSave className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                <span>{saving ? (isCreate ? t('admin.addingBtn') : t('admin.savingUserBtn')) : isCreate ? t('admin.addUserBtn') : t('admin.saveUserBtn')}</span>
              </Button>
            </div>
          </div>
        </form>
      </section>
    </AdminPageFrame>
  )
}
