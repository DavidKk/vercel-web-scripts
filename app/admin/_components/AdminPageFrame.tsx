'use client'

import { useRouter } from 'next/navigation'
import type { ReactNode } from 'react'
import { LuArrowLeft } from 'react-icons/lu'

import { useT } from '@/components/i18n/LocaleProvider'
import { Tooltip } from '@/components/Tooltip'
import type { MessageKey } from '@/shared/i18n'

/**
 * Shared localized section title bar for every `/admin/*` sub-page.
 * When `backHref` is provided, renders a left-side back icon button that navigates back one history step
 * (falling back to `backHref` when opened directly).
 */
export function AdminPageFrame({
  titleKey,
  subtitleKey,
  backHref,
  headerActions,
  children,
}: {
  titleKey: MessageKey
  subtitleKey: MessageKey
  backHref?: string
  headerActions?: ReactNode
  children: ReactNode
}) {
  const t = useT()
  const router = useRouter()

  function handleHeaderBack() {
    if (typeof window !== 'undefined' && window.history.length > 1) {
      router.back()
      return
    }
    router.push(backHref || '/admin/users')
  }

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[var(--mm-border)] bg-[var(--mm-header)]/70 px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-2.5">
          {backHref ? (
            <Tooltip content={t('common.back')} placement="bottom">
              <button
                type="button"
                onClick={handleHeaderBack}
                aria-label={t('common.back')}
                className="box-border inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[var(--mm-border)] bg-[var(--mm-surface-2)] text-[var(--mm-ink-muted)] transition-colors hover:border-[var(--mm-border-hover)] hover:bg-[var(--mm-hover)] hover:text-[var(--mm-ink-strong)]"
              >
                <LuArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </Tooltip>
          ) : null}
          <div className="min-w-0">
            <h1 className="text-sm font-bold leading-tight text-[var(--mm-ink-strong)]">{t(titleKey)}</h1>
            <p className="mt-0.5 text-[11px] leading-tight text-[var(--mm-ink-muted)]">{t(subtitleKey)}</p>
          </div>
        </div>
        {headerActions ? <div className="flex shrink-0 items-center gap-1.5">{headerActions}</div> : null}
      </div>
      <div className="w-full max-w-5xl p-4 space-y-3">{children}</div>
    </>
  )
}
