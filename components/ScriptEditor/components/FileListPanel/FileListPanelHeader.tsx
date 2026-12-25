'use client'

import { FiDownloadCloud } from 'react-icons/fi'
import { LuFolderTree } from 'react-icons/lu'

import { useT } from '@/components/i18n/LocaleProvider'
import { Spinner } from '@/components/Spinner'
import { Tooltip } from '@/components/Tooltip'

import type { FileListConfirmState } from './types'

export type NewArtifactKind = 'script' | 'skill'

export interface FileListPanelHeaderProps {
  /** Callback to clear local cache and reload from online */
  onResetToOnline?: () => void | Promise<void>
  /** Set confirm dialog state (e.g. reset to online) */
  setConfirmState: (state: FileListConfirmState) => void
  /** When true, reset action is disabled */
  readOnly: boolean
  /** Whether reset-to-online is in progress */
  isResettingToOnline: boolean
}

const toolbarIconBtn =
  'inline-flex h-6 w-6 items-center justify-center rounded text-[var(--mm-ink-muted)] hover:bg-[var(--mm-border-hover)] hover:text-[var(--mm-ink-strong)] transition-colors disabled:opacity-50 disabled:cursor-not-allowed'

/**
 * File list panel header: panel title and cloud reload action.
 * Per-section search dropdowns live in each group header and portal to `document.body`.
 */
export function FileListPanelHeader({ onResetToOnline, setConfirmState, readOnly, isResettingToOnline }: FileListPanelHeaderProps) {
  const t = useT()
  return (
    <div className="h-[33px] px-3 text-xs font-semibold text-[var(--mm-ink)] uppercase border-b border-[var(--mm-border)] bg-[var(--mm-header)] sticky top-0 z-20 flex items-center justify-between gap-1.5">
      <span className="inline-flex min-w-0 items-center gap-1.5">
        <LuFolderTree className="w-3.5 h-3.5 shrink-0 text-[var(--mm-ink-muted)]" aria-hidden="true" />
        <span className="truncate">{t('editor.filesTitle')}</span>
      </span>
      <div className="flex items-center gap-0.5">
        {onResetToOnline && (
          <Tooltip content={t('editor.resetToOnlineTip')} placement="bottom" wrapperClassName="inline-flex items-center">
            <button
              type="button"
              className={toolbarIconBtn}
              onClick={(e) => {
                e.stopPropagation()
                setConfirmState({ open: true, type: 'resetToOnline' })
              }}
              disabled={readOnly || isResettingToOnline}
            >
              {isResettingToOnline ? (
                <span className="w-3.5 h-3.5 flex items-center justify-center">
                  <Spinner />
                </span>
              ) : (
                <FiDownloadCloud className="w-3.5 h-3.5" />
              )}
            </button>
          </Tooltip>
        )}
      </div>
    </div>
  )
}
