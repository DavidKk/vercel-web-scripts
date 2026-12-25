'use client'

import { ConfirmDialog } from '@/components/ConfirmDialog'
import { useT } from '@/components/i18n/LocaleProvider'

import type { FileListConfirmState } from './types'

export interface FileListConfirmDialogsProps {
  /** Current confirm dialog state */
  confirmState: FileListConfirmState
  /** Called when dialog is closed; value is 'confirm' when user confirmed */
  onClose: (value: string | null) => void
}

/**
 * Renders the appropriate confirm dialog based on confirmState
 * (reset to online, delete, reset file).
 */
export function FileListConfirmDialogs({ confirmState, onClose }: FileListConfirmDialogsProps) {
  const t = useT()
  if (!confirmState.open) {
    return null
  }

  if (confirmState.type === 'resetToOnline') {
    return (
      <ConfirmDialog
        open
        onClose={onClose}
        title={t('editor.confirmClearCacheTitle')}
        message={t('editor.confirmClearCacheMsg')}
        buttons={[
          { label: t('common.cancel'), value: 'cancel' },
          { label: t('common.confirm'), value: 'confirm', variant: 'primary' },
        ]}
      />
    )
  }

  if (confirmState.type === 'delete') {
    const message = confirmState.isDirectory ? t('editor.confirmDeleteFolderMsg', { name: confirmState.name }) : t('editor.confirmDeleteFileMsg', { name: confirmState.name })
    return (
      <ConfirmDialog
        open
        onClose={onClose}
        title={t('common.delete')}
        message={message}
        buttons={[
          { label: t('common.cancel'), value: 'cancel' },
          { label: t('common.delete'), value: 'confirm', variant: 'primary' },
        ]}
      />
    )
  }

  if (confirmState.type === 'deleteSuite') {
    const filePreview = confirmState.files.slice(0, 6).join(', ')
    const extra = confirmState.files.length > 6 ? ` (+${confirmState.files.length - 6})` : ''
    return (
      <ConfirmDialog
        open
        onClose={onClose}
        title={t('editor.confirmDeleteSuiteTitle', { name: confirmState.capabilityId })}
        message={t('editor.confirmDeleteSuiteMsg', {
          name: confirmState.capabilityId,
          count: confirmState.files.length,
          files: `${filePreview}${extra}`,
        })}
        buttons={[
          { label: t('common.cancel'), value: 'cancel' },
          { label: t('editor.deleteEntireSuite'), value: 'confirm', variant: 'primary' },
        ]}
      />
    )
  }

  if (confirmState.type === 'resetFile') {
    return (
      <ConfirmDialog
        open
        onClose={onClose}
        title={t('editor.confirmResetFileTitle')}
        message={t('editor.confirmResetFileMsg', { name: confirmState.name })}
        buttons={[
          { label: t('common.cancel'), value: 'cancel' },
          { label: t('common.reset'), value: 'confirm', variant: 'primary' },
        ]}
      />
    )
  }

  return null
}
