'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { LuArrowLeft, LuBan, LuCheck, LuCopy, LuLoaderCircle, LuSave } from 'react-icons/lu'

import { useT } from '@/components/i18n/LocaleProvider'
import { useNotification } from '@/components/Notification'
import { Button, Input, TagSelect } from '@/components/ui'
import { ALL_API_TOKEN_SCOPES, type ApiTokenScope, type PublicApiToken } from '@/services/turso/apiTokens'

import { AdminPageFrame } from '../../_components/AdminPageFrame'
import { LocalTime } from '../../_components/LocalTime'

interface TokenEditorFormProps {
  mode: 'create' | 'edit'
  initialToken?: PublicApiToken | null
  basePath?: string
}

/**
 * Shared create/edit detail form for `/admin/tokens/*` and `/settings/tokens/*`.
 */
export function TokenEditorForm({ mode, initialToken, basePath = '/admin/tokens' }: TokenEditorFormProps) {
  const t = useT()
  const router = useRouter()
  const { error: notifyError, success: notifySuccess } = useNotification()
  const isCreate = mode === 'create'
  const isRevoked = Boolean(!isCreate && initialToken?.revokedAt)

  const [name, setName] = useState(initialToken?.name ?? '')
  const [scopes, setScopes] = useState<ApiTokenScope[]>(initialToken?.scopes ?? ['scripts:read', 'skills:read'])
  const [issuedToken, setIssuedToken] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [saving, setSaving] = useState(false)

  if (!isCreate && !initialToken) {
    return (
      <AdminPageFrame titleKey="admin.tokenEditTitle" subtitleKey="admin.tokenEditSubtitle" backHref={basePath}>
        <section className="rounded-lg border border-[var(--mm-border)] bg-[var(--mm-surface)] p-6 space-y-4">
          <p className="text-sm text-[var(--mm-ink-muted)]">{t('admin.tokenNotFound')}</p>
          <Link
            href={basePath}
            className="box-border inline-flex h-9 items-center gap-1.5 rounded-md border border-[var(--mm-border)] bg-[var(--mm-surface-2)] px-3.5 text-xs font-medium text-[var(--mm-ink)] transition-colors hover:border-[var(--mm-border-hover)] hover:bg-[var(--mm-hover)]"
          >
            <LuArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t('admin.backToTokens')}</span>
          </Link>
        </section>
      </AdminPageFrame>
    )
  }

  async function handleCopy() {
    if (!issuedToken) return
    try {
      await navigator.clipboard.writeText(issuedToken)
      setCopied(true)
      notifySuccess(t('common.copied'))
      setTimeout(() => setCopied(false), 2000)
    } catch {
      notifyError('Clipboard unavailable')
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (saving || isRevoked) return
    setSaving(true)
    try {
      if (isCreate) {
        const res = await fetch('/api/admin/tokens', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: name.trim(), scopes }),
        })
        const json = (await res.json().catch(() => null)) as { message?: string; data?: { token?: string } } | null
        if (!res.ok || !json?.data?.token) {
          notifyError(json?.message || `HTTP ${res.status}`)
          return
        }
        setIssuedToken(json.data.token)
        notifySuccess(t('admin.copyTokenOnce'))
        router.refresh()
      } else {
        const res = await fetch('/api/admin/tokens', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: initialToken!.id, name: name.trim(), scopes }),
        })
        const json = (await res.json().catch(() => null)) as { message?: string } | null
        if (!res.ok) {
          notifyError(json?.message || `HTTP ${res.status}`)
          return
        }
        notifySuccess(json?.message || 'OK')
        router.push(basePath)
        router.refresh()
      }
    } catch (err) {
      notifyError(err instanceof Error ? err.message : 'Network error')
    } finally {
      setSaving(false)
    }
  }

  async function handleRevoke() {
    if (isCreate || !initialToken || isRevoked) return
    setSaving(true)
    try {
      const res = await fetch(`/api/admin/tokens?id=${encodeURIComponent(initialToken.id)}`, { method: 'DELETE' })
      const json = (await res.json().catch(() => null)) as { message?: string } | null
      if (!res.ok) {
        notifyError(json?.message || `HTTP ${res.status}`)
        return
      }
      notifySuccess(json?.message || 'OK')
      router.push(basePath)
      router.refresh()
    } finally {
      setSaving(false)
    }
  }

  return (
    <AdminPageFrame
      titleKey={isCreate ? 'admin.tokenNewTitle' : 'admin.tokenEditTitle'}
      subtitleKey={isCreate ? 'admin.tokenNewSubtitle' : 'admin.tokenEditSubtitle'}
      backHref={basePath}
    >
      <section className="rounded-lg border border-[var(--mm-border)] bg-[var(--mm-surface)] p-5">
        {issuedToken ? (
          <div className="space-y-4">
            <div className="rounded-md border p-4 space-y-2" style={{ borderColor: 'var(--mm-success-border)', backgroundColor: 'var(--mm-success-bg)' }}>
              <div className="text-xs font-medium" style={{ color: 'var(--mm-success-text)' }}>
                {t('admin.copyTokenOnce')}
              </div>
              <div className="flex items-center gap-2">
                <code className="min-w-0 flex-1 break-all rounded border border-[var(--mm-border)] bg-[var(--mm-surface)] px-3 py-2 font-mono text-xs text-[var(--mm-ink-strong)] select-all">
                  {issuedToken}
                </code>
                <Button variant="secondary" onClick={() => void handleCopy()}>
                  {copied ? <LuCheck className="h-3.5 w-3.5 mr-1.5" aria-hidden="true" /> : <LuCopy className="h-3.5 w-3.5 mr-1.5" aria-hidden="true" />}
                  {copied ? t('common.copied') : t('common.copy')}
                </Button>
              </div>
            </div>
            <div className="flex items-center justify-between pt-2">
              <Link
                href={basePath}
                className="box-border inline-flex h-9 items-center gap-1.5 rounded-md border border-[var(--mm-border)] bg-[var(--mm-surface-2)] px-3.5 text-xs font-medium text-[var(--mm-ink)] transition-colors hover:border-[var(--mm-border-hover)] hover:bg-[var(--mm-hover)]"
              >
                <LuArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t('admin.backToTokens')}</span>
              </Link>
            </div>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSubmit(e)} className="divide-y divide-[var(--mm-border-subtle)]">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 py-3.5 first:pt-0">
              <div className="min-w-0">
                <div className="text-xs font-medium text-[var(--mm-ink-strong)]">
                  {t('admin.tokenNameLabel')} <span className="text-[var(--mm-danger-text)]">*</span>
                </div>
                <p className="mt-0.5 text-[11px] text-[var(--mm-ink-muted)]">{t('admin.tokenNameDesc')}</p>
              </div>
              <div className="w-full sm:w-80 shrink-0">
                <Input
                  type="text"
                  required
                  disabled={isRevoked}
                  disabledReason={isRevoked ? t('admin.tokenRevokedReadonly') : undefined}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={t('admin.tokenNamePlaceholder')}
                />
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 py-3.5">
              <div className="min-w-0">
                <div className="text-xs font-medium text-[var(--mm-ink-strong)]">{t('admin.scopes')}</div>
                <p className="mt-0.5 text-[11px] text-[var(--mm-ink-muted)]">{t('admin.tokenScopesDesc')}</p>
              </div>
              <div className="w-full sm:w-80 shrink-0">
                <TagSelect<ApiTokenScope>
                  value={scopes}
                  onChange={setScopes}
                  mono
                  ariaLabel={t('admin.scopes')}
                  placeholder={t('admin.selectScopeFirst')}
                  disabled={isRevoked}
                  disabledReason={isRevoked ? t('admin.tokenRevokedReadonly') : undefined}
                  options={ALL_API_TOKEN_SCOPES.map((scope) => ({ value: scope, label: scope }))}
                />
              </div>
            </div>

            {!isCreate && initialToken ? (
              <>
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 py-3.5">
                  <div className="text-xs font-medium text-[var(--mm-ink-strong)]">{t('admin.prefix')}</div>
                  <code className="font-mono text-xs text-[var(--mm-accent-text)]">{initialToken.tokenPrefix}…</code>
                </div>
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 py-3.5">
                  <div className="text-xs font-medium text-[var(--mm-ink-strong)]">{t('admin.status')}</div>
                  <span className="text-xs font-medium" style={{ color: isRevoked ? 'var(--mm-danger-text)' : 'var(--mm-success-text)' }}>
                    {isRevoked ? 'revoked' : 'active'}
                  </span>
                </div>
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 py-3.5">
                  <div className="text-xs font-medium text-[var(--mm-ink-strong)]">{t('admin.lastUsed')}</div>
                  <span className="text-xs text-[var(--mm-ink-muted)]">
                    <LocalTime ts={initialToken.lastUsedAt} />
                  </span>
                </div>
              </>
            ) : null}

            <div className="flex items-center justify-between gap-2.5 pt-4">
              <Link
                href={basePath}
                className="box-border inline-flex h-9 items-center gap-1.5 rounded-md border border-[var(--mm-border)] bg-[var(--mm-surface-2)] px-3.5 text-xs font-medium text-[var(--mm-ink)] transition-colors hover:border-[var(--mm-border-hover)] hover:bg-[var(--mm-hover)]"
              >
                <LuArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t('admin.backToTokens')}</span>
              </Link>

              <div className="flex items-center gap-2.5">
                {!isCreate && !isRevoked ? (
                  <Button variant="danger" disabled={saving} disabledReason={saving ? t('admin.working') : undefined} onClick={() => void handleRevoke()}>
                    <LuBan className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    {t('admin.revoke')}
                  </Button>
                ) : null}
                {!isRevoked ? (
                  <Button
                    type="submit"
                    disabled={saving || !name.trim() || scopes.length === 0}
                    disabledReason={saving ? t('admin.working') : !name.trim() ? `${t('admin.tokenNameLabel')} *` : scopes.length === 0 ? t('admin.selectScopeFirst') : undefined}
                  >
                    {saving ? <LuLoaderCircle className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden="true" /> : <LuSave className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                    <span>{saving ? t('admin.working') : isCreate ? t('admin.createToken') : t('admin.tokenSaveBtn')}</span>
                  </Button>
                ) : null}
              </div>
            </div>
          </form>
        )}
      </section>
    </AdminPageFrame>
  )
}
