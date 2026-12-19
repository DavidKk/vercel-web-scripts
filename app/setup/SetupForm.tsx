'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'

import { useT } from '@/components/i18n/LocaleProvider'
import { Button, Input } from '@/components/ui'
import type { WorkspaceType } from '@/shared/sync/extension-settings'

export function SetupForm({ tokenConfigured }: { tokenConfigured: boolean }) {
  const t = useT()
  const router = useRouter()
  const [setupToken, setSetupToken] = useState('')
  const [username, setUsername] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [workspaceType, setWorkspaceType] = useState<WorkspaceType>('personal')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setSubmitting(true)
    try {
      const res = await fetch('/api/setup/bootstrap', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          setupToken,
          username,
          email: email.trim() || undefined,
          password,
          workspaceType,
        }),
      })
      const json = (await res.json().catch(() => null)) as { code?: number; message?: string } | null
      if (!res.ok) {
        setError(json?.message || `HTTP ${res.status}`)
        return
      }
      router.push(workspaceType === 'team' ? '/admin/models' : '/settings/rules')
      router.refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Network error.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {!tokenConfigured ? (
        <div
          className="rounded-md border px-3 py-2 text-xs"
          style={{ borderColor: 'var(--mm-warning-border)', backgroundColor: 'var(--mm-warning-bg)', color: 'var(--mm-warning-text)' }}
        >
          {t('setup.tokenMissingWarn')}
        </div>
      ) : null}

      {error ? (
        <div
          className="rounded-md border px-3 py-2 text-xs"
          style={{ borderColor: 'var(--mm-danger-border)', backgroundColor: 'var(--mm-danger-bg)', color: 'var(--mm-danger-text)' }}
        >
          {error}
        </div>
      ) : null}

      <div>
        <label htmlFor="setup-token" className="block text-xs font-medium text-[var(--mm-ink-muted)] mb-1.5">
          {t('setup.tokenLabel')}
        </label>
        <Input
          id="setup-token"
          type="password"
          required
          autoComplete="off"
          value={setupToken}
          onChange={(e) => setSetupToken(e.target.value)}
          placeholder={t('setup.tokenPlaceholder')}
        />
      </div>

      <div>
        <label htmlFor="setup-username" className="block text-xs font-medium text-[var(--mm-ink-muted)] mb-1.5">
          {t('setup.usernameLabel')}
        </label>
        <Input id="setup-username" type="text" required value={username} onChange={(e) => setUsername(e.target.value)} placeholder="admin" />
      </div>

      <div>
        <label htmlFor="setup-email" className="block text-xs font-medium text-[var(--mm-ink-muted)] mb-1.5">
          {t('setup.emailLabel')} <span className="text-[var(--mm-ink-subtle)]">({t('admin.optional')})</span>
        </label>
        <Input id="setup-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="admin@example.com" />
      </div>

      <div>
        <label htmlFor="setup-password" className="block text-xs font-medium text-[var(--mm-ink-muted)] mb-1.5">
          {t('setup.passwordLabel')} <span className="text-[var(--mm-ink-subtle)]">({t('admin.min8Chars')})</span>
        </label>
        <Input
          id="setup-password"
          type="password"
          required
          minLength={8}
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder={t('admin.min8Chars')}
        />
      </div>

      <div>
        <p className="block text-xs font-medium text-[var(--mm-ink-muted)] mb-1.5">{t('setup.workspaceTypeLabel')}</p>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2" role="radiogroup" aria-label={t('setup.workspaceTypeLabel')}>
          {(['personal', 'team'] as const).map((option) => {
            const active = workspaceType === option
            return (
              <button
                key={option}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => setWorkspaceType(option)}
                className={`rounded-md border px-3 py-2.5 text-left transition-colors ${
                  active ? 'border-[var(--mm-accent-border)] bg-[var(--mm-accent-soft)]' : 'border-[var(--mm-border)] bg-[var(--mm-surface)] hover:border-[var(--mm-border-strong)]'
                }`}
              >
                <div className="text-xs font-semibold text-[var(--mm-ink-strong)]">{option === 'personal' ? t('setup.workspacePersonalTitle') : t('setup.workspaceTeamTitle')}</div>
                <div className="mt-0.5 text-[11px] leading-snug text-[var(--mm-ink-muted)]">
                  {option === 'personal' ? t('setup.workspacePersonalDesc') : t('setup.workspaceTeamDesc')}
                </div>
              </button>
            )
          })}
        </div>
      </div>

      <Button
        type="submit"
        disabled={submitting || !tokenConfigured}
        disabledReason={submitting ? t('setup.submitting') : !tokenConfigured ? t('setup.tokenMissingReason') : undefined}
        className="w-full"
      >
        {submitting ? t('setup.submitting') : t('setup.submit')}
      </Button>
    </form>
  )
}
