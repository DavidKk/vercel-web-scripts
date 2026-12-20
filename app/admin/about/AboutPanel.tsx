'use client'

import { useT } from '@/components/i18n/LocaleProvider'
import { usePageWebMcp } from '@/initializer/webmcp'
import type { WorkspaceType } from '@/shared/sync/extension-settings'

import { AdminPageFrame } from '../_components/AdminPageFrame'

/**
 * Architecture summary panel (`/admin/about`).
 */
export function AboutPanel({ workspaceType }: { workspaceType: WorkspaceType }) {
  const t = useT()
  const isTeam = workspaceType === 'team'

  usePageWebMcp('about-info', () => [
    {
      name: 'mm_about_get_info',
      description: 'Read Magky workspace architecture and type summary.',
      annotations: { readOnlyHint: true },
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      execute: () => ({ ok: true, product: 'Magky', workspaceType, storage: 'GitHub + Turso', auth: 'Signet SSO / local users' }),
    },
  ])

  return (
    <AdminPageFrame titleKey="admin.aboutTitle" subtitleKey="admin.aboutSubtitle">
      <section className="rounded-lg border border-[var(--mm-border)] bg-[var(--mm-surface)] p-5 space-y-2.5 text-xs text-[var(--mm-ink-muted)]">
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm font-semibold text-[var(--mm-ink-strong)]">Magky Workspace</p>
          <span
            className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
              isTeam
                ? 'border-[var(--mm-warning-border)] bg-[var(--mm-warning-bg)] text-[var(--mm-warning-text)]'
                : 'border-[var(--mm-accent-border)] bg-[var(--mm-accent-soft)] text-[var(--mm-accent-text)]'
            }`}
          >
            {isTeam ? t('workspace.badgeTeam') : t('workspace.badgePersonal')}
          </span>
        </div>
        <p>
          Source &amp; history: GitHub private repository (<code className="font-mono">magickmonkey-workspace</code>).
        </p>
        <p>
          Hot runtime &amp; business state: Turso (libSQL) — <code className="font-mono">compiled_artifacts</code> keeps only active <code className="font-mono">alpha</code> /{' '}
          <code className="font-mono">stable</code> outputs via UPSERT.
        </p>
        <p>
          Identity: Signet SSO (vercel-2fa) mapped to local <code className="font-mono">users.signet_sub</code>.
        </p>
      </section>
    </AdminPageFrame>
  )
}
