'use client'

import { FiTrash2 } from 'react-icons/fi'
import { LuGlobe, LuRadar, LuSparkles } from 'react-icons/lu'
import { VscFolder } from 'react-icons/vsc'

import { useT } from '@/components/i18n/LocaleProvider'
import type { FileStatus } from '@/components/ScriptEditor/types'

import type { FileListConfirmState, FileNode } from './types'
import { FILE_LIST_ROW } from './types'
import { getFileIcon, getFileStatusIndicator, isMacOS } from './utils'

export interface FileTreeNodeProps {
  /** Tree node to render */
  node: FileNode
  /** Indentation level (0 = root) */
  level?: number
  /** Set of expanded directory paths */
  expandedPaths: Set<string>
  /** Currently selected file path */
  selectedFile: string | null
  /** Path currently being renamed */
  editingPath: string | null
  /** Value of the rename input */
  editingValue: string
  /** Ref for the selected row (scroll into view) */
  selectedItemRef: React.RefObject<HTMLDivElement | null>
  /** Get file status for path (for status indicator) */
  getFileStatus: (path: string) => FileStatus | undefined
  /** Callback when file is selected */
  onSelectFile: (path: string, options?: { preview?: boolean }) => void
  /** Toggle directory expand/collapse */
  toggleExpand: (path: string) => void
  /** Start editing (rename) for path */
  setEditingPath: (path: string | null) => void
  /** Set rename input value */
  setEditingValue: (value: string) => void
  /** Context menu handler */
  onContextMenu: (
    e: React.MouseEvent,
    path: string,
    name: string,
    isDirectory: boolean,
    meta?: { virtualGroup?: boolean; suiteDelete?: { capabilityId: string; files: string[] } }
  ) => void
  /** Finish rename (commit or cancel) */
  onFinishRename: () => void
  /** Set confirm dialog state (e.g. delete) */
  setConfirmState: (state: FileListConfirmState) => void
  /** Callback when file/folder is deleted */
  onDeleteFile?: (filePath: string) => void
}

function getBadgeClassName(tone: NonNullable<FileNode['badge']>['tone']): string {
  switch (tone) {
    case 'skill':
      return 'bg-[var(--mm-magic-soft)] text-[var(--mm-magic-text)]'
    case 'probe':
      return 'bg-amber-500/15 text-amber-500'
    case 'dynamic':
      return 'bg-emerald-500/15 text-emerald-500'
    case 'count':
    default:
      return 'bg-[var(--mm-accent-soft)] text-[var(--mm-accent-text)]'
  }
}

/**
 * Renders a single file or directory tree node; recursively renders children when directory is expanded.
 */
export function FileTreeNode({
  node,
  level = 0,
  expandedPaths,
  selectedFile,
  editingPath,
  editingValue,
  selectedItemRef,
  getFileStatus,
  onSelectFile,
  toggleExpand,
  setEditingPath,
  setEditingValue,
  onContextMenu,
  onFinishRename,
  setConfirmState,
  onDeleteFile,
}: FileTreeNodeProps) {
  const t = useT()
  const isExpanded = expandedPaths.has(node.path)
  const isEditing = editingPath === node.path
  const isSelected = selectedFile === node.path
  const Icon = node.isDirectory ? (
    <VscFolder className={`w-3.5 h-3.5 ${isExpanded ? 'text-[#3b82f6]' : 'text-[var(--mm-ink)]'}`} />
  ) : node.semanticRole === 'skill' ? (
    <LuSparkles className="w-3.5 h-3.5 text-[var(--mm-magic-text)]" aria-hidden="true" />
  ) : node.semanticRole === 'probe' ? (
    <LuRadar className="w-3.5 h-3.5 text-amber-500" aria-hidden="true" />
  ) : node.semanticRole === 'adapter' ? (
    <LuGlobe className="w-3.5 h-3.5 text-emerald-500" aria-hidden="true" />
  ) : (
    getFileIcon(node.name)
  )
  const status = !node.isDirectory ? getFileStatus(node.path) : undefined
  const statusIndicator =
    status !== undefined
      ? getFileStatusIndicator(status, {
          unsaved: t('editor.statusUnsaved'),
          savedLocally: t('editor.statusSavedLocally'),
          deleted: t('editor.statusDeleted'),
        })
      : null

  return (
    <div key={node.path}>
      <div
        ref={isSelected ? selectedItemRef : null}
        className={`
          group flex items-center cursor-pointer select-none
          transition-colors duration-150 outline-none focus:outline-none
          ${isSelected ? 'bg-[var(--mm-accent-soft)] text-[var(--mm-accent-text)] shadow-[inset_2px_0_0_var(--mm-accent)]' : 'text-[var(--mm-ink)] hover:bg-[var(--mm-hover)]'}
        `}
        style={{
          paddingLeft: `${level * 12 + 8}px`,
          paddingRight: FILE_LIST_ROW.paddingRight,
          paddingTop: FILE_LIST_ROW.paddingTop,
          paddingBottom: FILE_LIST_ROW.paddingBottom,
          minHeight: FILE_LIST_ROW.minHeight,
          fontSize: FILE_LIST_ROW.fontSize,
          lineHeight: FILE_LIST_ROW.lineHeight,
        }}
        onClick={() => {
          if (node.isDirectory) {
            toggleExpand(node.path)
          } else {
            onSelectFile(node.path, { preview: true })
          }
        }}
        onDoubleClick={() => {
          if (!node.isDirectory) {
            onSelectFile(node.path, { preview: false })
          }
        }}
        onContextMenu={(e) => onContextMenu(e, node.path, node.name, node.isDirectory, { virtualGroup: node.virtualGroup, suiteDelete: node.suiteDelete })}
        onKeyDown={(e) => {
          if (isSelected && !node.virtualGroup) {
            if ((isMacOS() && e.key === 'Enter') || (!isMacOS() && e.key === 'F2')) {
              e.preventDefault()
              e.stopPropagation()
              if (!isEditing) {
                setEditingPath(node.path)
                setEditingValue(node.name)
              }
            }
          }
        }}
        tabIndex={isSelected ? 0 : -1}
      >
        <div className="w-3 h-3 mr-1 flex items-center justify-center flex-shrink-0">
          {node.isDirectory ? (
            <svg className={`w-3 h-3 transition-transform ${isExpanded ? 'rotate-90' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
            </svg>
          ) : (
            statusIndicator
          )}
        </div>
        <span className="mr-1.5 flex-shrink-0">{Icon}</span>
        {isEditing ? (
          <div className="flex items-center flex-1 bg-[var(--mm-hover)]">
            <input
              autoFocus
              className="bg-transparent text-[var(--mm-ink-strong)] px-1 outline-none flex-1 min-w-0"
              style={{ fontSize: FILE_LIST_ROW.fontSize, lineHeight: FILE_LIST_ROW.lineHeight }}
              value={editingValue}
              onChange={(e) => setEditingValue(e.target.value)}
              onBlur={onFinishRename}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  onFinishRename()
                }
                if (e.key === 'Escape') {
                  setEditingPath(null)
                  setEditingValue('')
                }
              }}
            />
          </div>
        ) : (
          <div className="flex min-w-0 flex-1 items-center gap-1.5" title={!node.virtualGroup ? node.name : undefined}>
            {node.badge && node.badge.tone !== 'count' ? (
              <span className={`shrink-0 rounded px-1 py-0.5 font-mono text-[9.5px] font-semibold leading-none ${getBadgeClassName(node.badge.tone)}`}>{node.badge.text}</span>
            ) : null}
            <span className="min-w-0 truncate" style={{ fontSize: FILE_LIST_ROW.fontSize, lineHeight: FILE_LIST_ROW.lineHeight }}>
              {node.displayLabel || node.name}
            </span>
            {node.badge && node.badge.tone === 'count' && !(isExpanded && node.badge.hideWhenExpanded) ? (
              <span className={`shrink-0 rounded-full px-1.5 py-0.5 font-mono text-[10px] font-medium leading-none tabular-nums ${getBadgeClassName('count')}`}>
                {node.badge.text}
              </span>
            ) : null}
          </div>
        )}
        {node.suiteDelete && !isEditing ? (
          <button
            className="opacity-0 group-hover:opacity-100 p-0.5 hover:bg-[var(--mm-border-hover)] rounded text-gray-400 hover:text-red-400 transition-all duration-150"
            onClick={(e) => {
              e.preventDefault()
              e.stopPropagation()
              setConfirmState({
                open: true,
                type: 'deleteSuite',
                capabilityId: node.suiteDelete!.capabilityId,
                files: node.suiteDelete!.files,
              })
            }}
            title={t('editor.deleteSuiteTip', { name: node.suiteDelete.capabilityId })}
          >
            <FiTrash2 className="w-3 h-3" />
          </button>
        ) : (
          onDeleteFile &&
          !isEditing &&
          !node.virtualGroup && (
            <button
              className="opacity-0 group-hover:opacity-100 p-0.5 hover:bg-[var(--mm-border-hover)] rounded text-gray-400 hover:text-red-400 transition-all duration-150"
              onClick={(e) => {
                e.preventDefault()
                e.stopPropagation()
                setConfirmState({
                  open: true,
                  type: 'delete',
                  path: node.path,
                  name: node.name,
                  isDirectory: node.isDirectory,
                })
              }}
              title={node.isDirectory ? t('editor.deleteFolderTip') : t('editor.deleteFileTip')}
            >
              <FiTrash2 className="w-3 h-3" />
            </button>
          )
        )}
      </div>
      {node.isDirectory && isExpanded && (
        <div>
          {Array.from(node.children.values())
            .sort((a, b) => {
              if (node.virtualGroup) {
                return 0
              }
              if (a.isDirectory !== b.isDirectory) {
                return a.isDirectory ? -1 : 1
              }
              return a.name.localeCompare(b.name)
            })
            .map((child) => (
              <FileTreeNode
                key={child.path}
                node={child}
                level={level + 1}
                expandedPaths={expandedPaths}
                selectedFile={selectedFile}
                editingPath={editingPath}
                editingValue={editingValue}
                selectedItemRef={selectedItemRef}
                getFileStatus={getFileStatus}
                onSelectFile={onSelectFile}
                toggleExpand={toggleExpand}
                setEditingPath={setEditingPath}
                setEditingValue={setEditingValue}
                onContextMenu={onContextMenu}
                onFinishRename={onFinishRename}
                setConfirmState={setConfirmState}
                onDeleteFile={onDeleteFile}
              />
            ))}
        </div>
      )}
    </div>
  )
}
