/**
 * Shared row style for file list (tree nodes and "add file" row), aligned with YGGIT `TreeRows` (`h-7` / `text-xs` / `leading-4`).
 * Use pixel values so row height is identical regardless of root font-size.
 * minHeight is content-area only (box-sizing: content-box); total row = paddingTop + minHeight + paddingBottom = 28px.
 */
export const FILE_LIST_ROW = {
  paddingTop: 4,
  paddingBottom: 4,
  paddingRight: 8,
  fontSize: '12px',
  lineHeight: '16px',
  /** Content-area min height (fits action icon 20px); total row = 4 + 20 + 4 = 28px. */
  minHeight: 20,
} as const

/**
 * File list panel props
 */
export interface FileListPanelProps {
  /** Selected file path */
  selectedFile: string | null
  /** Callback when file is selected */
  onSelectFile: (filePath: string, options?: { preview?: boolean }) => void
  /** Callback when file is deleted */
  onDeleteFile?: (filePath: string) => void
  /** Callback when new file is added (optional initialContent for Script/Skill templates) */
  onAddFile?: (filePath: string, initialContent?: string) => void
  /** Callback when file is renamed */
  onRenameFile?: (oldPath: string, newPath: string) => void
  /** Whether files are loading from storage */
  isLoading?: boolean
  /** Callback to clear local IndexedDB and reload from online (online as source of truth) */
  onResetToOnline?: () => void | Promise<void>
  /** Callback to atomically delete an entire capability suite (files + bound URL rules) */
  onDeleteCapabilitySuite?: (capabilityId: string, files: string[]) => void | Promise<void>
  /** When true, header actions (reset to online, add file) are disabled (e.g. local map mode) */
  readOnly?: boolean
}

/** Optional visual role/provenance badge on a file tree node */
export interface FileNodeBadge {
  text: string
  tone: 'skill' | 'probe' | 'dynamic' | 'count'
  /** When true, hide this count badge while the directory itself is expanded (e.g. child `adapters` folder already displays the count) */
  hideWhenExpanded?: boolean
}

/**
 * File node structure
 */
export interface FileNode {
  name: string
  path: string
  isDirectory: boolean
  children: Map<string, FileNode>
  /** Optional display label override (keeps `path` intact for file selection) */
  displayLabel?: string
  /** Optional single semantic leading icon role inside capability suites */
  semanticRole?: 'skill' | 'probe' | 'adapter'
  /** Optional role or site badge rendered beside the node name */
  badge?: FileNodeBadge
  /** Present on capability suite root folders to trigger atomic whole-suite deletion */
  suiteDelete?: {
    capabilityId: string
    files: string[]
  }
  /** Virtual grouping directories cannot be renamed inline */
  virtualGroup?: boolean
}

/** Context menu position and target */
export interface FileListContextMenuState {
  x: number
  y: number
  path: string
  name: string
  isDirectory: boolean
  virtualGroup?: boolean
  suiteDelete?: {
    capabilityId: string
    files: string[]
  }
}

/** Confirm dialog state (reset to online, delete, delete suite, reset file) */
export type FileListConfirmState =
  | { open: false }
  | { open: true; type: 'resetToOnline' }
  | { open: true; type: 'delete'; path: string; name: string; isDirectory: boolean }
  | { open: true; type: 'deleteSuite'; capabilityId: string; files: string[] }
  | { open: true; type: 'resetFile'; path: string; name: string }
