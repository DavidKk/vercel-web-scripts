'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { FiX } from 'react-icons/fi'
import { LuCircleAlert, LuSparkles } from 'react-icons/lu'

import { useT } from '@/components/i18n/LocaleProvider'
import type { ScriptTsDiagnostic } from '@/shared/scripts/ts-diagnostics'

import { useTabBar } from '../../hooks/useTabBar'
import { getFileIcon, getFileStatusIndicator } from '../FileListPanel/utils'

/**
 * Tab bar component props
 */
export interface TabBarProps {
  /** Callback when a tab is clicked */
  onTabClick?: (path: string) => void
  /** Callback when a tab is closed */
  onTabClose?: (path: string) => void
  /** Live TypeScript diagnostics for the active file */
  activeDiagnostics?: ScriptTsDiagnostic[]
  /** Jump to a 1-based line in the active editor */
  onNavigateToLine?: (line: number) => void
  /** Trigger Kiki Agent to inspect and fix diagnostics in the active file */
  onFixWithAgent?: (diagnostics: ScriptTsDiagnostic[]) => void
}

/**
 * Get file name from path
 * @param path File path
 * @returns File name
 */
function getFileName(path: string): string {
  return path.split('/').pop() || path
}

/**
 * Tab bar component for ScriptEditor
 * Displays open files as tabs with ability to switch and close
 */
export default function TabBar({ onTabClick, onTabClose, activeDiagnostics = [], onNavigateToLine, onFixWithAgent }: TabBarProps) {
  const t = useT()
  const tabBar = useTabBar()
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; path: string } | null>(null)
  const contextMenuRef = useRef<HTMLDivElement>(null)
  const scrollContainerRef = useRef<HTMLDivElement>(null)

  // Handle outside click to close context menu
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (contextMenuRef.current && !contextMenuRef.current.contains(e.target as Node)) {
        setContextMenu(null)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  /**
   * Handle context menu
   * @param e Mouse event
   * @param path File path
   */
  function handleContextMenu(e: React.MouseEvent, path: string) {
    e.preventDefault()
    e.stopPropagation()
    setContextMenu({ x: e.clientX, y: e.clientY, path })
  }

  /**
   * Handle tab click
   * @param path File path
   */
  function handleTabClick(path: string) {
    tabBar.switchTab(path)
    onTabClick?.(path)
  }

  /**
   * Handle tab close
   * @param path File path
   * @param e Mouse event
   */
  function handleTabClose(path: string, e?: React.MouseEvent) {
    e?.stopPropagation()
    tabBar.closeTab(path)
    onTabClose?.(path)
  }

  /**
   * Handle close current tab
   */
  function handleCloseCurrent() {
    if (contextMenu?.path) {
      handleTabClose(contextMenu.path)
      setContextMenu(null)
    }
  }

  /**
   * Handle close tabs to the right
   */
  function handleCloseTabsToRight() {
    if (contextMenu?.path) {
      tabBar.closeTabsToRight(contextMenu.path)
      setContextMenu(null)
    }
  }

  /**
   * Handle close other tabs
   */
  function handleCloseOtherTabs() {
    if (contextMenu?.path) {
      tabBar.closeOtherTabs(contextMenu.path)
      setContextMenu(null)
    }
  }

  /**
   * Handle close all tabs
   */
  function handleCloseAllTabs() {
    tabBar.closeAllTabs()
    setContextMenu(null)
  }

  // Get all tab information
  const tabInfos = useMemo(() => tabBar.getAllTabInfo(), [tabBar])

  if (tabInfos.length === 0) {
    return null
  }

  const errorDiagnostics = activeDiagnostics.filter((d) => d.severity === 'error')
  const firstError = errorDiagnostics[0]

  return (
    <>
      <div className="h-[33px] shrink-0 bg-[var(--mm-hover)] border-b border-[var(--mm-border)] flex items-center justify-between overflow-hidden">
        <div
          ref={scrollContainerRef}
          className="flex-1 min-w-0 h-full flex items-center overflow-x-auto [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]"
        >
          {tabInfos.map((tab) => {
            const isActive = tab.path === tabBar.activeTab
            const fileName = getFileName(tab.path)
            const statusIndicator =
              tab.status !== undefined
                ? getFileStatusIndicator(tab.status, {
                    unsaved: t('editor.statusUnsaved'),
                    savedLocally: t('editor.statusSavedLocally'),
                    deleted: t('editor.statusDeleted'),
                  })
                : null

            return (
              <div
                key={tab.path}
                className={`
                  group flex items-center gap-1.5 px-3 py-1.5 h-full cursor-pointer
                  border-r border-[var(--mm-border)] min-w-[120px] max-w-[200px]
                  transition-colors duration-150
                  ${isActive ? 'bg-[var(--mm-surface)] text-[var(--mm-ink-strong)] shadow-[inset_0_2px_0_var(--mm-accent)]' : 'bg-[var(--mm-surface-2)] text-[var(--mm-ink-muted)] hover:bg-[var(--mm-hover)] hover:text-[var(--mm-ink)]'}
                `}
                onClick={() => handleTabClick(tab.path)}
                onContextMenu={(e) => handleContextMenu(e, tab.path)}
                title={tab.path}
              >
                {/* File icon */}
                <span className="flex-shrink-0">{getFileIcon(fileName)}</span>

                {/* File name */}
                <span className={`text-xs flex-1 truncate ${tab.isPreview ? 'italic' : ''}`}>{fileName}</span>

                {/* State indicator or close button */}
                <div className="flex items-center gap-1 flex-shrink-0">
                  {/* File status indicator */}
                  {statusIndicator && <div className="flex-shrink-0 flex items-center">{statusIndicator}</div>}

                  {/* Close button */}
                  <button
                    className="opacity-0 group-hover:opacity-100 p-0.5 hover:bg-[var(--mm-border-hover)] rounded text-[var(--mm-ink-muted)] hover:text-[var(--mm-ink-strong)] transition-all duration-150"
                    onClick={(e) => handleTabClose(tab.path, e)}
                    title={t('editor.closeTab')}
                  >
                    <FiX className="w-3 h-3" />
                  </button>
                </div>
              </div>
            )
          })}
        </div>

        {errorDiagnostics.length > 0 && (
          <div className="flex shrink-0 items-center gap-1 px-2">
            <button
              type="button"
              onClick={() => {
                if (firstError && onNavigateToLine) {
                  onNavigateToLine(firstError.line)
                }
              }}
              title={firstError ? `L${firstError.line} TS${firstError.code}: ${firstError.message}` : undefined}
              className="inline-flex h-5 items-center gap-1 rounded-full bg-red-500/12 px-2 text-[11px] font-medium text-red-500 hover:bg-red-500/20 transition-colors"
            >
              <LuCircleAlert className="w-3 h-3 shrink-0" aria-hidden="true" />
              <span className="tabular-nums">{errorDiagnostics.length}</span>
            </button>
            {onFixWithAgent && (
              <button
                type="button"
                onClick={() => onFixWithAgent(errorDiagnostics)}
                title={t('editor.fixWithKikiTip')}
                className="inline-flex h-5 items-center gap-1 rounded-full border border-[var(--mm-accent)]/35 bg-[var(--mm-accent-soft)] px-2 text-[11px] font-medium text-[var(--mm-accent-text)] hover:opacity-90 transition-opacity"
              >
                <LuSparkles className="w-3 h-3 shrink-0" aria-hidden="true" />
                <span>{t('editor.fixWithKiki')}</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Context Menu */}
      {contextMenu && (
        <div
          ref={contextMenuRef}
          className="fixed z-[100] min-w-[152px] rounded-md border border-[var(--mm-border)] bg-[var(--mm-surface)] py-1"
          style={{ top: contextMenu.y, left: contextMenu.x, boxShadow: 'var(--mm-shadow)' }}
        >
          <button
            className="w-full px-3 py-1.5 text-left text-xs text-[var(--mm-ink)] transition-colors hover:bg-[var(--mm-hover)] hover:text-[var(--mm-ink-strong)]"
            onClick={handleCloseCurrent}
          >
            {t('editor.closeItem')}
          </button>
          <button
            className="w-full px-3 py-1.5 text-left text-xs text-[var(--mm-ink)] transition-colors hover:bg-[var(--mm-hover)] hover:text-[var(--mm-ink-strong)]"
            onClick={handleCloseTabsToRight}
          >
            {t('editor.closeTabsToRight')}
          </button>
          <button
            className="w-full px-3 py-1.5 text-left text-xs text-[var(--mm-ink)] transition-colors hover:bg-[var(--mm-hover)] hover:text-[var(--mm-ink-strong)]"
            onClick={handleCloseOtherTabs}
          >
            {t('editor.closeOthers')}
          </button>
          <button className="w-full px-3 py-1.5 text-left text-xs text-[var(--mm-danger-text)] transition-colors hover:bg-[var(--mm-danger-bg)]" onClick={handleCloseAllTabs}>
            {t('editor.closeAll')}
          </button>
        </div>
      )}
    </>
  )
}
