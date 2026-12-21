/**
 * Unified multi-turn Agent Loop shared by both the In-Page Agent Pill and the Extension Sidepanel.
 * Decoupled from transport (background streaming port, RPC, or standalone fetch) and tool execution.
 */

import { maskSensitiveTokens } from '../security/secret-rules'
import { fingerprintToolRound, hasRepeatingToolCycle, MAX_AGENT_SAFETY_ROUNDS } from './agent-loop-guard'
import { sanitizePageObservation } from './sensitive-filter'
import type { AgentChatMessage, AgentCompletionResponse, AgentToolCall, AgentToolDefinition } from './types'

/**
 * Structured events emitted during a unified agent turn.
 */
export type UnifiedAgentLoopEvent =
  | { type: 'status'; text: string; detail?: string }
  | { type: 'delta'; text: string; fullText: string }
  | { type: 'assistant'; text: string }
  | { type: 'tool_start'; id: string; name: string; args: Record<string, unknown> }
  | { type: 'tool_end'; id: string; name: string; args: Record<string, unknown>; ok: boolean; summary: string; result?: unknown }
  | { type: 'done'; messages: AgentChatMessage[]; finishReason: 'stop' | 'cycle' | 'max_rounds' | 'empty' }
  | { type: 'error'; message: string }

/**
 * Parameters passed to the transport-specific LLM generator callback.
 */
export interface AgentTurnGeneratorInput {
  messages: AgentChatMessage[]
  tools?: AgentToolDefinition[]
  onDelta: (delta: string) => void
  signal?: AbortSignal
}

/**
 * Result returned by the tool executor callback.
 */
export interface AgentToolExecutionResult {
  ok: boolean
  result?: unknown
  error?: string
}

/**
 * Options for running one multi-turn agent interaction.
 */
export interface RunUnifiedAgentLoopOptions {
  messages: AgentChatMessage[]
  tools?: AgentToolDefinition[]
  /** Optional dynamic tool list reader invoked every round (e.g. after client-side navigation mounts new WebMCP tools). */
  getTools?: () => AgentToolDefinition[]
  generateTurn: (input: AgentTurnGeneratorInput) => Promise<AgentCompletionResponse>
  executeTool: (call: AgentToolCall, args: Record<string, unknown>, signal?: AbortSignal) => Promise<AgentToolExecutionResult>
  onEvent: (event: UnifiedAgentLoopEvent) => void
  signal?: AbortSignal
  maxRounds?: number
  sanitizeResults?: boolean
}

/**
 * Safely parse JSON tool arguments string into a plain object.
 * @param raw Raw JSON string from model tool_calls
 * @returns Parsed argument object (empty object on malformed input)
 */
export function parseToolCallArgs(raw: string | undefined): Record<string, unknown> {
  if (!raw || !raw.trim()) {
    return {}
  }
  try {
    const parsed = JSON.parse(raw) as unknown
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>
    }
    return {}
  } catch {
    return {}
  }
}

function truncateToolSummary(summary: string, maxChars = 4_000): string {
  if (summary.length <= maxChars) {
    return summary
  }
  return `${summary.slice(0, maxChars)}…`
}

function sanitizeMessagesForLlm(messages: AgentChatMessage[]): AgentChatMessage[] {
  return messages.map((msg) => {
    if (typeof msg.content === 'string') {
      const cleaned = maskSensitiveTokens(msg.content)
      if (!msg.tool_calls) {
        return cleaned === msg.content ? msg : { ...msg, content: cleaned }
      }
      return {
        ...msg,
        content: cleaned,
        tool_calls: msg.tool_calls.map((tc) => ({
          ...tc,
          function: {
            ...tc.function,
            arguments: maskSensitiveTokens(tc.function.arguments),
          },
        })),
      }
    }
    if (msg.tool_calls) {
      return {
        ...msg,
        tool_calls: msg.tool_calls.map((tc) => ({
          ...tc,
          function: {
            ...tc.function,
            arguments: maskSensitiveTokens(tc.function.arguments),
          },
        })),
      }
    }
    return msg
  })
}

/**
 * Run a unified multi-turn LLM ↔ Tool loop with streaming deltas, cycle detection,
 * empty post-tool answer nudging, and automatic sensitive output redaction.
 * @param options Loop dependencies and callbacks
 */
export async function runUnifiedAgentLoop(options: RunUnifiedAgentLoopOptions): Promise<void> {
  const { tools = [], getTools, generateTurn, executeTool, onEvent, signal, maxRounds = MAX_AGENT_SAFETY_ROUNDS, sanitizeResults = true } = options
  const history: AgentChatMessage[] = options.messages.map((msg) => ({ ...msg }))

  let emptyAnswerNudgeUsed = false
  let preferTextOnly = false
  let lastToolSummaries: string[] = []
  const roundSignatures: string[] = []

  for (let round = 0; round < maxRounds; round++) {
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError')
    }

    onEvent({
      type: 'status',
      text: round === 0 ? 'Thinking…' : `Thinking · round ${round + 1}`,
      detail: round === 0 ? 'Asking the model how to handle your request.' : 'Sending tool results back to the model for the next step.',
    })

    let streamedText = ''
    const activeTools = getTools ? getTools() : tools
    const turnTools = preferTextOnly || activeTools.length === 0 ? undefined : activeTools
    preferTextOnly = false

    const response = await generateTurn({
      messages: sanitizeResults ? sanitizeMessagesForLlm(history) : history,
      tools: turnTools,
      signal,
      onDelta: (delta: string) => {
        if (!delta) return
        streamedText += delta
        onEvent({ type: 'delta', text: delta, fullText: sanitizeResults ? maskSensitiveTokens(streamedText) : streamedText })
      },
    })

    const rawContentText = (response.text || streamedText).trim()
    const contentText = sanitizeResults ? maskSensitiveTokens(rawContentText) : rawContentText
    const toolCalls = response.toolCalls ?? []

    if (contentText && !streamedText) {
      onEvent({ type: 'delta', text: contentText, fullText: contentText })
    }
    if (contentText) {
      onEvent({ type: 'assistant', text: contentText })
    }

    if (toolCalls.length === 0) {
      if (contentText) {
        history.push({ role: 'assistant', content: contentText })
        onEvent({ type: 'status', text: 'Finishing…', detail: 'The model returned a final answer.' })
        onEvent({ type: 'done', messages: history, finishReason: 'stop' })
        return
      }

      if (lastToolSummaries.length > 0 && !emptyAnswerNudgeUsed) {
        emptyAnswerNudgeUsed = true
        preferTextOnly = true
        onEvent({
          type: 'status',
          text: 'Asking for a written answer…',
          detail: 'The model returned tool results without text; requesting a natural-language reply.',
        })
        history.push({
          role: 'user',
          content: 'Please answer the user in natural language based on the tool results above. Do not call more tools. Lead with a short clear answer.',
        })
        continue
      }

      if (lastToolSummaries.length > 0) {
        const fallback = [
          'I ran the tools but the model did not return a written summary. Here is the latest tool output:',
          ...lastToolSummaries.map((summary) => truncateToolSummary(summary)),
        ].join('\n\n')
        history.push({ role: 'assistant', content: fallback })
        onEvent({ type: 'delta', text: fallback, fullText: fallback })
        onEvent({ type: 'assistant', text: fallback })
        onEvent({ type: 'status', text: 'Finishing…', detail: 'Used tool output as a fallback answer.' })
        onEvent({ type: 'done', messages: history, finishReason: 'stop' })
        return
      }

      const detail = response.emptyReason?.trim() || 'No text or tool calls in the model response.'
      onEvent({ type: 'status', text: 'Finishing…', detail: `Empty answer. ${detail}` })
      onEvent({ type: 'error', message: `The model returned an empty answer (${detail}).` })
      onEvent({ type: 'done', messages: history, finishReason: 'empty' })
      return
    }

    const parsedCalls = toolCalls.map((call) => ({
      call: {
        ...call,
        id: call.id || `call_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      },
      args: parseToolCallArgs(call.function.arguments),
    }))

    const plannedSignature = fingerprintToolRound(parsedCalls.map((item) => ({ name: item.call.function.name, args: item.args })))
    if (hasRepeatingToolCycle([...roundSignatures, plannedSignature])) {
      // When a small model repeats an already-succeeded tool call, ask it once for a direct text-only
      // answer using the existing tool results instead of discarding valid data with a hard cycle error.
      if (lastToolSummaries.length > 0 && !emptyAnswerNudgeUsed) {
        emptyAnswerNudgeUsed = true
        preferTextOnly = true
        onEvent({
          type: 'status',
          text: 'Summarizing tool result…',
          detail: 'Prevented a repeated tool call; asking the model to answer directly from the existing result.',
        })
        history.push({
          role: 'user',
          content: 'You already ran that tool and received the result above. Do NOT call any more tools. Answer the user directly using the returned data now.',
        })
        continue
      }
      onEvent({
        type: 'status',
        text: 'Stopping…',
        detail: 'Repeated the same tool calls with the same arguments (tool-call cycle detected).',
      })
      onEvent({
        type: 'error',
        message: 'Stopped: repeated the same tool calls (cycle detected). Try rephrasing or continue with a more specific ask.',
      })
      onEvent({ type: 'done', messages: history, finishReason: 'cycle' })
      return
    }
    roundSignatures.push(plannedSignature)

    history.push({
      role: 'assistant',
      content: contentText || null,
      tool_calls: parsedCalls.map((item) => item.call),
    })

    lastToolSummaries = []

    for (const { call, args } of parsedCalls) {
      if (signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError')
      }

      const name = call.function.name
      onEvent({ type: 'tool_start', id: call.id, name, args })
      onEvent({ type: 'status', text: `Running ${name}…`, detail: `Calling tool “${name}”.` })

      let execResult: AgentToolExecutionResult
      try {
        execResult = await executeTool(call, args, signal)
      } catch (error) {
        execResult = { ok: false, error: error instanceof Error ? error.message : String(error) }
      }

      const rawPayload = execResult.ok ? execResult.result : { ok: false, error: execResult.error ?? `Tool ${name} failed.` }
      const finalPayload = sanitizeResults ? sanitizePageObservation(rawPayload) : rawPayload
      const safeArgs = sanitizeResults ? sanitizePageObservation(args) : args
      const safeError = sanitizeResults && execResult.error ? maskSensitiveTokens(execResult.error) : execResult.error
      const summary = typeof finalPayload === 'string' ? finalPayload : JSON.stringify(finalPayload ?? null)

      lastToolSummaries.push(`${name}: ${summary}`)
      onEvent({
        type: 'tool_end',
        id: call.id,
        name,
        args: safeArgs,
        ok: execResult.ok,
        summary,
        result: finalPayload,
      })
      onEvent({
        type: 'status',
        text: execResult.ok ? `${name} done` : `${name} failed`,
        detail: execResult.ok ? `Tool “${name}” returned a result.` : `Tool “${name}” failed: ${safeError ?? 'Unknown error'}`,
      })

      history.push({
        role: 'tool',
        tool_call_id: call.id,
        name,
        content: summary,
      })
    }
  }

  onEvent({
    type: 'status',
    text: 'Stopping…',
    detail: `Reached the safety limit of ${maxRounds} tool rounds for this turn.`,
  })
  onEvent({
    type: 'error',
    message: `Reached the safety limit of ${maxRounds} tool rounds. Ask to continue if the task is still in progress.`,
  })
  onEvent({ type: 'done', messages: history, finishReason: 'max_rounds' })
}
