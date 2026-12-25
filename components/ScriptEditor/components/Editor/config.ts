'use client'

import { autocompletion, type Completion, type CompletionContext, type CompletionResult, completionStatus } from '@codemirror/autocomplete'
import { css } from '@codemirror/lang-css'
import { html } from '@codemirror/lang-html'
import { javascript } from '@codemirror/lang-javascript'
import { json } from '@codemirror/lang-json'
import { markdown } from '@codemirror/lang-markdown'
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { type Diagnostic as CmDiagnostic, linter } from '@codemirror/lint'
import { type Extension, StateEffect, StateField } from '@codemirror/state'
import { EditorView, hoverTooltip, keymap, showTooltip, type Tooltip, ViewPlugin, type ViewUpdate } from '@codemirror/view'
import { tags as t } from '@lezer/highlight'
import type { MutableRefObject } from 'react'

import type { ScriptTsDiagnostic, ScriptTsSignatureHelp } from '@/shared/scripts/ts-diagnostics'

import { isTypeScriptIntelligenceFile, requestTsCompletionDetail, requestTsCompletions, requestTsDiagnostics, requestTsHover, requestTsSignatureHelp } from './ts-client'

const MONO_FONT_STACK = 'ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace'

const darkHighlightStyle = HighlightStyle.define([
  { tag: [t.keyword, t.operatorKeyword, t.modifier], color: '#60a5fa' },
  { tag: [t.controlKeyword, t.moduleKeyword], color: '#c084fc' },
  { tag: [t.name, t.variableName], color: '#e2e8f0' },
  { tag: [t.propertyName], color: '#93c5fd' },
  { tag: [t.function(t.variableName), t.function(t.propertyName), t.labelName], color: '#fcd34d' },
  { tag: [t.typeName, t.className, t.namespace, t.annotation], color: '#38bdf8' },
  { tag: [t.number, t.bool, t.atom, t.constant(t.name)], color: '#fbbf24' },
  { tag: [t.string, t.special(t.string), t.inserted], color: '#4ade80' },
  { tag: [t.regexp, t.escape], color: '#f87171' },
  { tag: [t.meta, t.comment], color: '#64748b', fontStyle: 'italic' },
  { tag: t.heading, fontWeight: '600', color: '#60a5fa' },
  { tag: t.strong, fontWeight: '600' },
  { tag: t.emphasis, fontStyle: 'italic' },
  { tag: t.link, color: '#60a5fa', textDecoration: 'underline' },
  { tag: t.deleted, color: '#f87171' },
  { tag: t.invalid, color: '#ef4444' },
])

const lightHighlightStyle = HighlightStyle.define([
  { tag: [t.keyword, t.operatorKeyword, t.modifier], color: '#1d4ed8' },
  { tag: [t.controlKeyword, t.moduleKeyword], color: '#7e22ce' },
  { tag: [t.name, t.variableName], color: '#1e293b' },
  { tag: [t.propertyName], color: '#0369a1' },
  { tag: [t.function(t.variableName), t.function(t.propertyName), t.labelName], color: '#9a3412' },
  { tag: [t.typeName, t.className, t.namespace, t.annotation], color: '#0f766e' },
  { tag: [t.number, t.bool, t.atom, t.constant(t.name)], color: '#b45309' },
  { tag: [t.string, t.special(t.string), t.inserted], color: '#15803d' },
  { tag: [t.regexp, t.escape], color: '#b91c1c' },
  { tag: [t.meta, t.comment], color: '#64748b', fontStyle: 'italic' },
  { tag: t.heading, fontWeight: '600', color: '#1d4ed8' },
  { tag: t.strong, fontWeight: '600' },
  { tag: t.emphasis, fontStyle: 'italic' },
  { tag: t.link, color: '#2563eb', textDecoration: 'underline' },
  { tag: t.deleted, color: '#dc2626' },
  { tag: t.invalid, color: '#dc2626' },
])

/**
 * Shared YGGIT-aligned CodeMirror 6 chrome theme (`12px` font, `20px` line-height, slim gutter & scrollbars).
 */
const baseYggitEditorChrome = EditorView.theme({
  '&': {
    height: '100%',
    maxHeight: '100%',
    fontSize: '12px',
    backgroundColor: 'var(--mm-surface)',
    color: 'var(--mm-ink)',
  },
  '&.cm-focused': {
    outline: 'none',
  },
  '.cm-scroller': {
    height: '100%',
    fontFamily: MONO_FONT_STACK,
    lineHeight: '20px',
    overflow: 'auto',
    scrollbarWidth: 'thin',
  },
  '.cm-scroller::-webkit-scrollbar': {
    width: '6px',
    height: '6px',
  },
  '.cm-scroller::-webkit-scrollbar-thumb': {
    backgroundColor: 'var(--mm-border)',
    borderRadius: '3px',
  },
  '.cm-content': {
    padding: '8px 0 16px 0',
    caretColor: 'var(--mm-accent)',
  },
  '.cm-line': {
    padding: '0 12px 0 8px',
  },
  '.cm-gutters': {
    backgroundColor: 'var(--mm-surface)',
    color: 'var(--mm-ink-subtle)',
    borderRight: '1px solid var(--mm-border-subtle)',
    fontFamily: MONO_FONT_STACK,
    fontSize: '11px',
    userSelect: 'none',
  },
  '.cm-lineNumbers .cm-gutterElement': {
    minWidth: '34px',
    padding: '0 8px 0 6px',
  },
  '.cm-foldGutter .cm-gutterElement': {
    padding: '0 3px',
    opacity: '0',
    transition: 'opacity 120ms ease',
  },
  '.cm-gutters:hover .cm-foldGutter .cm-gutterElement': {
    opacity: '1',
  },
  '.cm-activeLine': {
    backgroundColor: 'color-mix(in srgb, var(--mm-ink) 4%, transparent)',
  },
  '.cm-activeLineGutter': {
    backgroundColor: 'transparent',
    color: 'var(--mm-ink)',
    fontWeight: '500',
  },
  '.cm-selectionBackground, ::selection': {
    backgroundColor: 'color-mix(in srgb, var(--mm-accent) 22%, transparent) !important',
  },
  '.cm-tooltip': {
    backgroundColor: 'var(--mm-surface)',
    color: 'var(--mm-ink)',
    border: '1px solid var(--mm-border)',
    borderRadius: '6px',
    boxShadow: 'var(--mm-shadow)',
    fontSize: '12px',
    zIndex: '80',
  },
  '.cm-tooltip.cm-tooltip-autocomplete > ul': {
    fontFamily: MONO_FONT_STACK,
    fontSize: '12px',
    maxHeight: '240px',
  },
  '.cm-tooltip.cm-tooltip-autocomplete > ul > li': {
    padding: '3px 8px',
  },
  '.cm-tooltip.cm-tooltip-autocomplete > ul > li[aria-selected]': {
    backgroundColor: 'var(--mm-accent-soft)',
    color: 'var(--mm-accent-text)',
  },
  '.cm-completionInfo': {
    padding: '6px 10px',
    maxWidth: '380px',
    whiteSpace: 'pre-wrap',
    fontFamily: 'inherit',
  },
  '.cm-panels': {
    backgroundColor: 'var(--mm-header)',
    color: 'var(--mm-ink)',
    borderBottom: '1px solid var(--mm-border)',
  },
  '.cm-search': {
    fontSize: '12px',
    padding: '4px 8px',
  },
  '.cm-textfield': {
    backgroundColor: 'var(--mm-input-bg)',
    color: 'var(--mm-ink)',
    border: '1px solid var(--mm-border)',
    borderRadius: '4px',
    fontSize: '12px',
    padding: '2px 6px',
  },
  '.cm-button': {
    backgroundImage: 'none',
    backgroundColor: 'var(--mm-surface-2)',
    color: 'var(--mm-ink)',
    border: '1px solid var(--mm-border)',
    borderRadius: '4px',
    fontSize: '11px',
    padding: '2px 8px',
    cursor: 'pointer',
  },
  /* Unified inline diff (@codemirror/merge) */
  '.cm-changedLine': {
    backgroundColor: 'rgba(34, 197, 94, 0.12)',
  },
  '.cm-changedText': {
    backgroundColor: 'rgba(34, 197, 94, 0.24)',
  },
  '.cm-deletedChunk': {
    backgroundColor: 'rgba(239, 68, 68, 0.12)',
    paddingLeft: '8px',
  },
  '.cm-deletedChunk .cm-deletedText': {
    backgroundColor: 'rgba(239, 68, 68, 0.24)',
  },
})

/**
 * Build CodeMirror 6 theme + syntax highlighting extensions for light or dark mode.
 * @param mode Theme mode (`'light'` or `'dark'`)
 * @returns CodeMirror theme extensions
 */
export function buildCodeMirrorTheme(mode: 'light' | 'dark'): Extension[] {
  if (mode === 'light') {
    return [EditorView.darkTheme.of(false), baseYggitEditorChrome, syntaxHighlighting(lightHighlightStyle, { fallback: true })]
  }
  return [EditorView.darkTheme.of(true), baseYggitEditorChrome, syntaxHighlighting(darkHighlightStyle, { fallback: true })]
}

/**
 * Resolve CodeMirror 6 language extension from explicit language or filename.
 * @param language Explicit language prop
 * @param path File path
 * @returns CodeMirror language extension array
 */
export function buildCodeMirrorLanguage(language?: string, path = 'index.ts'): Extension[] {
  const lowerPath = path.toLowerCase()
  if (lowerPath.endsWith('.md') || language === 'markdown') {
    return [markdown()]
  }
  if (lowerPath.endsWith('.json') || language === 'json') {
    return [json()]
  }
  if (lowerPath.endsWith('.css') || lowerPath.endsWith('.less') || lowerPath.endsWith('.scss') || language === 'css' || language === 'less' || language === 'scss') {
    return [css()]
  }
  if (lowerPath.endsWith('.html') || language === 'html') {
    return [html()]
  }
  const isTs = lowerPath.endsWith('.ts') || lowerPath.endsWith('.tsx') || language === 'typescript'
  const isJsx = lowerPath.endsWith('.tsx') || lowerPath.endsWith('.jsx')
  return [javascript({ typescript: isTs, jsx: isJsx })]
}

function mapTsKindToCmType(tsKind: string): string {
  switch (tsKind) {
    case 'function':
    case 'local function':
      return 'function'
    case 'method':
      return 'method'
    case 'property':
    case 'getter':
    case 'setter':
      return 'property'
    case 'class':
      return 'class'
    case 'interface':
    case 'type':
      return 'type'
    case 'keyword':
      return 'keyword'
    case 'const':
      return 'constant'
    default:
      return 'variable'
  }
}

function renderSignatureDocCard(signature?: string, documentation?: string): HTMLElement | null {
  if (!signature && !documentation) {
    return null
  }
  const dom = document.createElement('div')
  dom.style.padding = '6px 10px'
  dom.style.maxWidth = '460px'
  dom.style.lineHeight = '1.45'

  if (signature) {
    const sig = document.createElement('pre')
    sig.style.margin = '0'
    sig.style.fontFamily = MONO_FONT_STACK
    sig.style.fontSize = '11.5px'
    sig.style.whiteSpace = 'pre-wrap'
    sig.style.wordBreak = 'break-word'
    sig.style.color = 'var(--mm-ink-strong)'
    sig.textContent = signature
    dom.appendChild(sig)
  }

  if (documentation) {
    const docEl = document.createElement('div')
    if (signature) {
      docEl.style.marginTop = '6px'
      docEl.style.paddingTop = '6px'
      docEl.style.borderTop = '1px solid var(--mm-border-subtle)'
    }
    docEl.style.fontSize = '11.5px'
    docEl.style.whiteSpace = 'pre-wrap'
    docEl.style.color = 'var(--mm-ink-muted)'
    docEl.textContent = documentation
    dom.appendChild(docEl)
  }
  return dom
}

const setSignatureHelpEffect = StateEffect.define<ScriptTsSignatureHelp | null>()

function hasLikelyEnclosingCallParen(docText: string, pos: number): boolean {
  const start = Math.max(0, pos - 400)
  let depth = 0
  for (let i = pos - 1; i >= start; i--) {
    const ch = docText[i]
    if (ch === ')' || ch === ']' || ch === '}') {
      depth += 1
    } else if (ch === '(') {
      if (depth === 0) return true
      depth -= 1
    } else if ((ch === '{' || ch === ';') && depth === 0) {
      return false
    }
  }
  return false
}

function buildSignatureHelpExtension(pathRef: MutableRefObject<string>): Extension {
  const sigField = StateField.define<Tooltip | null>({
    create: () => null,
    update(tooltip, tr) {
      for (const effect of tr.effects) {
        if (effect.is(setSignatureHelpEffect)) {
          const sig = effect.value
          if (!sig) {
            return null
          }
          const clampedPos = Math.max(0, Math.min(sig.pos, tr.state.doc.length))
          return {
            pos: clampedPos,
            above: true,
            strictSide: true,
            arrow: false,
            create() {
              const dom = document.createElement('div')
              dom.style.padding = '6px 10px'
              dom.style.maxWidth = '500px'
              dom.style.lineHeight = '1.45'

              const sigLine = document.createElement('div')
              sigLine.style.fontFamily = MONO_FONT_STACK
              sigLine.style.fontSize = '11.5px'
              sigLine.style.whiteSpace = 'pre-wrap'
              sigLine.style.wordBreak = 'break-word'
              sigLine.style.color = 'var(--mm-ink)'

              sigLine.appendChild(document.createTextNode(sig.prefix))
              sig.parameters.forEach((param, idx) => {
                if (idx > 0) {
                  sigLine.appendChild(document.createTextNode(sig.separator))
                }
                const span = document.createElement('span')
                span.textContent = param.label
                if (idx === sig.activeParameter) {
                  span.style.fontWeight = '700'
                  span.style.color = 'var(--mm-accent-text)'
                  span.style.textDecoration = 'underline'
                }
                sigLine.appendChild(span)
              })
              sigLine.appendChild(document.createTextNode(sig.suffix))
              dom.appendChild(sigLine)

              const activeParamDoc = sig.parameters[sig.activeParameter]?.documentation
              const docSummary = [activeParamDoc, sig.documentation].filter(Boolean).join('\n')
              if (docSummary) {
                const docEl = document.createElement('div')
                docEl.style.marginTop = '5px'
                docEl.style.paddingTop = '5px'
                docEl.style.borderTop = '1px solid var(--mm-border-subtle)'
                docEl.style.fontSize = '11px'
                docEl.style.whiteSpace = 'pre-wrap'
                docEl.style.color = 'var(--mm-ink-muted)'
                docEl.textContent = docSummary
                dom.appendChild(docEl)
              }
              return { dom }
            },
          }
        }
      }
      if (tr.docChanged || tr.selection) {
        if (!tr.state.selection.main.empty) {
          return null
        }
      }
      return tooltip
    },
    provide: (f) => showTooltip.from(f),
  })

  const sigWatcher = ViewPlugin.fromClass(
    class {
      private timer: ReturnType<typeof setTimeout> | null = null
      private reqSeq = 0

      update(update: ViewUpdate) {
        if (!update.docChanged && !update.selectionSet && !update.focusChanged) {
          return
        }
        if (this.timer) {
          clearTimeout(this.timer)
          this.timer = null
        }
        const view = update.view
        if (!view.hasFocus || !view.state.selection.main.empty) {
          if (view.state.field(sigField, false)) {
            queueMicrotask(() => view.dispatch({ effects: setSignatureHelpEffect.of(null) }))
          }
          return
        }
        const currentPath = pathRef.current
        if (!isTypeScriptIntelligenceFile(currentPath)) {
          return
        }
        const pos = view.state.selection.main.head
        const docText = view.state.doc.toString()
        if (!hasLikelyEnclosingCallParen(docText, pos)) {
          if (view.state.field(sigField, false)) {
            queueMicrotask(() => view.dispatch({ effects: setSignatureHelpEffect.of(null) }))
          }
          return
        }
        const seq = ++this.reqSeq
        this.timer = setTimeout(() => {
          void requestTsSignatureHelp(currentPath, docText, pos).then((help) => {
            if (seq !== this.reqSeq || !view.hasFocus) return
            if (view.state.selection.main.head !== pos) return
            // Avoid overlapping above-cursor tooltip when autocomplete is actively open above
            if (help && completionStatus(view.state) === 'active') {
              help = { ...help }
            }
            view.dispatch({ effects: setSignatureHelpEffect.of(help) })
          })
        }, 90)
      }

      destroy() {
        if (this.timer) {
          clearTimeout(this.timer)
        }
      }
    }
  )

  const dismissKeymap = keymap.of([
    {
      key: 'Escape',
      run: (view) => {
        if (view.state.field(sigField, false)) {
          view.dispatch({ effects: setSignatureHelpEffect.of(null) })
          return true
        }
        return false
      },
    },
  ])

  return [sigField, sigWatcher, dismissKeymap]
}

/**
 * Build TypeScript 5.9 Web Worker extensions (live `@codemirror/lint`, `@codemirror/autocomplete`, parameter signature help, and hover quick-info).
 * @param pathRef Mutable ref holding the current file path
 * @param onDiagnostics Callback receiving updated TypeScript diagnostics
 * @returns CodeMirror intelligence extensions
 */
export function buildTypeScriptIntelligenceExtensions(pathRef: MutableRefObject<string>, onDiagnostics: (diagnostics: ScriptTsDiagnostic[]) => void): Extension[] {
  const tsLinter = linter(
    async (view): Promise<CmDiagnostic[]> => {
      const currentPath = pathRef.current
      if (!isTypeScriptIntelligenceFile(currentPath)) {
        onDiagnostics([])
        return []
      }
      const docText = view.state.doc.toString()
      const diagnostics = await requestTsDiagnostics(currentPath, docText)
      // Drop stale diagnostics if user already typed ahead or switched file
      if (pathRef.current !== currentPath || view.state.doc.toString() !== docText) {
        return []
      }
      onDiagnostics(diagnostics)
      const docLen = view.state.doc.length
      return diagnostics.map((d): CmDiagnostic => ({
        from: Math.max(0, Math.min(d.from, docLen)),
        to: Math.max(0, Math.min(Math.max(d.from, d.to), docLen)),
        severity: d.severity,
        source: `TS${d.code}`,
        message: d.message,
      }))
    },
    { delay: 220 }
  )

  const tsAutocomplete = autocompletion({
    activateOnTyping: true,
    maxRenderedOptions: 80,
    override: [
      async (ctx: CompletionContext): Promise<CompletionResult | null> => {
        const currentPath = pathRef.current
        if (!isTypeScriptIntelligenceFile(currentPath)) {
          return null
        }
        const stringArg = ctx.matchBefore(/['"][\w$-]*/)
        const word = stringArg ? null : ctx.matchBefore(/[\w$]+/)
        const prevChar = ctx.pos > 0 ? ctx.state.doc.sliceString(ctx.pos - 1, ctx.pos) : ''

        let triggerCharacter: '.' | '"' | "'" | '/' | undefined
        if (prevChar === '.') {
          triggerCharacter = '.'
        } else if (stringArg) {
          triggerCharacter = stringArg.text[0] === '"' ? '"' : "'"
        }

        if (!word && !stringArg && prevChar !== '.' && !ctx.explicit) {
          return null
        }

        const from = stringArg ? stringArg.from + 1 : word ? word.from : ctx.pos
        const prefix = stringArg ? stringArg.text.slice(1) : word ? word.text : ''
        const docSnapshot = ctx.state.doc.toString()
        const queryPos = ctx.pos

        const items = await requestTsCompletions(currentPath, docSnapshot, queryPos, prefix, triggerCharacter)
        if (items.length === 0) {
          return null
        }

        const options: Completion[] = items.map((item, index) => ({
          label: item.label,
          type: mapTsKindToCmType(item.kind),
          detail: item.detail ? (item.detail.length > 52 ? `${item.detail.slice(0, 52)}…` : item.detail) : undefined,
          info: async () => {
            if (item.detail || item.documentation) {
              return renderSignatureDocCard(item.detail, item.documentation)
            }
            const fetched = await requestTsCompletionDetail(currentPath, docSnapshot, queryPos, item.label, item.source)
            if (!fetched) {
              return null
            }
            return renderSignatureDocCard(fetched.signature, fetched.documentation)
          },
          boost: item.label.startsWith('GME_') || item.label.startsWith('GM_') ? 40 - Math.min(index, 35) : 10 - Math.min(index, 20),
        }))

        return {
          from,
          options,
          validFor: stringArg ? /^[\w$-]*$/ : /^[\w$]*$/,
        }
      },
    ],
  })

  const tsHover = hoverTooltip(
    async (view, pos) => {
      const currentPath = pathRef.current
      if (!isTypeScriptIntelligenceFile(currentPath)) {
        return null
      }
      const info = await requestTsHover(currentPath, view.state.doc.toString(), pos)
      if (!info) {
        return null
      }
      const docLen = view.state.doc.length
      return {
        pos: Math.max(0, Math.min(info.from, docLen)),
        end: Math.max(0, Math.min(info.to, docLen)),
        above: true,
        create() {
          return { dom: renderSignatureDocCard(info.signature, info.documentation) ?? document.createElement('div') }
        },
      }
    },
    { hoverTime: 240 }
  )

  return [tsLinter, tsAutocomplete, tsHover, buildSignatureHelpExtension(pathRef)]
}
