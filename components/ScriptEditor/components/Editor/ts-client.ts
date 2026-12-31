'use client'

import type { ScriptTsCompletionDetail, ScriptTsCompletionItem, ScriptTsDiagnostic, ScriptTsHoverInfo, ScriptTsSignatureHelp } from '@/shared/scripts/ts-diagnostics'

import type { TsWorkerIncomingMessage, TsWorkerOutgoingMessage } from './ts-worker'
import { spawnTypeScriptEditorWorker } from './ts-worker-spawner'
import type { ExtraLib } from './types'

interface PendingRpc {
  resolve: (value: any) => void
  reject: (reason: Error) => void
  timer: ReturnType<typeof setTimeout>
}

let sharedWorker: Worker | null = null
let nextRpcId = 1
let lastExtraLibsSignature = ''
let cachedExtraLibs: ExtraLib[] = []
let activeInitPromise: Promise<void> | null = null
const pendingById = new Map<number, PendingRpc>()

function getOrSpawnWorker(): Worker | null {
  if (typeof window === 'undefined' || typeof Worker === 'undefined') {
    return null
  }
  if (sharedWorker) {
    return sharedWorker
  }
  try {
    const worker = spawnTypeScriptEditorWorker()
    if (!worker) {
      return null
    }
    worker.onmessage = (event: MessageEvent<TsWorkerOutgoingMessage>) => {
      const msg = event.data
      if (!msg || typeof msg.id !== 'number') {
        return
      }
      const pending = pendingById.get(msg.id)
      if (!pending) {
        return
      }
      pendingById.delete(msg.id)
      clearTimeout(pending.timer)
      if (msg.ok) {
        pending.resolve(msg.data)
      } else {
        pending.reject(new Error(msg.error || 'TS worker error'))
      }
    }
    worker.onerror = () => {
      // Fail open on worker crash so editing remains smooth
      for (const [id, pending] of pendingById.entries()) {
        clearTimeout(pending.timer)
        pending.reject(new Error('TypeScript worker terminated'))
        pendingById.delete(id)
      }
      sharedWorker = null
      lastExtraLibsSignature = ''
      activeInitPromise = null
    }
    sharedWorker = worker
    if (cachedExtraLibs.length > 0 && !activeInitPromise) {
      void syncTsWorkerExtraLibs(cachedExtraLibs)
    }
    return worker
  } catch {
    return null
  }
}

function callTsWorker<T>(payload: Record<string, unknown>, timeoutMs = 15_000): Promise<T> {
  const worker = getOrSpawnWorker()
  if (!worker) {
    return Promise.reject(new Error('Web Worker unavailable'))
  }
  const id = nextRpcId++
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      pendingById.delete(id)
      reject(new Error('TypeScript worker request timed out'))
    }, timeoutMs)
    pendingById.set(id, { resolve, reject, timer })
    worker.postMessage({ ...payload, id } as unknown as TsWorkerIncomingMessage)
  })
}

/**
 * Check whether a file path supports TypeScript/JavaScript language intelligence.
 * @param filePath Active file path
 * @returns True when the file is `.ts`, `.tsx`, `.js`, or `.jsx`
 */
export function isTypeScriptIntelligenceFile(filePath: string): boolean {
  const lower = filePath.toLowerCase()
  return lower.endsWith('.ts') || lower.endsWith('.tsx') || lower.endsWith('.js') || lower.endsWith('.jsx')
}

/**
 * Initialize or update ambient `.d.ts` libraries (`editor-typings.d.ts`) in the shared TypeScript Web Worker.
 * @param extraLibs Ambient library definitions
 * @returns Promise resolving once the worker has indexed the libraries
 */
export async function syncTsWorkerExtraLibs(extraLibs: ExtraLib[]): Promise<void> {
  if (typeof window === 'undefined') {
    return
  }
  cachedExtraLibs = extraLibs
  const sig = extraLibs.map((l) => `${l.filePath}:${l.content.length}`).join('|')
  if (sharedWorker && sig === lastExtraLibsSignature) {
    if (activeInitPromise) {
      await activeInitPromise
    }
    return
  }
  const p = callTsWorker({
    type: 'init',
    origin: window.location.origin,
    extraLibs,
  })
    .then(() => {
      lastExtraLibsSignature = sig
    })
    .catch(() => undefined)
  activeInitPromise = p
  await p
}

async function ensureWorkerInitialized(): Promise<void> {
  if (activeInitPromise) {
    await activeInitPromise
  } else if (!sharedWorker && cachedExtraLibs.length > 0) {
    await syncTsWorkerExtraLibs(cachedExtraLibs)
  }
}

/**
 * Request semantic and syntactic TypeScript diagnostics for a document buffer.
 * @param path File path (e.g. `video-auto-like.dyn.acfun.cn.ts`)
 * @param content Current document text
 * @returns Diagnostic array (empty on non-TS files or worker unavailability)
 */
export async function requestTsDiagnostics(path: string, content: string): Promise<ScriptTsDiagnostic[]> {
  if (!isTypeScriptIntelligenceFile(path)) {
    return []
  }
  try {
    await ensureWorkerInitialized()
    return await callTsWorker<ScriptTsDiagnostic[]>({ type: 'diagnostics', path, content })
  } catch {
    return []
  }
}

/**
 * Request TypeScript + `GM_*`/`GME_*` completions at a 0-based cursor offset.
 * @param path File path
 * @param content Current document text
 * @param pos 0-based cursor offset
 * @param prefix Identifier prefix typed before cursor
 * @param triggerCharacter Optional trigger character (`.`, `'`, `"`, `/`)
 * @returns Ranked completion items
 */
export async function requestTsCompletions(
  path: string,
  content: string,
  pos: number,
  prefix: string,
  triggerCharacter?: '.' | '"' | "'" | '/'
): Promise<ScriptTsCompletionItem[]> {
  if (!isTypeScriptIntelligenceFile(path)) {
    return []
  }
  try {
    await ensureWorkerInitialized()
    return await callTsWorker<ScriptTsCompletionItem[]>(
      {
        type: 'completions',
        path,
        content,
        pos,
        prefix,
        ...(triggerCharacter ? { triggerCharacter } : {}),
      },
      5_000
    )
  } catch {
    return []
  }
}

/**
 * Request full signature and JSDoc details for a specific completion entry on demand.
 * @param path File path
 * @param content Current document text
 * @param pos 0-based cursor offset
 * @param name Completion item identifier
 * @param source Optional TypeScript completion source
 * @returns Completion detail or null
 */
export async function requestTsCompletionDetail(path: string, content: string, pos: number, name: string, source?: string): Promise<ScriptTsCompletionDetail | null> {
  if (!isTypeScriptIntelligenceFile(path)) {
    return null
  }
  try {
    await ensureWorkerInitialized()
    return await callTsWorker<ScriptTsCompletionDetail | null>(
      {
        type: 'completionDetail',
        path,
        content,
        pos,
        name,
        ...(source ? { source } : {}),
      },
      4_000
    )
  } catch {
    return null
  }
}

/**
 * Request TypeScript hover type signature and JSDoc documentation at a 0-based offset.
 * @param path File path
 * @param content Current document text
 * @param pos 0-based character offset
 * @returns Hover quick-info or null
 */
export async function requestTsHover(path: string, content: string, pos: number): Promise<ScriptTsHoverInfo | null> {
  if (!isTypeScriptIntelligenceFile(path)) {
    return null
  }
  try {
    await ensureWorkerInitialized()
    return await callTsWorker<ScriptTsHoverInfo | null>({ type: 'hover', path, content, pos }, 4_000)
  } catch {
    return null
  }
}

/**
 * Request TypeScript function call parameter hints (`getSignatureHelpItems`) at a 0-based cursor offset.
 * @param path File path
 * @param content Current document text
 * @param pos 0-based cursor offset inside a call argument list
 * @returns Signature help payload or null when outside a function call
 */
export async function requestTsSignatureHelp(path: string, content: string, pos: number): Promise<ScriptTsSignatureHelp | null> {
  if (!isTypeScriptIntelligenceFile(path)) {
    return null
  }
  try {
    await ensureWorkerInitialized()
    return await callTsWorker<ScriptTsSignatureHelp | null>({ type: 'signatureHelp', path, content, pos }, 4_000)
  } catch {
    return null
  }
}
