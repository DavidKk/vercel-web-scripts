import { loader } from '@monaco-editor/react'

import type { ExtraLib } from './types'

// Configure Monaco loader
loader.config({ paths: { vs: 'https://cdn.jsdelivr.net/npm/monaco-editor@0.45.0/min/vs' } })

export const DEFAULT_EDITOR_OPTIONS = {
  fontSize: 14,
  fontFamily: 'ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace',
  minimap: { enabled: false },
  scrollBeyondLastLine: false,
  automaticLayout: true,
  tabSize: 2,
  wordWrap: 'on' as const,
  padding: { top: 16, bottom: 16 },
  formatOnPaste: true,
  formatOnType: true,
  folding: true,
}

export const DIFF_EDITOR_OPTIONS = {
  ...DEFAULT_EDITOR_OPTIONS,
  enableSplitViewResizing: true,
  renderSideBySide: true,
  readOnly: true,
  originalEditable: false,
}

/**
 * Setup Monaco Editor with custom theme and compiler options
 * @param monaco Monaco instance
 * @param extraLibs Extra libraries to add to TypeScript/JavaScript defaults
 */
export function setupMonacoEditor(monaco: any, extraLibs: ExtraLib[] = []) {
  // Define dark editor theme aligned with `shared/theme/tokens.css`.
  monaco.editor.defineTheme('vs-code-dark', {
    base: 'vs-dark',
    inherit: true,
    rules: [
      { token: 'comment', foreground: '64748b', fontStyle: 'italic' },
      { token: 'keyword', foreground: '60a5fa' },
      { token: 'string', foreground: '4ade80' },
      { token: 'number', foreground: 'fbbf24' },
      { token: 'regexp', foreground: 'f87171' },
    ],
    colors: {
      'editor.background': '#151821',
      'editor.foreground': '#e2e8f0',
      'editorCursor.foreground': '#3b82f6',
      'editor.lineHighlightBackground': '#1b1f2a',
      'editorLineNumber.foreground': '#64748b',
      'editorLineNumber.activeForeground': '#e2e8f0',
      'editor.selectionBackground': '#264473',
      'editor.inactiveSelectionBackground': '#222735',
      'editorIndentGuide.background': '#2a303d',
      'editorIndentGuide.activeBackground': '#3a4354',
      'editorWidget.background': '#151821',
      'editorWidget.border': '#2a303d',
      'editorSuggestWidget.background': '#151821',
      'editorSuggestWidget.border': '#2a303d',
      'editorSuggestWidget.selectedBackground': '#222735',
      'editorOverviewRuler.border': '#2a303d',
      'diffEditor.insertedTextBackground': '#22c55e26',
      'diffEditor.removedTextBackground': '#ef444426',
      'diffEditor.insertedLineBackground': '#22c55e14',
      'diffEditor.removedLineBackground': '#ef444414',
    },
  })

  monaco.editor.defineTheme('vs-code-light', {
    base: 'vs',
    inherit: true,
    rules: [
      { token: 'comment', foreground: '64748b', fontStyle: 'italic' },
      { token: 'keyword', foreground: '1d4ed8' },
      { token: 'string', foreground: '15803d' },
      { token: 'number', foreground: 'b45309' },
      { token: 'regexp', foreground: 'b91c1c' },
    ],
    colors: {
      'editor.background': '#ffffff',
      'editor.foreground': '#1e293b',
      'editorCursor.foreground': '#2563eb',
      'editor.lineHighlightBackground': '#f1f5f9',
      'editorLineNumber.foreground': '#94a3b8',
      'editorLineNumber.activeForeground': '#475569',
      'editor.selectionBackground': '#dbeafe',
      'editor.inactiveSelectionBackground': '#e5eaf2',
      'editorIndentGuide.background': '#e5eaf2',
      'editorIndentGuide.activeBackground': '#b6c2d4',
      'editorWidget.background': '#f8fafc',
      'editorWidget.border': '#d5dde8',
      'editorSuggestWidget.background': '#ffffff',
      'editorSuggestWidget.border': '#d5dde8',
      'editorSuggestWidget.selectedBackground': '#e8edf5',
      'editorOverviewRuler.border': '#e5eaf2',
      'diffEditor.insertedTextBackground': '#16a34a22',
      'diffEditor.removedTextBackground': '#dc262622',
      'diffEditor.insertedLineBackground': '#16a34a12',
      'diffEditor.removedLineBackground': '#dc262612',
    },
  })

  // Configure TypeScript/JavaScript compiler options
  const compilerOptions = {
    target: monaco.languages.typescript.ScriptTarget.ESNext,
    allowNonTsExtensions: true,
    moduleResolution: monaco.languages.typescript.ModuleResolutionKind.NodeJs,
    module: monaco.languages.typescript.ModuleKind.CommonJS,
    noEmit: true,
    typeRoots: ['node_modules/@types'],
    jsx: monaco.languages.typescript.JsxEmit.React,
    allowJs: true,
    checkJs: true,
    lib: ['esnext', 'dom', 'dom.iterable'],
  }

  monaco.languages.typescript.typescriptDefaults.setCompilerOptions(compilerOptions)
  monaco.languages.typescript.javascriptDefaults.setCompilerOptions(compilerOptions)

  // Add extra libraries
  extraLibs.forEach((lib) => {
    monaco.languages.typescript.typescriptDefaults.addExtraLib(lib.content, lib.filePath)
    monaco.languages.typescript.javascriptDefaults.addExtraLib(lib.content, lib.filePath)
  })
}
