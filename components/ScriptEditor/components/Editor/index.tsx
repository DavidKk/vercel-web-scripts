'use client'

import { closeBrackets } from '@codemirror/autocomplete'
import { history } from '@codemirror/commands'
import { bracketMatching, foldGutter, indentOnInput } from '@codemirror/language'
import { forceLinting } from '@codemirror/lint'
import { highlightSelectionMatches } from '@codemirror/search'
import { Compartment, EditorState } from '@codemirror/state'
import { drawSelection, EditorView, highlightActiveLine, highlightActiveLineGutter, highlightSpecialChars, lineNumbers } from '@codemirror/view'
import { useEffect, useRef } from 'react'

import { useOptionalEditorPageSlot } from '@/app/editor/webmcp/editorPageHandleSystem'
import { useT } from '@/components/i18n/LocaleProvider'
import { useThemeMode } from '@/components/theme/ThemeProvider'
import type { ScriptTsDiagnostic } from '@/shared/scripts/ts-diagnostics'

import { CodeMirrorDiffView } from './CodeMirrorDiffView'
import { buildCodeMirrorLanguage, buildCodeMirrorTheme, buildTypeScriptIntelligenceExtensions } from './config'
import { buildCodeMirrorKeymap } from './shortcuts'
import { syncTsWorkerExtraLibs } from './ts-client'
import type { CodeEditorRef, InternalCodeEditorProps } from './types'

export type { CodeEditorRef, InternalCodeEditorProps }

/**
 * CodeMirror 6 + TypeScript 5.9 Language Service Web Worker editor for Web `/editor`.
 * Renders immediately with zero external CDN requests and provides live TS/GM/GME diagnostics,
 * autocomplete, hover documentation, and Cursor-style unified inline diffs.
 * @param props Editor configuration, document state, and lifecycle callbacks
 * @returns Mounted CodeMirror 6 editor or inline diff view
 */
export default function InternalCodeEditor({
  defaultValue,
  path = 'index.ts',
  language = 'typescript',
  onChange,
  onSave,
  onValidate,
  onDiagnosticsChange,
  readOnly = false,
  extraLibs = [],
  editorRef,
  diffMode,
  onReady,
}: InternalCodeEditorProps) {
  const t = useT()
  const hostRef = useRef<HTMLDivElement>(null)
  const viewRef = useRef<EditorView | null>(null)
  const isInternalChangeRef = useRef(false)
  const diagnosticsRef = useRef<ScriptTsDiagnostic[]>([])

  const pathRef = useRef(path)
  pathRef.current = path
  const onSaveRef = useRef(onSave)
  onSaveRef.current = onSave
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange
  const onValidateRef = useRef(onValidate)
  onValidateRef.current = onValidate
  const onDiagnosticsChangeRef = useRef(onDiagnosticsChange)
  onDiagnosticsChangeRef.current = onDiagnosticsChange
  const onReadyRef = useRef(onReady)
  onReadyRef.current = onReady

  const themeCompartmentRef = useRef(new Compartment())
  const languageCompartmentRef = useRef(new Compartment())
  const readOnlyCompartmentRef = useRef(new Compartment())

  const themeMode = useThemeMode() === 'light' ? 'light' : 'dark'
  const isDiffMode = Boolean(diffMode)

  useOptionalEditorPageSlot(
    'monaco',
    {
      navigateToLine: (line: number) => {
        editorRef?.current?.navigateToLine(line)
      },
      getDiagnostics: () => {
        return diagnosticsRef.current
      },
    },
    'InternalCodeEditor'
  )

  // Keep background TypeScript Web Worker synced with `editor-typings.d.ts`
  useEffect(() => {
    if (extraLibs.length > 0) {
      void syncTsWorkerExtraLibs(extraLibs).then(() => {
        if (viewRef.current) {
          forceLinting(viewRef.current)
        }
      })
    }
  }, [extraLibs])

  // Mount CodeMirror 6 EditorView once with zero skeleton flash
  useEffect(() => {
    const parent = hostRef.current
    if (!parent) {
      return
    }

    const handleDiagnostics = (nextDiags: ScriptTsDiagnostic[]) => {
      diagnosticsRef.current = nextDiags
      const hasError = nextDiags.some((d) => d.severity === 'error')
      onValidateRef.current?.(hasError)
      onDiagnosticsChangeRef.current?.(nextDiags)
    }

    const state = EditorState.create({
      doc: defaultValue || '',
      extensions: [
        history(),
        lineNumbers(),
        foldGutter(),
        highlightActiveLineGutter(),
        highlightSpecialChars(),
        drawSelection(),
        indentOnInput(),
        bracketMatching(),
        closeBrackets(),
        highlightActiveLine(),
        highlightSelectionMatches(),
        EditorView.lineWrapping,
        themeCompartmentRef.current.of(buildCodeMirrorTheme(themeMode)),
        languageCompartmentRef.current.of(buildCodeMirrorLanguage(language, pathRef.current)),
        readOnlyCompartmentRef.current.of([EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly)]),
        buildCodeMirrorKeymap(onSaveRef),
        ...buildTypeScriptIntelligenceExtensions(pathRef, handleDiagnostics),
        EditorView.updateListener.of((update) => {
          if (update.docChanged && !isInternalChangeRef.current) {
            onChangeRef.current?.(update.state.doc.toString())
          }
        }),
      ],
    })

    const view = new EditorView({ state, parent })
    viewRef.current = view

    if (editorRef) {
      ;(editorRef as React.MutableRefObject<CodeEditorRef | null>).current = {
        navigateToLine: (lineNumber: number) => {
          const v = viewRef.current
          if (!v || lineNumber < 1) return
          const clamped = Math.max(1, Math.min(Math.floor(lineNumber), v.state.doc.lines))
          const lineInfo = v.state.doc.line(clamped)
          v.dispatch({
            selection: { anchor: lineInfo.from, head: lineInfo.to },
            effects: EditorView.scrollIntoView(lineInfo.from, { y: 'center' }),
          })
          v.focus()
        },
        setContent: async (content: string, forceUpdate = false) => {
          const v = viewRef.current
          if (!v) return
          const nextText = content || ''
          const currentText = v.state.doc.toString()
          if (currentText === nextText) {
            if (forceUpdate) {
              v.dispatch({
                selection: { anchor: 0 },
                effects: EditorView.scrollIntoView(0, { y: 'start' }),
              })
            }
            forceLinting(v)
            return
          }

          const prevCursor = v.state.selection.main.head
          isInternalChangeRef.current = true
          try {
            const nextAnchor = forceUpdate ? 0 : Math.min(prevCursor, nextText.length)
            v.dispatch({
              changes: { from: 0, to: v.state.doc.length, insert: nextText },
              selection: { anchor: nextAnchor },
              ...(forceUpdate ? { effects: EditorView.scrollIntoView(0, { y: 'start' }) } : {}),
            })
            forceLinting(v)
          } finally {
            isInternalChangeRef.current = false
          }
        },
        getContent: () => {
          return viewRef.current?.state.doc.toString() ?? ''
        },
        isReady: () => {
          return viewRef.current !== null
        },
        getDiagnostics: () => {
          return diagnosticsRef.current
        },
      }
    }

    onReadyRef.current?.()
    forceLinting(view)

    return () => {
      if (editorRef) {
        ;(editorRef as React.MutableRefObject<CodeEditorRef | null>).current = null
      }
      view.destroy()
      viewRef.current = null
    }
  }, [])

  // Reconfigure light/dark theme dynamically
  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    view.dispatch({
      effects: themeCompartmentRef.current.reconfigure(buildCodeMirrorTheme(themeMode)),
    })
  }, [themeMode])

  // Reconfigure language & re-run TypeScript diagnostics when file path or language changes
  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    diagnosticsRef.current = []
    onDiagnosticsChangeRef.current?.([])
    view.dispatch({
      effects: languageCompartmentRef.current.reconfigure(buildCodeMirrorLanguage(language, path)),
    })
    forceLinting(view)
  }, [language, path])

  // Reconfigure readOnly state dynamically
  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    view.dispatch({
      effects: readOnlyCompartmentRef.current.reconfigure([EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly)]),
    })
  }, [readOnly])

  return (
    <div className="h-full w-full min-h-0 overflow-hidden relative bg-[var(--mm-surface)]">
      <div ref={hostRef} className="h-full w-full min-h-0 overflow-hidden" style={{ display: isDiffMode ? 'none' : 'block' }} />

      {isDiffMode && diffMode ? (
        <div className="absolute inset-0 flex flex-col bg-[var(--mm-surface)]">
          <div className="flex-1 overflow-hidden">
            <CodeMirrorDiffView original={diffMode.original} modified={diffMode.modified} path={path} language={language} />
          </div>
          {(diffMode.onAccept || diffMode.onReject) && (
            <div className="flex items-center justify-end gap-2 px-3 py-2 border-t border-[var(--mm-border)] bg-[var(--mm-header)] shrink-0">
              {diffMode.onReject && (
                <button
                  type="button"
                  onClick={diffMode.onReject}
                  className="px-3 py-1 text-xs text-[var(--mm-ink)] hover:text-[var(--mm-ink-strong)] hover:bg-[var(--mm-hover)] rounded transition-colors"
                >
                  {t('editor.diffReject')}
                </button>
              )}
              {diffMode.onAccept && (
                <button type="button" onClick={diffMode.onAccept} className="px-3 py-1 text-xs bg-[#22c55e] text-white hover:bg-[#16a34a] rounded transition-colors">
                  {t('editor.diffAccept')}
                </button>
              )}
            </div>
          )}
        </div>
      ) : null}
    </div>
  )
}
