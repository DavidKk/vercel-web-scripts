/**
 * Client storage and extension bridge synchronization for model channel profiles in Web UI.
 */

import { MODEL_PROFILES_STORAGE_KEY, parseModelProfiles, serializeModelProfiles } from './model-profiles'
import type { ModelChannelStore } from './types'

const WEB_MESSAGE_SOURCE = 'MAGICKMONKEY_WEB_PAGE'
const WEB_RESPONSE_SOURCE = 'MAGICKMONKEY_EXTENSION'
const PROFILES_CHANGED_EVENT = 'vws-model-profiles-changed'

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
    window.postMessage(
      {
        source: WEB_MESSAGE_SOURCE,
        type: 'MAGICKMONKEY_OPEN_AGENT_SIDEPANEL',
        requestId,
        payload: {},
      },
      window.location.origin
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
        payload?: { ok?: boolean; raw?: string | null }
      }

      if (data.source === WEB_RESPONSE_SOURCE && data.type === 'MAGICKMONKEY_GET_MODEL_PROFILES_PONG' && data.requestId === requestId) {
        if (timer) clearTimeout(timer)
        window.removeEventListener('message', onMessage)
        resolve(data.payload?.raw ?? null)
      }
    }

    window.addEventListener('message', onMessage)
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
      window.removeEventListener('message', onMessage)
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
        window.removeEventListener('message', onMessage)
        resolve(data.payload?.ok === true)
      }
    }

    window.addEventListener('message', onMessage)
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
      window.removeEventListener('message', onMessage)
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

  void sendExtensionSaveModelProfiles(serialized)

  window.dispatchEvent(new CustomEvent(PROFILES_CHANGED_EVENT, { detail: store }))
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

  window.addEventListener(PROFILES_CHANGED_EVENT, handleCustomEvent)
  window.addEventListener('storage', handleStorageEvent)

  return () => {
    window.removeEventListener(PROFILES_CHANGED_EVENT, handleCustomEvent)
    window.removeEventListener('storage', handleStorageEvent)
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
