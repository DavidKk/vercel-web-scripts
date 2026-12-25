'use client'

import { useT } from '@/components/i18n/LocaleProvider'

import type { FileListConfirmState, FileListContextMenuState } from './types'

export interface FileListContextMenuProps {
  /** Current context menu state (position + target); null when closed */
  contextMenu: FileListContextMenuState | null
  /** Ref for the menu container (outside click to close) */
  contextMenuRef: React.RefObject<HTMLDivElement | null>
  /** Callback when file/folder is renamed */
  onRenameFile?: (oldPath: string, newPath: string) => void
  /** Whether the file at path has unsaved changes */
  hasUnsavedChanges: (path: string) => boolean
  /** Set confirm dialog state (delete, reset file) */
  setConfirmState: (state: FileListConfirmState) => void
  /** Close context menu */
  setContextMenu: (menu: FileListContextMenuState | null) => void
  /** Start rename for the given path/name */
  onStartRename: (path: string, name: string) => void
  /** Callback when file is deleted */
  onDeleteFile?: (filePath: string) => void
}

/**
 * Right-click context menu for file list items: Rename, Reset (if unsaved), Delete.
 */
export function FileListContextMenu({
  contextMenu,
  contextMenuRef,
  onRenameFile,
  hasUnsavedChanges,
  setConfirmState,
  setContextMenu,
  onStartRename,
  onDeleteFile,
}: FileListContextMenuProps) {
  const t = useT()
  if (!contextMenu) {
    return null
  }

  return (
    <div
      ref={contextMenuRef}
      className="fixed z-[100] min-w-[132px] rounded-md border border-[var(--mm-border)] bg-[var(--mm-surface)] py-1"
      style={{ top: contextMenu.y, left: contextMenu.x, boxShadow: 'var(--mm-shadow)' }}
    >
      {onRenameFile && !contextMenu.virtualGroup && (
        <button
          className="w-full px-3 py-1.5 text-left text-xs text-[var(--mm-ink)] transition-colors hover:bg-[var(--mm-hover)] hover:text-[var(--mm-ink-strong)]"
          onClick={() => onStartRename(contextMenu.path, contextMenu.name)}
        >
          {t('editor.rename')}
        </button>
      )}
      {!contextMenu.isDirectory && hasUnsavedChanges(contextMenu.path) && (
        <button
          className="w-full px-3 py-1.5 text-left text-xs text-[var(--mm-ink)] transition-colors hover:bg-[var(--mm-hover)] hover:text-[var(--mm-ink-strong)]"
          onClick={() => {
            setConfirmState({ open: true, type: 'resetFile', path: contextMenu.path, name: contextMenu.name })
            setContextMenu(null)
          }}
        >
          {t('common.reset')}
        </button>
      )}
      {contextMenu.suiteDelete ? (
        <button
          className="w-full px-3 py-1.5 text-left text-xs text-[var(--mm-danger-text)] transition-colors hover:bg-[var(--mm-danger-bg)]"
          onClick={() => {
            setConfirmState({
              open: true,
              type: 'deleteSuite',
              capabilityId: contextMenu.suiteDelete!.capabilityId,
              files: contextMenu.suiteDelete!.files,
            })
            setContextMenu(null)
          }}
        >
          {t('editor.deleteEntireSuite')}
        </button>
      ) : (
        onDeleteFile &&
        !contextMenu.virtualGroup && (
          <button
            className="w-full px-3 py-1.5 text-left text-xs text-[var(--mm-danger-text)] transition-colors hover:bg-[var(--mm-danger-bg)]"
            onClick={() => {
              setConfirmState({
                open: true,
                type: 'delete',
                path: contextMenu.path,
                name: contextMenu.name,
                isDirectory: contextMenu.isDirectory,
              })
              setContextMenu(null)
            }}
          >
            {t('common.delete')}
          </button>
        )
      )}
    </div>
  )
}
