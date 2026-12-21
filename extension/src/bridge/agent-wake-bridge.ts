/**
 * Content-script bridge relaying `GME_requestAgent` and `GME_reportProbeStatus`
 * from page-world userscripts to the MV3 background service worker.
 */

import { AGENT_WAKE_MESSAGE_SOURCE, AGENT_WAKE_REQUEST_TYPE, AGENT_WAKE_RESULT_TYPE, type AgentWakeRequest, PROBE_NOTE_MESSAGE_TYPE } from '@shared/agent/agent-wake'

import { isValidBridgeToken } from './bridge-token'

type WakeBridgeMessage =
  | {
      source: typeof AGENT_WAKE_MESSAGE_SOURCE
      type: typeof AGENT_WAKE_REQUEST_TYPE
      requestId?: string
      bridgeToken?: unknown
      payload?: AgentWakeRequest
    }
  | {
      source: typeof AGENT_WAKE_MESSAGE_SOURCE
      type: typeof PROBE_NOTE_MESSAGE_TYPE
      bridgeToken?: unknown
      payload?: { reason?: string; script?: string; detail?: Record<string, unknown> }
    }

export function isAgentWakeMessage(data: unknown): data is WakeBridgeMessage {
  if (!data || typeof data !== 'object') return false
  const msg = data as { source?: unknown; type?: unknown }
  return msg.source === AGENT_WAKE_MESSAGE_SOURCE && (msg.type === AGENT_WAKE_REQUEST_TYPE || msg.type === PROBE_NOTE_MESSAGE_TYPE)
}

export async function handleAgentWakeMessage(event: MessageEvent, data: WakeBridgeMessage): Promise<void> {
  if (event.source !== window || event.origin !== window.location.origin) {
    return
  }
  if (!isValidBridgeToken(data.bridgeToken)) {
    if (data.type === AGENT_WAKE_REQUEST_TYPE) {
      window.postMessage(
        {
          source: AGENT_WAKE_MESSAGE_SOURCE,
          type: AGENT_WAKE_RESULT_TYPE,
          requestId: data.requestId,
          payload: { ok: false, decision: 'error', message: 'Unauthorized wake request: invalid bridge token.' },
        },
        event.origin
      )
    }
    return
  }

  if (data.type === PROBE_NOTE_MESSAGE_TYPE) {
    const payload = data.payload
    if (!payload || typeof payload.reason !== 'string') return
    await chrome.runtime
      .sendMessage({
        type: 'RECORD_PROBE_NOTE',
        details: {
          reason: payload.reason,
          script: payload.script,
          detail: payload.detail,
        },
      })
      .catch(() => undefined)
    return
  }

  const req = data.payload
  const response = (await chrome.runtime
    .sendMessage({
      type: 'REQUEST_AGENT_WAKE',
      details: req ?? { reason: '' },
    })
    .catch((err: unknown) => ({
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    }))) as { ok: boolean; data?: unknown; error?: string }

  window.postMessage(
    {
      source: AGENT_WAKE_MESSAGE_SOURCE,
      type: AGENT_WAKE_RESULT_TYPE,
      requestId: data.requestId,
      payload: response?.ok ? response.data : { ok: false, decision: 'error', message: response?.error ?? 'Wake request failed.' },
    },
    event.origin
  )
}
