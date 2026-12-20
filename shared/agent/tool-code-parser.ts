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
  'After a tool returns, state exact counts, filenames, and paths verbatim. If a tool returned ok:false, report the error honestly and NEVER claim success.',
  'Do not prefix your answer with "Assistant:" or "Kiki:". Reply concisely in the user’s language.',
].join('\n')

function makeCallId(index: number): string {
  return `local_tc_${Date.now()}_${index}_${Math.random().toString(36).slice(2, 6)}`
}

function normalizeCandidateObject(raw: unknown, allowedNames: ReadonlySet<string> | undefined, nextIndex: () => number): AgentToolCall | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const record = raw as Record<string, unknown>
  const name = typeof record.name === 'string' ? record.name.trim() : typeof record.tool === 'string' ? record.tool.trim() : ''
  if (!name) return null
  if (allowedNames && allowedNames.size > 0 && !allowedNames.has(name)) {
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
} {
  if (!rawText || !rawText.includes('```')) {
    return { text: rawText.trim(), toolCalls: [] }
  }

  let seq = 0
  const nextIndex = () => ++seq
  const toolCalls: AgentToolCall[] = []
  const stripped = rawText.replace(TOOL_CODE_BLOCK_RE, (fullMatch, body: string) => {
    const trimmedBody = String(body || '').trim()
    if (!trimmedBody) return fullMatch
    try {
      const parsed = JSON.parse(trimmedBody) as unknown
      const items = Array.isArray(parsed) ? parsed : [parsed]
      const extracted: AgentToolCall[] = []
      for (const item of items) {
        const call = normalizeCandidateObject(item, allowedToolNames, nextIndex)
        if (call) extracted.push(call)
      }
      if (extracted.length > 0) {
        toolCalls.push(...extracted)
        return ''
      }
      return fullMatch
    } catch {
      return fullMatch
    }
  })

  return {
    text: stripped.trim(),
    toolCalls,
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
