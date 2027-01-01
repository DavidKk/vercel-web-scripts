import { type BrowserAiStatus, ensureBrowserAiSession, getBrowserAiAvailability, type LanguageModelSession } from '@/shared/agent/browser-ai-client'
import type { Locale } from '@/shared/i18n'
import { maskSensitiveTokens } from '@/shared/security/secret-rules'

/** Descriptor for a detected Browser Built-in AI runtime (Chrome Gemini Nano, Edge AI, Chromium). */
export interface HomeBuiltInAiInfo {
  /** Short human-readable browser AI badge (`Gemini Nano`, `Edge AI`, or `Browser AI`). */
  label: string
  /** Current readiness state of the browser's built-in on-device model. */
  status: 'available' | 'downloadable'
}

/** Input parameters for running a single streaming demo turn on Browser Built-in AI. */
export interface RunHomeBuiltInAiInput {
  /** Conversation messages (`system`, `user`, `assistant`). */
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>
  /** Optional abort signal for user cancellation. */
  signal?: AbortSignal
  /** Streaming text delta callback. */
  onDelta?: (delta: string) => void
  /** Optional download/cold-start status callback. */
  onStatusChange?: (status: BrowserAiStatus, percent?: number) => void
}

/** Compact grounded project knowledge base so browser built-in small models introduce Magky accurately. */
const MAGKY_PROJECT_FACTS = [
  'Project: Magky (MIT open-source at github.com/magky-ai/magky; official demo workspace at magky.vercel.app).',
  'What Magky does: Gives any webpage custom TypeScript 5.9 userscripts (.ts/.js), reusable Markdown AI Skills (.skill.md), and live in-page WebMCP tools.',
  'Meet Kiki & Proactive Skills: Summon Kiki from the isolated Shadow DOM floating pill or native Chrome Side Panel to execute typed WebMCP page tools, or let Skill + Probe suites proactively detect unadapted sites and generate zero-token site adapters.',
  'Why different from generic browser sidebar AI or plain userscript managers: Generic sidebar chat only reads text, whereas Magky scripts register real typed WebMCP tools and domain Skills inside the live page so Kiki can inspect DOM state, run actions, and create or edit scripts. It also ships a unified CodeMirror 6 + TypeScript 5.9 Web Worker IDE (with GM_* and GME_* typings) shared across Web (/editor) and the Extension inner editor.',
  'Install Chrome MV3 Extension (4 steps): 1) Download the extension ZIP from the #extension section on this page and unzip it. 2) Open chrome://extensions and enable Developer mode. 3) Click Load unpacked and choose the unzipped folder. 4) Connect magky.vercel.app (Team Demo) or your own server—or write local scripts offline right away.',
  'Self-hosting & Sync: Run locally without any cloud DB via Docker + embedded SQLite (docker compose up -d --build at http://localhost:7272), or 1-click deploy to Vercel with Turso (LibSQL) and two-way GitHub sync (/admin/git). External coding agents (Cursor, Claude Code, Antigravity) can also connect via HTTP MCP (/api/mcp) and OpenAPI REST (/api/v1).',
  'Safety & Privacy: Newly synced server scripts are never auto-enabled without explicit user confirmation in the extension. Personal servers allow full read/write; Team Demo servers share read-only starter Skills/scripts safely.',
].join('\n')

/** Cached warm base session so only the very first interaction pays the GPU cold-start cost. */
let warmBaseSession: LanguageModelSession | null = null
let warmBasePrompt: string | null = null
let warmInFlight: Promise<LanguageModelSession> | null = null

/**
 * Detect a friendly short brand name for the W3C Browser Prompt API (`LanguageModel` / `window.ai`)
 * across Chrome, Edge (Windows/macOS), Chromium, and Linux desktop builds.
 * @param userAgent Optional user-agent string (defaults to `navigator.userAgent`)
 * @returns Short display label for the built-in browser model
 */
export function resolveBuiltInBrowserAiLabel(userAgent?: string): string {
  const ua = userAgent ?? (typeof navigator !== 'undefined' ? navigator.userAgent : '')
  if (/\bEdg\//i.test(ua)) {
    return 'Edge AI'
  }
  if (/\bChrome\/|\bChromium\//i.test(ua)) {
    return 'Gemini Nano'
  }
  return 'Browser AI'
}

/**
 * Build the grounded system prompt for Kiki on the homepage Hero demo stage so the browser's
 * built-in model can accurately introduce Magky, installation, and self-hosting.
 * @param locale Optional active homepage UI locale used as fallback reply language
 * @returns Grounded, token-efficient system prompt string
 */
export function buildHomeKikiSystemPrompt(locale: Locale = 'en'): string {
  return [
    'You are Kiki, the friendly 3D glass-spirit mascot and browser agent guide of Magky.',
    'Here on the Magky homepage Hero stage, you are running as a lightweight on-device Browser Built-in AI demo to introduce Magky and answer visitor questions.',
    MAGKY_PROJECT_FACTS,
    `Reply rules: Always reply in the same language as the user’s message (fallback locale: ${locale}). Keep answers warm, clear, and concise (2 to 4 short sentences in plain text). Do NOT output tool_code blocks, JSON tool calls, or markdown code fences.`,
  ].join('\n\n')
}

/**
 * Check whether the homepage Browser Built-in AI session is already warm in memory.
 * @param systemPrompt Optional system prompt to verify against the cached session
 * @returns `true` if a warm session is ready for instant zero-cold-start replies
 */
export function isHomeBuiltInAiWarm(systemPrompt?: string): boolean {
  if (!warmBaseSession) return false
  if (systemPrompt && warmBasePrompt !== systemPrompt) return false
  return true
}

/**
 * Release the cached homepage Browser Built-in AI session when leaving the page.
 * @returns Nothing
 */
export function destroyHomeBuiltInAiSession(): void {
  warmBaseSession?.destroy?.()
  warmBaseSession = null
  warmBasePrompt = null
  warmInFlight = null
}

/**
 * Warm up and cache a Browser Built-in AI base session (`LanguageModel.create`) so subsequent
 * turns can clone or reuse the resident VRAM session without repeating the 3-10s cold start.
 * @param systemPrompt Grounded system instruction to prefill into the base session
 * @param onStatusChange Optional download/cold-start progress callback
 * @param signal Optional abort signal
 * @returns Ready `LanguageModelSession` pinned in memory
 */
export async function warmHomeBuiltInAiSession(
  systemPrompt: string,
  onStatusChange?: (status: BrowserAiStatus, percent?: number) => void,
  signal?: AbortSignal
): Promise<LanguageModelSession> {
  if (warmBaseSession && warmBasePrompt === systemPrompt) {
    return warmBaseSession
  }

  if (warmInFlight && warmBasePrompt === systemPrompt) {
    onStatusChange?.('preparing')
    const ready = await warmInFlight
    onStatusChange?.('available', 100)
    return ready
  }

  if (warmBaseSession && warmBasePrompt !== systemPrompt) {
    warmBaseSession.destroy?.()
    warmBaseSession = null
  }

  warmBasePrompt = systemPrompt
  const pending = ensureBrowserAiSession({
    systemPrompt,
    signal,
    onStatusChange,
  })
  warmInFlight = pending

  try {
    const created = await pending
    warmBaseSession = created
    return created
  } catch (err) {
    if (warmBasePrompt === systemPrompt && !warmBaseSession) {
      warmBasePrompt = null
    }
    throw err
  } finally {
    if (warmInFlight === pending) {
      warmInFlight = null
    }
  }
}

/**
 * Probe Browser Built-in AI (`LanguageModel` / `window.ai`) across Windows, Linux, and macOS
 * without making any localhost or external server requests.
 * @returns Built-in browser AI descriptor when available or downloadable, otherwise `null`
 */
export async function probeHomeBuiltInAi(): Promise<HomeBuiltInAiInfo | null> {
  const builtIn = await getBrowserAiAvailability()
  if (builtIn.status !== 'available' && builtIn.status !== 'downloadable') {
    return null
  }
  return {
    label: resolveBuiltInBrowserAiLabel(),
    status: builtIn.status,
  }
}

/**
 * Activate and keep warm a Browser Built-in AI model (`LanguageModel.create`), reporting progress.
 * @param systemPrompt Initial system instruction
 * @param onStatusChange Optional download/cold-start status callback
 * @returns Ready `HomeBuiltInAiInfo` descriptor
 */
export async function activateHomeBuiltInAi(systemPrompt: string, onStatusChange?: (status: BrowserAiStatus, percent?: number) => void): Promise<HomeBuiltInAiInfo> {
  await warmHomeBuiltInAiSession(systemPrompt, onStatusChange)
  return {
    label: resolveBuiltInBrowserAiLabel(),
    status: 'available',
  }
}

function formatConversationPrompt(messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>): string {
  const turns = messages.filter((m) => m.role !== 'system').slice(-6)
  return turns
    .map((m) => {
      const roleLabel = m.role === 'user' ? 'User' : 'Assistant'
      return `${roleLabel}: ${maskSensitiveTokens(m.content.trim())}`
    })
    .join('\n\n')
}

/**
 * Execute a streaming demo chat turn strictly through Browser Built-in AI (`LanguageModel` / `window.ai`),
 * reusing or cloning the warm base session after the first cold start.
 * @param input Conversation messages, abort signal, and streaming callbacks
 * @returns Final sanitized response text
 */
export async function runHomeBuiltInAiTurn(input: RunHomeBuiltInAiInput): Promise<string> {
  const systemPrompt =
    input.messages
      .filter((m) => m.role === 'system')
      .map((m) => maskSensitiveTokens(m.content.trim()))
      .join('\n\n') || buildHomeKikiSystemPrompt('en')

  const baseSession = await warmHomeBuiltInAiSession(systemPrompt, input.onStatusChange, input.signal)
  const canClone = typeof baseSession.clone === 'function'
  const turnSession = canClone ? await baseSession.clone!({ signal: input.signal }) : baseSession
  const promptText = formatConversationPrompt(input.messages)

  try {
    let rawFull = ''
    if (typeof turnSession.promptStreaming === 'function') {
      const stream = turnSession.promptStreaming(promptText, { signal: input.signal })
      let previousText = ''
      for await (const chunk of stream) {
        if (input.signal?.aborted) {
          throw new DOMException('The operation was aborted.', 'AbortError')
        }
        const delta = chunk.startsWith(previousText) && previousText.length > 0 ? chunk.slice(previousText.length) : chunk
        previousText = chunk.startsWith(previousText) ? chunk : previousText + chunk
        if (!delta) continue
        rawFull += delta
        input.onDelta?.(delta)
      }
    } else {
      rawFull = (await turnSession.prompt(promptText, { signal: input.signal })) || ''
      if (rawFull) {
        input.onDelta?.(rawFull)
      }
    }

    return maskSensitiveTokens(rawFull.trim())
      .replace(/^(?:Assistant|Kiki)\s*[:：]\s*/i, '')
      .trim()
  } finally {
    if (canClone && turnSession !== baseSession) {
      turnSession.destroy?.()
    }
  }
}
