/**
 * Fenced ```tool_code JSON parser and compact schema formatter for on-device / small models
 * (`browser-ai` Gemini Nano and `browser-local` WebGPU/ONNX) that lack native OpenAI `tools` support.
 */

import type { AgentToolCall, AgentToolDefinition } from './types'

const TOOL_CODE_BLOCK_RE = /```(?:tool_code|tool-call|tool_call)\s*([\s\S]*?)```/gi

/**
 * Concise prompt instruction teaching small on-device models to invoke tools via fenced ```tool_code JSON.
 */
export const TOOL_CODE_SYSTEM_INSTRUCTION = [
  'When you need to call a tool from the listed tools, output ONLY a fenced ```tool_code JSON block:',
  '```tool_code',
  '{"name":"<tool_name>","arguments":{}}',
  '```',
  'Use the EXACT tool name and parameter keys shown in the tool list. NEVER invent tool names.',
  'After a tool returns, answer naturally in the same language as the user using the actual returned values (list real titles/names/URLs/numbers, never write "N/A" templates). If a tool returned ok:false, report the error honestly and NEVER claim success.',
  'Do not prefix your answer with "Assistant:" or "Kiki:". Reply concisely.',
].join('\n')

function makeCallId(index: number): string {
  return `local_tc_${Date.now()}_${index}_${Math.random().toString(36).slice(2, 6)}`
}

function resolveAllowedToolName(name: string, allowedNames: ReadonlySet<string> | undefined): string | null {
  if (!allowedNames || allowedNames.size === 0) return name
  if (allowedNames.has(name)) return name
  const escaped = name.replace(/\./g, '__')
  if (allowedNames.has(escaped)) return escaped
  const dotted = name.replace(/__/g, '.')
  if (allowedNames.has(dotted)) return dotted
  return null
}

function normalizeCandidateObject(raw: unknown, allowedNames: ReadonlySet<string> | undefined, nextIndex: () => number): AgentToolCall | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const record = raw as Record<string, unknown>
  const rawName = typeof record.name === 'string' ? record.name.trim() : typeof record.tool === 'string' ? record.tool.trim() : ''
  if (!rawName) return null
  const name = resolveAllowedToolName(rawName, allowedNames)
  if (!name) {
    return null
  }
  const rawArgs = record.arguments ?? record.args ?? record.parameters ?? {}
  const argsObj = rawArgs && typeof rawArgs === 'object' && !Array.isArray(rawArgs) ? rawArgs : {}
  return {
    id: makeCallId(nextIndex()),
    type: 'function',
    function: {
      name,
      arguments: JSON.stringify(argsObj),
    },
  }
}

/**
 * Extract fenced ```tool_code JSON blocks from an on-device model response.
 * When `allowedToolNames` is provided, hallucinated tool names outside the set are rejected.
 */
export function parseToolCodeCalls(
  rawText: string,
  allowedToolNames?: ReadonlySet<string>
): {
  text: string
  toolCalls: AgentToolCall[]
  rejectedToolNames: string[]
} {
  if (!rawText || !rawText.includes('```')) {
    return { text: rawText.trim(), toolCalls: [], rejectedToolNames: [] }
  }

  let seq = 0
  const nextIndex = () => ++seq
  const toolCalls: AgentToolCall[] = []
  const rejectedToolNames: string[] = []
  const stripped = rawText.replace(TOOL_CODE_BLOCK_RE, (fullMatch, body: string) => {
    const trimmedBody = String(body || '').trim()
    if (!trimmedBody) return fullMatch
    try {
      const parsed = JSON.parse(trimmedBody) as unknown
      const items = Array.isArray(parsed) ? parsed : [parsed]
      let sawToolPayload = false
      for (const item of items) {
        if (item && typeof item === 'object' && !Array.isArray(item)) {
          const rec = item as Record<string, unknown>
          const rawName = typeof rec.name === 'string' ? rec.name.trim() : typeof rec.tool === 'string' ? rec.tool.trim() : ''
          if (rawName) sawToolPayload = true
          const call = normalizeCandidateObject(item, allowedToolNames, nextIndex)
          if (call) {
            toolCalls.push(call)
          } else if (rawName) {
            rejectedToolNames.push(rawName)
          }
        }
      }
      // Always strip valid tool_code JSON fences so blocked/L2 calls never leak raw JSON to users.
      return sawToolPayload ? '' : fullMatch
    } catch {
      return fullMatch
    }
  })

  return {
    text: stripped.trim(),
    toolCalls,
    rejectedToolNames,
  }
}

/**
 * Friendly fallback when an on-device L1 model tries to invoke a disallowed/L2 tool and emits no prose.
 */
export function buildDisallowedToolFallbackMessage(userText: string, rejectedToolNames: readonly string[] = []): string {
  const isZh = /[\u3400-\u9fff]/.test(userText || '')
  const isAuthoring = rejectedToolNames.some((n) => /upsert|execute_script|create_file|apply_patch|apply_buffer|ai_rewrite/i.test(n))
  if (isZh) {
    return isAuthoring
      ? '当前端侧小模型暂不支持编写代码/脚本或 Skill，请在模型选择器中切换至高阶大模型后重试。'
      : `当前端侧小模型暂无法调用所需工具（${rejectedToolNames.join(', ') || '未知'}），请重试或切换至高阶大模型。`
  }
  return isAuthoring
    ? 'This on-device model does not support authoring code, scripts, or Skills. Please switch to a higher-capability model and try again.'
    : `This on-device model cannot invoke the requested tool (${rejectedToolNames.join(', ') || 'unknown'}). Please retry or switch to a higher-capability model.`
}

const TOOL_CODE_OPEN_PREFIX_RE = /^```(?:tool_code|tool-call|tool_call)(?:\s|$)/i
const TOOL_CODE_PARTIAL_OPEN_RE = /^```(?:t(?:o(?:o(?:l(?:[_-](?:c(?:o(?:d(?:e)?)?|a(?:l(?:l)?)?)?)?)?)?)?)?)?$/i

/**
 * Streaming filter that hides fenced ```tool_code JSON blocks from live UI deltas
 * while keeping normal prose and non-tool markdown code blocks streaming smoothly.
 */
export function createToolCodeStreamFilter(onDelta?: (delta: string) => void): {
  push: (chunk: string) => void
  flush: () => void
} {
  let buf = ''
  let inToolFence = false

  const emit = (text: string) => {
    if (text && onDelta) onDelta(text)
  }

  const process = (isFinal: boolean) => {
    while (buf.length > 0) {
      if (inToolFence) {
        const closeIdx = buf.indexOf('```')
        if (closeIdx === -1) {
          return
        }
        buf = buf.slice(closeIdx + 3).replace(/^\s+/, '')
        inToolFence = false
        continue
      }

      const openIdx = buf.indexOf('```')
      if (openIdx === -1) {
        if (isFinal) {
          emit(buf)
          buf = ''
          return
        }
        // Hold back trailing 1–2 backticks in case a fence spans chunk boundaries.
        const holdMatch = /`{1,2}$/.exec(buf)
        const cut = holdMatch ? buf.length - holdMatch[0].length : buf.length
        if (cut > 0) {
          emit(buf.slice(0, cut))
          buf = buf.slice(cut)
        }
        return
      }

      if (openIdx > 0) {
        emit(buf.slice(0, openIdx))
        buf = buf.slice(openIdx)
      }

      if (TOOL_CODE_OPEN_PREFIX_RE.test(buf)) {
        inToolFence = true
        const nl = buf.indexOf('\n')
        if (nl === -1) {
          buf = buf.replace(TOOL_CODE_OPEN_PREFIX_RE, '')
          continue
        }
        buf = buf.slice(nl + 1)
        continue
      }

      if (!isFinal && TOOL_CODE_PARTIAL_OPEN_RE.test(buf)) {
        return
      }

      // Not a tool_code fence — emit the opening backticks and continue streaming normally.
      emit('```')
      buf = buf.slice(3)
    }
  }

  return {
    push(chunk: string) {
      if (!chunk) return
      buf += chunk
      process(false)
    },
    flush() {
      process(true)
      if (!inToolFence && buf) {
        emit(buf)
      }
      buf = ''
    },
  }
}

interface JsonSchemaProp {
  type?: string | string[]
  enum?: unknown[]
}

/**
 * Format a compact single-line parameter signature so small models don't guess argument names or enums.
 * Example: `app_navigate(view*: "servers"|"scripts"|"logs")`
 */
export function formatCompactToolSignature(tool: AgentToolDefinition): string {
  const fn = tool.function
  const params = (fn.parameters ?? {}) as { properties?: Record<string, JsonSchemaProp>; required?: string[] }
  const props = params.properties && typeof params.properties === 'object' ? params.properties : {}
  const required = new Set(Array.isArray(params.required) ? params.required : [])
  const entries = Object.entries(props)
  if (entries.length === 0) {
    return `${fn.name}()`
  }
  const args = entries.slice(0, 6).map(([key, schema]) => {
    const star = required.has(key) ? '*' : '?'
    if (Array.isArray(schema?.enum) && schema.enum.length > 0 && schema.enum.length <= 14) {
      const enumText = schema.enum.map((v) => JSON.stringify(v)).join('|')
      return `${key}${star}: ${enumText}`
    }
    const rawType = Array.isArray(schema?.type) ? schema.type.join('|') : schema?.type || 'any'
    return `${key}${star}: ${rawType}`
  })
  return `${fn.name}(${args.join(', ')})`
}
