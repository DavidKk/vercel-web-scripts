import { MODEL_PROFILES_STORAGE_KEY } from '@shared/agent/model-profiles'
import { AGENT_INJECTED_DRAWER_STORAGE_KEY, AGENT_PILL_ENABLED_STORAGE_KEY } from '@shared/agent/web-storage-client'

import { ensureExtensionServicesState, getShellGloballyEnabled } from '../shared/extension-storage'
import type { ShellResponse } from '../shared/messages'
import { mergeWebModelProfilesPreservingSealedKeys, stripSecretsFromModelProfilesJson } from '../shared/model-profiles-vault'
import { WEB_MESSAGE_SOURCE, WEB_RESPONSE_SOURCE } from './constants'
import { getExtensionVersion, getRuntimeId, isExtensionContextInvalidated } from './extension-context'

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
  window.postMessage({ source: WEB_RESPONSE_SOURCE, type, requestId, payload }, event.origin)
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
    message.source === WEB_MESSAGE_SOURCE &&
    (message.type === 'MAGICKMONKEY_EXTENSION_PING' ||
      message.type === 'MAGICKMONKEY_CONNECT_EXTENSION' ||
      message.type === 'MAGICKMONKEY_GET_MODEL_PROFILES' ||
      message.type === 'MAGICKMONKEY_SAVE_MODEL_PROFILES' ||
      message.type === 'MAGICKMONKEY_GET_PILL_CONFIG' ||
      message.type === 'MAGICKMONKEY_SAVE_PILL_CONFIG' ||
      message.type === 'MAGICKMONKEY_OPEN_AGENT_SIDEPANEL')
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
      const result = await chrome.storage.local.get(MODEL_PROFILES_STORAGE_KEY)
      const raw = result[MODEL_PROFILES_STORAGE_KEY] as string | undefined
      postWebResponse(event, 'MAGICKMONKEY_GET_MODEL_PROFILES_PONG', data.requestId, {
        ok: true,
        installed: true,
        raw: stripSecretsFromModelProfilesJson(raw),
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
      const [result, shellEnabled] = await Promise.all([chrome.storage.local.get([AGENT_PILL_ENABLED_STORAGE_KEY, AGENT_INJECTED_DRAWER_STORAGE_KEY]), getShellGloballyEnabled()])
      const enabled = result[AGENT_PILL_ENABLED_STORAGE_KEY] !== false
      const injectedDrawerEnabled = result[AGENT_INJECTED_DRAWER_STORAGE_KEY] === true
      postWebResponse(event, 'MAGICKMONKEY_GET_PILL_CONFIG_PONG', data.requestId, {
        ok: true,
        installed: true,
        enabled,
        injectedDrawerEnabled,
        shellEnabled,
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
