/**
 * Shared TypeScript diagnostic, completion, and hover contracts used by both:
 * 1. Browser CodeMirror 6 TypeScript Language Service Web Worker (`/editor`)
 * 2. Server-side TypeScript validator (`services/scripts/tsDiagnostics.server.ts`) & Agent self-heal loop
 */

/**
 * Single TypeScript diagnostic entry for a managed userscript.
 */
export interface ScriptTsDiagnostic {
  /** 1-based start line number */
  line: number
  /** 1-based start column number */
  column: number
  /** 1-based end line number */
  endLine: number
  /** 1-based end column number */
  endColumn: number
  /** 0-based UTF-16 start offset in document */
  from: number
  /** 0-based UTF-16 end offset in document */
  to: number
  /** Numeric TypeScript diagnostic code (e.g. 2339) */
  code: number
  /** Severity level mapped for CodeMirror lint and Agent reporting */
  severity: 'error' | 'warning' | 'info'
  /** Flattened human-readable TypeScript diagnostic message */
  message: string
}

/**
 * Autocomplete item returned by the TypeScript Language Service worker.
 */
export interface ScriptTsCompletionItem {
  /** Identifier or member label */
  label: string
  /** TypeScript ScriptElementKind (e.g. `function`, `method`, `property`, `const`) */
  kind: string
  /** Sort priority text from TypeScript */
  sortText: string
  /** Optional completion entry source from TypeScript */
  source?: string
  /** Compact type signature shown beside the completion label */
  detail?: string
  /** Optional JSDoc description */
  documentation?: string
}

/**
 * Rich completion detail fetched on demand for a highlighted autocomplete item.
 */
export interface ScriptTsCompletionDetail {
  /** Formatted TypeScript type/call signature */
  signature: string
  /** Optional JSDoc summary and `@param`/`@returns` tags */
  documentation?: string
}

/**
 * Function call parameter hint payload returned by `getSignatureHelpItems`.
 */
export interface ScriptTsSignatureHelp {
  /** Anchor offset for positioning the signature tooltip */
  pos: number
  /** Signature text before parameter list, e.g. `GME_notification(` */
  prefix: string
  /** Parameter separator, e.g. `, ` */
  separator: string
  /** Signature text after parameter list, e.g. `): string | undefined` */
  suffix: string
  /** Ordered parameter display labels and optional JSDoc */
  parameters: Array<{ label: string; documentation?: string }>
  /** 0-based index of the currently active argument */
  activeParameter: number
  /** Optional function-level JSDoc summary */
  documentation?: string
}

/**
 * Hover quick-info payload returned by the TypeScript Language Service worker.
 */
export interface ScriptTsHoverInfo {
  /** 0-based start offset of hovered symbol */
  from: number
  /** 0-based end offset of hovered symbol */
  to: number
  /** Formatted TypeScript signature display string */
  signature: string
  /** Optional JSDoc documentation text and tags */
  documentation?: string
}

/**
 * Format a compact, LLM-friendly summary of TypeScript diagnostics for Agent self-healing.
 * @param diagnostics Array of TypeScript diagnostics
 * @param maxItems Maximum number of diagnostics to include in detail
 * @returns Formatted multi-line diagnostic summary string
 */
export function formatScriptTsDiagnosticsSummary(diagnostics: readonly ScriptTsDiagnostic[], maxItems = 10): string {
  const errors = diagnostics.filter((d) => d.severity === 'error')
  if (errors.length === 0) {
    return ''
  }
  const lines = errors.slice(0, maxItems).map((d) => `- L${d.line}:${d.column} TS${d.code}: ${d.message}`)
  if (errors.length > maxItems) {
    lines.push(`- ...and ${errors.length - maxItems} more TypeScript error(s)`)
  }
  return lines.join('\n')
}
