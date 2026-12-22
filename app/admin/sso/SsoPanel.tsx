'use client'

import { useT } from '@/components/i18n/LocaleProvider'
import { usePageWebMcp } from '@/initializer/webmcp'

import { AdminPageFrame } from '../_components/AdminPageFrame'

/**
 * Standalone Signet SSO (vercel-2fa) configuration overview (`/admin/sso`).
 */
export function SsoPanel({ signetConfigured }: { signetConfigured: boolean }) {
  const t = useT()
  usePageWebMcp('sso-settings', () => [
    {
      name: 'mm_sso_get_status',
      description: 'Read Signet SSO configuration status and callback path.',
      annotations: { readOnlyHint: true },
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      execute: () => ({ ok: true, signetConfigured, callbackPath: '/auth/vercel-2fa/callback' }),
    },
  ])
  return (
    <AdminPageFrame titleKey="admin.ssoTitle" subtitleKey="admin.ssoSubtitle">
      <section className="rounded-lg border border-[var(--mm-border)] bg-[var(--mm-surface)] p-5 space-y-4">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold text-[var(--mm-ink-strong)]">Signet SSO (vercel-2fa)</h2>
            <p className="mt-0.5 text-xs text-[var(--mm-ink-muted)]">{t('admin.ssoSubtitle')}</p>
          </div>
          <span className="text-[11px] font-medium shrink-0" style={{ color: signetConfigured ? 'var(--mm-success-text)' : 'var(--mm-warning-text)' }}>
            {signetConfigured ? 'Configured' : 'Pending'}
          </span>
        </div>
        <div className="divide-y divide-[var(--mm-border-subtle)] border-t border-[var(--mm-border)]">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 py-3.5">
            <div className="min-w-0">
              <div className="text-xs font-medium text-[var(--mm-ink-strong)]">SIGNET_SDK_URL</div>
              <p className="mt-0.5 text-[11px] text-[var(--mm-ink-muted)]">Hosted Signet endpoint used for SSO verification callback.</p>
            </div>
            <span className="text-xs font-mono shrink-0" style={{ color: signetConfigured ? 'var(--mm-success-text)' : 'var(--mm-warning-text)' }}>
              {signetConfigured ? 'Set' : 'Not set'}
            </span>
          </div>
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 py-3.5">
            <div className="min-w-0">
              <div className="text-xs font-medium text-[var(--mm-ink-strong)]">Callback Path</div>
              <p className="mt-0.5 text-[11px] text-[var(--mm-ink-muted)]">Register this URL in Signet ALLOWED_REDIRECT_URLS.</p>
            </div>
            <code className="text-xs font-mono text-[var(--mm-ink)] shrink-0">/auth/vercel-2fa/callback</code>
          </div>
        </div>
      </section>
    </AdminPageFrame>
  )
}
