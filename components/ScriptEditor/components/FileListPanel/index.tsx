'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { FiPlus } from 'react-icons/fi'
import { LuBoxes, LuChevronDown, LuChevronRight, LuFileCode2, LuSparkles } from 'react-icons/lu'
import { VscFileCode, VscFolder, VscMarkdown } from 'react-icons/vsc'

import { useT } from '@/components/i18n/LocaleProvider'
import { useFileState } from '@/components/ScriptEditor/context/FileStateContext'
import { FileStatus } from '@/components/ScriptEditor/types'
import { Tooltip } from '@/components/Tooltip'
import { EmptyState, FileListSkeleton, InfiniteScrollSentinel, ScrollArea } from '@/components/ui'
import { buildCapabilitySuiteGroups } from '@/shared/capabilities/capability-grouping'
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

type ArtifactGroupKey = 'capabilities' | 'scripts' | 'skills'

const GROUP_BATCH_SIZE = 20
const SECTION_OPEN_PREF_KEY = 'magky.editor.sectionOpen.v1'

function classifyArtifactGroup(filePath: string): 'scripts' | 'skills' | null {
  if (isManagedSkillFilename(filePath)) return 'skills'
  if (isManagedScriptFilename(filePath)) return 'scripts'
  return null
}

/**
 * Strip the redundant `<capabilityId>.` / `<capabilityId>.dyn.` prefix for clean display inside a suite folder,
 * while preserving the real `path` and `name` for selection, rename, and hover tooltips.
 */
function formatSuiteChildDisplayLabel(filename: string, capabilityId: string, role: 'skill' | 'probe' | 'adapter', site?: string): string {
  const lowerFile = filename.toLowerCase()
  const lowerCap = capabilityId.toLowerCase()
  if (role === 'skill') {
    if (lowerFile === `${lowerCap}.skill.md`) return 'skill.md'
    if (lowerFile.startsWith(`${lowerCap}.`)) return filename.slice(capabilityId.length + 1)
    return filename
  }
  if (role === 'probe') {
    if (lowerFile.startsWith(`${lowerCap}.`)) return filename.slice(capabilityId.length + 1)
    if (lowerFile.startsWith(`${lowerCap}-`)) return filename.slice(capabilityId.length + 1)
    return filename
  }
  const dynPrefix = `${lowerCap}.dyn.`
  if (lowerFile.startsWith(dynPrefix)) {
    return filename.slice(dynPrefix.length)
  }
  if (site) {
    const extMatch = /\.(ts|js)$/i.exec(filename)
    return `${site}${extMatch ? extMatch[0] : ''}`
  }
  if (lowerFile.startsWith(`${lowerCap}.`)) {
    return filename.slice(capabilityId.length + 1)
  }
  return filename
}

function buildNewScriptTemplate(fileName: string): string {
  const title = fileName.replace(/\.(ts|js)$/i, '')
  return [
    '// ==UserScript==',
    `// @name         ${title}`,
    '// @version      0.1.0',
    '// @description  Describe what this Agent-maintained script does',
    '// @match        *://*/*',
    '// @magky-role   standalone',
    '// @magky-source manual:editor',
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
  if (tree.virtualGroup) {
    return Array.from(tree.children.values())
  }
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
  onDeleteCapabilitySuite,
  readOnly = false,
}: FileListPanelProps) {
  const t = useT()
  const fileState = useFileState()
  const [expandedPaths, setExpandedPaths] = useState<Set<string>>(new Set())
  const autoExpandedSuitesRef = useRef<Set<string>>(new Set())
  const [editingPath, setEditingPath] = useState<string | null>(null)
  const [editingValue, setEditingValue] = useState('')
  const [addingKind, setAddingKind] = useState<NewArtifactKind | null>(null)
  const [expandedGroups, setExpandedGroups] = useState<Record<ArtifactGroupKey, boolean>>(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = window.localStorage.getItem(SECTION_OPEN_PREF_KEY)
        if (saved) {
          const parsed = JSON.parse(saved) as Partial<Record<ArtifactGroupKey, unknown>>
          if (parsed && typeof parsed === 'object') {
            return {
              capabilities: typeof parsed.capabilities === 'boolean' ? parsed.capabilities : true,
              scripts: typeof parsed.scripts === 'boolean' ? parsed.scripts : true,
              skills: typeof parsed.skills === 'boolean' ? parsed.skills : true,
            }
          }
        }
      } catch {
        // Ignore storage read errors and fall back to default all-open split
      }
    }
    return {
      capabilities: true,
      scripts: true,
      skills: true,
    }
  })

  useEffect(() => {
    if (typeof window === 'undefined') return
    try {
      window.localStorage.setItem(SECTION_OPEN_PREF_KEY, JSON.stringify(expandedGroups))
    } catch {
      // Ignore storage quota errors
    }
  }, [expandedGroups])
  const [contextMenu, setContextMenu] = useState<FileListContextMenuState | null>(null)
  const [sectionQueries, setSectionQueries] = useState<Record<ArtifactGroupKey, string>>({
    capabilities: '',
    scripts: '',
    skills: '',
  })
  const [visibleLimits, setVisibleLimits] = useState<Record<ArtifactGroupKey, number>>({
    capabilities: GROUP_BATCH_SIZE,
    scripts: GROUP_BATCH_SIZE,
    skills: GROUP_BATCH_SIZE,
  })
  const [searchMenuOpen, setSearchMenuOpen] = useState<Record<ArtifactGroupKey, boolean>>({
    capabilities: false,
    scripts: false,
    skills: false,
  })
  const [searchOpenSeq, setSearchOpenSeq] = useState<Record<ArtifactGroupKey, number>>({
    capabilities: 0,
    scripts: 0,
    skills: 0,
  })
  const hoveredGroupRef = useRef<ArtifactGroupKey | null>(null)
  const [isResettingToOnline, setIsResettingToOnline] = useState(false)
  const [confirmState, setConfirmState] = useState<FileListConfirmState>({ open: false })
  const isAnySearchOpen = searchMenuOpen.capabilities || searchMenuOpen.scripts || searchMenuOpen.skills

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
  const treeContainerRef = useRef<HTMLDivElement>(null)
  const capabilitiesScrollRef = useRef<HTMLDivElement>(null)
  const scriptsScrollRef = useRef<HTMLDivElement>(null)
  const skillsScrollRef = useRef<HTMLDivElement>(null)
  const sectionScrollRefs: Record<ArtifactGroupKey, React.RefObject<HTMLDivElement | null>> = {
    capabilities: capabilitiesScrollRef,
    scripts: scriptsScrollRef,
    skills: skillsScrollRef,
  }
  const selectedItemRef = useRef<HTMLDivElement>(null)
  const fileTreePanelRef = useRef<HTMLDivElement>(null)

  const capabilityGrouping = useMemo(() => {
    const scriptItems: Array<{ file: string; content: string }> = []
    const skillItems: Array<{ file: string }> = []
    for (const path of filePaths) {
      const kind = classifyArtifactGroup(path)
      if (kind === 'scripts') {
        scriptItems.push({
          file: path,
          content: fileState.files[path]?.content.modifiedContent ?? '',
        })
      } else if (kind === 'skills') {
        skillItems.push({ file: path })
      }
    }
    return buildCapabilitySuiteGroups({
      scripts: scriptItems,
      getScriptFile: (s) => s.file,
      getScriptContent: (s) => s.content,
      skills: skillItems,
      getSkillFile: (s) => s.file,
    })
  }, [filePaths, fileState.files])

  const fileGroupLookup = useMemo(() => {
    const map = new Map<string, { group: ArtifactGroupKey; expandDirs: string[] }>()
    for (const suite of capabilityGrouping.suites) {
      const suiteDir = `__suite__/${suite.capabilityId}`
      const dynDir = `__suite_dyn__/${suite.capabilityId}`
      if (suite.skill) {
        map.set(suite.skill.file, { group: 'capabilities', expandDirs: [suiteDir] })
      }
      for (const p of suite.probes) {
        map.set(p.file, { group: 'capabilities', expandDirs: [suiteDir] })
      }
      for (const a of suite.adapters) {
        map.set(a.file, { group: 'capabilities', expandDirs: [suiteDir, dynDir] })
      }
    }
    for (const s of capabilityGrouping.standaloneScripts) {
      map.set(s.file, { group: 'scripts', expandDirs: [] })
    }
    for (const sk of capabilityGrouping.standaloneSkills) {
      map.set(sk.file, { group: 'skills', expandDirs: [] })
    }
    return map
  }, [capabilityGrouping])

  // Auto-expand newly discovered capability suite roots once (keeping dynamic site sub-folders collapsed by default)
  useEffect(() => {
    const newSuitePaths: string[] = []
    for (const suite of capabilityGrouping.suites) {
      const suiteDir = `__suite__/${suite.capabilityId}`
      if (!autoExpandedSuitesRef.current.has(suiteDir)) {
        autoExpandedSuitesRef.current.add(suiteDir)
        newSuitePaths.push(suiteDir)
      }
    }
    if (newSuitePaths.length > 0) {
      setExpandedPaths((prev) => {
        const next = new Set(prev)
        for (const p of newSuitePaths) next.add(p)
        return next
      })
    }
  }, [capabilityGrouping.suites])

  const totalCounts = useMemo(() => {
    return {
      capabilities: capabilityGrouping.suites.length,
      scripts: capabilityGrouping.standaloneScripts.length,
      skills: capabilityGrouping.standaloneSkills.length,
    }
  }, [capabilityGrouping])

  const groupedTrees = useMemo(() => {
    const capQuery = sectionQueries.capabilities.trim().toLowerCase()
    const scriptsQuery = sectionQueries.scripts.trim().toLowerCase()
    const skillsQuery = sectionQueries.skills.trim().toLowerCase()

    const capRoot: FileNode = {
      name: '',
      path: '',
      isDirectory: true,
      virtualGroup: true,
      children: new Map(),
    }
    let matchedSuiteCount = 0
    for (const suite of capabilityGrouping.suites) {
      const suiteMatches =
        !capQuery ||
        suite.capabilityId.toLowerCase().includes(capQuery) ||
        suite.allFiles.some((f) => f.toLowerCase().includes(capQuery)) ||
        suite.adapters.some((a) => (a.provenance.site ?? '').toLowerCase().includes(capQuery))
      if (!suiteMatches) continue
      matchedSuiteCount += 1

      const suitePath = `__suite__/${suite.capabilityId}`
      const suiteChildren = new Map<string, FileNode>()

      if (suite.skill && (!capQuery || suite.capabilityId.toLowerCase().includes(capQuery) || suite.skill.file.toLowerCase().includes(capQuery))) {
        suiteChildren.set(suite.skill.file, {
          name: suite.skill.file,
          displayLabel: formatSuiteChildDisplayLabel(suite.skill.file, suite.capabilityId, 'skill'),
          path: suite.skill.file,
          isDirectory: false,
          semanticRole: 'skill',
          children: new Map(),
        })
      }

      for (const probe of suite.probes) {
        if (capQuery && !suite.capabilityId.toLowerCase().includes(capQuery) && !probe.file.toLowerCase().includes(capQuery)) {
          continue
        }
        suiteChildren.set(probe.file, {
          name: probe.file,
          displayLabel: formatSuiteChildDisplayLabel(probe.file, suite.capabilityId, 'probe'),
          path: probe.file,
          isDirectory: false,
          semanticRole: 'probe',
          children: new Map(),
        })
      }

      const filteredAdapters = suite.adapters.filter(
        (a) =>
          !capQuery || suite.capabilityId.toLowerCase().includes(capQuery) || a.file.toLowerCase().includes(capQuery) || (a.provenance.site ?? '').toLowerCase().includes(capQuery)
      )

      if (filteredAdapters.length > 0) {
        const dynPath = `__suite_dyn__/${suite.capabilityId}`
        const dynChildren = new Map<string, FileNode>()
        for (const adapter of filteredAdapters) {
          dynChildren.set(adapter.file, {
            name: adapter.file,
            displayLabel: formatSuiteChildDisplayLabel(adapter.file, suite.capabilityId, 'adapter', adapter.provenance.site),
            path: adapter.file,
            isDirectory: false,
            semanticRole: 'adapter',
            children: new Map(),
          })
        }
        suiteChildren.set(dynPath, {
          name: 'adapters',
          displayLabel: 'adapters',
          path: dynPath,
          isDirectory: true,
          virtualGroup: true,
          badge: { text: String(filteredAdapters.length), tone: 'count' },
          children: dynChildren,
        })
      }

      capRoot.children.set(suitePath, {
        name: suite.capabilityId,
        displayLabel: suite.capabilityId,
        path: suitePath,
        isDirectory: true,
        virtualGroup: true,
        badge: suite.adapters.length > 0 ? { text: String(suite.adapters.length), tone: 'count', hideWhenExpanded: true } : undefined,
        suiteDelete: readOnly
          ? undefined
          : {
              capabilityId: suite.capabilityId,
              files: suite.allFiles,
            },
        children: suiteChildren,
      })
    }

    const standaloneScriptPaths = capabilityGrouping.standaloneScripts.map((s) => s.file).filter((path) => !scriptsQuery || path.toLowerCase().includes(scriptsQuery))

    const standaloneSkillPaths = capabilityGrouping.standaloneSkills.map((s) => s.file).filter((path) => !skillsQuery || path.toLowerCase().includes(skillsQuery))

    return {
      capabilities: { count: matchedSuiteCount, tree: capRoot },
      scripts: { count: standaloneScriptPaths.length, tree: buildFileTree(standaloneScriptPaths) },
      skills: { count: standaloneSkillPaths.length, tree: buildFileTree(standaloneSkillPaths) },
    }
  }, [capabilityGrouping, sectionQueries.capabilities, sectionQueries.scripts, sectionQueries.skills, readOnly])

  // Auto-expand directories when searching
  useEffect(() => {
    const pathsToExpand = new Set<string>()
    const capQuery = sectionQueries.capabilities.trim().toLowerCase()
    if (capQuery) {
      for (const suite of capabilityGrouping.suites) {
        if (
          suite.capabilityId.toLowerCase().includes(capQuery) ||
          suite.allFiles.some((f) => f.toLowerCase().includes(capQuery)) ||
          suite.adapters.some((a) => (a.provenance.site ?? '').toLowerCase().includes(capQuery))
        ) {
          pathsToExpand.add(`__suite__/${suite.capabilityId}`)
          pathsToExpand.add(`__suite_dyn__/${suite.capabilityId}`)
        }
      }
    }
    const activeQueries: Array<['scripts' | 'skills', string]> = [
      ['scripts', sectionQueries.scripts.trim().toLowerCase()],
      ['skills', sectionQueries.skills.trim().toLowerCase()],
    ]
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
  }, [sectionQueries.capabilities, sectionQueries.scripts, sectionQueries.skills, filePaths, capabilityGrouping.suites])

  // Auto-focus file tree container when selection changes
  useEffect(() => {
    if (selectedFile && treeContainerRef.current && !editingPath && !isAnySearchOpen) {
      setTimeout(() => {
        treeContainerRef.current?.focus()
      }, 0)
    }
  }, [selectedFile, editingPath, isAnySearchOpen])

  // Handle Cmd+F / Ctrl+F keyboard shortcut — opens the portaled search dropdown for the target section
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'f') {
        e.preventDefault()
        const selectedGroup = selectedFile ? (fileGroupLookup.get(selectedFile)?.group ?? classifyArtifactGroup(selectedFile)) : null
        const targetGroup: ArtifactGroupKey = hoveredGroupRef.current ?? selectedGroup ?? (totalCounts.capabilities > 0 ? 'capabilities' : 'scripts')
        setExpandedGroups((prev) => (prev[targetGroup] ? prev : { ...prev, [targetGroup]: true }))
        setSearchOpenSeq((prev) => ({ ...prev, [targetGroup]: prev[targetGroup] + 1 }))
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [selectedFile, fileGroupLookup, totalCounts.capabilities])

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

  // Auto-expand directories, suite parents, group, and infinite-scroll batch containing selected file
  useEffect(() => {
    if (selectedFile) {
      const lookup = fileGroupLookup.get(selectedFile)
      const group = lookup?.group ?? classifyArtifactGroup(selectedFile)
      if (group) {
        setExpandedGroups((prev) => (prev[group] ? prev : { ...prev, [group]: true }))
        const topSegment = lookup?.expandDirs[0] ?? selectedFile.split('/')[0]
        const topNodes = sortFileNodes(groupedTrees[group].tree)
        const idx = topNodes.findIndex((n) => n.name === topSegment || n.path === topSegment || n.path === selectedFile)
        if (idx >= 0) {
          const needed = Math.ceil((idx + 1) / GROUP_BATCH_SIZE) * GROUP_BATCH_SIZE
          setVisibleLimits((prev) => (prev[group] >= needed ? prev : { ...prev, [group]: needed }))
        }
      }

      const pathsToExpand = new Set<string>(lookup?.expandDirs ?? [])
      const parts = selectedFile.split('/')
      for (let i = 1; i < parts.length; i++) {
        pathsToExpand.add(parts.slice(0, i).join('/'))
      }
      if (pathsToExpand.size > 0) {
        setExpandedPaths((prev) => {
          const next = new Set(prev)
          pathsToExpand.forEach((path) => next.add(path))
          return next
        })
      }
    }
  }, [selectedFile, groupedTrees, fileGroupLookup])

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

  const handleContextMenu = (
    e: React.MouseEvent,
    path: string,
    name: string,
    isDirectory: boolean,
    meta?: { virtualGroup?: boolean; suiteDelete?: { capabilityId: string; files: string[] } }
  ) => {
    e.preventDefault()
    setContextMenu({
      x: e.clientX,
      y: e.clientY,
      path,
      name,
      isDirectory,
      virtualGroup: meta?.virtualGroup,
      suiteDelete: meta?.suiteDelete,
    })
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
      if (confirmState.type === 'deleteSuite') {
        if (onDeleteCapabilitySuite) {
          void Promise.resolve(onDeleteCapabilitySuite(confirmState.capabilityId, confirmState.files))
        } else {
          confirmState.files.forEach((p) => onDeleteFile?.(p))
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

      {/* File tree (YGGIT-style split accordion sections: expanded sections share height via flex-1 and scroll independently) */}
      <div
        ref={treeContainerRef}
        role="tree"
        tabIndex={0}
        onKeyDown={(e) => {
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
        }}
        className="flex flex-1 min-h-0 flex-col overflow-hidden outline-none focus:ring-0"
      >
        {/* Loading state */}
        {isLoading ? (
          <div className="flex-1 min-h-0 overflow-auto">
            <FileListSkeleton />
          </div>
        ) : root.children.size === 0 ? (
          /* Empty state */
          <EmptyState
            density="panel"
            className="flex-1"
            icon={<VscFolder className="h-9 w-9" aria-hidden="true" />}
            title={t('editor.emptyArtifactsTitle')}
            hint={t('editor.emptyArtifactsHint')}
          />
        ) : (
          /* Grouped artifact lists — expanded panels split height equally (`flex-1 min-h-0`), collapsed panels dock at `28px` (`shrink-0`) */
          [
            ...(totalCounts.capabilities > 0 || sectionQueries.capabilities.trim().length > 0
              ? [
                  {
                    key: 'capabilities' as const,
                    label: t('editor.sectionCapabilities'),
                    Icon: LuBoxes,
                    total: totalCounts.capabilities,
                    data: groupedTrees.capabilities,
                    badgeClass: 'bg-emerald-500/15 text-emerald-500',
                  },
                ]
              : []),
            {
              key: 'scripts' as const,
              label: totalCounts.capabilities > 0 ? t('editor.sectionMyScripts') : t('editor.sectionScripts'),
              Icon: LuFileCode2,
              total: totalCounts.scripts,
              data: groupedTrees.scripts,
              badgeClass: 'bg-[var(--mm-accent-soft)] text-[var(--mm-accent-text)]',
            },
            {
              key: 'skills' as const,
              label: totalCounts.capabilities > 0 ? t('editor.sectionStandaloneSkills') : t('editor.sectionSkills'),
              Icon: LuSparkles,
              total: totalCounts.skills,
              data: groupedTrees.skills,
              badgeClass: 'bg-[var(--mm-magic-soft)] text-[var(--mm-magic-text)]',
            },
          ].map(({ key, label, Icon, total, data, badgeClass }) => {
            const query = sectionQueries[key]
            const hasQuery = query.trim().length > 0
            const toolsPinned = searchMenuOpen[key] || hasQuery
            const isAddingInGroup = (key === 'skills' && addingKind === 'skill') || (key === 'scripts' && addingKind === 'script')
            const isOpen = isAddingInGroup || hasQuery || expandedGroups[key]
            const sectionScrollRef = sectionScrollRefs[key]
            return (
              <section
                key={key}
                className={`group/sec flex flex-col border-b border-transparent hover:border-[var(--mm-border-subtle)] last:border-b-0 transition-colors ${
                  isOpen ? 'min-h-[28px] flex-1 overflow-hidden' : 'shrink-0'
                }`}
                onMouseEnter={() => {
                  hoveredGroupRef.current = key
                }}
                onMouseLeave={() => {
                  if (hoveredGroupRef.current === key) hoveredGroupRef.current = null
                }}
              >
                <div className="shrink-0 w-full h-[28px] px-2 flex items-center justify-between gap-1 bg-[var(--mm-header)] transition-colors">
                  <button
                    type="button"
                    onClick={() => toggleGroup(key)}
                    className="flex min-w-0 flex-1 items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--mm-ink-muted)] group-hover/sec:text-[var(--mm-ink)] transition-colors"
                    aria-expanded={isOpen}
                  >
                    {isOpen ? <LuChevronDown className="w-3.5 h-3.5 shrink-0" aria-hidden="true" /> : <LuChevronRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
                    <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span className="truncate">{label}</span>
                    <span className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-mono font-medium leading-none tabular-nums ${badgeClass}`}>{total}</span>
                  </button>
                  <div
                    className={`flex shrink-0 items-center gap-0.5 transition-opacity ${
                      toolsPinned
                        ? 'opacity-100'
                        : 'pointer-events-none opacity-0 group-hover/sec:pointer-events-auto group-hover/sec:opacity-100 focus-within:pointer-events-auto focus-within:opacity-100'
                    }`}
                  >
                    {onAddFile && key !== 'capabilities' ? (
                      <Tooltip
                        content={readOnly ? t('editor.readOnlyMode') : key === 'skills' ? t('editor.newSkill') : t('editor.newScript')}
                        placement="bottom"
                        wrapperClassName={`inline-flex items-center ${readOnly ? 'cursor-not-allowed' : ''}`}
                      >
                        <button
                          type="button"
                          disabled={readOnly}
                          aria-label={key === 'skills' ? t('editor.newSkill') : t('editor.newScript')}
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
                      label={t('editor.searchSection', { section: label })}
                      placeholder={t('editor.searchSectionPlaceholder', { section: label })}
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
                        className="flex shrink-0 min-w-0 items-center overflow-hidden px-2"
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
                          <VscMarkdown className="w-3.5 h-3.5 mr-1.5 text-[#a78bfa] shrink-0" />
                        ) : (
                          <VscFileCode className="w-3.5 h-3.5 mr-1.5 text-[#3178c6] shrink-0" />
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
                    <ScrollArea
                      scrollRef={sectionScrollRef}
                      reserveGutter={false}
                      className="flex-1 min-h-0"
                      scrollClassName={data.count === 0 && !isAddingInGroup ? 'flex min-h-full flex-col' : 'flex flex-col'}
                    >
                      {data.count === 0 ? (
                        !isAddingInGroup ? (
                          <EmptyState
                            density="compact"
                            className="flex-1"
                            title={hasQuery ? t('editor.noMatchingFiles') : key === 'skills' ? t('editor.noSkillsYet') : t('editor.noScriptsYet')}
                            hint={hasQuery ? t('editor.tryDifferentKeyword') : key === 'skills' ? t('editor.emptyAddSkillHint') : t('editor.emptyAddScriptHint')}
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
                                rootRef={sectionScrollRef}
                                loadedCount={visibleNodes.length}
                                totalCount={sortedNodes.length}
                              />
                            </>
                          )
                        })()
                      )}
                    </ScrollArea>
                  </>
                )}
              </section>
            )
          })
        )}
      </div>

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
