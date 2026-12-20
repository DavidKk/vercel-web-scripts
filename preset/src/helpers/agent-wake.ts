/**
 * Generic "Script -> Wake Agent" runtime helpers exposed to userscripts.
 * Allows any Agent-generated probe script (video, canvas, iframe, forms, tables, etc.)
 * to wake Kiki with cooldown/redaction guards or leave lightweight skip-reason diagnostics.
 */

import {
  AGENT_WAKE_MESSAGE_SOURCE,
  AGENT_WAKE_REQUEST_TYPE,
  AGENT_WAKE_RESULT_TYPE,
  type AgentWakeRequest,
  type AgentWakeResult,
  PROBE_NOTE_MESSAGE_TYPE,
} from '@shared/agent/agent-wake'

export type GME_AgentWakeRequest = AgentWakeRequest
export type GME_AgentWakeResult = AgentWakeResult

/**
 * Ask the Magky extension Agent (Kiki) to wake up for a matching Skill strategy.
 * Enforces cooldowns, Skill `autoRun` policy (`off`/`ask`/`silent`), and secret redaction.
 */
export async function GME_requestAgent(request: GME_AgentWakeRequest): Promise<GME_AgentWakeResult> {
  if (typeof window === 'undefined' || typeof window.postMessage !== 'function') {
    return { ok: false, decision: 'error', message: 'Window messaging unavailable.' }
  }
  const reason = typeof request?.reason === 'string' ? request.reason.trim() : ''
  if (!reason) {
    return { ok: false, decision: 'invalid', message: 'Missing required reason.' }
  }

  return new Promise<GME_AgentWakeResult>((resolve) => {
    const requestId = `wake_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
    let settled = false
    const finish = (result: GME_AgentWakeResult) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      window.removeEventListener('message', onMessage)
      resolve(result)
    }

    const onMessage = (event: MessageEvent) => {
      if (event.source !== window || !event.data || typeof event.data !== 'object') return
      const data = event.data as { source?: string; type?: string; requestId?: string; payload?: GME_AgentWakeResult }
      if (data.source === AGENT_WAKE_MESSAGE_SOURCE && data.type === AGENT_WAKE_RESULT_TYPE && data.requestId === requestId && data.payload) {
        finish(data.payload)
      }
    }

    const timer = setTimeout(() => {
      finish({ ok: false, decision: 'error', message: 'Extension wake bridge timed out.' })
    }, 3_000)

    window.addEventListener('message', onMessage)
    const targetOrigin = window.location.origin && window.location.origin !== 'null' ? window.location.origin : '*'
    window.postMessage(
      {
        source: AGENT_WAKE_MESSAGE_SOURCE,
        type: AGENT_WAKE_REQUEST_TYPE,
        requestId,
        payload: { ...request, reason },
      },
      targetOrigin
    )
  })
}

/**
 * Report a lightweight diagnostic skip reason (e.g. `no_video_element`, `canvas_detected`,
 * `cross_origin_iframe`) so users asking Kiki "why didn't it trigger?" get evidence-backed answers.
 */
export function GME_reportProbeStatus(reason: string, detail?: Record<string, unknown>, script?: string): void {
  if (typeof window === 'undefined' || typeof window.postMessage !== 'function') return
  const cleanReason = typeof reason === 'string' ? reason.trim() : ''
  if (!cleanReason) return
  const targetOrigin = window.location.origin && window.location.origin !== 'null' ? window.location.origin : '*'
  window.postMessage(
    {
      source: AGENT_WAKE_MESSAGE_SOURCE,
      type: PROBE_NOTE_MESSAGE_TYPE,
      payload: {
        reason: cleanReason,
        ...(script ? { script } : {}),
        ...(detail ? { detail } : {}),
      },
    },
    targetOrigin
  )
}
