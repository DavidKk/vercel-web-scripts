'use client'

import { useEffect, useState } from 'react'

import { useT } from '@/components/i18n/LocaleProvider'
import { useNotification } from '@/components/Notification'
import { Button, Input, Select } from '@/components/ui'
import { DEFAULT_WORKSPACE_REPO_NAME, type GitHubRepoOwnerOption } from '@/services/git/githubRepo'
import type { WorkspaceType } from '@/shared/sync/extension-settings'

export interface CreateRepoConfirmInput {
  /** Selected GitHub user or organization owner */
  owner: GitHubRepoOwnerOption
  /** Target repository name */
  repoName: string
  /** True for private repository, false for public repository */
  isPrivate: boolean
}

interface CreateRepoDialogProps {
  open: boolean
  busy: boolean
  onClose: () => void
  onConfirm: (input: CreateRepoConfirmInput) => void
}

const REPO_NAME_PATTERN = /^[a-zA-Z0-9._-]{1,100}$/

/**
 * Modal dialog allowing the user to create a MagickMonkey workspace repository
 * (with custom repository name and public/private visibility) under their personal GitHub account or an accessible organization.
 * @param props Modal open/busy state and confirm/close callbacks
 * @returns Dialog element or null when closed
 */
export function CreateRepoDialog({ open, busy, onClose, onConfirm }: CreateRepoDialogProps) {
  const t = useT()
  const { error: notifyError, warning: notifyWarning } = useNotification()
  const [owners, setOwners] = useState<GitHubRepoOwnerOption[]>([])
  const [workspaceType, setWorkspaceType] = useState<WorkspaceType>('personal')
  const [loading, setLoading] = useState(false)
  const [selectedLogin, setSelectedLogin] = useState('')
  const [repoName, setRepoName] = useState(DEFAULT_WORKSPACE_REPO_NAME)
  const [isPrivate, setIsPrivate] = useState(true)

  useEffect(() => {
    if (!open) return
    let cancelled = false
    setLoading(true)
    fetch('/api/admin/git/owners', { cache: 'no-store' })
      .then((res) => res.json().then((json) => ({ ok: res.ok, status: res.status, json })))
      .then(({ ok, status, json }) => {
        if (cancelled) return
        if (!ok || !Array.isArray(json?.data?.owners)) {
          notifyError(json?.message || `HTTP ${status}`)
          return
        }
        const wsType: WorkspaceType = json?.data?.workspaceType === 'team' ? 'team' : 'personal'
        setWorkspaceType(wsType)
        const list = json.data.owners as GitHubRepoOwnerOption[]
        setOwners(list)
        setSelectedLogin((prev) => {
          if (prev && list.some((o) => o.login === prev)) return prev
          const preferred = wsType === 'team' ? list.find((o) => o.type === 'org') : list.find((o) => o.type === 'user')
          return (preferred ?? list[0])?.login || ''
        })
      })
      .catch((err) => {
        if (!cancelled) {
          notifyError(err instanceof Error ? err.message : 'Network error')
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [open, notifyError])

  useEffect(() => {
    if (!open) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [open, busy, onClose])

  if (!open) return null

  const selectedOwner = owners.find((o) => o.login === selectedLogin) ?? null
  const ownerMismatchWarning =
    selectedOwner && workspaceType === 'personal' && selectedOwner.type === 'org'
      ? t('admin.createRepoOrgWarnOnPersonal')
      : selectedOwner && workspaceType === 'team' && selectedOwner.type === 'user'
        ? t('admin.createRepoPersonalWarnOnTeam')
        : null

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!selectedOwner) {
      notifyWarning(t('admin.selectOwnerFirst'))
      return
    }
    const trimmedName = repoName.trim()
    if (!trimmedName || !REPO_NAME_PATTERN.test(trimmedName) || trimmedName === '.' || trimmedName === '..') {
      notifyWarning('Invalid repository name (use letters, numbers, ., _, or -).')
      return
    }
    onConfirm({ owner: selectedOwner, repoName: trimmedName, isPrivate })
  }

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/55 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose()
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-workspace-dialog-title"
    >
      <div className="w-full max-w-md rounded-xl border border-[var(--mm-border)] bg-[var(--mm-surface)] text-[var(--mm-ink)] shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="border-b border-[var(--mm-border)] px-5 py-4">
          <h2 id="create-workspace-dialog-title" className="text-sm font-semibold text-[var(--mm-ink-strong)]">
            {t('admin.createRepoModalTitle')}
          </h2>
          <p className="mt-1 text-xs text-[var(--mm-ink-muted)]">{t('admin.createRepoModalDesc')}</p>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="space-y-4 px-5 py-4">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[var(--mm-ink-strong)]">{t('admin.createRepoOwnerLabel')}</label>
              <Select<string>
                value={selectedLogin}
                ariaLabel={t('admin.createRepoOwnerLabel')}
                placeholder={loading ? t('admin.loadingOwners') : t('admin.createRepoOwnerPlaceholder')}
                disabled={busy || loading}
                disabledReason={busy ? t('admin.waitPending') : loading ? t('admin.loadingOwners') : undefined}
                emptyText={t('admin.noOwnersFound')}
                searchable={owners.length > 5}
                onChange={(val) => setSelectedLogin(val)}
                options={owners.map((owner) => ({
                  value: owner.login,
                  label: owner.login,
                  badge: owner.type === 'org' ? t('admin.createRepoOwnerOrgBadge') : t('admin.createRepoOwnerUserBadge'),
                  badgeTone: owner.type === 'org' ? 'success' : 'neutral',
                  description: owner.description,
                }))}
              />
              <p className="text-[11px] text-[var(--mm-ink-muted)]">{t('admin.createRepoOwnerDesc')}</p>
              {ownerMismatchWarning ? (
                <div
                  className="rounded-md border px-3 py-2 text-[11px] leading-snug"
                  style={{ borderColor: 'var(--mm-warning-border)', backgroundColor: 'var(--mm-warning-bg)', color: 'var(--mm-warning-text)' }}
                >
                  {ownerMismatchWarning}
                </div>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[var(--mm-ink-strong)]">{t('admin.createRepoNameLabel')}</label>
              <Input
                type="text"
                value={repoName}
                disabled={busy}
                placeholder={DEFAULT_WORKSPACE_REPO_NAME}
                onChange={(e) => setRepoName(e.target.value)}
                className="font-mono"
                aria-label={t('admin.createRepoNameLabel')}
              />
              <p className="text-[11px] text-[var(--mm-ink-muted)]">{t('admin.createRepoNameDesc')}</p>
            </div>

            <div className="space-y-1.5">
              <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Visibility">
                <button
                  type="button"
                  role="radio"
                  aria-checked={isPrivate}
                  disabled={busy}
                  onClick={() => setIsPrivate(true)}
                  className={`rounded-md border px-3 py-2 text-xs font-medium transition-colors ${
                    isPrivate
                      ? 'border-[var(--mm-accent)] bg-[var(--mm-accent-soft)] text-[var(--mm-accent-text)]'
                      : 'border-[var(--mm-border)] bg-[var(--mm-surface-2)] text-[var(--mm-ink-muted)] hover:bg-[var(--mm-hover)]'
                  }`}
                >
                  {t('admin.repoPrivateBadge')}
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={!isPrivate}
                  disabled={busy}
                  onClick={() => setIsPrivate(false)}
                  className={`rounded-md border px-3 py-2 text-xs font-medium transition-colors ${
                    !isPrivate
                      ? 'border-[var(--mm-accent)] bg-[var(--mm-accent-soft)] text-[var(--mm-accent-text)]'
                      : 'border-[var(--mm-border)] bg-[var(--mm-surface-2)] text-[var(--mm-ink-muted)] hover:bg-[var(--mm-hover)]'
                  }`}
                >
                  {t('admin.repoPublicBadge')}
                </button>
              </div>
              {!isPrivate ? (
                <div
                  className="rounded-md border px-3 py-2 text-[11px] leading-snug"
                  style={{ borderColor: 'var(--mm-warning-border)', backgroundColor: 'var(--mm-warning-bg)', color: 'var(--mm-warning-text)' }}
                >
                  {t('admin.publicRepoConfirmDesc')}
                </div>
              ) : null}
            </div>
          </div>

          <div className="flex items-center justify-end gap-2.5 border-t border-[var(--mm-border)] px-5 py-3.5">
            <Button variant="secondary" disabled={busy} disabledReason={busy ? t('admin.waitPending') : undefined} onClick={onClose}>
              {t('admin.cancel')}
            </Button>
            <Button
              type="submit"
              disabled={busy || loading || !selectedOwner}
              disabledReason={busy ? t('admin.saving') : loading ? t('admin.loadingOwners') : !selectedOwner ? t('admin.selectOwnerFirst') : undefined}
            >
              {busy ? t('admin.saving') : t('admin.createRepoConfirmBtn')}
            </Button>
          </div>
        </form>
      </div>
    </div>
  )
}
