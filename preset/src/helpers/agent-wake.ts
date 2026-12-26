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
import type { GME_AskModelRequest, GME_AskModelResult, GME_SiteAdapterCheckOptions, GME_SiteAdapterCheckResult } from '@shared/agent/small-model-judge'
import type { GME_EnsureSecretOptions, GME_FillSecretOptions, GME_FillSecretResult, GME_FillSecretTarget, GME_VaultSecretResult } from '@shared/vault/vault-types'

export type GME_AgentWakeRequest = AgentWakeRequest
export type GME_AgentWakeResult = AgentWakeResult

/** Privileged userscript-only runtime primitives sealed outside `window`. */
export interface PrivilegedScriptRuntimeApis {
  /** Check whether an active non-global site-specific script already matches the current page URL. */
  GME_hasSiteAdapter: (options?: GME_SiteAdapterCheckOptions) => Promise<GME_SiteAdapterCheckResult>
  /** Run a single-shot stateless model judgment (Small-to-Large priority) returning fixed JSON. */
  GME_askModel: <T = Record<string, unknown>>(request: GME_AskModelRequest) => Promise<GME_AskModelResult<T>>
  /** Alias of `GME_askModel` prioritizing `isSmallModel`-tagged channels. */
  GME_askSmallModel: <T = Record<string, unknown>>(request: GME_AskModelRequest) => Promise<GME_AskModelResult<T>>
  /** Retrieve a decrypted credential by key from the Magky Secret Vault (requires host allowlist + permission + unlocked session). */
  GME_getSecret: (secretKey: string) => Promise<GME_VaultSecretResult>
  /** Retrieve a credential by key, or prompt the user inside the Chrome Native Side Panel to create/update it when missing. */
  GME_ensureSecret: (secretKey: string, options?: GME_EnsureSecretOptions) => Promise<GME_VaultSecretResult>
  /** Blindly fill a login/password/token form input from the Magky Secret Vault without exposing plaintext to page JS. */
  GME_fillSecret: (target: GME_FillSecretTarget, secretKey: string, options?: GME_FillSecretOptions) => Promise<GME_FillSecretResult>
}

let capturedPrivilegedScriptApis: PrivilegedScriptRuntimeApis | null = null

const FALLBACK_PRIVILEGED_SCRIPT_APIS: PrivilegedScriptRuntimeApis = {
  GME_hasSiteAdapter: async () => ({ ok: false, adapted: false, matchedCount: 0 }),
  GME_askModel: async () => ({
    ok: false,
    errorCode: 'NO_MODEL_CONFIGURED',
    error: 'Magky Chrome extension runtime is required for GME_askModel.',
  }),
  GME_askSmallModel: async () => ({
    ok: false,
    errorCode: 'NO_MODEL_CONFIGURED',
    error: 'Magky Chrome extension runtime is required for GME_askSmallModel.',
  }),
  GME_getSecret: async () => {
    throw new Error('Magky Chrome extension runtime is required for GME_getSecret.')
  },
  GME_ensureSecret: async () => {
    throw new Error('Magky Chrome extension runtime is required for GME_ensureSecret.')
  },
  GME_fillSecret: async () => ({
    ok: false,
    filled: [],
    error: 'Magky Chrome extension runtime is required for GME_fillSecret.',
  }),
}

/**
 * Consume the one-time privileged script APIs handoff from `gm-bridge.ts` and seal it inside preset memory.
 * Subsequent calls return the sealed reference, while `window` no longer exposes the handoff or APIs.
 * @returns Privileged script runtime APIs for injection into `with(global)` userscript sandboxes
 */
export function consumePrivilegedScriptRuntimeApis(): PrivilegedScriptRuntimeApis {
  if (capturedPrivilegedScriptApis) {
    return capturedPrivilegedScriptApis
  }
  const roots: Array<Record<string, unknown>> = []
  if (typeof globalThis !== 'undefined') roots.push(globalThis as Record<string, unknown>)
  if (typeof window !== 'undefined' && (window as unknown) !== globalThis) {
    roots.push(window as unknown as Record<string, unknown>)
  }
  for (const root of roots) {
    const consumer = root.__VWS_CONSUME_PRIVILEGED_SCRIPT_APIS__
    if (typeof consumer === 'function') {
      try {
        const apis = consumer() as PrivilegedScriptRuntimeApis | undefined
        if (apis && typeof apis.GME_askModel === 'function' && typeof apis.GME_hasSiteAdapter === 'function') {
          capturedPrivilegedScriptApis = {
            ...FALLBACK_PRIVILEGED_SCRIPT_APIS,
            ...apis,
          }
          return capturedPrivilegedScriptApis
        }
      } catch {
        // Fall back to safe stub below
      }
    }
  }
  return FALLBACK_PRIVILEGED_SCRIPT_APIS
}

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
