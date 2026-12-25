'use client'

import type { ScriptTsDiagnostic } from '@/shared/scripts/ts-diagnostics'

/**
 * Extra TypeScript ambient library definition (e.g. `editor-typings.d.ts`).
 */
export interface ExtraLib {
  /** Raw `.d.ts` source content */
  content: string
  /** Virtual file URI/path */
  filePath: string
}

/**
 * Imperative ref exposed by `InternalCodeEditor`.
 */
export interface CodeEditorRef {
  /** Navigate to a 1-based line number and reveal it in center */
  navigateToLine: (lineNumber: number) => void
  /** Set editor content (for file switching or external sync) */
  setContent: (content: string, forceUpdate?: boolean) => Promise<void>
  /** Get current editor content */
  getContent: () => string
  /** Check if editor is mounted and ready */
  isReady: () => boolean
  /** Return latest TypeScript/JavaScript diagnostics for the current buffer */
  getDiagnostics?: () => ScriptTsDiagnostic[]
}

/**
 * Props for the CodeMirror 6 `InternalCodeEditor`.
 */
export interface InternalCodeEditorProps {
  /** Initial document text */
  defaultValue: string
  /** Active file path (determines `.ts`/`.js`/`.skill.md` language & TS checking) */
  path?: string
  /** Explicit language hint */
  language?: 'javascript' | 'typescript' | 'json' | 'css' | 'less' | 'scss' | 'html' | 'markdown'
  /** Fired whenever user edits the document */
  onChange?: (content: string) => void
  /** Fired on Cmd/Ctrl+S */
  onSave?: () => void
  /** Optional delete shortcut callback */
  onDelete?: () => void
  /** Fired whenever error status changes */
  onValidate?: (hasError: boolean) => void
  /** Fired whenever live TypeScript diagnostics update */
  onDiagnosticsChange?: (diagnostics: ScriptTsDiagnostic[]) => void
  /** Read-only mode */
  readOnly?: boolean
  /** Ambient TypeScript `.d.ts` libraries (e.g. `GM_*` / `GME_*` globals) */
  extraLibs?: ExtraLib[]
  /** Ref to expose imperative editor methods */
  editorRef?: React.RefObject<CodeEditorRef | null>
  /** Unified inline diff mode between `original` and `modified` content */
  diffMode?: {
    original: string
    modified: string
    onAccept?: () => void
    onReject?: () => void
  }
  /** Callback when editor finishes mounting */
  onReady?: () => void
}
