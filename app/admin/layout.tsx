import Link from 'next/link'
import { redirect } from 'next/navigation'
import type { ReactNode } from 'react'

import { getCurrentSessionUser } from '@/services/auth/session'
import { getTursoClient } from '@/services/turso/client'
import { isAdminBootstrapped } from '@/services/turso/users'
import { getWorkspaceType } from '@/services/turso/workspace'

import { AdminShell } from './_components/AdminShell'

export const dynamic = 'force-dynamic'

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const db = getTursoClient()

  if (!db) {
    return (
      <main className="min-h-screen bg-[var(--mm-canvas)] text-[var(--mm-ink)] flex items-center justify-center p-6">
        <div className="w-full max-w-md rounded-xl border border-[var(--mm-border)] bg-[var(--mm-surface)] p-6 space-y-3">
          <h1 className="text-lg font-semibold text-[var(--mm-ink-strong)]">Turso Not Configured</h1>
          <p className="text-sm text-[var(--mm-ink-muted)]">
            Configure <code className="font-mono">TURSO_DATABASE_URL</code> and <code className="font-mono">TURSO_AUTH_TOKEN</code> to enable multi-user administration.
          </p>
        </div>
      </main>
    )
  }

  const bootstrapped = await isAdminBootstrapped(db)
  if (!bootstrapped) {
    redirect('/setup')
  }

  const session = await getCurrentSessionUser()
  if (!session) {
    redirect('/login?redirectUrl=%2Fadmin%2Fmodels')
  }

  if (session.user.role !== 'admin') {
    return (
      <main className="min-h-screen bg-[var(--mm-canvas)] text-[var(--mm-ink)] flex items-center justify-center p-6">
        <div className="w-full max-w-md rounded-xl border border-[var(--mm-border)] bg-[var(--mm-surface)] p-6 space-y-4">
          <h1 className="text-lg font-semibold text-[var(--mm-ink-strong)]">403 — Admin Access Required</h1>
          <p className="text-sm text-[var(--mm-ink-muted)]">
            You are signed in as <code className="font-mono">{session.user.username}</code>, which does not have administrator privileges.
          </p>
          <Link
            href="/editor"
            className="box-border inline-flex h-9 items-center rounded-md border border-[var(--mm-accent)] bg-[var(--mm-accent)] px-4 text-sm font-medium text-white hover:bg-[var(--mm-accent-hover)]"
          >
            Back to Workbench
          </Link>
        </div>
      </main>
    )
  }

  const workspaceType = await getWorkspaceType(db)

  return (
    <AdminShell
      workspaceType={workspaceType}
      currentUser={{
        username: session.user.username,
        email: session.user.email,
        role: session.user.role,
        avatarUrl: session.user.avatarUrl,
      }}
    >
      {children}
    </AdminShell>
  )
}
