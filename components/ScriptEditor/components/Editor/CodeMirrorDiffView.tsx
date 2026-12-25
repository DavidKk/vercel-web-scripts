'use client'

import { unifiedMergeView } from '@codemirror/merge'
import { Compartment, EditorState } from '@codemirror/state'
import { EditorView, highlightSpecialChars, lineNumbers } from '@codemirror/view'
import { useEffect, useRef } from 'react'

import { useThemeMode } from '@/components/theme/ThemeProvider'

import { buildCodeMirrorLanguage, buildCodeMirrorTheme } from './config'

/**
 * Props for `CodeMirrorDiffView` (Cursor-style unified inline green/red diff).
 */
export interface CodeMirrorDiffViewProps {
  /** Original baseline content */
  original: string
  /** Proposed or modified content */
  modified: string
  /** File path used to select syntax highlighting */
  path?: string
  /** Explicit language override */
  language?: string
}

/**
 * Read-only unified inline diff viewer built on `@codemirror/merge` (`unifiedMergeView`).
 * Replaces side-by-side Monaco `DiffEditor` with a compact, single-column inline diff.
 * @param props Original/modified strings and file language context
 * @returns Mounted CodeMirror 6 unified diff container
 */
export function CodeMirrorDiffView({ original, modified, path = 'index.ts', language }: CodeMirrorDiffViewProps) {
  const hostRef = useRef<HTMLDivElement>(null)
  const viewRef = useRef<EditorView | null>(null)
  const themeCompartmentRef = useRef(new Compartment())
  const themeMode = useThemeMode() === 'light' ? 'light' : 'dark'

  useEffect(() => {
    const parent = hostRef.current
    if (!parent) {
      return
    }

    const state = EditorState.create({
      doc: modified,
      extensions: [
        lineNumbers(),
        highlightSpecialChars(),
        EditorView.lineWrapping,
        EditorState.readOnly.of(true),
        EditorView.editable.of(false),
        themeCompartmentRef.current.of(buildCodeMirrorTheme(themeMode)),
        ...buildCodeMirrorLanguage(language, path),
        unifiedMergeView({
          original,
          highlightChanges: true,
          gutter: true,
          syntaxHighlightDeletions: true,
          mergeControls: false,
        }),
      ],
    })

    const view = new EditorView({ state, parent })
    viewRef.current = view

    return () => {
      view.destroy()
      viewRef.current = null
    }
  }, [original, modified, path, language])

  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    view.dispatch({
      effects: themeCompartmentRef.current.reconfigure(buildCodeMirrorTheme(themeMode)),
    })
  }, [themeMode])

  return <div ref={hostRef} className="h-full w-full overflow-hidden bg-[var(--mm-surface)]" />
}
