/**
 * Client storage and extension bridge synchronization for model channel profiles in Web UI.
 */

import { applySyncedLocale, isLocale } from '../i18n'
import { MODEL_PROFILES_STORAGE_KEY, parseModelProfiles, serializeModelProfiles } from './model-profiles'
import { AGENT_SCRIPT_MODEL_POLICY_STORAGE_KEY, DEFAULT_SCRIPT_MODEL_POLICY, normalizeScriptModelPolicy, type ScriptModelInvocationPolicy } from './small-model-judge'
import type { ModelChannelStore } from './types'

export { AGENT_SCRIPT_MODEL_POLICY_STORAGE_KEY, DEFAULT_SCRIPT_MODEL_POLICY, normalizeScriptModelPolicy, type ScriptModelInvocationPolicy }

const WEB_MESSAGE_SOURCE = 'MAGICKMONKEY_WEB_PAGE'
const WEB_RESPONSE_SOURCE = 'MAGICKMONKEY_EXTENSION'
const PROFILES_CHANGED_EVENT = 'vws-model-profiles-changed'

function hasDirectExtensionStorage(): boolean {
  try {
    const isExtensionOrigin = typeof location !== 'undefined' && location.protocol === 'chrome-extension:'
    return isExtensionOrigin && typeof chrome !== 'undefined' && Boolean(chrome?.runtime?.id) && Boolean(chrome?.storage?.local)
  } catch {
    return false
  }
}

function isServerOwnedDocument(): boolean {
  if (typeof document === 'undefined') return false
  return document.documentElement?.dataset?.magkyServerAgent === '1' || Boolean(document.querySelector('meta[name="magky-server-agent"]'))
}

function mergeDirectExtensionProfilesPreservingSealedKeys(existingRaw: string | undefined, incomingRaw: string): string {
  try {
    const incoming = JSON.parse(incomingRaw) as { activeProfileId?: string; profiles?: Array<Record<string, unknown>> }
    if (!incoming || !Array.isArray(incoming.profiles)) return incomingRaw
    const existingById = new Map<string, Record<string, unknown>>()
    if (existingRaw && existingRaw.trim()) {
      const existing = JSON.parse(existingRaw) as { profiles?: Array<Record<string, unknown>> }
      if (Array.isArray(existing?.profiles)) {
        for (const p of existing.profiles) {
          if (p && typeof p.id === 'string') existingById.set(p.id, p)
        }
      }
    }
    const mergedProfiles = incoming.profiles.map((p) => {
      const id = typeof p.id === 'string' ? p.id : ''
      const prev = id ? existingById.get(id) : undefined
      const cfg = p.config && typeof p.config === 'object' ? { ...(p.config as Record<string, unknown>) } : {}
      if (!cfg.apiKey && prev?.sealedApiKey !== undefined) {
        delete cfg.apiKey
        return { ...p, config: cfg, sealedApiKey: prev.sealedApiKey }
      }
      return { ...p, config: cfg }
    })
    return JSON.stringify({ activeProfileId: incoming.activeProfileId, profiles: mergedProfiles })
  } catch {
    return incomingRaw
  }
}

export const AGENT_PILL_ENABLED_STORAGE_KEY = 'vws.agent.pill.enabled'
export const AGENT_INJECTED_DRAWER_STORAGE_KEY = 'vws.agent.drawer.injectedEnabled'
const PILL_ENABLED_CHANGED_EVENT = 'vws-agent-pill-enabled-changed'
const INJECTED_DRAWER_CHANGED_EVENT = 'vws-agent-injected-drawer-changed'

/**
 * Ask the Chrome extension bridge to open the native Agent Side Panel.
 * Resolves `true` if the extension is installed and accepted the open command, `false` otherwise.
 */
export async function tryOpenExtensionAgentSidePanel(timeoutMs = 350): Promise<boolean> {
  if (typeof window === 'undefined') {
    return false
  }

  return new Promise((resolve) => {
    const requestId = `req_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
    let settled = false
    let timer: ReturnType<typeof setTimeout> | undefined

    function finish(result: boolean): void {
      if (settled) return
      settled = true
      if (timer) clearTimeout(timer)
      window.removeEventListener('message', onMessage)
      resolve(result)
    }

    function onMessage(event: MessageEvent): void {
      if (event.source !== window || !event.data || typeof event.data !== 'object') {
        return
      }
      const data = event.data as {
        source?: string
        type?: string
        requestId?: string
        payload?: { ok?: boolean; installed?: boolean }
      }
      if (data.source === WEB_RESPONSE_SOURCE && data.type === 'MAGICKMONKEY_OPEN_AGENT_SIDEPANEL_RESULT' && data.requestId === requestId) {
        finish(Boolean(data.payload?.ok && data.payload?.installed))
      }
    }

    window.addEventListener('message', onMessage)
    timer = setTimeout(() => finish(false), timeoutMs)
    const targetOrigin = window.location.origin && window.location.origin !== 'null' ? window.location.origin : '*'
    window.postMessage(
      {
        source: WEB_MESSAGE_SOURCE,
        type: 'MAGICKMONKEY_OPEN_AGENT_SIDEPANEL',
        requestId,
        payload: {},
      },
      targetOrigin
    )
  })
}

/**
 * Request stored model profiles from the Chrome extension content bridge.
 * @param timeoutMs Timeout in milliseconds to wait for extension response
 * @returns Serialized profile string from extension, or null if timed out/not installed
 */
export async function fetchExtensionModelProfiles(timeoutMs = 300): Promise<string | null> {
  if (typeof window === 'undefined') {
    return null
  }

  if (hasDirectExtensionStorage()) {
    try {
      const data = await chrome.storage.local.get(MODEL_PROFILES_STORAGE_KEY)
      const raw = data?.[MODEL_PROFILES_STORAGE_KEY]
      return typeof raw === 'string' && raw.trim() ? raw : null
    } catch {
      // Fall through to postMessage
    }
  }

  return new Promise((resolve) => {
    const requestId = `req_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
    let timer: ReturnType<typeof setTimeout> | undefined

    function onMessage(event: MessageEvent): void {
      if (event.source !== window || !event.data || typeof event.data !== 'object') {
        return
      }
      const data = event.data as {
        source?: string
        type?: string
        requestId?: string
        payload?: { ok?: boolean; raw?: string | null; locale?: unknown }
      }

      if (data.source === WEB_RESPONSE_SOURCE && data.type === 'MAGICKMONKEY_GET_MODEL_PROFILES_PONG' && data.requestId === requestId) {
        if (timer) clearTimeout(timer)
        window.removeEventListener('message', onMessage, true)
        if (!isServerOwnedDocument() && isLocale(data.payload?.locale)) {
          applySyncedLocale(data.payload.locale)
        }
        resolve(data.payload?.raw ?? null)
      }
    }

    window.addEventListener('message', onMessage, true)
    const targetOrigin = window.location.origin && window.location.origin !== 'null' ? window.location.origin : '*'
    window.postMessage(
      {
        source: WEB_MESSAGE_SOURCE,
        type: 'MAGICKMONKEY_GET_MODEL_PROFILES',
        requestId,
      },
      targetOrigin
    )

    timer = setTimeout(() => {
      window.removeEventListener('message', onMessage, true)
      resolve(null)
    }, timeoutMs)
  })
}

/**
 * Persist model profiles to Chrome extension storage via content bridge.
 * @param storeJson Serialized JSON string of the model channel store
 * @param timeoutMs Timeout in milliseconds to wait for extension acknowledgment
 * @returns True if extension acknowledged save, false otherwise
 */
export async function sendExtensionSaveModelProfiles(storeJson: string, timeoutMs = 500): Promise<boolean> {
  if (typeof window === 'undefined') {
    return false
  }

  return new Promise((resolve) => {
    const requestId = `req_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
    let timer: ReturnType<typeof setTimeout> | undefined

    function onMessage(event: MessageEvent): void {
      if (event.source !== window || !event.data || typeof event.data !== 'object') {
        return
      }
      const data = event.data as {
        source?: string
        type?: string
        requestId?: string
        payload?: { ok?: boolean }
      }

      if (data.source === WEB_RESPONSE_SOURCE && data.type === 'MAGICKMONKEY_SAVE_MODEL_PROFILES_RESULT' && data.requestId === requestId) {
        if (timer) clearTimeout(timer)
        window.removeEventListener('message', onMessage, true)
        resolve(data.payload?.ok === true)
      }
    }

    window.addEventListener('message', onMessage, true)
    const targetOrigin = window.location.origin && window.location.origin !== 'null' ? window.location.origin : '*'
    window.postMessage(
      {
        source: WEB_MESSAGE_SOURCE,
        type: 'MAGICKMONKEY_SAVE_MODEL_PROFILES',
        requestId,
        payload: { storeJson },
      },
      targetOrigin
    )

    timer = setTimeout(() => {
      window.removeEventListener('message', onMessage, true)
      resolve(false)
    }, timeoutMs)
  })
}

/**
 * Load model channel store for Web UI, checking localStorage and attempting extension sync.
 * @returns Parsed model channel store
 */
export async function loadWebModelProfiles(): Promise<ModelChannelStore> {
  if (typeof window === 'undefined') {
    return parseModelProfiles(null)
  }

  const localRaw = window.localStorage.getItem(MODEL_PROFILES_STORAGE_KEY)
  const extRaw = await fetchExtensionModelProfiles(1000)

  if (extRaw) {
    try {
      window.localStorage.setItem(MODEL_PROFILES_STORAGE_KEY, extRaw)
    } catch {
      // Ignore quota errors in restricted environments
    }
    return parseModelProfiles(extRaw)
  }

  return parseModelProfiles(localRaw)
}

/**
 * Save model channel store to both localStorage and Chrome extension storage if connected.
 * @param store Model channel store to persist
 * @returns Promise that resolves when save operations complete
 */
export async function saveWebModelProfiles(store: ModelChannelStore): Promise<void> {
  if (typeof window === 'undefined') {
    return
  }

  const serialized = serializeModelProfiles(store)
  try {
    window.localStorage.setItem(MODEL_PROFILES_STORAGE_KEY, serialized)
  } catch {
    // Ignore quota errors
  }

  if (hasDirectExtensionStorage()) {
    try {
      const current = await chrome.storage.local.get(MODEL_PROFILES_STORAGE_KEY)
      const merged = mergeDirectExtensionProfilesPreservingSealedKeys(current?.[MODEL_PROFILES_STORAGE_KEY] as string | undefined, serialized)
      await chrome.storage.local.set({ [MODEL_PROFILES_STORAGE_KEY]: merged })
    } catch {
      // Fall back to bridge message
      await sendExtensionSaveModelProfiles(serialized, 250)
    }
  } else {
    await sendExtensionSaveModelProfiles(serialized, 250)
  }

  window.dispatchEvent(new CustomEvent(PROFILES_CHANGED_EVENT, { detail: store }))
}

/**
 * Fetch remote/available models for the currently active extension Model Channel via content bridge.
 * Never exposes API keys to the page; returns `null` if extension is unavailable or request fails.
 */
export async function fetchExtensionActiveChannelModels(timeoutMs = 5000): Promise<Array<{ id: string; name: string }> | null> {
  if (typeof window === 'undefined') {
    return null
  }

  if (hasDirectExtensionStorage() && typeof chrome.runtime?.sendMessage === 'function') {
    try {
      const resp = (await chrome.runtime.sendMessage({ type: 'AGENT_LLM_LIST_MODELS' })) as {
        ok?: boolean
        agentLlmModels?: Array<{ id?: string; displayName?: string }>
      }
      if (!resp?.ok || !Array.isArray(resp.agentLlmModels)) {
        return null
      }
      return resp.agentLlmModels
        .filter((item): item is { id: string; displayName?: string } => Boolean(item && typeof item.id === 'string' && item.id.trim()))
        .map((item) => ({ id: item.id.trim(), name: item.displayName?.trim() || item.id.trim() }))
    } catch {
      return null
    }
  }

  return new Promise((resolve) => {
    const requestId = `req_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
    let settled = false
    let timer: ReturnType<typeof setTimeout> | undefined

    function finish(models: Array<{ id: string; name: string }> | null): void {
      if (settled) return
      settled = true
      if (timer) clearTimeout(timer)
      window.removeEventListener('message', onMessage, true)
      resolve(models)
    }

    function onMessage(event: MessageEvent): void {
      if (event.source !== window || !event.data || typeof event.data !== 'object') {
        return
      }
      const data = event.data as {
        source?: string
        type?: string
        requestId?: string
        payload?: { ok?: boolean; models?: Array<{ id?: string; name?: string }> }
      }
      if (data.source === WEB_RESPONSE_SOURCE && data.type === 'MAGICKMONKEY_LIST_ACTIVE_MODELS_RESULT' && data.requestId === requestId) {
        if (!data.payload?.ok || !Array.isArray(data.payload.models)) {
          finish(null)
          return
        }
        const cleaned = data.payload.models
          .filter((item): item is { id: string; name?: string } => Boolean(item && typeof item.id === 'string' && item.id.trim()))
          .map((item) => ({ id: item.id.trim(), name: typeof item.name === 'string' && item.name.trim() ? item.name.trim() : item.id.trim() }))
        finish(cleaned)
      }
    }

    window.addEventListener('message', onMessage, true)
    const targetOrigin = window.location.origin && window.location.origin !== 'null' ? window.location.origin : '*'
    window.postMessage(
      {
        source: WEB_MESSAGE_SOURCE,
        type: 'MAGICKMONKEY_LIST_ACTIVE_MODELS',
        requestId,
      },
      targetOrigin
    )

    timer = setTimeout(() => finish(null), timeoutMs)
  })
}

export interface ExtensionActiveSessionSnapshot {
  sessionId: string | null
  messages: Array<{ kind: 'user' | 'assistant'; text: string; createdAt: number }>
}

const EXT_CHAT_SESSIONS_STORAGE_KEY = 'vws_agent_chat_sessions'

/**
 * Fetch the active chat session from the Chrome extension (`sidepanel.html` session store).
 */
export async function fetchExtensionActiveAgentSession(timeoutMs = 800): Promise<ExtensionActiveSessionSnapshot | null> {
  if (typeof window === 'undefined') {
    return null
  }

  if (hasDirectExtensionStorage()) {
    try {
      const data = await chrome.storage.local.get(EXT_CHAT_SESSIONS_STORAGE_KEY)
      const raw = data?.[EXT_CHAT_SESSIONS_STORAGE_KEY] as
        { activeSessionId?: string | null; sessions?: Array<{ id?: string; messages?: Array<{ kind?: string; text?: string; createdAt?: number }> }> } | undefined
      const active = raw?.activeSessionId ? raw.sessions?.find((s) => s.id === raw.activeSessionId) : undefined
      if (!active || !Array.isArray(active.messages)) {
        return { sessionId: null, messages: [] }
      }
      const messages = active.messages
        .filter((m): m is { kind: 'user' | 'assistant'; text: string; createdAt?: number } =>
          Boolean(m && (m.kind === 'user' || m.kind === 'assistant') && typeof m.text === 'string')
        )
        .map((m) => ({ kind: m.kind, text: m.text, createdAt: typeof m.createdAt === 'number' ? m.createdAt : Date.now() }))
      return { sessionId: active.id ?? null, messages }
    } catch {
      // Fall through to postMessage
    }
  }

  return new Promise((resolve) => {
    const requestId = `req_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
    let settled = false
    let timer: ReturnType<typeof setTimeout> | undefined

    function finish(res: ExtensionActiveSessionSnapshot | null): void {
      if (settled) return
      settled = true
      if (timer) clearTimeout(timer)
      window.removeEventListener('message', onMessage, true)
      resolve(res)
    }

    function onMessage(event: MessageEvent): void {
      if (event.source !== window || !event.data || typeof event.data !== 'object') return
      const data = event.data as {
        source?: string
        type?: string
        requestId?: string
        payload?: { ok?: boolean; sessionId?: string | null; messages?: Array<{ kind?: string; text?: string; createdAt?: number }> }
      }
      if (data.source === WEB_RESPONSE_SOURCE && data.type === 'MAGICKMONKEY_GET_ACTIVE_AGENT_SESSION_RESULT' && data.requestId === requestId) {
        if (!data.payload?.ok) {
          finish(null)
          return
        }
        const messages = (Array.isArray(data.payload.messages) ? data.payload.messages : [])
          .filter((m): m is { kind: 'user' | 'assistant'; text: string; createdAt?: number } =>
            Boolean(m && (m.kind === 'user' || m.kind === 'assistant') && typeof m.text === 'string')
          )
          .map((m) => ({ kind: m.kind, text: m.text, createdAt: typeof m.createdAt === 'number' ? m.createdAt : Date.now() }))
        finish({ sessionId: data.payload.sessionId ?? null, messages })
      }
    }

    window.addEventListener('message', onMessage, true)
    const targetOrigin = window.location.origin && window.location.origin !== 'null' ? window.location.origin : '*'
    window.postMessage({ source: WEB_MESSAGE_SOURCE, type: 'MAGICKMONKEY_GET_ACTIVE_AGENT_SESSION', requestId }, targetOrigin)
    timer = setTimeout(() => finish(null), timeoutMs)
  })
}

/**
 * Append a completed Pill prompt + reply turn into the extension's active Side Panel chat session.
 */
export async function appendExtensionAgentTurn(userText: string, assistantText: string, timeoutMs = 800): Promise<boolean> {
  if (typeof window === 'undefined' || (!userText.trim() && !assistantText.trim())) {
    return false
  }

  if (hasDirectExtensionStorage()) {
    try {
      const stored = await chrome.storage.local.get(EXT_CHAT_SESSIONS_STORAGE_KEY)
      const rawStore = stored[EXT_CHAT_SESSIONS_STORAGE_KEY] as
        | { activeSessionId?: string | null; sessions?: Array<{ id: string; title: string; messages: Array<Record<string, unknown>>; createdAt: number; updatedAt: number }> }
        | undefined
      const sessions = Array.isArray(rawStore?.sessions) ? [...rawStore!.sessions] : []
      const now = Date.now()
      let active = rawStore?.activeSessionId ? sessions.find((s) => s.id === rawStore.activeSessionId) : undefined
      if (!active) {
        active = {
          id: typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : `sess_${now}`,
          title: (userText || assistantText).replace(/\s+/g, ' ').slice(0, 42) || 'New chat',
          messages: [],
          createdAt: now,
          updatedAt: now,
        }
        sessions.unshift(active)
      }
      if (userText.trim()) {
        active.messages.push({ id: `u_${now}`, kind: 'user', text: userText.trim(), createdAt: now })
      }
      if (assistantText.trim()) {
        active.messages.push({ id: `a_${now + 1}`, kind: 'assistant', text: assistantText.trim(), createdAt: now + 1 })
      }
      active.updatedAt = now + 1
      await chrome.storage.local.set({
        [EXT_CHAT_SESSIONS_STORAGE_KEY]: {
          activeSessionId: active.id,
          sessions: sessions.filter((s) => Array.isArray(s.messages) && s.messages.length > 0).slice(0, 50),
        },
      })
      return true
    } catch {
      // Fall through to postMessage
    }
  }

  return new Promise((resolve) => {
    const requestId = `req_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
    let settled = false
    let timer: ReturnType<typeof setTimeout> | undefined

    function finish(ok: boolean): void {
      if (settled) return
      settled = true
      if (timer) clearTimeout(timer)
      window.removeEventListener('message', onMessage, true)
      resolve(ok)
    }

    function onMessage(event: MessageEvent): void {
      if (event.source !== window || !event.data || typeof event.data !== 'object') return
      const data = event.data as { source?: string; type?: string; requestId?: string; payload?: { ok?: boolean } }
      if (data.source === WEB_RESPONSE_SOURCE && data.type === 'MAGICKMONKEY_APPEND_AGENT_TURN_RESULT' && data.requestId === requestId) {
        finish(Boolean(data.payload?.ok))
      }
    }

    window.addEventListener('message', onMessage, true)
    const targetOrigin = window.location.origin && window.location.origin !== 'null' ? window.location.origin : '*'
    window.postMessage({ source: WEB_MESSAGE_SOURCE, type: 'MAGICKMONKEY_APPEND_AGENT_TURN', requestId, payload: { userText, assistantText } }, targetOrigin)
    timer = setTimeout(() => finish(false), timeoutMs)
  })
}

/**
 * Subscribe to live Side Panel chat session changes pushed from the Chrome extension.
 */
export function subscribeExtensionAgentSession(callback: (snapshot: ExtensionActiveSessionSnapshot) => void): () => void {
  if (typeof window === 'undefined') {
    return () => {}
  }

  function handleWindowMessage(event: MessageEvent): void {
    if (!event.data || typeof event.data !== 'object') return
    const data = event.data as {
      source?: string
      type?: string
      payload?: { sessionId?: string | null; messages?: Array<{ kind?: string; text?: string; createdAt?: number }> }
    }
    if (data.source === WEB_RESPONSE_SOURCE && data.type === 'MAGICKMONKEY_AGENT_SESSIONS_CHANGED') {
      const messages = (Array.isArray(data.payload?.messages) ? data.payload!.messages : [])
        .filter((m): m is { kind: 'user' | 'assistant'; text: string; createdAt?: number } =>
          Boolean(m && (m.kind === 'user' || m.kind === 'assistant') && typeof m.text === 'string')
        )
        .map((m) => ({ kind: m.kind, text: m.text, createdAt: typeof m.createdAt === 'number' ? m.createdAt : Date.now() }))
      callback({ sessionId: data.payload?.sessionId ?? null, messages })
    }
  }

  const chromeListener =
    hasDirectExtensionStorage() && chrome.storage?.onChanged
      ? (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
          if (area === 'local' && changes[EXT_CHAT_SESSIONS_STORAGE_KEY]) {
            void fetchExtensionActiveAgentSession().then((snap) => {
              if (snap) callback(snap)
            })
          }
        }
      : null

  window.addEventListener('message', handleWindowMessage, true)
  if (chromeListener) {
    chrome.storage.onChanged.addListener(chromeListener)
  }

  return () => {
    window.removeEventListener('message', handleWindowMessage, true)
    if (chromeListener) {
      chrome.storage.onChanged.removeListener(chromeListener)
    }
  }
}

/**
 * Subscribe to model profile changes within the same browser window.
 * @param callback Handler receiving updated store
 * @returns Unsubscribe function
 */
export function subscribeWebModelProfiles(callback: (store: ModelChannelStore) => void): () => void {
  if (typeof window === 'undefined') {
    return () => {}
  }

  function handleCustomEvent(event: Event): void {
    const custom = event as CustomEvent<ModelChannelStore>
    if (custom.detail) {
      callback(custom.detail)
    }
  }

  function handleStorageEvent(event: StorageEvent): void {
    if (event.key === MODEL_PROFILES_STORAGE_KEY && event.newValue) {
      callback(parseModelProfiles(event.newValue))
    }
  }

  function handleWindowMessage(event: MessageEvent): void {
    if (!event.data || typeof event.data !== 'object') return
    const data = event.data as { source?: string; type?: string; payload?: { raw?: string | null } }
    if (data.source === WEB_RESPONSE_SOURCE && data.type === 'MAGICKMONKEY_MODEL_PROFILES_CHANGED') {
      const raw = typeof data.payload?.raw === 'string' ? data.payload.raw : null
      if (raw) {
        try {
          window.localStorage.setItem(MODEL_PROFILES_STORAGE_KEY, raw)
        } catch {
          // Ignore quota
        }
      }
      callback(parseModelProfiles(raw))
    }
  }

  const chromeListener =
    hasDirectExtensionStorage() && chrome.storage?.onChanged
      ? (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
          if (area === 'local' && changes[MODEL_PROFILES_STORAGE_KEY]) {
            const raw = changes[MODEL_PROFILES_STORAGE_KEY].newValue
            callback(parseModelProfiles(typeof raw === 'string' ? raw : null))
          }
        }
      : null

  window.addEventListener(PROFILES_CHANGED_EVENT, handleCustomEvent)
  window.addEventListener('storage', handleStorageEvent)
  window.addEventListener('message', handleWindowMessage)
  if (chromeListener) {
    chrome.storage.onChanged.addListener(chromeListener)
  }

  return () => {
    window.removeEventListener(PROFILES_CHANGED_EVENT, handleCustomEvent)
    window.removeEventListener('storage', handleStorageEvent)
    window.removeEventListener('message', handleWindowMessage)
    if (chromeListener) {
      chrome.storage.onChanged.removeListener(chromeListener)
    }
  }
}

/**
 * Request stored agent pill enabled setting from the Chrome extension content bridge.
 * @param timeoutMs Timeout in milliseconds to wait for extension response
 * @returns Boolean setting from extension, or null if timed out/not installed
 */
export interface ExtensionPillStatus {
  installed: boolean
  shellEnabled: boolean
  pillEnabled: boolean
  injectedDrawerEnabled: boolean
}

/**
 * Query whether the Chrome extension is installed, globally enabled, and has its pill enabled.
 * Returns `null` when the extension is absent or times out.
 */
export async function fetchExtensionPillStatus(timeoutMs = 350): Promise<ExtensionPillStatus | null> {
  if (typeof window === 'undefined') {
    return null
  }

  return new Promise((resolve) => {
    const requestId = `req_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
    let settled = false
    let timer: ReturnType<typeof setTimeout> | undefined

    function finish(status: ExtensionPillStatus | null): void {
      if (settled) return
      settled = true
      if (timer) clearTimeout(timer)
      window.removeEventListener('message', onMessage)
      resolve(status)
    }

    function onMessage(event: MessageEvent): void {
      if (event.source !== window || !event.data || typeof event.data !== 'object') {
        return
      }
      const data = event.data as {
        source?: string
        type?: string
        requestId?: string
        payload?: { ok?: boolean; installed?: boolean; enabled?: boolean; shellEnabled?: boolean; injectedDrawerEnabled?: boolean }
      }

      if (data.source === WEB_RESPONSE_SOURCE && data.type === 'MAGICKMONKEY_GET_PILL_CONFIG_PONG' && data.requestId === requestId) {
        if (!data.payload?.installed) {
          finish(null)
          return
        }
        const maybeLocale = (data.payload as { locale?: unknown }).locale
        if (!isServerOwnedDocument() && isLocale(maybeLocale)) {
          applySyncedLocale(maybeLocale)
        }
        finish({
          installed: true,
          shellEnabled: data.payload.shellEnabled !== false,
          pillEnabled: data.payload.enabled !== false,
          injectedDrawerEnabled: data.payload.injectedDrawerEnabled === true,
        })
      }
    }

    window.addEventListener('message', onMessage)
    const targetOrigin = window.location.origin && window.location.origin !== 'null' ? window.location.origin : '*'
    window.postMessage(
      {
        source: WEB_MESSAGE_SOURCE,
        type: 'MAGICKMONKEY_GET_PILL_CONFIG',
        requestId,
      },
      targetOrigin
    )

    timer = setTimeout(() => finish(null), timeoutMs)
  })
}

export async function fetchExtensionPillEnabled(timeoutMs = 300): Promise<boolean | null> {
  const status = await fetchExtensionPillStatus(timeoutMs)
  return status ? status.pillEnabled : null
}

/**
 * Persist agent pill enabled setting to Chrome extension storage via content bridge.
 * @param enabled Whether the in-page pill is enabled by default
 * @param timeoutMs Timeout in milliseconds to wait for extension acknowledgment
 * @returns True if extension acknowledged save, false otherwise
 */
export async function sendExtensionSavePillEnabled(enabled: boolean, timeoutMs = 500): Promise<boolean> {
  if (typeof window === 'undefined') {
    return false
  }

  return new Promise((resolve) => {
    const requestId = `req_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
    let timer: ReturnType<typeof setTimeout> | undefined

    function onMessage(event: MessageEvent): void {
      if (event.source !== window || !event.data || typeof event.data !== 'object') {
        return
      }
      const data = event.data as {
        source?: string
        type?: string
        requestId?: string
        payload?: { ok?: boolean }
      }

      if (data.source === WEB_RESPONSE_SOURCE && data.type === 'MAGICKMONKEY_SAVE_PILL_CONFIG_RESULT' && data.requestId === requestId) {
        if (timer) clearTimeout(timer)
        window.removeEventListener('message', onMessage)
        resolve(data.payload?.ok === true)
      }
    }

    window.addEventListener('message', onMessage)
    const targetOrigin = window.location.origin && window.location.origin !== 'null' ? window.location.origin : '*'
    window.postMessage(
      {
        source: WEB_MESSAGE_SOURCE,
        type: 'MAGICKMONKEY_SAVE_PILL_CONFIG',
        requestId,
        payload: { enabled },
      },
      targetOrigin
    )

    timer = setTimeout(() => {
      window.removeEventListener('message', onMessage)
      resolve(false)
    }, timeoutMs)
  })
}

/**
 * Synchronously read agent pill enabled status from localStorage.
 * Defaults to true if unconfigured or outside browser.
 * @returns True if enabled, false if disabled
 */
export function getStoredAgentPillEnabled(): boolean {
  if (typeof window === 'undefined') {
    return true
  }
  try {
    return window.localStorage.getItem(AGENT_PILL_ENABLED_STORAGE_KEY) !== 'false'
  } catch {
    return true
  }
}

/**
 * Load agent pill enabled status for Web UI / In-Page Agent, checking localStorage and extension.
 * Defaults to true if unconfigured.
 * @returns True if pill should be shown by default, false otherwise
 */
export async function loadWebAgentPillEnabled(): Promise<boolean> {
  if (typeof window === 'undefined') {
    return true
  }

  const extEnabled = await fetchExtensionPillEnabled(200)

  if (typeof extEnabled === 'boolean') {
    try {
      window.localStorage.setItem(AGENT_PILL_ENABLED_STORAGE_KEY, String(extEnabled))
    } catch {
      // Ignore quota
    }
    return extEnabled
  }

  return getStoredAgentPillEnabled()
}

/**
 * Save agent pill enabled status to both localStorage and Chrome extension storage if connected.
 * @param enabled True to show pill by default, false to hide/dormant
 */
export async function saveWebAgentPillEnabled(enabled: boolean): Promise<void> {
  if (typeof window === 'undefined') {
    return
  }

  try {
    window.localStorage.setItem(AGENT_PILL_ENABLED_STORAGE_KEY, String(enabled))
  } catch {
    // Ignore quota
  }

  void sendExtensionSavePillEnabled(enabled)

  window.dispatchEvent(new CustomEvent(PILL_ENABLED_CHANGED_EVENT, { detail: enabled }))
}

/**
 * Subscribe to agent pill enabled changes across windows and messages.
 * @param callback Handler receiving updated enabled boolean
 * @returns Unsubscribe function
 */
export function subscribeWebAgentPillEnabled(callback: (enabled: boolean) => void): () => void {
  if (typeof window === 'undefined') {
    return () => {}
  }

  function handleCustomEvent(event: Event): void {
    const custom = event as CustomEvent<boolean>
    if (typeof custom.detail === 'boolean') {
      callback(custom.detail)
    }
  }

  function handleStorageEvent(event: StorageEvent): void {
    if (event.key === AGENT_PILL_ENABLED_STORAGE_KEY && event.newValue !== null) {
      callback(event.newValue !== 'false')
    }
  }

  function handleMessageEvent(event: MessageEvent): void {
    if (event.data?.type === 'MAGICKMONKEY_PILL_CONFIG_CHANGED' && typeof event.data.payload?.enabled === 'boolean') {
      callback(event.data.payload.enabled)
    }
  }

  window.addEventListener(PILL_ENABLED_CHANGED_EVENT, handleCustomEvent)
  window.addEventListener('storage', handleStorageEvent)
  window.addEventListener('message', handleMessageEvent)

  return () => {
    window.removeEventListener(PILL_ENABLED_CHANGED_EVENT, handleCustomEvent)
    window.removeEventListener('storage', handleStorageEvent)
    window.removeEventListener('message', handleMessageEvent)
  }
}

/**
 * Synchronously read whether the debug injected in-page drawer (<vws-agent-drawer>) is enabled.
 * Defaults to `false` (use Chrome's native Side Panel by default).
 */
export function getStoredInjectedDrawerEnabled(): boolean {
  if (typeof window === 'undefined') {
    return false
  }
  try {
    return window.localStorage.getItem(AGENT_INJECTED_DRAWER_STORAGE_KEY) === 'true'
  } catch {
    return false
  }
}

/**
 * Load the debug injected drawer flag from extension storage (preferred) or localStorage.
 * Defaults to `false`.
 */
export async function loadWebInjectedDrawerEnabled(): Promise<boolean> {
  if (typeof window === 'undefined') {
    return false
  }
  const status = await fetchExtensionPillStatus(200)
  if (status) {
    try {
      window.localStorage.setItem(AGENT_INJECTED_DRAWER_STORAGE_KEY, String(status.injectedDrawerEnabled))
    } catch {
      // Ignore quota
    }
    return status.injectedDrawerEnabled
  }
  return getStoredInjectedDrawerEnabled()
}

/**
 * Save the debug injected drawer flag to localStorage and notify listeners.
 */
export function saveWebInjectedDrawerEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') {
    return
  }
  try {
    window.localStorage.setItem(AGENT_INJECTED_DRAWER_STORAGE_KEY, String(enabled))
  } catch {
    // Ignore quota
  }
  window.dispatchEvent(new CustomEvent(INJECTED_DRAWER_CHANGED_EVENT, { detail: enabled }))
}

/**
 * Subscribe to debug injected drawer flag changes across storage, custom events, and extension messages.
 */
export function subscribeWebInjectedDrawerEnabled(callback: (enabled: boolean) => void): () => void {
  if (typeof window === 'undefined') {
    return () => {}
  }

  function handleCustomEvent(event: Event): void {
    const custom = event as CustomEvent<boolean>
    if (typeof custom.detail === 'boolean') {
      callback(custom.detail)
    }
  }

  function handleStorageEvent(event: StorageEvent): void {
    if (event.key === AGENT_INJECTED_DRAWER_STORAGE_KEY && event.newValue !== null) {
      callback(event.newValue === 'true')
    }
  }

  function handleMessageEvent(event: MessageEvent): void {
    if (event.data?.type === 'MAGICKMONKEY_PILL_CONFIG_CHANGED' && typeof event.data.payload?.injectedDrawerEnabled === 'boolean') {
      callback(event.data.payload.injectedDrawerEnabled)
    }
  }

  window.addEventListener(INJECTED_DRAWER_CHANGED_EVENT, handleCustomEvent)
  window.addEventListener('storage', handleStorageEvent)
  window.addEventListener('message', handleMessageEvent)

  return () => {
    window.removeEventListener(INJECTED_DRAWER_CHANGED_EVENT, handleCustomEvent)
    window.removeEventListener('storage', handleStorageEvent)
    window.removeEventListener('message', handleMessageEvent)
  }
}
