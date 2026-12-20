'use client'

import { useLocale } from '@/components/i18n/LocaleProvider'
import { Tooltip } from '@/components/Tooltip'

import { KikiAvatar } from './KikiAvatar'
import { useWorkspaceAgent } from './WorkspaceAgentContext'

/**
 * Rightmost header toggle button for expanding/collapsing the dock-right Kiki drawer
 * (aligned with YGGIT `WorkspaceHeader`).
 */
export function WorkspaceAgentToggle({ className = '' }: { className?: string }) {
  const { open, sending, toggle } = useWorkspaceAgent()
  const { locale } = useLocale()
  const isZh = locale === 'zh' || locale === 'cht'
  const label = open ? (isZh ? '收起 Kiki' : 'Collapse Kiki') : isZh ? '打开 Kiki' : 'Open Kiki'

  return (
    <Tooltip content={label} placement="bottom">
      <button
        type="button"
        onClick={toggle}
        aria-label={label}
        aria-pressed={open}
        className={`relative box-border inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--mm-accent)] ${
          open ? 'border-[color-mix(in_srgb,var(--mm-accent)_60%,transparent)] bg-[var(--mm-accent-soft)]' : 'border-transparent hover:bg-[var(--mm-hover)]'
        } ${className}`}
      >
        <KikiAvatar state={sending ? 'working' : 'idle'} size={24} />
        {sending ? <span className="absolute right-0.5 top-0.5 h-1.5 w-1.5 rounded-full bg-[var(--mm-accent)]" aria-hidden="true" /> : null}
      </button>
    </Tooltip>
  )
}
