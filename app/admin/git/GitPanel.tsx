'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { LuFolderGit2, LuGitBranch, LuLink, LuLoaderCircle, LuRefreshCw, LuUnlink } from 'react-icons/lu'

import { ConfirmDialog } from '@/components/ConfirmDialog'
import { type DebugRegistration, useDebugMenuRegistration } from '@/components/debug'
import { useT } from '@/components/i18n/LocaleProvider'
import { useNotification } from '@/components/Notification'
import { Button, Combobox, Select } from '@/components/ui'
import { usePageWebMcp } from '@/initializer/webmcp'
import type { GitHubBranchItem, GitHubUserRepoItem } from '@/services/git/githubRepo'
import type { PublicGitConnection } from '@/services/turso/gitConnections'
import { sortByWorkspaceType, type WorkspaceType } from '@/shared/sync/extension-settings'

import { AdminPageFrame } from '../_components/AdminPageFrame'
import { type CreateRepoConfirmInput, CreateRepoDialog } from './CreateRepoDialog'

interface GitPanelProps {
  initialGitConnection: PublicGitConnection | null
  defaultWorkspaceBranch: string
  githubOAuthConfigured: boolean
}

/**
 * GitHub OAuth connection and workspace repository binding panel (`/admin/git`).
 */
export function GitPanel({ initialGitConnection, defaultWorkspaceBranch, githubOAuthConfigured }: GitPanelProps) {
  const t = useT()
  const notification = useNotification()
  const urlFeedbackShownRef = useRef(false)
  const [gitConn, setGitConn] = useState<PublicGitConnection | null>(initialGitConnection)
  const [repoOptions, setRepoOptions] = useState<GitHubUserRepoItem[]>([])
  const [loadingRepos, setLoadingRepos] = useState(false)
  const [selectedRepoKey, setSelectedRepoKey] = useState(
    initialGitConnection?.repoOwner && initialGitConnection?.repoName ? `${initialGitConnection.repoOwner}/${initialGitConnection.repoName}` : ''
  )
  const [repoBranch, setRepoBranch] = useState(initialGitConnection?.defaultBranch || defaultWorkspaceBranch)
  const [branchOptions, setBranchOptions] = useState<GitHubBranchItem[]>([])
  const [loadingBranches, setLoadingBranches] = useState(false)
  const [savingGit, setSavingGit] = useState(false)
  const [syncingGit, setSyncingGit] = useState(false)
  const [creatingRepo, setCreatingRepo] = useState(false)
  const [createDialogOpen, setCreateDialogOpen] = useState(false)
  const [debugUnauthorized, setDebugUnauthorized] = useState(false)
  const [workspaceType, setWorkspaceType] = useState<WorkspaceType>('personal')
  const [pendingBindConfirm, setPendingBindConfirm] = useState<{
    repoOwner: string
    repoName: string
    fullName: string
    requiresConfirmPublic: boolean
    requiresConfirmOrg: boolean
    requiresConfirmPersonal: boolean
  } | null>(null)
  const isAuthorized = !debugUnauthorized && Boolean(gitConn?.hasAccessToken)
  const boundRepoFullName = gitConn?.repoOwner && gitConn?.repoName ? `${gitConn.repoOwner}/${gitConn.repoName}` : ''
  const isBound = isAuthorized && Boolean(boundRepoFullName)

  const gitWebMcpRef = useRef<{ isAuthorized: boolean; isBound: boolean; repo: string; branch: string; workspaceType: WorkspaceType; openCreateDialog: () => void } | null>(null)
  gitWebMcpRef.current = {
    isAuthorized,
    isBound,
    repo: boundRepoFullName,
    branch: gitConn?.defaultBranch || repoBranch,
    workspaceType,
    openCreateDialog: () => setCreateDialogOpen(true),
  }
  usePageWebMcp('git-settings', () => [
    {
      name: 'mm_git_get_status',
      description: 'Read current GitHub repository connection status, bound repo, branch, and workspace type.',
      annotations: { readOnlyHint: true },
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      execute() {
        const ctx = gitWebMcpRef.current
        if (!ctx) return { ok: false, error: 'Git settings page inactive.' }
        return { ok: true, isAuthorized: ctx.isAuthorized, isBound: ctx.isBound, repo: ctx.repo || null, branch: ctx.branch, workspaceType: ctx.workspaceType }
      },
    },
    {
      name: 'mm_git_open_create_repo',
      description: 'Open the create private workspace repository dialog.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      execute() {
        const ctx = gitWebMcpRef.current
        if (!ctx) return { ok: false, error: 'Git settings page inactive.' }
        if (!ctx.isAuthorized) return { ok: false, error: 'GitHub is not authorized yet.' }
        ctx.openCreateDialog()
        return { ok: true }
      },
    },
  ])

  const debugEntry = useMemo<DebugRegistration | null>(() => {
    if (process.env.NODE_ENV !== 'development') return null
    return {
      id: 'admin-git',
      order: 10,
      title: t('admin.gitDebugTitle'),
      actions: [
        {
          id: 'simulate-unauthorized',
          label: t('admin.gitDebugSimulateUnconnected'),
          active: debugUnauthorized,
          run: () => setDebugUnauthorized((prev) => !prev),
        },
      ],
    }
  }, [debugUnauthorized, t])

  useDebugMenuRegistration(debugEntry)

  useEffect(() => {
    if (typeof window === 'undefined' || urlFeedbackShownRef.current) return
    const params = new URLSearchParams(window.location.search)
    const ghStatus = params.get('github')
    const ghErr = params.get('github_error')
    if (ghStatus === 'connected') {
      urlFeedbackShownRef.current = true
      notification.success(t('admin.authorizedPickRepo'))
    } else if (ghErr) {
      urlFeedbackShownRef.current = true
      notification.error(`GitHub OAuth failed: ${ghErr}`)
    }
  }, [notification, t])

  useEffect(() => {
    // When a repository is already bound, display it directly without fetching GitHub lists.
    if (!gitConn?.hasAccessToken || isBound || repoOptions.length > 0 || loadingRepos) {
      return
    }
    setLoadingRepos(true)
    fetch('/api/admin/git/repos', { cache: 'no-store' })
      .then((res) => res.json().then((json) => ({ ok: res.ok, json })))
      .then(({ ok, json }) => {
        if (ok && Array.isArray(json?.data?.repos)) {
          if (json.data.workspaceType === 'personal' || json.data.workspaceType === 'team') {
            setWorkspaceType(json.data.workspaceType)
          }
          const repos = json.data.repos as GitHubUserRepoItem[]
          setRepoOptions(repos)
          setSelectedRepoKey((prev) => {
            if (prev) return prev
            const defaultRepo = repos.find((r) => r.name === 'magickmonkey-workspace' && r.isPrivate) ?? repos.find((r) => r.name === 'magickmonkey-workspace')
            if (defaultRepo) {
              setRepoBranch(defaultRepo.defaultBranch || defaultWorkspaceBranch)
              return defaultRepo.fullName
            }
            return prev
          })
        }
      })
      .catch(() => {})
      .finally(() => setLoadingRepos(false))
  }, [gitConn?.hasAccessToken, isBound, repoOptions.length, loadingRepos, defaultWorkspaceBranch])

  async function loadBranchesForRepo(fullName: string) {
    if (!fullName.includes('/')) {
      setBranchOptions([])
      return
    }
    const [owner, repo] = fullName.split('/')
    setLoadingBranches(true)
    try {
      const res = await fetch(`/api/admin/git/branches?owner=${encodeURIComponent(owner)}&repo=${encodeURIComponent(repo)}`, { cache: 'no-store' })
      const json = (await res.json().catch(() => null)) as { data?: { branches?: GitHubBranchItem[] } } | null
      if (res.ok && Array.isArray(json?.data?.branches)) {
        setBranchOptions(json.data.branches)
      } else {
        setBranchOptions([])
      }
    } catch {
      setBranchOptions([])
    } finally {
      setLoadingBranches(false)
    }
  }

  useEffect(() => {
    if (!gitConn?.hasAccessToken || isBound || !selectedRepoKey.includes('/')) {
      setBranchOptions([])
      return
    }
    let cancelled = false
    const [owner, repo] = selectedRepoKey.split('/')
    setLoadingBranches(true)
    fetch(`/api/admin/git/branches?owner=${encodeURIComponent(owner)}&repo=${encodeURIComponent(repo)}`, { cache: 'no-store' })
      .then((res) => res.json().then((json) => ({ ok: res.ok, json })))
      .then(({ ok, json }) => {
        if (cancelled) return
        if (ok && Array.isArray(json?.data?.branches)) {
          setBranchOptions(json.data.branches as GitHubBranchItem[])
        } else {
          setBranchOptions([])
        }
      })
      .catch(() => {
        if (!cancelled) setBranchOptions([])
      })
      .finally(() => {
        if (!cancelled) setLoadingBranches(false)
      })
    return () => {
      cancelled = true
    }
  }, [gitConn?.hasAccessToken, isBound, selectedRepoKey])

  async function handleCreateWorkspaceRepo(input: CreateRepoConfirmInput) {
    setCreatingRepo(true)
    try {
      const res = await fetch('/api/admin/git/create-repo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(input.owner.type === 'org' ? { org: input.owner.login } : {}),
          repoName: input.repoName,
          isPrivate: input.isPrivate,
        }),
      })
      const json = (await res.json().catch(() => null)) as {
        message?: string
        data?: { connection?: PublicGitConnection; repo?: GitHubUserRepoItem }
      } | null
      if (!res.ok) {
        notification.error(json?.message || `HTTP ${res.status}`)
        return
      }
      if (json?.data?.connection) setGitConn(json.data.connection)
      if (json?.data?.repo) {
        const created = json.data.repo
        setRepoOptions((prev) => (prev.some((r) => r.fullName === created.fullName) ? prev : [created, ...prev]))
        setSelectedRepoKey(created.fullName)
        setRepoBranch(created.defaultBranch)
      }
      setCreateDialogOpen(false)
      notification.success(json?.message || 'Created magickmonkey-workspace.')
    } finally {
      setCreatingRepo(false)
    }
  }

  async function handleRefreshRepos() {
    setLoadingRepos(true)
    try {
      const res = await fetch('/api/admin/git/repos', { cache: 'no-store' })
      const json = (await res.json().catch(() => null)) as {
        message?: string
        data?: { repos?: GitHubUserRepoItem[]; workspaceType?: WorkspaceType }
      } | null
      if (!res.ok) {
        notification.error(json?.message || `HTTP ${res.status}`)
        return
      }
      if (json?.data?.workspaceType === 'personal' || json?.data?.workspaceType === 'team') {
        setWorkspaceType(json.data.workspaceType)
      }
      const repos = Array.isArray(json?.data?.repos) ? (json.data.repos as GitHubUserRepoItem[]) : []
      setRepoOptions(repos)
      setSelectedRepoKey((prev) => {
        if (prev) return prev
        const defaultRepo = repos.find((r) => r.name === 'magickmonkey-workspace' && r.isPrivate) ?? repos.find((r) => r.name === 'magickmonkey-workspace')
        if (defaultRepo) {
          setRepoBranch(defaultRepo.defaultBranch || defaultWorkspaceBranch)
          return defaultRepo.fullName
        }
        return prev
      })
    } finally {
      setLoadingRepos(false)
    }
  }

  async function executeBindRepo(repoOwner: string, repoName: string, confirms: { confirmPublic?: boolean; confirmOrg?: boolean; confirmPersonal?: boolean } = {}) {
    setSavingGit(true)
    try {
      const res = await fetch('/api/admin/git', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          repoOwner,
          repoName,
          defaultBranch: repoBranch,
          confirmPublic: confirms.confirmPublic === true,
          confirmOrg: confirms.confirmOrg === true,
          confirmPersonal: confirms.confirmPersonal === true,
        }),
      })
      const json = (await res.json().catch(() => null)) as {
        message?: string
        data?: {
          connection?: PublicGitConnection
          requiresPublicConfirm?: boolean
          requiresConfirmPublic?: boolean
          requiresConfirmOrg?: boolean
          requiresConfirmPersonal?: boolean
          fullName?: string
        }
      } | null
      const reqPublic = Boolean(json?.data?.requiresConfirmPublic ?? json?.data?.requiresPublicConfirm)
      const reqOrg = Boolean(json?.data?.requiresConfirmOrg)
      const reqPersonal = Boolean(json?.data?.requiresConfirmPersonal)
      if (res.status === 409 && (reqPublic || reqOrg || reqPersonal)) {
        setPendingBindConfirm({
          repoOwner,
          repoName,
          fullName: json?.data?.fullName || `${repoOwner}/${repoName}`,
          requiresConfirmPublic: reqPublic,
          requiresConfirmOrg: reqOrg,
          requiresConfirmPersonal: reqPersonal,
        })
        return
      }
      if (!res.ok) {
        notification.error(json?.message || `HTTP ${res.status}`)
        return
      }
      setGitConn(json?.data?.connection ?? null)
      notification.success(json?.message || 'OK')
    } finally {
      setSavingGit(false)
    }
  }

  async function handleSaveGitConnection(e: React.FormEvent) {
    e.preventDefault()
    if (!selectedRepoKey.includes('/')) {
      notification.warning(t('admin.selectRepoFirst'))
      return
    }
    const [repoOwner, repoName] = selectedRepoKey.split('/')
    const matched = repoOptions.find((r) => r.fullName === selectedRepoKey)
    const reqPublic = Boolean(matched && !matched.isPrivate)
    const reqOrg = Boolean(matched && workspaceType === 'personal' && matched.ownerType === 'Organization')
    const reqPersonal = Boolean(matched && workspaceType === 'team' && matched.ownerType === 'User')
    if (reqPublic || reqOrg || reqPersonal) {
      setPendingBindConfirm({
        repoOwner,
        repoName,
        fullName: matched!.fullName,
        requiresConfirmPublic: reqPublic,
        requiresConfirmOrg: reqOrg,
        requiresConfirmPersonal: reqPersonal,
      })
      return
    }
    await executeBindRepo(repoOwner, repoName)
  }

  async function handleSyncFromGit() {
    setSyncingGit(true)
    try {
      const res = await fetch('/api/admin/git/sync', { method: 'POST' })
      const json = (await res.json().catch(() => null)) as { message?: string } | null
      if (!res.ok) {
        notification.error(json?.message || `HTTP ${res.status}`)
        return
      }
      notification.success(json?.message || t('admin.syncFromGit'))
    } finally {
      setSyncingGit(false)
    }
  }

  async function handleDisconnectGit() {
    setSavingGit(true)
    try {
      const res = await fetch('/api/admin/git', { method: 'DELETE' })
      if (!res.ok) {
        const json = (await res.json().catch(() => null)) as { message?: string } | null
        notification.error(json?.message || `HTTP ${res.status}`)
        return
      }
      setGitConn(null)
      setRepoOptions([])
      setBranchOptions([])
      setSelectedRepoKey('')
      setRepoBranch(defaultWorkspaceBranch)
      notification.success(t('admin.disconnect'))
    } finally {
      setSavingGit(false)
    }
  }

  return (
    <AdminPageFrame titleKey="admin.gitTitle" subtitleKey="admin.gitSubtitle">
      <section className="space-y-4">
        <div className="rounded-lg border border-[var(--mm-border)] bg-[var(--mm-surface)] p-5 space-y-4">
          <div>
            <h2 className="text-sm font-semibold text-[var(--mm-ink-strong)]">{t('admin.githubOAuthTitle')}</h2>
            <p className="mt-0.5 text-xs text-[var(--mm-ink-muted)]">{t('admin.githubOAuthDesc')}</p>
          </div>

          {!githubOAuthConfigured ? (
            <div
              className="rounded-md border px-3 py-2 text-xs"
              style={{ borderColor: 'var(--mm-warning-border)', backgroundColor: 'var(--mm-warning-bg)', color: 'var(--mm-warning-text)' }}
            >
              {t('admin.githubEnvMissing')}
            </div>
          ) : null}

          {!isAuthorized ? (
            <div className="flex flex-wrap items-center gap-2.5">
              <Button
                variant="primary"
                disabled={!githubOAuthConfigured}
                disabledReason={!githubOAuthConfigured ? t('admin.githubEnvMissingReason') : undefined}
                onClick={() => {
                  window.location.href = '/api/auth/github/connect'
                }}
              >
                {t('admin.connectGitHub')}
              </Button>
            </div>
          ) : null}

          {isBound ? (
            <div className="pt-2 border-t border-[var(--mm-border)] divide-y divide-[var(--mm-border-subtle)]">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 py-3.5">
                <div className="min-w-0">
                  <div className="text-xs font-medium text-[var(--mm-ink-strong)]">{t('admin.repoLabel')}</div>
                  <p className="mt-0.5 text-[11px] text-[var(--mm-ink-muted)]">{t('admin.repoDesc')}</p>
                </div>
                <div className="flex w-full sm:w-80 shrink-0 items-center gap-2 rounded-md border border-[var(--mm-border)] bg-[var(--mm-surface-2)]/50 px-3 h-9 text-xs font-mono text-[var(--mm-ink-strong)]">
                  <LuFolderGit2 className="h-3.5 w-3.5 shrink-0 text-[var(--mm-accent-text)]" aria-hidden="true" />
                  <a
                    href={`https://github.com/${boundRepoFullName}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-w-0 flex-1 truncate hover:text-[var(--mm-accent-text)] hover:underline"
                  >
                    {boundRepoFullName}
                  </a>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 py-3.5">
                <div className="min-w-0">
                  <div className="text-xs font-medium text-[var(--mm-ink-strong)]">{t('admin.branchLabel')}</div>
                  <p className="mt-0.5 text-[11px] text-[var(--mm-ink-muted)]">{t('admin.branchDesc')}</p>
                </div>
                <div className="flex w-full sm:w-80 shrink-0 items-center gap-2 rounded-md border border-[var(--mm-border)] bg-[var(--mm-surface-2)]/50 px-3 h-9 text-xs font-mono text-[var(--mm-ink-strong)]">
                  <LuGitBranch className="h-3.5 w-3.5 shrink-0 text-[var(--mm-ink-muted)]" aria-hidden="true" />
                  <span className="truncate">{gitConn?.defaultBranch || defaultWorkspaceBranch}</span>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-3.5">
                <Button
                  variant="secondary"
                  disabled={savingGit || syncingGit || creatingRepo}
                  disabledReason={savingGit || syncingGit || creatingRepo ? t('admin.waitPending') : undefined}
                  onClick={() => void handleSyncFromGit()}
                >
                  {syncingGit ? (
                    <LuLoaderCircle className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden="true" />
                  ) : (
                    <LuRefreshCw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  )}
                  <span>{t('admin.syncFromGit')}</span>
                </Button>
                <Button
                  variant="danger"
                  disabled={savingGit || syncingGit || creatingRepo}
                  disabledReason={savingGit || syncingGit || creatingRepo ? t('admin.waitPending') : undefined}
                  onClick={() => void handleDisconnectGit()}
                >
                  {savingGit ? (
                    <LuLoaderCircle className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden="true" />
                  ) : (
                    <LuUnlink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  )}
                  <span>{t('admin.disconnect')}</span>
                </Button>
              </div>
            </div>
          ) : null}

          {isAuthorized && !isBound ? (
            <div className="pt-2 border-t border-[var(--mm-border)]">
              <form onSubmit={handleSaveGitConnection} className="divide-y divide-[var(--mm-border-subtle)]">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 py-3.5">
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-[var(--mm-ink-strong)]">{t('admin.repoLabel')}</div>
                    <p className="mt-0.5 text-[11px] text-[var(--mm-ink-muted)]">{t('admin.repoDesc')}</p>
                  </div>
                  <div className="w-full sm:w-80 shrink-0">
                    <Select<string>
                      value={selectedRepoKey}
                      ariaLabel={t('admin.repoLabel')}
                      placeholder={creatingRepo ? t('admin.saving') : loadingRepos ? t('admin.loadingRepos') : t('admin.repoPlaceholder')}
                      searchable
                      searchPlaceholder={t('admin.searchRepoPlaceholder')}
                      emptyText={t('admin.noMatchingRepos')}
                      onRefresh={() => void handleRefreshRepos()}
                      refreshing={loadingRepos}
                      refreshLabel={t('admin.refreshRepos')}
                      onCreateAction={() => setCreateDialogOpen(true)}
                      createActionLabel={creatingRepo ? t('admin.saving') : t('admin.createWorkspaceBtn')}
                      createActionBusy={creatingRepo || savingGit}
                      onChange={(val) => {
                        setSelectedRepoKey(val)
                        const picked = repoOptions.find((r) => r.fullName === val)
                        setRepoBranch(picked?.defaultBranch || defaultWorkspaceBranch)
                      }}
                      options={sortByWorkspaceType(repoOptions, workspaceType, 'magickmonkey-workspace')
                        .sort((a, b) => {
                          const preferredOwner = workspaceType === 'team' ? 'Organization' : 'User'
                          const aOwnerMatch = a.ownerType === preferredOwner ? 0 : 1
                          const bOwnerMatch = b.ownerType === preferredOwner ? 0 : 1
                          if (aOwnerMatch !== bOwnerMatch) return aOwnerMatch - bOwnerMatch
                          return Number(b.isPrivate) - Number(a.isPrivate)
                        })
                        .map((r) => ({
                          value: r.fullName,
                          label: r.fullName,
                          badge: r.isPrivate ? t('admin.repoPrivateBadge') : t('admin.repoPublicBadge'),
                          badgeTone: r.isPrivate ? 'success' : 'warning',
                          description: `${r.ownerType === 'Organization' ? t('admin.repoOrgBadge') : t('admin.repoUserBadge')} · default ${r.defaultBranch}`,
                        }))}
                    />
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 py-3.5">
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-[var(--mm-ink-strong)]">{t('admin.branchLabel')}</div>
                    <p className="mt-0.5 text-[11px] text-[var(--mm-ink-muted)]">{t('admin.branchDesc')}</p>
                  </div>
                  <div className="w-full sm:w-80 shrink-0">
                    <Combobox
                      value={repoBranch}
                      ariaLabel={t('admin.branchLabel')}
                      placeholder={
                        loadingBranches
                          ? t('admin.branchLoading')
                          : selectedRepoKey
                            ? repoOptions.find((r) => r.fullName === selectedRepoKey)?.defaultBranch || defaultWorkspaceBranch
                            : defaultWorkspaceBranch
                      }
                      suggestionsLabel={loadingBranches ? t('admin.branchLoading') : t('admin.branchSuggestionsLabel')}
                      emptyText={loadingBranches ? t('admin.branchLoading') : t('admin.branchEmptyText')}
                      onRefresh={selectedRepoKey ? () => void loadBranchesForRepo(selectedRepoKey) : undefined}
                      refreshing={loadingBranches}
                      refreshLabel={t('admin.refreshBranches')}
                      createHintLabel={(branch) => t('admin.branchCreateOnBindHint', { branch })}
                      onChange={(val) => setRepoBranch(val)}
                      options={(() => {
                        const selectedDefault = repoOptions.find((r) => r.fullName === selectedRepoKey)?.defaultBranch
                        return [...branchOptions]
                          .sort((a, b) => Number(b.name === selectedDefault) - Number(a.name === selectedDefault))
                          .map((b) => ({
                            value: b.name,
                            label: b.name,
                            badge: b.name === selectedDefault ? t('admin.branchDefaultBadge') : undefined,
                            badgeTone: 'neutral' as const,
                          }))
                      })()}
                    />
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2.5 pt-3.5">
                  <Button
                    variant="danger"
                    disabled={savingGit || creatingRepo}
                    disabledReason={savingGit || creatingRepo ? t('admin.waitPending') : undefined}
                    onClick={() => void handleDisconnectGit()}
                  >
                    <LuUnlink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>{t('admin.disconnect')}</span>
                  </Button>
                  <Button
                    type="submit"
                    disabled={savingGit || creatingRepo || !selectedRepoKey}
                    disabledReason={savingGit ? t('admin.saving') : creatingRepo ? t('admin.waitPending') : !selectedRepoKey ? t('admin.selectRepoFirst') : undefined}
                  >
                    {savingGit ? (
                      <LuLoaderCircle className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden="true" />
                    ) : (
                      <LuLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    )}
                    <span>{savingGit ? t('admin.saving') : t('admin.bindRepo')}</span>
                  </Button>
                </div>
              </form>
            </div>
          ) : null}
        </div>
      </section>

      <CreateRepoDialog open={createDialogOpen} busy={creatingRepo} onClose={() => setCreateDialogOpen(false)} onConfirm={(input) => void handleCreateWorkspaceRepo(input)} />

      {pendingBindConfirm ? (
        <ConfirmDialog
          open
          title={
            pendingBindConfirm.requiresConfirmPublic && !pendingBindConfirm.requiresConfirmOrg && !pendingBindConfirm.requiresConfirmPersonal
              ? t('admin.publicRepoConfirmTitle')
              : t('admin.repoBindConfirmTitle')
          }
          message={`${pendingBindConfirm.fullName} — ${[
            pendingBindConfirm.requiresConfirmPublic ? t('admin.publicRepoConfirmDesc') : '',
            pendingBindConfirm.requiresConfirmOrg ? t('admin.repoBindConfirmOrgDesc') : '',
            pendingBindConfirm.requiresConfirmPersonal ? t('admin.repoBindConfirmPersonalDesc') : '',
          ]
            .filter(Boolean)
            .join(' ')}`}
          buttons={[
            { label: t('admin.cancel'), value: 'cancel' },
            { label: t('admin.publicRepoConfirmBtn'), value: 'confirm', variant: 'primary' },
          ]}
          onClose={(value) => {
            const target = pendingBindConfirm
            setPendingBindConfirm(null)
            if (value === 'confirm') {
              void executeBindRepo(target.repoOwner, target.repoName, {
                confirmPublic: target.requiresConfirmPublic,
                confirmOrg: target.requiresConfirmOrg,
                confirmPersonal: target.requiresConfirmPersonal,
              })
            }
          }}
        />
      ) : null}
    </AdminPageFrame>
  )
}
