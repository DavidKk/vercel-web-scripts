/// <reference lib="webworker" />

import type tsType from 'typescript'

import type { ScriptTsCompletionDetail, ScriptTsCompletionItem, ScriptTsDiagnostic, ScriptTsHoverInfo, ScriptTsSignatureHelp } from '@/shared/scripts/ts-diagnostics'

type TsCompilerApi = typeof tsType

export type TsWorkerIncomingMessage =
  | {
      id: number
      type: 'init'
      origin: string
      extraLibs: Array<{ filePath: string; content: string }>
    }
  | {
      id: number
      type: 'diagnostics'
      path: string
      content: string
    }
  | {
      id: number
      type: 'completions'
      path: string
      content: string
      pos: number
      prefix: string
      triggerCharacter?: '.' | '"' | "'" | '/'
    }
  | {
      id: number
      type: 'completionDetail'
      path: string
      content: string
      pos: number
      name: string
      source?: string
    }
  | {
      id: number
      type: 'hover'
      path: string
      content: string
      pos: number
    }
  | {
      id: number
      type: 'signatureHelp'
      path: string
      content: string
      pos: number
    }

export type TsWorkerOutgoingMessage = { id: number; ok: true; data: unknown } | { id: number; ok: false; error: string }

interface WorkerTsState {
  ts: TsCompilerApi
  service: tsType.LanguageService
  stdLibs: Map<string, string>
  extraLibs: Map<string, { content: string; version: number }>
  activePath: string
  activeContent: string
  activeVersion: number
}

let workerState: WorkerTsState | null = null
let stdLibsLoadPromise: Promise<Map<string, string>> | null = null
let workerOrigin = ''

function ensureBrowserTsRuntime(origin: string): TsCompilerApi {
  const globalWithTs = self as unknown as { ts?: TsCompilerApi; importScripts: (...urls: string[]) => void }
  if (globalWithTs.ts) {
    return globalWithTs.ts
  }
  const url = origin ? `${origin.replace(/\/$/, '')}/editor-typescript.js` : '/editor-typescript.js'
  globalWithTs.importScripts(url)
  if (!globalWithTs.ts) {
    throw new Error('Failed to initialize TypeScript runtime from /editor-typescript.js')
  }
  return globalWithTs.ts
}

function normalizeLibKey(rawPath: string): string {
  const cleaned = rawPath.replace(/^file:\/\//, '')
  const base = cleaned.startsWith('/') ? cleaned : `/${cleaned}`
  return base
}

async function loadStdLibs(origin: string): Promise<Map<string, string>> {
  if (stdLibsLoadPromise) {
    return stdLibsLoadPromise
  }
  stdLibsLoadPromise = (async () => {
    const map = new Map<string, string>()
    const url = origin ? `${origin.replace(/\/$/, '')}/editor-ts-libs.json` : '/editor-ts-libs.json'
    const res = await fetch(url)
    if (!res.ok) {
      throw new Error(`Failed to load /editor-ts-libs.json (HTTP ${res.status})`)
    }
    const json = (await res.json()) as Record<string, string>
    for (const [k, v] of Object.entries(json)) {
      map.set(k.toLowerCase(), v)
    }
    return map
  })().catch((err) => {
    stdLibsLoadPromise = null
    throw err
  })
  return stdLibsLoadPromise
}

async function ensureService(origin?: string): Promise<WorkerTsState> {
  if (origin) {
    workerOrigin = origin
  } else if (!workerOrigin && typeof self.location?.origin === 'string' && self.location.origin !== 'null') {
    workerOrigin = self.location.origin
  }
  if (workerState) {
    return workerState
  }

  const ts = ensureBrowserTsRuntime(workerOrigin)
  const stdLibs = await loadStdLibs(workerOrigin)
  const state: WorkerTsState = {
    ts,
    service: null as unknown as tsType.LanguageService,
    stdLibs,
    extraLibs: new Map(),
    activePath: '/__init__.ts',
    activeContent: 'export {}\n',
    activeVersion: 1,
  }

  const compilerOptions: tsType.CompilerOptions = {
    target: ts.ScriptTarget.ESNext,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.NodeJs,
    moduleDetection: ts.ModuleDetectionKind.Force,
    allowNonTsExtensions: true,
    allowJs: true,
    checkJs: true,
    noEmit: true,
    skipLibCheck: true,
    types: [],
    jsx: ts.JsxEmit.React,
    lib: ['lib.esnext.d.ts', 'lib.dom.d.ts', 'lib.dom.iterable.d.ts'],
  }

  const resolveStdLib = (fileName: string): string | undefined => {
    const lower = fileName.toLowerCase()
    if (state.stdLibs.has(lower)) return state.stdLibs.get(lower)
    const baseName = `/${lower.split('/').pop() || ''}`
    return state.stdLibs.get(baseName)
  }

  const host: tsType.LanguageServiceHost = {
    getCompilationSettings: () => compilerOptions,
    getScriptFileNames: () => [...Array.from(state.stdLibs.keys()), ...Array.from(state.extraLibs.keys()), state.activePath],
    getScriptVersion: (fileName) => {
      if (fileName === state.activePath) return String(state.activeVersion)
      const extra = state.extraLibs.get(fileName)
      if (extra) return String(extra.version)
      return '1'
    },
    getScriptSnapshot: (fileName) => {
      if (fileName === state.activePath) {
        return ts.ScriptSnapshot.fromString(state.activeContent)
      }
      const extra = state.extraLibs.get(fileName)
      if (extra) {
        return ts.ScriptSnapshot.fromString(extra.content)
      }
      const std = resolveStdLib(fileName)
      if (std !== undefined) {
        return ts.ScriptSnapshot.fromString(std)
      }
      return undefined
    },
    getCurrentDirectory: () => '/',
    getDefaultLibFileName: () => '/lib.esnext.d.ts',
    fileExists: (fileName) => {
      if (fileName === state.activePath || state.extraLibs.has(fileName)) return true
      return resolveStdLib(fileName) !== undefined
    },
    readFile: (fileName) => {
      if (fileName === state.activePath) return state.activeContent
      const extra = state.extraLibs.get(fileName)
      if (extra) return extra.content
      return resolveStdLib(fileName)
    },
  }

  state.service = ts.createLanguageService(host, ts.createDocumentRegistry())
  workerState = state
  return state
}

function updateActiveBuffer(state: WorkerTsState, rawPath: string, content: string): string {
  const lower = rawPath.toLowerCase()
  const ext = lower.endsWith('.tsx') ? '.tsx' : lower.endsWith('.jsx') ? '.jsx' : lower.endsWith('.js') ? '.js' : '.ts'
  const virtualPath = `/__active_script__${ext}`
  if (state.activePath !== virtualPath || state.activeContent !== content) {
    state.activePath = virtualPath
    state.activeContent = content
    state.activeVersion += 1
  }
  return virtualPath
}

function computeDiagnostics(state: WorkerTsState, rawPath: string, content: string): ScriptTsDiagnostic[] {
  const { ts } = state
  const lower = rawPath.toLowerCase()
  if (!lower.endsWith('.ts') && !lower.endsWith('.tsx') && !lower.endsWith('.js') && !lower.endsWith('.jsx')) {
    return []
  }
  const virtualPath = updateActiveBuffer(state, rawPath, content)
  const syntactic = state.service.getSyntacticDiagnostics(virtualPath)
  const semantic = state.service.getSemanticDiagnostics(virtualPath)
  const combined = [...syntactic, ...semantic].filter((d) => d.category === ts.DiagnosticCategory.Error || d.category === ts.DiagnosticCategory.Warning)

  return combined
    .map((diag): ScriptTsDiagnostic => {
      const start = Math.max(0, Math.min(diag.start ?? 0, content.length))
      const length = Math.max(0, diag.length ?? 0)
      const end = Math.max(start, Math.min(start + length, content.length))
      let line = 1
      let column = 1
      let endLine = 1
      let endColumn = 1
      if (diag.file) {
        const s = diag.file.getLineAndCharacterOfPosition(start)
        const e = diag.file.getLineAndCharacterOfPosition(end)
        line = s.line + 1
        column = s.character + 1
        endLine = e.line + 1
        endColumn = e.character + 1
      }
      return {
        line,
        column,
        endLine,
        endColumn,
        from: start,
        to: end,
        code: diag.code,
        severity: diag.category === ts.DiagnosticCategory.Error ? 'error' : 'warning',
        message: ts.flattenDiagnosticMessageText(diag.messageText, ' '),
      }
    })
    .sort((a, b) => a.from - b.from || a.code - b.code)
}

function formatDocAndTags(ts: TsCompilerApi, documentation?: tsType.SymbolDisplayPart[], tags?: tsType.JSDocTagInfo[]): string | undefined {
  const docMain = ts.displayPartsToString(documentation).trim()
  const tagLines = (tags ?? [])
    .map((tag) => {
      const text = ts.displayPartsToString(tag.text).trim()
      return text ? `@${tag.name} ${text}` : `@${tag.name}`
    })
    .join('\n')
  return [docMain, tagLines].filter(Boolean).join('\n\n') || undefined
}

function computeCompletions(
  state: WorkerTsState,
  rawPath: string,
  content: string,
  pos: number,
  prefix: string,
  triggerCharacter?: '.' | '"' | "'" | '/'
): ScriptTsCompletionItem[] {
  const { ts } = state
  const virtualPath = updateActiveBuffer(state, rawPath, content)
  const info = state.service.getCompletionsAtPosition(virtualPath, pos, {
    includeCompletionsForModuleExports: false,
    includeCompletionsWithInsertText: true,
    ...(triggerCharacter ? { triggerCharacter } : {}),
  })
  if (!info?.entries?.length) {
    return []
  }

  const lowerPrefix = prefix.toLowerCase()
  const filtered = lowerPrefix ? info.entries.filter((e) => e.name.toLowerCase().startsWith(lowerPrefix) || e.name.toLowerCase().includes(lowerPrefix)) : [...info.entries]

  filtered.sort((a, b) => {
    const aGme = a.name.startsWith('GME_') || a.name.startsWith('GM_') ? 0 : 1
    const bGme = b.name.startsWith('GME_') || b.name.startsWith('GM_') ? 0 : 1
    if (lowerPrefix) {
      const aStarts = a.name.toLowerCase().startsWith(lowerPrefix) ? 0 : 1
      const bStarts = b.name.toLowerCase().startsWith(lowerPrefix) ? 0 : 1
      if (aStarts !== bStarts) return aStarts - bStarts
    }
    if (aGme !== bGme) return aGme - bGme
    return a.sortText.localeCompare(b.sortText) || a.name.localeCompare(b.name)
  })

  // Return up to 1200 entries so CodeMirror client-side `validFor` filtering has the full DOM/TS symbol set
  const topEntries = filtered.slice(0, 1200)
  let eagerDetailsCount = 0
  return topEntries.map((entry): ScriptTsCompletionItem => {
    let detail: string | undefined
    let documentation: string | undefined
    const isUserscriptApi = entry.name.startsWith('GME_') || entry.name.startsWith('GM_') || entry.name === 'unsafeWindow'
    if (isUserscriptApi || eagerDetailsCount < 12) {
      eagerDetailsCount += 1
      const details = state.service.getCompletionEntryDetails(virtualPath, pos, entry.name, undefined, entry.source, undefined, entry.data)
      if (details) {
        detail = ts.displayPartsToString(details.displayParts)
        documentation = formatDocAndTags(ts, details.documentation, details.tags)
      }
    }
    return {
      label: entry.name,
      kind: entry.kind,
      sortText: entry.sortText,
      ...(entry.source ? { source: entry.source } : {}),
      ...(detail ? { detail } : {}),
      ...(documentation ? { documentation } : {}),
    }
  })
}

function computeCompletionDetail(state: WorkerTsState, rawPath: string, content: string, pos: number, name: string, source?: string): ScriptTsCompletionDetail | null {
  const { ts } = state
  const virtualPath = updateActiveBuffer(state, rawPath, content)
  const details = state.service.getCompletionEntryDetails(virtualPath, pos, name, undefined, source, undefined, undefined)
  if (!details) {
    return null
  }
  const signature = ts.displayPartsToString(details.displayParts).trim()
  const documentation = formatDocAndTags(ts, details.documentation, details.tags)
  if (!signature && !documentation) {
    return null
  }
  return {
    signature,
    ...(documentation ? { documentation } : {}),
  }
}

function computeHover(state: WorkerTsState, rawPath: string, content: string, pos: number): ScriptTsHoverInfo | null {
  const { ts } = state
  const virtualPath = updateActiveBuffer(state, rawPath, content)
  const quick = state.service.getQuickInfoAtPosition(virtualPath, pos)
  if (!quick) {
    return null
  }
  const signature = ts.displayPartsToString(quick.displayParts).trim()
  if (!signature) {
    return null
  }
  const documentation = formatDocAndTags(ts, quick.documentation, quick.tags)

  return {
    from: quick.textSpan.start,
    to: quick.textSpan.start + quick.textSpan.length,
    signature,
    ...(documentation ? { documentation } : {}),
  }
}

function computeSignatureHelp(state: WorkerTsState, rawPath: string, content: string, pos: number): ScriptTsSignatureHelp | null {
  const { ts } = state
  const virtualPath = updateActiveBuffer(state, rawPath, content)
  const help = state.service.getSignatureHelpItems(virtualPath, pos, undefined)
  if (!help || !help.items.length) {
    return null
  }
  const item = help.items[help.selectedItemIndex] ?? help.items[0]
  if (!item) {
    return null
  }
  const parameters = item.parameters.map((param) => {
    const label = ts.displayPartsToString(param.displayParts).trim()
    const doc = ts.displayPartsToString(param.documentation).trim()
    return {
      label,
      ...(doc ? { documentation: doc } : {}),
    }
  })
  const activeParameter =
    parameters.length === 0 ? 0 : item.isVariadic ? Math.min(help.argumentIndex, parameters.length - 1) : Math.max(0, Math.min(help.argumentIndex, parameters.length - 1))
  const documentation = formatDocAndTags(
    ts,
    item.documentation,
    item.tags?.filter((t) => t.name !== 'param')
  )

  return {
    pos,
    prefix: ts.displayPartsToString(item.prefixDisplayParts),
    separator: ts.displayPartsToString(item.separatorDisplayParts) || ', ',
    suffix: ts.displayPartsToString(item.suffixDisplayParts),
    parameters,
    activeParameter,
    ...(documentation ? { documentation } : {}),
  }
}

const workerScope = self as unknown as DedicatedWorkerGlobalScope
let messageQueue: Promise<void> = Promise.resolve()

async function processWorkerMessage(msg: TsWorkerIncomingMessage): Promise<void> {
  try {
    if (msg.type === 'init') {
      const state = await ensureService(msg.origin)
      for (const lib of msg.extraLibs) {
        const key = normalizeLibKey(lib.filePath)
        const prev = state.extraLibs.get(key)
        if (!prev || prev.content !== lib.content) {
          state.extraLibs.set(key, { content: lib.content, version: (prev?.version ?? 0) + 1 })
        }
      }
      workerScope.postMessage({ id: msg.id, ok: true, data: { ready: true } } satisfies TsWorkerOutgoingMessage)
      return
    }

    const state = await ensureService()
    if (msg.type === 'diagnostics') {
      const diagnostics = computeDiagnostics(state, msg.path, msg.content)
      workerScope.postMessage({ id: msg.id, ok: true, data: diagnostics } satisfies TsWorkerOutgoingMessage)
      return
    }

    if (msg.type === 'completions') {
      const items = computeCompletions(state, msg.path, msg.content, msg.pos, msg.prefix, msg.triggerCharacter)
      workerScope.postMessage({ id: msg.id, ok: true, data: items } satisfies TsWorkerOutgoingMessage)
      return
    }

    if (msg.type === 'completionDetail') {
      const detail = computeCompletionDetail(state, msg.path, msg.content, msg.pos, msg.name, msg.source)
      workerScope.postMessage({ id: msg.id, ok: true, data: detail } satisfies TsWorkerOutgoingMessage)
      return
    }

    if (msg.type === 'hover') {
      const hover = computeHover(state, msg.path, msg.content, msg.pos)
      workerScope.postMessage({ id: msg.id, ok: true, data: hover } satisfies TsWorkerOutgoingMessage)
      return
    }

    if (msg.type === 'signatureHelp') {
      const sig = computeSignatureHelp(state, msg.path, msg.content, msg.pos)
      workerScope.postMessage({ id: msg.id, ok: true, data: sig } satisfies TsWorkerOutgoingMessage)
      return
    }
  } catch (error) {
    workerScope.postMessage({
      id: msg.id,
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    } satisfies TsWorkerOutgoingMessage)
  }
}

workerScope.onmessage = (event: MessageEvent<TsWorkerIncomingMessage>) => {
  const msg = event.data
  if (!msg || typeof msg.id !== 'number') {
    return
  }
  messageQueue = messageQueue.then(() => processWorkerMessage(msg))
}
