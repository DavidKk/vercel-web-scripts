'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { FiPlus } from 'react-icons/fi'
import { VscChevronDown, VscChevronRight, VscFileCode, VscFolder, VscMarkdown } from 'react-icons/vsc'

import { useFileState } from '@/components/ScriptEditor/context/FileStateContext'
import { FileStatus } from '@/components/ScriptEditor/types'
import { Tooltip } from '@/components/Tooltip'
import { EmptyState, FileListSkeleton, InfiniteScrollSentinel, ScrollArea } from '@/components/ui'
import { isManagedScriptFilename } from '@/shared/managed-script-files'
import { isManagedSkillFilename } from '@/shared/skills/filenames'
import { buildSkillMarkdown } from '@/shared/skills/parser'

import { FileListConfirmDialogs } from './FileListConfirmDialogs'
import { FileListContextMenu } from './FileListContextMenu'
import { FileListPanelHeader, type NewArtifactKind } from './FileListPanelHeader'
import { buildFileTree, findNodeByPath } from './fileTree'
import { FileTreeNode } from './FileTreeNode'
import { SectionSearchDropdown } from './SectionSearchDropdown'
import type { FileListConfirmState, FileListContextMenuState, FileListPanelProps, FileNode } from './types'
import { FILE_LIST_ROW } from './types'
import { isMacOS } from './utils'

export type { FileListPanelProps } from './types'

type ArtifactGroupKey = 'scripts' | 'skills'

const GROUP_BATCH_SIZE = 20

function classifyArtifactGroup(filePath: string): ArtifactGroupKey | null {
  if (isManagedSkillFilename(filePath)) return 'skills'
  if (isManagedScriptFilename(filePath)) return 'scripts'
  return null
}

function buildNewScriptTemplate(fileName: string): string {
  const title = fileName.replace(/\.(ts|js)$/i, '')
  return [
    '// ==UserScript==',
    `// @name         ${title}`,
    '// @version      0.1.0',
    '// @description  Describe what this Agent-maintained script does',
    '// @match        *://*/*',
    '// ==/UserScript==',
    '',
    'export default function main() {',
    '  // Implemented / maintained by Agent',
    '}',
    '',
  ].join('\n')
}

function buildNewSkillTemplate(fileName: string): string {
  const slug = fileName.replace(/\.skill\.md$/i, '')
  return buildSkillMarkdown({
    name: slug,
    description: 'Describe when and how the Agent should apply this Skill',
    version: '0.1.0',
    triggers: {
      keywords: [slug],
    },
    body: `# ${slug}\n\n## Goal\nDescribe the workflow outcome.\n\n## Steps\n1. Inspect the page context and available WebMCP/script tools.\n2. Execute the minimal required actions.\n3. Verify the result before replying.\n`,
  })
}

function sortFileNodes(tree: FileNode): FileNode[] {
  return Array.from(tree.children.values()).sort((a, b) => {
    if (a.isDirectory !== b.isDirectory) {
      return a.isDirectory ? -1 : 1
    }
    return a.name.localeCompare(b.name)
  })
}

function collectVisibleFilePaths(tree: FileNode, expandedPaths: Set<string>): string[] {
  const result: string[] = []
  const visit = (node: FileNode) => {
    for (const child of sortFileNodes(node)) {
      if (child.isDirectory) {
        if (expandedPaths.has(child.path)) {
          visit(child)
        }
      } else {
        result.push(child.path)
      }
    }
  }
  visit(tree)
  return result
}

/**
 * File list panel component
 */
export default function FileListPanel({
  selectedFile,
  onSelectFile,
  onDeleteFile,
  onAddFile,
  onRenameFile,
  isLoading = false,
  onResetToOnline,
  readOnly = false,
}: FileListPanelProps) {
  const fileState = useFileState()
  const [expandedPaths, setExpandedPaths] = useState<Set<string>>(new Set())
  const [editingPath, setEditingPath] = useState<string | null>(null)
  const [editingValue, setEditingValue] = useState('')
  const [addingKind, setAddingKind] = useState<NewArtifactKind | null>(null)
  const [expandedGroups, setExpandedGroups] = useState<Record<ArtifactGroupKey, boolean>>({
    scripts: true,
    skills: true,
  })
  const [contextMenu, setContextMenu] = useState<FileListContextMenuState | null>(null)
  const [sectionQueries, setSectionQueries] = useState<Record<ArtifactGroupKey, string>>({
    scripts: '',
    skills: '',
  })
  const [visibleLimits, setVisibleLimits] = useState<Record<ArtifactGroupKey, number>>({
    scripts: GROUP_BATCH_SIZE,
    skills: GROUP_BATCH_SIZE,
  })
  const [searchMenuOpen, setSearchMenuOpen] = useState<Record<ArtifactGroupKey, boolean>>({
    scripts: false,
    skills: false,
  })
  const [searchOpenSeq, setSearchOpenSeq] = useState<Record<ArtifactGroupKey, number>>({
    scripts: 0,
    skills: 0,
  })
  const hoveredGroupRef = useRef<ArtifactGroupKey | null>(null)
  const [isResettingToOnline, setIsResettingToOnline] = useState(false)
  const [confirmState, setConfirmState] = useState<FileListConfirmState>({ open: false })
  const isAnySearchOpen = searchMenuOpen.scripts || searchMenuOpen.skills

  // Get all file paths from context
  const filePaths = useMemo(() => {
    return Object.keys(fileState.files).filter((path) => {
      const file = fileState.getFile(path)
      // Filter out deleted files from the list
      return file && file.status !== FileStatus.Deleted
    })
  }, [fileState.files, fileState])

  const root = useMemo(() => buildFileTree(filePaths), [filePaths])
  const contextMenuRef = useRef<HTMLDivElement>(null)
  const scrollContainerRef = useRef<HTMLDivElement>(null)
  const selectedItemRef = useRef<HTMLDivElement>(null)
  const fileTreePanelRef = useRef<HTMLDivElement>(null)

  const totalCounts = useMemo(() => {
    let scripts = 0
    let skills = 0
    for (const path of filePaths) {
      const group = classifyArtifactGroup(path)
      if (group === 'skills') skills += 1
      else if (group === 'scripts') scripts += 1
    }
    return { scripts, skills }
  }, [filePaths])

  const groupedTrees = useMemo(() => {
    const scriptsQuery = sectionQueries.scripts.trim().toLowerCase()
    const skillsQuery = sectionQueries.skills.trim().toLowerCase()
    const scripts: string[] = []
    const skills: string[] = []
    for (const path of filePaths) {
      const group = classifyArtifactGroup(path)
      if (group === 'skills') {
        if (!skillsQuery || path.toLowerCase().includes(skillsQuery)) skills.push(path)
      } else if (group === 'scripts') {
        if (!scriptsQuery || path.toLowerCase().includes(scriptsQuery)) scripts.push(path)
      }
    }
    return {
      scripts: { count: scripts.length, tree: buildFileTree(scripts) },
      skills: { count: skills.length, tree: buildFileTree(skills) },
    }
  }, [filePaths, sectionQueries.scripts, sectionQueries.skills])

  // Auto-expand directories when searching
  useEffect(() => {
    const activeQueries: Array<[ArtifactGroupKey, string]> = [
      ['scripts', sectionQueries.scripts.trim().toLowerCase()],
      ['skills', sectionQueries.skills.trim().toLowerCase()],
    ]
    const pathsToExpand = new Set<string>()
    for (const [group, query] of activeQueries) {
      if (!query) continue
      filePaths.forEach((filePath) => {
        if (classifyArtifactGroup(filePath) === group && filePath.toLowerCase().includes(query)) {
          const parts = filePath.split('/')
          for (let i = 1; i < parts.length; i++) {
            pathsToExpand.add(parts.slice(0, i).join('/'))
          }
        }
      })
    }
    if (pathsToExpand.size > 0) {
      setExpandedPaths((prev) => {
        const next = new Set(prev)
        pathsToExpand.forEach((path) => next.add(path))
        return next
      })
    }
  }, [sectionQueries.scripts, sectionQueries.skills, filePaths])

  // Auto-focus file tree container when selection changes
  useEffect(() => {
    if (selectedFile && scrollContainerRef.current && !editingPath && !isAnySearchOpen) {
      setTimeout(() => {
        scrollContainerRef.current?.focus()
      }, 0)
    }
  }, [selectedFile, editingPath, isAnySearchOpen])

  // Handle Cmd+F / Ctrl+F keyboard shortcut — opens the portaled search dropdown for the target section
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'f') {
        e.preventDefault()
        const selectedGroup = selectedFile ? classifyArtifactGroup(selectedFile) : null
        const targetGroup: ArtifactGroupKey = hoveredGroupRef.current ?? selectedGroup ?? 'scripts'
        setExpandedGroups((prev) => (prev[targetGroup] ? prev : { ...prev, [targetGroup]: true }))
        setSearchOpenSeq((prev) => ({ ...prev, [targetGroup]: prev[targetGroup] + 1 }))
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [selectedFile])

  // Auto-scroll to selected file
  useEffect(() => {
    if (selectedFile && selectedItemRef.current) {
      selectedItemRef.current.scrollIntoView({
        behavior: 'smooth',
        block: 'nearest',
      })
    }
  }, [selectedFile])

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

  // Auto-expand directories, group, and infinite-scroll batch containing selected file
  useEffect(() => {
    if (selectedFile) {
      const group = classifyArtifactGroup(selectedFile)
      if (group) {
        setExpandedGroups((prev) => (prev[group] ? prev : { ...prev, [group]: true }))
        const topSegment = selectedFile.split('/')[0]
        const topNodes = sortFileNodes(groupedTrees[group].tree)
        const idx = topNodes.findIndex((n) => n.name === topSegment || n.path === topSegment || n.path === selectedFile)
        if (idx >= 0) {
          const needed = Math.ceil((idx + 1) / GROUP_BATCH_SIZE) * GROUP_BATCH_SIZE
          setVisibleLimits((prev) => (prev[group] >= needed ? prev : { ...prev, [group]: needed }))
        }
      }

      const parts = selectedFile.split('/')
      const pathsToExpand = new Set<string>()
      for (let i = 1; i < parts.length; i++) {
        pathsToExpand.add(parts.slice(0, i).join('/'))
      }
      setExpandedPaths((prev) => {
        const next = new Set(prev)
        pathsToExpand.forEach((path) => next.add(path))
        return next
      })
    }
  }, [selectedFile, groupedTrees])

  const toggleExpand = (path: string) => {
    setExpandedPaths((prev) => {
      const next = new Set(prev)
      if (next.has(path)) {
        next.delete(path)
      } else {
        next.add(path)
      }
      return next
    })
  }

  const handleStartRename = (path: string, name: string) => {
    setEditingPath(path)
    setEditingValue(name)
    setContextMenu(null)
  }

  const handleFinishRename = () => {
    if (editingPath && editingValue) {
      const oldName = editingPath.split('/').pop() || ''
      if (editingValue !== oldName) {
        const dirPath = editingPath.includes('/') ? editingPath.substring(0, editingPath.lastIndexOf('/') + 1) : ''
        const newPath = dirPath + editingValue

        // Check if it's a directory by finding the node in the root tree
        const node = findNodeByPath(root, editingPath)
        const isDirectory = node?.isDirectory ?? false

        if (isDirectory) {
          // For directory rename, update all files under this directory
          const filesToRename: Array<{ oldPath: string; newPath: string }> = []
          filePaths.forEach((filePath) => {
            if (filePath.startsWith(editingPath + '/')) {
              const relativePath = filePath.substring(editingPath.length)
              filesToRename.push({
                oldPath: filePath,
                newPath: newPath + relativePath,
              })
            }
          })

          // Rename all files in the directory
          filesToRename.forEach(({ oldPath, newPath }) => {
            onRenameFile?.(oldPath, newPath)
          })
        } else {
          // For file rename, just rename the file
          onRenameFile?.(editingPath, newPath)
        }
      }
    }
    setEditingPath(null)
    setEditingValue('')
  }

  const handleStartAdd = (kind: NewArtifactKind = 'script') => {
    setAddingKind(kind)
    setEditingValue('')
    const groupKey: ArtifactGroupKey = kind === 'skill' ? 'skills' : 'scripts'
    setExpandedGroups((prev) => (prev[groupKey] ? prev : { ...prev, [groupKey]: true }))
  }

  const handleFinishAdd = () => {
    const raw = editingValue.trim()
    const kind = addingKind ?? 'script'
    if (raw) {
      if (kind === 'skill') {
        const base = raw.replace(/\.skill\.md$/i, '').replace(/\.md$/i, '')
        const fileName = `${base}.skill.md`
        onAddFile?.(fileName, buildNewSkillTemplate(fileName))
      } else {
        const fileName = raw.endsWith('.ts') || raw.endsWith('.js') ? raw : `${raw}.ts`
        onAddFile?.(fileName, buildNewScriptTemplate(fileName))
      }
    }
    setAddingKind(null)
    setEditingValue('')
  }

  const toggleGroup = (key: ArtifactGroupKey) => {
    setExpandedGroups((prev) => ({ ...prev, [key]: !prev[key] }))
  }

  const handleContextMenu = (e: React.MouseEvent, path: string, name: string, isDirectory: boolean) => {
    e.preventDefault()
    setContextMenu({ x: e.clientX, y: e.clientY, path, name, isDirectory })
  }

  const getFileStatus = (path: string) => fileState.getFile(path)?.status

  const handleConfirmClose = (value: string | null) => {
    if (value === 'confirm' && confirmState.open) {
      if (confirmState.type === 'resetToOnline') {
        setIsResettingToOnline(true)
        Promise.resolve(onResetToOnline?.()).finally(() => setIsResettingToOnline(false))
      }
      if (confirmState.type === 'delete') {
        if (confirmState.isDirectory) {
          const filesToDelete = filePaths.filter((p) => p.startsWith(confirmState.path + '/'))
          filesToDelete.forEach((p) => onDeleteFile?.(p))
        } else {
          onDeleteFile?.(confirmState.path)
        }
      }
      if (confirmState.type === 'resetFile') {
        fileState.resetFile(confirmState.path)
      }
    }
    setConfirmState({ open: false })
    setContextMenu(null)
  }

  return (
    <div
      ref={fileTreePanelRef}
      className="w-full h-full bg-[var(--mm-header)] border-r border-[var(--mm-border)] flex flex-col relative"
      style={{ fontSize: FILE_LIST_ROW.fontSize, lineHeight: FILE_LIST_ROW.lineHeight }}
    >
      <FileListPanelHeader onResetToOnline={onResetToOnline} setConfirmState={setConfirmState} readOnly={readOnly} isResettingToOnline={isResettingToOnline} />

      {/* File tree */}
      <ScrollArea
        scrollRef={scrollContainerRef}
        reserveGutter={false}
        className="flex-1 min-h-0"
        scrollClassName="flex flex-col outline-none focus:ring-0"
        scrollProps={{
          role: 'tree',
          tabIndex: 0,
          onKeyDown: (e) => {
            if (selectedFile && !editingPath && !isAnySearchOpen) {
              if ((isMacOS() && e.key === 'Enter') || (!isMacOS() && e.key === 'F2')) {
                e.preventDefault()
                e.stopPropagation()
                const selectedNode = findNodeByPath(root, selectedFile)
                if (selectedNode) {
                  setEditingPath(selectedFile)
                  const itemName = selectedFile.split('/').pop() || selectedFile
                  setEditingValue(itemName)
                }
              }
            }
          },
        }}
      >
        {/* Loading state */}
        {isLoading ? (
          <FileListSkeleton />
        ) : root.children.size === 0 ? (
          /* Empty state */
          <EmptyState density="panel" icon={<VscFolder className="h-9 w-9" aria-hidden="true" />} title="No artifacts" hint="Hover a group header and click + to create" />
        ) : (
          /* Grouped artifact lists */
          (
            [
              {
                key: 'scripts' as const,
                label: 'Scripts',
                total: totalCounts.scripts,
                data: groupedTrees.scripts,
                badgeClass: 'bg-[var(--mm-accent-soft)] text-[var(--mm-accent-text)]',
              },
              {
                key: 'skills' as const,
                label: 'Skills',
                total: totalCounts.skills,
                data: groupedTrees.skills,
                badgeClass: 'bg-[var(--mm-magic-soft)] text-[var(--mm-magic-text)]',
              },
            ] as const
          ).map(({ key, label, total, data, badgeClass }) => {
            const query = sectionQueries[key]
            const hasQuery = query.trim().length > 0
            const toolsPinned = searchMenuOpen[key] || hasQuery
            const isAddingInGroup = (key === 'skills' && addingKind === 'skill') || (key === 'scripts' && addingKind === 'script')
            const isOpen = isAddingInGroup || hasQuery || expandedGroups[key]
            const isEmptyOpen = isOpen && data.count === 0 && !isAddingInGroup
            return (
              <div
                key={key}
                className={`border-b border-[var(--mm-border-subtle)] last:border-b-0 ${isEmptyOpen ? 'flex flex-1 min-h-[140px] flex-col' : 'shrink-0'}`}
                onMouseEnter={() => {
                  hoveredGroupRef.current = key
                }}
                onMouseLeave={() => {
                  if (hoveredGroupRef.current === key) hoveredGroupRef.current = null
                }}
              >
                <div className="group sticky top-0 z-10 shrink-0 w-full h-[28px] px-2 flex items-center justify-between gap-1 bg-[var(--mm-header)] hover:bg-[var(--mm-surface-2)] transition-colors">
                  <button
                    type="button"
                    onClick={() => toggleGroup(key)}
                    className="flex min-w-0 flex-1 items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--mm-ink-muted)] group-hover:text-[var(--mm-ink)] transition-colors"
                    aria-expanded={isOpen}
                  >
                    {isOpen ? <VscChevronDown className="w-3.5 h-3.5 shrink-0" /> : <VscChevronRight className="w-3.5 h-3.5 shrink-0" />}
                    <span className="truncate">{label}</span>
                    <span className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-mono font-medium leading-none tabular-nums ${badgeClass}`}>{total}</span>
                  </button>
                  <div
                    className={`flex shrink-0 items-center gap-0.5 transition-opacity ${
                      toolsPinned
                        ? 'opacity-100'
                        : 'pointer-events-none opacity-0 group-hover:pointer-events-auto group-hover:opacity-100 focus-within:pointer-events-auto focus-within:opacity-100'
                    }`}
                  >
                    {onAddFile ? (
                      <Tooltip
                        content={readOnly ? 'Read-only mode' : key === 'skills' ? 'New Skill' : 'New Script'}
                        placement="bottom"
                        wrapperClassName={`inline-flex items-center ${readOnly ? 'cursor-not-allowed' : ''}`}
                      >
                        <button
                          type="button"
                          disabled={readOnly}
                          aria-label={key === 'skills' ? 'New Skill' : 'New Script'}
                          onClick={(e) => {
                            e.stopPropagation()
                            if (readOnly) return
                            handleStartAdd(key === 'skills' ? 'skill' : 'script')
                          }}
                          className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-[var(--mm-ink-subtle)] hover:bg-[var(--mm-border-hover)] hover:text-[var(--mm-ink-strong)] transition-colors disabled:opacity-40 ${
                            readOnly ? 'pointer-events-none' : ''
                          }`}
                        >
                          <FiPlus className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </Tooltip>
                    ) : null}
                    <SectionSearchDropdown
                      label={`Search ${label}`}
                      placeholder={`Search ${label.toLowerCase()}...`}
                      value={query}
                      openRequestSeq={searchOpenSeq[key]}
                      onOpenChange={(next) => {
                        setSearchMenuOpen((prev) => ({ ...prev, [key]: next }))
                        if (next) setExpandedGroups((prev) => (prev[key] ? prev : { ...prev, [key]: true }))
                      }}
                      onChange={(next) => {
                        setSectionQueries((prev) => ({ ...prev, [key]: next }))
                        setVisibleLimits((prev) => ({ ...prev, [key]: GROUP_BATCH_SIZE }))
                        if (next.trim()) setExpandedGroups((prev) => (prev[key] ? prev : { ...prev, [key]: true }))
                      }}
                      onNavigate={(delta) => {
                        setExpandedGroups((prev) => (prev[key] ? prev : { ...prev, [key]: true }))
                        const visible = collectVisibleFilePaths(data.tree, expandedPaths)
                        if (visible.length === 0) return
                        const currentIdx = selectedFile ? visible.indexOf(selectedFile) : -1
                        const nextIdx = currentIdx === -1 ? (delta === 1 ? 0 : visible.length - 1) : (currentIdx + delta + visible.length) % visible.length
                        onSelectFile(visible[nextIdx])
                      }}
                      onConfirm={() => {
                        const visible = collectVisibleFilePaths(data.tree, expandedPaths)
                        if (visible.length === 0) return
                        if (!selectedFile || !visible.includes(selectedFile)) {
                          onSelectFile(visible[0])
                        }
                      }}
                    />
                  </div>
                </div>
                {isOpen && (
                  <>
                    {isAddingInGroup ? (
                      <div
                        className="flex min-w-0 items-center overflow-hidden px-2"
                        style={{
                          paddingLeft: '20px',
                          paddingRight: FILE_LIST_ROW.paddingRight,
                          paddingTop: FILE_LIST_ROW.paddingTop,
                          paddingBottom: FILE_LIST_ROW.paddingBottom,
                          minHeight: FILE_LIST_ROW.minHeight,
                          fontSize: FILE_LIST_ROW.fontSize,
                          lineHeight: FILE_LIST_ROW.lineHeight,
                        }}
                      >
                        {addingKind === 'skill' ? (
                          <VscMarkdown className="w-4 h-4 mr-1.5 text-[#a78bfa] shrink-0" />
                        ) : (
                          <VscFileCode className="w-4 h-4 mr-1.5 text-[#3178c6] shrink-0" />
                        )}
                        <div className="flex min-w-0 flex-1 items-center gap-0.5 rounded border border-[var(--mm-accent)]/70 bg-[var(--mm-input-bg)] px-1.5">
                          <input
                            autoFocus
                            className="min-w-0 flex-1 bg-transparent text-[var(--mm-ink-strong)] outline-none"
                            style={{ fontSize: FILE_LIST_ROW.fontSize, lineHeight: FILE_LIST_ROW.lineHeight }}
                            placeholder={addingKind === 'skill' ? 'skill-name' : 'script-name'}
                            value={editingValue}
                            onChange={(e) => setEditingValue(e.target.value)}
                            onBlur={handleFinishAdd}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') handleFinishAdd()
                              if (e.key === 'Escape') {
                                setAddingKind(null)
                                setEditingValue('')
                              }
                            }}
                          />
                          <span className="shrink-0 whitespace-nowrap text-[11px] font-mono text-[var(--mm-ink-subtle)]">{addingKind === 'skill' ? '.skill.md' : '.ts'}</span>
                        </div>
                      </div>
                    ) : null}
                    {data.count === 0 ? (
                      !isAddingInGroup ? (
                        <EmptyState
                          density="compact"
                          className="flex-1"
                          title={hasQuery ? 'No matching files' : key === 'skills' ? 'No skills yet' : 'No scripts yet'}
                          hint={
                            hasQuery
                              ? 'Try a different keyword'
                              : key === 'skills'
                                ? 'Hover the group header and click + to add a skill'
                                : 'Hover the group header and click + to add a script'
                          }
                        />
                      ) : null
                    ) : (
                      (() => {
                        const sortedNodes = sortFileNodes(data.tree)
                        const visibleNodes = sortedNodes.slice(0, visibleLimits[key])
                        const hasMoreNodes = visibleNodes.length < sortedNodes.length
                        return (
                          <>
                            {visibleNodes.map((node) => (
                              <FileTreeNode
                                key={node.path}
                                node={node}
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
                                onContextMenu={handleContextMenu}
                                onFinishRename={handleFinishRename}
                                setConfirmState={setConfirmState}
                                onDeleteFile={onDeleteFile}
                              />
                            ))}
                            <InfiniteScrollSentinel
                              hasMore={hasMoreNodes}
                              onLoadMore={() => setVisibleLimits((prev) => ({ ...prev, [key]: prev[key] + GROUP_BATCH_SIZE }))}
                              rootRef={scrollContainerRef}
                              loadedCount={visibleNodes.length}
                              totalCount={sortedNodes.length}
                            />
                          </>
                        )
                      })()
                    )}
                  </>
                )}
              </div>
            )
          })
        )}
      </ScrollArea>

      <FileListContextMenu
        contextMenu={contextMenu}
        contextMenuRef={contextMenuRef}
        onRenameFile={onRenameFile}
        hasUnsavedChanges={(path) => fileState.hasUnsavedChanges(path)}
        setConfirmState={setConfirmState}
        setContextMenu={setContextMenu}
        onStartRename={handleStartRename}
        onDeleteFile={onDeleteFile}
      />

      <FileListConfirmDialogs confirmState={confirmState} onClose={handleConfirmClose} />
    </div>
  )
}
