import fs from 'fs'
import { createRequire } from 'module'
import path from 'path'
import ts from 'typescript'

import { loadTampermonkeyTypings } from '@/app/editor/typings'
import { isManagedScriptFilename } from '@/shared/managed-script-files'
import type { ScriptTsDiagnostic } from '@/shared/scripts/ts-diagnostics'

const TYPINGS_VIRTUAL_PATH = '/gm-editor-typings.d.ts'

interface WarmTsServiceState {
  service: ts.LanguageService
  libFiles: Map<string, string>
  activeFilePath: string
  activeContent: string
  activeVersion: number
  typingsContent: string
  typingsVersion: number
}

let warmState: WarmTsServiceState | null = null

function loadStandardLibsFromDisk(): Map<string, string> {
  const libs = new Map<string, string>()
  try {
    const req = createRequire(path.join(process.cwd(), 'package.json'))
    const tsDir = path.dirname(req.resolve('typescript'))

    const visit = (fileName: string) => {
      const normalized = fileName.toLowerCase()
      const virtualPath = `/${normalized}`
      if (libs.has(virtualPath)) {
        return
      }
      const fullPath = path.join(tsDir, normalized)
      if (!fs.existsSync(fullPath)) {
        return
      }
      const content = fs.readFileSync(fullPath, 'utf8')
      libs.set(virtualPath, content)
      for (const match of content.matchAll(/\/\/\/\s*<reference\s+lib="([^"]+)"\s*\/>/g)) {
        const dep = match[1]?.trim()
        if (dep) {
          visit(`lib.${dep.toLowerCase()}.d.ts`)
        }
      }
    }

    visit('lib.esnext.d.ts')
    visit('lib.dom.d.ts')
    visit('lib.dom.iterable.d.ts')
  } catch {
    // Fallback to public/editor-ts-libs.json if node_modules/typescript/lib is not directly accessible
    const jsonPath = path.join(process.cwd(), 'public/editor-ts-libs.json')
    if (fs.existsSync(jsonPath)) {
      const parsed = JSON.parse(fs.readFileSync(jsonPath, 'utf8')) as Record<string, string>
      for (const [k, v] of Object.entries(parsed)) {
        libs.set(k, v)
      }
    }
  }
  return libs
}

function getOrCreateWarmService(): WarmTsServiceState {
  const currentTypings = loadTampermonkeyTypings()
  if (warmState) {
    if (warmState.typingsContent !== currentTypings) {
      warmState.typingsContent = currentTypings
      warmState.typingsVersion += 1
    }
    return warmState
  }

  const libFiles = loadStandardLibsFromDisk()
  const state: WarmTsServiceState = {
    service: null as unknown as ts.LanguageService,
    libFiles,
    activeFilePath: '/__warmup__.ts',
    activeContent: 'export {}\n',
    activeVersion: 1,
    typingsContent: currentTypings,
    typingsVersion: 1,
  }

  const compilerOptions: ts.CompilerOptions = {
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

  const host: ts.LanguageServiceHost = {
    getCompilationSettings: () => compilerOptions,
    getScriptFileNames: () => [...Array.from(state.libFiles.keys()), TYPINGS_VIRTUAL_PATH, state.activeFilePath],
    getScriptVersion: (fileName) => {
      if (fileName === state.activeFilePath) return String(state.activeVersion)
      if (fileName === TYPINGS_VIRTUAL_PATH) return String(state.typingsVersion)
      return '1'
    },
    getScriptSnapshot: (fileName) => {
      if (fileName === state.activeFilePath) {
        return ts.ScriptSnapshot.fromString(state.activeContent)
      }
      if (fileName === TYPINGS_VIRTUAL_PATH) {
        return ts.ScriptSnapshot.fromString(state.typingsContent)
      }
      const std = state.libFiles.get(fileName) ?? state.libFiles.get(`/${path.posix.basename(fileName).toLowerCase()}`)
      if (std !== undefined) {
        return ts.ScriptSnapshot.fromString(std)
      }
      return undefined
    },
    getCurrentDirectory: () => '/',
    getDefaultLibFileName: () => '/lib.esnext.d.ts',
    fileExists: (fileName) => {
      if (fileName === state.activeFilePath || fileName === TYPINGS_VIRTUAL_PATH) return true
      return state.libFiles.has(fileName) || state.libFiles.has(`/${path.posix.basename(fileName).toLowerCase()}`)
    },
    readFile: (fileName) => {
      if (fileName === state.activeFilePath) return state.activeContent
      if (fileName === TYPINGS_VIRTUAL_PATH) return state.typingsContent
      return state.libFiles.get(fileName) ?? state.libFiles.get(`/${path.posix.basename(fileName).toLowerCase()}`)
    },
  }

  state.service = ts.createLanguageService(host, ts.createDocumentRegistry())
  warmState = state
  return state
}

function mapTsDiagnostic(diag: ts.Diagnostic, sourceContent: string): ScriptTsDiagnostic {
  const start = Math.max(0, Math.min(diag.start ?? 0, sourceContent.length))
  const length = Math.max(0, diag.length ?? 0)
  const end = Math.max(start, Math.min(start + length, sourceContent.length))

  let startLine = 1
  let startCol = 1
  let endLine = 1
  let endCol = 1

  if (diag.file) {
    const startPos = diag.file.getLineAndCharacterOfPosition(start)
    const endPos = diag.file.getLineAndCharacterOfPosition(end)
    startLine = startPos.line + 1
    startCol = startPos.character + 1
    endLine = endPos.line + 1
    endCol = endPos.character + 1
  }

  const severity: ScriptTsDiagnostic['severity'] = diag.category === ts.DiagnosticCategory.Error ? 'error' : diag.category === ts.DiagnosticCategory.Warning ? 'warning' : 'info'

  return {
    line: startLine,
    column: startCol,
    endLine,
    endColumn: endCol,
    from: start,
    to: end,
    code: diag.code,
    severity,
    message: ts.flattenDiagnosticMessageText(diag.messageText, ' '),
  }
}

/**
 * Run isolated single-file TypeScript/JavaScript diagnostics against a managed userscript
 * using the exact same `editor-typings.d.ts` and compiler settings as the Web `/editor` CM6 worker.
 * @param filename Managed script filename (e.g. `video-auto-like.dyn.acfun.cn.ts`)
 * @param content Full userscript source code
 * @returns Ordered list of TypeScript diagnostics (empty when clean or non-script file)
 */
export function checkUserscriptTypeScript(filename: string, content: string): ScriptTsDiagnostic[] {
  if (!isManagedScriptFilename(filename)) {
    return []
  }

  const state = getOrCreateWarmService()
  const ext = filename.toLowerCase().endsWith('.js') ? '.js' : '.ts'
  const virtualPath = `/__script_check__${ext}`

  state.activeFilePath = virtualPath
  state.activeContent = content
  state.activeVersion += 1

  const syntactic = state.service.getSyntacticDiagnostics(virtualPath)
  const semantic = state.service.getSemanticDiagnostics(virtualPath)
  const combined = [...syntactic, ...semantic].filter((d) => d.category === ts.DiagnosticCategory.Error || d.category === ts.DiagnosticCategory.Warning)

  return combined.map((d) => mapTsDiagnostic(d, content)).sort((a, b) => a.from - b.from || a.code - b.code)
}
