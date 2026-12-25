import { MODEL_PROFILES_STORAGE_KEY } from '@shared/agent/model-profiles'
import { AGENT_INJECTED_DRAWER_STORAGE_KEY, AGENT_PILL_ENABLED_STORAGE_KEY } from '@shared/agent/web-storage-client'
import { isLocale, type Locale, LOCALE_STORAGE_KEY, localeFromLanguageTags } from '@shared/i18n'

import { ensureExtensionServicesState, getShellGloballyEnabled } from '../shared/extension-storage'
import type { ShellResponse } from '../shared/messages'
import { mergeWebModelProfilesPreservingSealedKeys, stripSecretsFromModelProfilesJson } from '../shared/model-profiles-vault'
import { WEB_MESSAGE_SOURCE, WEB_RESPONSE_SOURCE } from './constants'
import { getExtensionVersion, getRuntimeId, isExtensionContextInvalidated } from './extension-context'

const EXT_CHAT_SESSIONS_KEY = 'vws_agent_chat_sessions'
const LEGACY_WEB_MESSAGE_SOURCE = 'MAGICKMONKEY_WEB_PAGE'
const LEGACY_WEB_RESPONSE_SOURCE = 'MAGICKMONKEY_EXTENSION'

interface StoredExtUiMessage {
  id: string
  kind: 'user' | 'assistant' | 'tool'
  text?: string
  createdAt?: number
}

interface StoredExtChatSession {
  id: string
  title: string
  messages: StoredExtUiMessage[]
  createdAt: number
  updatedAt: number
}

interface StoredExtSessionStore {
  activeSessionId: string | null
  sessions: StoredExtChatSession[]
}

export function resolveEffectiveBridgeLocale(rawLocale: unknown): Locale {
  if (isLocale(rawLocale)) {
    return rawLocale
  }
  const tags: string[] = []
  try {
    const uiLang = chrome.i18n?.getUILanguage?.()
    if (uiLang) tags.push(uiLang)
  } catch {
    // Ignore
  }
  if (typeof navigator !== 'undefined') {
    tags.push(navigator.language, ...(navigator.languages ?? []))
  }
  return localeFromLanguageTags(tags)
}

export function extractActiveExtSessionSnapshot(raw: unknown): {
  sessionId: string | null
  messages: Array<{ kind: 'user' | 'assistant'; text: string; createdAt: number }>
} {
  if (!raw || typeof raw !== 'object') {
    return { sessionId: null, messages: [] }
  }
  const store = raw as Partial<StoredExtSessionStore>
  const sessions = Array.isArray(store.sessions) ? store.sessions : []
  if (!store.activeSessionId) {
    return { sessionId: null, messages: [] }
  }
  const active = sessions.find((s) => s && s.id === store.activeSessionId)
  if (!active || !Array.isArray(active.messages)) {
    return { sessionId: null, messages: [] }
  }
  const messages = active.messages
    .filter((m): m is StoredExtUiMessage & { kind: 'user' | 'assistant'; text: string } =>
      Boolean(m && (m.kind === 'user' || m.kind === 'assistant') && typeof m.text === 'string')
    )
    .map((m) => ({ kind: m.kind, text: m.text, createdAt: typeof m.createdAt === 'number' ? m.createdAt : active.updatedAt || Date.now() }))
  return { sessionId: active.id, messages }
}

type WebInstallMessage =
  | {
      source: typeof WEB_MESSAGE_SOURCE
      type: 'MAGICKMONKEY_EXTENSION_PING'
      requestId?: string
      payload?: { baseUrl?: string; scriptKey?: string }
    }
  | {
      source: typeof WEB_MESSAGE_SOURCE
      type: 'MAGICKMONKEY_CONNECT_EXTENSION'
      requestId?: string
      payload?: { baseUrl?: string; scriptKey?: string; developMode?: boolean }
    }
  | {
      source: typeof WEB_MESSAGE_SOURCE
      type: 'MAGICKMONKEY_GET_MODEL_PROFILES'
      requestId?: string
      payload?: Record<string, unknown>
    }
  | {
      source: typeof WEB_MESSAGE_SOURCE
      type: 'MAGICKMONKEY_SAVE_MODEL_PROFILES'
      requestId?: string
      payload?: { storeJson?: string }
    }
  | {
      source: typeof WEB_MESSAGE_SOURCE
      type: 'MAGICKMONKEY_GET_PILL_CONFIG'
      requestId?: string
      payload?: Record<string, unknown>
    }
  | {
      source: typeof WEB_MESSAGE_SOURCE
      type: 'MAGICKMONKEY_SAVE_PILL_CONFIG'
      requestId?: string
      payload?: { enabled?: boolean; injectedDrawerEnabled?: boolean }
    }
  | {
      source: typeof WEB_MESSAGE_SOURCE
      type: 'MAGICKMONKEY_OPEN_AGENT_SIDEPANEL'
      requestId?: string
      payload?: Record<string, unknown>
    }
  | {
      source: typeof WEB_MESSAGE_SOURCE
      type: 'MAGICKMONKEY_LIST_ACTIVE_MODELS'
      requestId?: string
      payload?: Record<string, unknown>
    }
  | {
      source: typeof WEB_MESSAGE_SOURCE
      type: 'MAGICKMONKEY_GET_ACTIVE_AGENT_SESSION'
      requestId?: string
      payload?: Record<string, unknown>
    }
  | {
      source: typeof WEB_MESSAGE_SOURCE
      type: 'MAGICKMONKEY_APPEND_AGENT_TURN'
      requestId?: string
      payload?: { userText?: string; assistantText?: string }
    }

function normalizeBaseUrl(value: string): string {
  return value.trim().replace(/\/+$/, '')
}

function isSameOriginBaseUrl(baseUrl: string, origin: string): boolean {
  try {
    return new URL(baseUrl).origin === origin
  } catch {
    return false
  }
}

async function isServiceConnected(baseUrl: string, scriptKey: string): Promise<boolean> {
  const state = await ensureExtensionServicesState()
  const normalizedBase = baseUrl.trim().replace(/\/+$/, '')
  const normalizedKey = scriptKey.trim()
  return state.services.some((service) => service.enabled !== false && service.baseUrl.trim().replace(/\/+$/, '') === normalizedBase && service.scriptKey.trim() === normalizedKey)
}

function postWebResponse(event: MessageEvent, type: string, requestId: string | undefined, payload: Record<string, unknown>): void {
  const targetOrigin = event.origin && event.origin !== 'null' ? event.origin : '*'
  const reqSource = (event.data as { source?: unknown } | null)?.source
  const responseSource = reqSource === LEGACY_WEB_MESSAGE_SOURCE ? LEGACY_WEB_RESPONSE_SOURCE : WEB_RESPONSE_SOURCE
  window.postMessage({ source: responseSource, type, requestId, payload }, targetOrigin)
}

function postWebInstallFailure(event: MessageEvent, data: WebInstallMessage, payload: { ok: false; installed: boolean; error: string; extensionVersion: string }): void {
  const type = data.type === 'MAGICKMONKEY_EXTENSION_PING' ? 'MAGICKMONKEY_EXTENSION_PONG' : 'MAGICKMONKEY_CONNECT_EXTENSION_RESULT'
  postWebResponse(event, type, data.requestId, payload)
}

export function isWebInstallMessage(data: unknown): data is WebInstallMessage {
  if (!data || typeof data !== 'object') {
    return false
  }
  const message = data as { source?: unknown; type?: unknown }
  return (
    (message.source === WEB_MESSAGE_SOURCE || message.source === LEGACY_WEB_MESSAGE_SOURCE) &&
    (message.type === 'MAGICKMONKEY_EXTENSION_PING' ||
      message.type === 'MAGICKMONKEY_CONNECT_EXTENSION' ||
      message.type === 'MAGICKMONKEY_GET_MODEL_PROFILES' ||
      message.type === 'MAGICKMONKEY_SAVE_MODEL_PROFILES' ||
      message.type === 'MAGICKMONKEY_GET_PILL_CONFIG' ||
      message.type === 'MAGICKMONKEY_SAVE_PILL_CONFIG' ||
      message.type === 'MAGICKMONKEY_OPEN_AGENT_SIDEPANEL' ||
      message.type === 'MAGICKMONKEY_LIST_ACTIVE_MODELS' ||
      message.type === 'MAGICKMONKEY_GET_ACTIVE_AGENT_SESSION' ||
      message.type === 'MAGICKMONKEY_APPEND_AGENT_TURN')
  )
}

export async function handleWebInstallMessage(event: MessageEvent, data: WebInstallMessage): Promise<void> {
  const extensionVersion = getExtensionVersion()
  const reloadedPayload = {
    ok: false as const,
    installed: false,
    error: 'Extension was reloaded — refresh this page and try again.',
    extensionVersion,
  }

  try {
    if (!getRuntimeId()) {
      postWebInstallFailure(event, data, reloadedPayload)
      return
    }

    if (data.type === 'MAGICKMONKEY_GET_MODEL_PROFILES') {
      const result = await chrome.storage.local.get([MODEL_PROFILES_STORAGE_KEY, LOCALE_STORAGE_KEY])
      const raw = result[MODEL_PROFILES_STORAGE_KEY] as string | undefined
      const locale = resolveEffectiveBridgeLocale(result[LOCALE_STORAGE_KEY])
      postWebResponse(event, 'MAGICKMONKEY_GET_MODEL_PROFILES_PONG', data.requestId, {
        ok: true,
        installed: true,
        raw: stripSecretsFromModelProfilesJson(raw),
        locale,
        extensionVersion,
      })
      return
    }

    if (data.type === 'MAGICKMONKEY_SAVE_MODEL_PROFILES') {
      const storeJson = typeof data.payload?.storeJson === 'string' ? data.payload.storeJson : ''
      if (storeJson) {
        const current = await chrome.storage.local.get(MODEL_PROFILES_STORAGE_KEY)
        const merged = mergeWebModelProfilesPreservingSealedKeys(current[MODEL_PROFILES_STORAGE_KEY] as string | undefined, storeJson)
        if (merged) {
          await chrome.storage.local.set({ [MODEL_PROFILES_STORAGE_KEY]: merged })
        }
      }
      postWebResponse(event, 'MAGICKMONKEY_SAVE_MODEL_PROFILES_RESULT', data.requestId, {
        ok: true,
        installed: true,
        extensionVersion,
      })
      return
    }

    if (data.type === 'MAGICKMONKEY_GET_PILL_CONFIG') {
      const [result, shellEnabled] = await Promise.all([
        chrome.storage.local.get([AGENT_PILL_ENABLED_STORAGE_KEY, AGENT_INJECTED_DRAWER_STORAGE_KEY, LOCALE_STORAGE_KEY]),
        getShellGloballyEnabled(),
      ])
      const enabled = result[AGENT_PILL_ENABLED_STORAGE_KEY] !== false
      const injectedDrawerEnabled = result[AGENT_INJECTED_DRAWER_STORAGE_KEY] === true
      const locale = resolveEffectiveBridgeLocale(result[LOCALE_STORAGE_KEY])
      postWebResponse(event, 'MAGICKMONKEY_GET_PILL_CONFIG_PONG', data.requestId, {
        ok: true,
        installed: true,
        enabled,
        injectedDrawerEnabled,
        shellEnabled,
        locale,
        extensionVersion,
      })
      return
    }

    if (data.type === 'MAGICKMONKEY_SAVE_PILL_CONFIG') {
      const patch: Record<string, unknown> = {}
      if (typeof data.payload?.enabled === 'boolean') {
        patch[AGENT_PILL_ENABLED_STORAGE_KEY] = data.payload.enabled
      }
      if (typeof data.payload?.injectedDrawerEnabled === 'boolean') {
        patch[AGENT_INJECTED_DRAWER_STORAGE_KEY] = data.payload.injectedDrawerEnabled
      }
      if (Object.keys(patch).length > 0) {
        await chrome.storage.local.set(patch)
      }
      postWebResponse(event, 'MAGICKMONKEY_SAVE_PILL_CONFIG_RESULT', data.requestId, {
        ok: true,
        installed: true,
        extensionVersion,
      })
      return
    }

    if (data.type === 'MAGICKMONKEY_GET_ACTIVE_AGENT_SESSION') {
      const stored = await chrome.storage.local.get(EXT_CHAT_SESSIONS_KEY)
      const snapshot = extractActiveExtSessionSnapshot(stored[EXT_CHAT_SESSIONS_KEY])
      postWebResponse(event, 'MAGICKMONKEY_GET_ACTIVE_AGENT_SESSION_RESULT', data.requestId, {
        ok: true,
        installed: true,
        ...snapshot,
        extensionVersion,
      })
      return
    }

    if (data.type === 'MAGICKMONKEY_APPEND_AGENT_TURN') {
      const userText = typeof data.payload?.userText === 'string' ? data.payload.userText.trim() : ''
      const assistantText = typeof data.payload?.assistantText === 'string' ? data.payload.assistantText.trim() : ''
      if (userText || assistantText) {
        const stored = await chrome.storage.local.get(EXT_CHAT_SESSIONS_KEY)
        const rawStore = stored[EXT_CHAT_SESSIONS_KEY] as Partial<StoredExtSessionStore> | undefined
        const sessions: StoredExtChatSession[] = Array.isArray(rawStore?.sessions) ? [...rawStore!.sessions] : []
        const now = Date.now()
        let active = rawStore?.activeSessionId ? sessions.find((s) => s.id === rawStore.activeSessionId) : undefined
        if (!active) {
          const title = (userText || assistantText).replace(/\s+/g, ' ').slice(0, 42) || 'New chat'
          active = {
            id: typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : `sess_${now}`,
            title,
            messages: [],
            createdAt: now,
            updatedAt: now,
          }
          sessions.unshift(active)
        }
        if (userText) {
          active.messages.push({ id: `u_${now}_${Math.random().toString(36).slice(2, 7)}`, kind: 'user', text: userText, createdAt: now })
        }
        if (assistantText) {
          active.messages.push({ id: `a_${now + 1}_${Math.random().toString(36).slice(2, 7)}`, kind: 'assistant', text: assistantText, createdAt: now + 1 })
        }
        if ((!active.title || active.title === 'New chat') && userText) {
          active.title = userText.replace(/\s+/g, ' ').slice(0, 42)
        }
        active.updatedAt = now + 1
        await chrome.storage.local.set({
          [EXT_CHAT_SESSIONS_KEY]: {
            activeSessionId: active.id,
            sessions: sessions.filter((s) => Array.isArray(s.messages) && s.messages.length > 0).slice(0, 50),
          },
        })
      }
      postWebResponse(event, 'MAGICKMONKEY_APPEND_AGENT_TURN_RESULT', data.requestId, {
        ok: true,
        installed: true,
        extensionVersion,
      })
      return
    }

    if (data.type === 'MAGICKMONKEY_LIST_ACTIVE_MODELS') {
      try {
        const response = (await chrome.runtime.sendMessage({ type: 'AGENT_LLM_LIST_MODELS' })) as ShellResponse
        const models =
          response?.ok && 'agentLlmModels' in response && Array.isArray(response.agentLlmModels)
            ? response.agentLlmModels.map((m) => ({ id: m.id, name: m.displayName || m.id }))
            : []
        postWebResponse(event, 'MAGICKMONKEY_LIST_ACTIVE_MODELS_RESULT', data.requestId, {
          ok: response?.ok === true,
          installed: true,
          models,
          error: response?.ok === false ? response.error : undefined,
          extensionVersion,
        })
      } catch (err) {
        postWebResponse(event, 'MAGICKMONKEY_LIST_ACTIVE_MODELS_RESULT', data.requestId, {
          ok: false,
          installed: true,
          models: [],
          error: err instanceof Error ? err.message : 'Failed to list active channel models.',
          extensionVersion,
        })
      }
      return
    }

    if (data.type === 'MAGICKMONKEY_OPEN_AGENT_SIDEPANEL') {
      try {
        const response = (await chrome.runtime.sendMessage({ type: 'OPEN_SIDE_PANEL' })) as ShellResponse
        postWebResponse(event, 'MAGICKMONKEY_OPEN_AGENT_SIDEPANEL_RESULT', data.requestId, {
          ok: response?.ok !== false,
          installed: true,
          error: response?.ok === false ? response.error : undefined,
          extensionVersion,
        })
      } catch (err) {
        postWebResponse(event, 'MAGICKMONKEY_OPEN_AGENT_SIDEPANEL_RESULT', data.requestId, {
          ok: false,
          installed: true,
          error: err instanceof Error ? err.message : 'Failed to open side panel.',
          extensionVersion,
        })
      }
      return
    }

    const payload = data.payload ?? {}
    const baseUrl = typeof payload.baseUrl === 'string' ? normalizeBaseUrl(payload.baseUrl) : event.origin
    const scriptKey = typeof payload.scriptKey === 'string' ? payload.scriptKey.trim() : ''

    if (!isSameOriginBaseUrl(baseUrl, event.origin)) {
      postWebInstallFailure(event, data, {
        ok: false,
        installed: true,
        error: 'Server URL must match current page origin.',
        extensionVersion,
      })
      return
    }

    if (data.type === 'MAGICKMONKEY_EXTENSION_PING') {
      const connected = scriptKey ? await isServiceConnected(baseUrl, scriptKey) : false
      postWebResponse(event, 'MAGICKMONKEY_EXTENSION_PONG', data.requestId, {
        ok: true,
        installed: true,
        connected,
        extensionVersion,
      })
      return
    }

    if (!scriptKey) {
      postWebResponse(event, 'MAGICKMONKEY_CONNECT_EXTENSION_RESULT', data.requestId, {
        ok: false,
        installed: true,
        error: 'Missing Script Key.',
        extensionVersion,
      })
      return
    }

    const response = (await chrome.runtime.sendMessage({
      type: 'WEB_CONNECT_EXTENSION',
      details: {
        baseUrl,
        scriptKey,
      },
    })) as ShellResponse
    postWebResponse(event, 'MAGICKMONKEY_CONNECT_EXTENSION_RESULT', data.requestId, {
      ok: response?.ok === true,
      installed: true,
      connected: response?.ok === true,
      error: response?.ok === false ? response.error : undefined,
      extensionVersion,
    })
  } catch (error) {
    if (isExtensionContextInvalidated(error)) {
      postWebInstallFailure(event, data, reloadedPayload)
      return
    }
    postWebInstallFailure(event, data, {
      ok: false,
      installed: true,
      error: error instanceof Error ? error.message : String(error),
      extensionVersion,
    })
  }
}
