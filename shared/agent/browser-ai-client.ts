/**
 * Chrome Built-in AI (`LanguageModel` / Prompt API / Gemini Nano) client
 * shared by Magky Service (Next.js) and Extension pages (MV3).
 *
 * Modeled after YGGIT's `lib/agent/browser-ai.ts`, with programmatic secret redaction
 * before prompts enter the on-device model and normalized streaming output.
 */

import { maskSensitiveTokens } from '../security/secret-rules'
import { buildDisallowedToolFallbackMessage, createToolCodeStreamFilter, parseToolCodeCalls, TOOL_CODE_SYSTEM_INSTRUCTION } from './tool-code-parser'
import type { AgentChatMessage, AgentCompletionResponse, AgentToolDefinition } from './types'

export const BROWSER_AI_MODEL_ID = 'gemini-nano'
export const BROWSER_AI_MODEL_NAME = 'Gemini Nano (Browser Built-in)'

export type BrowserAiStatus = 'unsupported' | 'unavailable' | 'downloadable' | 'downloading' | 'preparing' | 'available'

export interface BrowserAiAvailability {
  status: BrowserAiStatus
  percent?: number
}

interface DownloadProgressEvent extends Event {
  loaded?: number
}

interface LanguageModelMonitor {
  addEventListener: (type: 'downloadprogress', listener: (event: DownloadProgressEvent) => void) => void
}

export interface LanguageModelCreateOptions {
  signal?: AbortSignal
  initialPrompts?: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>
  systemPrompt?: string
  temperature?: number
  monitor?: (monitor: LanguageModelMonitor) => void
}

export interface LanguageModelSession {
  prompt: (input: string, options?: { signal?: AbortSignal }) => Promise<string>
  promptStreaming?: (input: string, options?: { signal?: AbortSignal }) => AsyncIterable<string>
  clone?: (options?: { signal?: AbortSignal }) => Promise<LanguageModelSession>
  destroy?: () => void
  contextWindow?: number
  inputQuota?: number
}

export interface LanguageModelApi {
  availability?: (options?: Record<string, unknown>) => Promise<string>
  capabilities?: () => Promise<{ available?: string }>
  create: (options?: LanguageModelCreateOptions) => Promise<LanguageModelSession>
}

export interface EnsureBrowserAiOptions {
  systemPrompt?: string
  temperature?: number
  signal?: AbortSignal
  onStatusChange?: (status: BrowserAiStatus, percent?: number) => void
}

export interface GenerateBrowserAiTurnInput {
  messages: Array<Pick<AgentChatMessage, 'role' | 'content' | 'name' | 'tool_calls'>>
  tools?: AgentToolDefinition[]
  temperature?: number
  onDelta?: (delta: string) => void
  onStatusChange?: (status: BrowserAiStatus, percent?: number) => void
  signal?: AbortSignal
}

const COMPACT_BROWSER_AI_SYSTEM_PROMPT = ['You are Kiki, a concise AI assistant running on-device via Chrome Built-in AI inside Magky.', TOOL_CODE_SYSTEM_INSTRUCTION].join('\n')

let activeSessionPromise: Promise<LanguageModelSession> | null = null
let activePhase: 'downloading' | 'preparing' | null = null
let activePercent: number | undefined

function getLanguageModelApi(): LanguageModelApi | null {
  if (typeof globalThis === 'undefined') return null
  const scope = globalThis as unknown as {
    LanguageModel?: LanguageModelApi
    ai?: { languageModel?: LanguageModelApi; assistant?: LanguageModelApi }
  }
  if (scope.LanguageModel && typeof scope.LanguageModel.create === 'function') {
    return scope.LanguageModel
  }
  if (scope.ai?.languageModel && typeof scope.ai.languageModel.create === 'function') {
    return scope.ai.languageModel
  }
  if (scope.ai?.assistant && typeof scope.ai.assistant.create === 'function') {
    return scope.ai.assistant
  }
  return null
}

function mapRawAvailability(raw: string | undefined): BrowserAiStatus {
  switch (raw) {
    case 'available':
    case 'readily':
      return 'available'
    case 'downloadable':
    case 'after-download':
      return 'downloadable'
    case 'downloading':
      return 'downloading'
    case 'unavailable':
    case 'no':
    default:
      return 'unavailable'
  }
}

function isInputTooLargeError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error ?? '')
  return /too large|quota|context length|token limit/i.test(msg)
}

function buildCompactBrowserAiInput(
  messages: Array<Pick<AgentChatMessage, 'role' | 'content' | 'name' | 'tool_calls'>>,
  maxMessages = 8,
  maxTotalChars = 6_000
): { systemPrompt: string; promptText: string } {
  const extraSystem = messages
    .filter((m) => m.role === 'system' && typeof m.content === 'string' && m.content.trim().length > 0)
    .map((m) => maskSensitiveTokens((m.content || '').trim()))
    .join('\n\n')
    .slice(0, 4_800)

  const systemPrompt = extraSystem ? `${COMPACT_BROWSER_AI_SYSTEM_PROMPT}\n\n${extraSystem}` : COMPACT_BROWSER_AI_SYSTEM_PROMPT

  const nonSystem = messages.filter((m) => m.role !== 'system').slice(-maxMessages)
  const formatted: string[] = []
  let total = 0
  const maxPerMessage = Math.max(1_200, Math.floor(maxTotalChars * 0.6))

  for (let i = nonSystem.length - 1; i >= 0; i -= 1) {
    const m = nonSystem[i]
    if (m.role === 'assistant' && !m.content?.trim() && Array.isArray(m.tool_calls) && m.tool_calls.length > 0) {
      // Skip bracketed `[calling ...]` placeholders so small models never mimic fake tool receipts in prose.
      continue
    }
    const label = m.role === 'user' ? 'User' : m.role === 'assistant' ? 'Assistant' : `Tool result (${m.name || 'tool'})`
    const raw = maskSensitiveTokens((m.content || '').trim())
    if (!raw) continue
    const clipped = raw.length > maxPerMessage ? `${raw.slice(0, maxPerMessage)}...` : raw
    const line = `${label}: ${clipped}`
    if (formatted.length > 0 && total + line.length > maxTotalChars) break
    formatted.unshift(line)
    total += line.length
  }

  return { systemPrompt, promptText: formatted.join('\n\n') }
}

/**
 * Probe Chrome Built-in AI (Prompt API / Gemini Nano) availability in the current runtime.
 * Supports both modern `globalThis.LanguageModel` and legacy `globalThis.ai.languageModel`.
 */
export async function getBrowserAiAvailability(): Promise<BrowserAiAvailability> {
  const api = getLanguageModelApi()
  if (!api) return { status: 'unsupported' }

  if (activePhase === 'preparing') return { status: 'preparing', percent: 100 }
  if (activePhase === 'downloading') return { status: 'downloading', percent: activePercent }

  try {
    if (typeof api.availability === 'function') {
      const raw = await api.availability()
      return { status: mapRawAvailability(raw) }
    }
    if (typeof api.capabilities === 'function') {
      const caps = await api.capabilities()
      return { status: mapRawAvailability(caps?.available) }
    }
    return { status: 'unavailable' }
  } catch {
    return { status: 'unavailable' }
  }
}

/**
 * Ensure a Chrome Built-in AI session is ready, reporting download progress if weights must be fetched.
 */
export async function ensureBrowserAiSession(options: EnsureBrowserAiOptions = {}): Promise<LanguageModelSession> {
  const api = getLanguageModelApi()
  if (!api) {
    throw new Error('Browser AI (Chrome Prompt API) is not supported in this browser.')
  }

  const { status } = await getBrowserAiAvailability()
  if (status === 'unavailable') {
    throw new Error('Browser AI model is unavailable on this device or Chrome Prompt API is disabled.')
  }

  const needsDownload = status === 'downloadable' || status === 'downloading'
  if (needsDownload && activeSessionPromise) {
    return activeSessionPromise
  }

  const run = async (): Promise<LanguageModelSession> => {
    try {
      if (needsDownload) {
        activePhase = 'downloading'
        activePercent = 0
        options.onStatusChange?.('downloading', 0)
      } else {
        activePhase = 'preparing'
        options.onStatusChange?.('preparing')
      }

      const createOptions: LanguageModelCreateOptions = {
        signal: options.signal,
      }
      if (options.systemPrompt) {
        createOptions.initialPrompts = [{ role: 'system', content: options.systemPrompt }]
        createOptions.systemPrompt = options.systemPrompt
      }
      if (typeof options.temperature === 'number') {
        createOptions.temperature = options.temperature
      }
      if (needsDownload) {
        createOptions.monitor = (monitor) => {
          monitor.addEventListener('downloadprogress', (event) => {
            const loaded = typeof event.loaded === 'number' && Number.isFinite(event.loaded) ? event.loaded : 0
            const percent = Math.min(100, Math.max(0, Math.round(loaded * 100)))
            activePercent = percent
            if (percent >= 100) {
              activePhase = 'preparing'
              options.onStatusChange?.('preparing', 100)
            } else {
              activePhase = 'downloading'
              options.onStatusChange?.('downloading', percent)
            }
          })
        }
      }

      const session = await api.create(createOptions)
      options.onStatusChange?.('available', 100)
      return session
    } finally {
      activePhase = null
      activePercent = undefined
      activeSessionPromise = null
    }
  }

  if (needsDownload) {
    activeSessionPromise = run()
    return activeSessionPromise
  }
  return run()
}

/**
 * Run a single completion turn on Chrome Built-in AI (`LanguageModel` / Gemini Nano).
 * Handles both incremental and cumulative `promptStreaming()` chunks and retries once
 * with a smaller message budget when hitting on-device quota limits.
 */
export async function generateBrowserAiTurn(input: GenerateBrowserAiTurnInput): Promise<AgentCompletionResponse> {
  const start = typeof performance !== 'undefined' ? performance.now() : Date.now()

  const runAttempt = async (maxMessages: number, maxTotalChars: number): Promise<AgentCompletionResponse> => {
    const { systemPrompt, promptText } = buildCompactBrowserAiInput(input.messages, maxMessages, maxTotalChars)
    const session = await ensureBrowserAiSession({
      systemPrompt,
      temperature: input.temperature,
      signal: input.signal,
      onStatusChange: input.onStatusChange,
    })

    try {
      let rawFull = ''
      const hasTools = Boolean(input.tools && input.tools.length > 0)
      const streamFilter = hasTools ? createToolCodeStreamFilter(input.onDelta) : null
      const emitDelta = (d: string) => {
        if (streamFilter) streamFilter.push(d)
        else input.onDelta?.(d)
      }
      if (typeof session.promptStreaming === 'function') {
        const stream = session.promptStreaming(promptText, { signal: input.signal })
        let previousText = ''
        for await (const chunk of stream) {
          if (input.signal?.aborted) {
            throw new DOMException('The operation was aborted.', 'AbortError')
          }
          // Chrome's promptStreaming yields incremental deltas or cumulative text depending on channel/version.
          const delta = chunk.startsWith(previousText) && previousText.length > 0 ? chunk.slice(previousText.length) : chunk
          previousText = chunk.startsWith(previousText) ? chunk : previousText + chunk
          if (!delta) continue
          rawFull += delta
          emitDelta(delta)
        }
      } else {
        rawFull = (await session.prompt(promptText, { signal: input.signal })) || ''
        if (rawFull) {
          emitDelta(rawFull)
        }
      }
      streamFilter?.flush()

      const now = typeof performance !== 'undefined' ? performance.now() : Date.now()
      const masked = maskSensitiveTokens(rawFull.trim())
      const allowedNames = input.tools && input.tools.length > 0 ? new Set(input.tools.map((t) => t.function.name)) : undefined
      const parsed = parseToolCodeCalls(masked, allowedNames)
      const lastUserText = [...input.messages].reverse().find((m) => m.role === 'user')?.content || ''
      const strippedText = parsed.text
        .replace(/^(?:Assistant|Kiki)\s*[:：]\s*/i, '')
        .replace(/\[calling\s+[^\]]+\]/gi, '')
        .replace(/\[tool\s+[^\]]+\]\s*:\s*\{[\s\S]*?\}/gi, '')
        .trim()
      const cleanText =
        !strippedText && parsed.toolCalls.length === 0 && parsed.rejectedToolNames.length > 0
          ? buildDisallowedToolFallbackMessage(lastUserText, parsed.rejectedToolNames)
          : strippedText
      return {
        text: cleanText,
        ...(parsed.toolCalls.length > 0 ? { toolCalls: parsed.toolCalls } : {}),
        latencyMs: Math.round(now - start),
      }
    } finally {
      session.destroy?.()
    }
  }

  try {
    return await runAttempt(8, 6_000)
  } catch (err) {
    if (!input.signal?.aborted && isInputTooLargeError(err)) {
      return await runAttempt(3, 1_800)
    }
    throw err
  }
}
