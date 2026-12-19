import Link from 'next/link'

import { LocaleSwitcher } from '@/components/i18n/LocaleSwitcher'
import { ThemeSwitcher } from '@/components/theme/ThemeSwitcher'
import { getTursoClient } from '@/services/turso/client'
import { getAdminBootstrapStatus } from '@/services/turso/users'

import { SetupForm } from './SetupForm'

export const dynamic = 'force-dynamic'

export default async function SetupPage() {
  const db = getTursoClient()

  if (!db) {
    return (
      <main className="min-h-screen bg-[var(--mm-canvas)] text-[var(--mm-ink)] flex items-center justify-center p-6">
        <div className="w-full max-w-md rounded-xl border border-[var(--mm-border)] bg-[var(--mm-surface)] p-6 space-y-3">
          <h1 className="text-lg font-semibold text-[var(--mm-ink-strong)]">Turso Not Configured</h1>
          <p className="text-sm text-[var(--mm-ink-muted)]">
            Set <code className="font-mono">TURSO_DATABASE_URL</code> and <code className="font-mono">TURSO_AUTH_TOKEN</code> in your environment before initializing the admin
            account.
          </p>
        </div>
      </main>
    )
  }

  const status = await getAdminBootstrapStatus(db)

  return (
    <main className="relative min-h-screen bg-[var(--mm-canvas)] text-[var(--mm-ink)] flex items-center justify-center p-6">
      <div className="absolute right-4 top-4 flex items-center gap-2">
        <ThemeSwitcher compact />
        <LocaleSwitcher compact />
      </div>
      <div className="w-full max-w-md rounded-xl border border-[var(--mm-border)] bg-[var(--mm-surface)] p-6 space-y-5 shadow-xl">
        <div className="space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--mm-accent-text)]">Magky Setup</p>
          <h1 className="text-xl font-semibold text-[var(--mm-ink-strong)]">Initialize Admin Account</h1>
          <p className="text-xs text-[var(--mm-ink-muted)]">
            Use the one-time <code className="font-mono">ADMIN_BOOTSTRAP_TOKEN</code> to create the first administrator. Once completed, this page is permanently disabled.
          </p>
        </div>

        {status.bootstrapped ? (
          <div className="space-y-4">
            <div
              className="rounded-md border px-3 py-2.5 text-sm"
              style={{ borderColor: 'var(--mm-success-border)', backgroundColor: 'var(--mm-success-bg)', color: 'var(--mm-success-text)' }}
            >
              Admin initialization is already complete. The bootstrap token has been permanently retired.
            </div>
            <div className="flex items-center gap-3">
              <Link
                href="/login"
                className="box-border flex h-9 flex-1 items-center justify-center rounded-md border border-[var(--mm-accent)] bg-[var(--mm-accent)] px-4 text-sm font-medium text-white hover:bg-[var(--mm-accent-hover)] transition-colors"
              >
                Go to Login
              </Link>
              <Link
                href="/admin"
                className="box-border flex h-9 flex-1 items-center justify-center rounded-md border border-[var(--mm-border)] bg-[var(--mm-surface-2)] px-4 text-sm font-medium text-[var(--mm-ink)] hover:bg-[var(--mm-hover)] transition-colors"
              >
                Open Admin
              </Link>
            </div>
          </div>
        ) : (
          <SetupForm tokenConfigured={status.tokenConfigured} />
        )}
      </div>
    </main>
  )
}
