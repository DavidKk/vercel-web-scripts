/**
 * GM_* APIs on the page (MAIN world). Storage and XHR are delegated to the isolated content-script bridge.
 */

import { gmLogger, permissionLogger } from '@ext/shared/logger'
import { setCachedShellLogOutputMode } from '@ext/shared/shell-log-output-cache'
import { appendAdoptedStyles } from '@shared/adopted-page-styles'
import type { GME_AskModelRequest, GME_AskModelResult, GME_SiteAdapterCheckOptions, GME_SiteAdapterCheckResult } from '@shared/agent/small-model-judge'
import { getPageScriptNonce, isTrustedTypesAssignmentError, requestExtensionUserScriptExecute } from '@shared/csp-script-executor'
import { LEGACY_AUTO_UPDATE_SCRIPT_KEY, SHELL_LOG_PERSIST_ENABLED_KEY, SHELL_NETWORK_ENABLED_KEY } from '@shared/launcher-constants'
import type { ScriptPermissionRequest } from '@shared/script-permission'
import { normalizePermissionNetworkHost } from '@shared/script-permission'
import { normalizeShellLogOutputMode, SHELL_LOG_OUTPUT_MODE_KEY } from '@shared/shell-log-output'
import type { GME_EnsureSecretOptions, GME_FillSecretOptions, GME_FillSecretResult, GME_FillSecretTarget, GME_VaultSecretResult } from '@shared/vault/vault-types'
import { readBoundProxyTargetProperty } from '@shared/with-global-sandbox'

import type { GMApi, GMRequestDetails, GMResponse, GMValue } from './gm-types'
import { sendPageBridgeRequest, setPageBridgeToken } from './page-bridge-client'
import { isPagePermissionAllowed, rememberPagePermissionAllow } from './page-permission-allow-cache'
import { ensureScriptPermission, getActiveScriptPermissionContext, isScriptPermissionEnforced, ScriptPermissionDeniedError } from './script-permission-scope'

const STORAGE_CHANGED_EVENT = 'vws-gm-storage-changed'
const BRIDGE_MESSAGE_SOURCE = 'vws-extension-bridge'
const XHR_CALLBACK_KEYS = new Set(['onabort', 'onerror', 'onload', 'onloadend', 'onloadstart', 'onprogress', 'onreadystatechange', 'ontimeout'])

const changeListeners = new Map<string, Map<string, (name: string, oldValue: GMValue, newValue: GMValue) => void>>()
let listenerSeq = 0
let activeGmScope: string | null = null
const GM_GLOBAL_KEYS = new Set<string>([SHELL_NETWORK_ENABLED_KEY, SHELL_LOG_PERSIST_ENABLED_KEY, SHELL_LOG_OUTPUT_MODE_KEY, LEGACY_AUTO_UPDATE_SCRIPT_KEY])

interface TrustedScriptPolicyLike {
  createScript(input: string): unknown
}

interface TrustedTypesFactoryWithScript {
  createPolicy?: (name: string, rules: { createScript: (input: string) => string }) => TrustedScriptPolicyLike
  defaultPolicy?: { createScript?: (input: string) => unknown } | null
}

let cachedTrustedScriptPolicy: TrustedScriptPolicyLike | null | undefined

function tryCreateTrustedScriptValue(code: string): unknown {
  if (typeof window === 'undefined') return code
  if (cachedTrustedScriptPolicy === undefined) {
    cachedTrustedScriptPolicy = null
    const factory = (window as Window & { trustedTypes?: TrustedTypesFactoryWithScript }).trustedTypes
    if (factory?.createPolicy) {
      try {
        cachedTrustedScriptPolicy = factory.createPolicy('vwsTrustedScript', { createScript: (input: string) => input })
      } catch {
        if (typeof factory.defaultPolicy?.createScript === 'function') {
          const def = factory.defaultPolicy
          cachedTrustedScriptPolicy = { createScript: (input: string) => def.createScript!(input) }
        }
      }
    }
  }
  if (cachedTrustedScriptPolicy) {
    try {
      return cachedTrustedScriptPolicy.createScript(code)
    } catch {
      return code
    }
  }
  return code
}

/**
 * Set GM namespace for the current launcher execution (`{gmScope}_{key}` in storage).
 * @param gmScope Scope prefix or null for legacy unscoped keys
 */
export function setActiveGmScope(gmScope: string | null): void {
  activeGmScope = gmScope?.trim() ? gmScope.trim() : null
}

/** Set once from bootstrap payload (content script → page launcher). */
export function setGmBridgeToken(token: string): void {
  setPageBridgeToken(token)
}

function physicalGmKey(key: string): string {
  if (GM_GLOBAL_KEYS.has(key)) {
    return key
  }
  if (!activeGmScope) {
    return key
  }
  const prefix = `${activeGmScope}_`
  return key.startsWith(prefix) ? key : `${prefix}${key}`
}

function logicalGmKeys(): string[] {
  const store = getStore()
  if (!activeGmScope) {
    return Object.keys(store)
  }
  const prefix = `${activeGmScope}_`
  const keys = new Set<string>()
  for (const key of Object.keys(store)) {
    if (key.startsWith(prefix)) {
      keys.add(key.slice(prefix.length))
      continue
    }
    if (GM_GLOBAL_KEYS.has(key)) {
      keys.add(key)
    }
  }
  return [...keys]
}

function getStore(): Record<string, GMValue> {
  if (!window.__VWS_GM_STORE__) {
    window.__VWS_GM_STORE__ = {}
  }
  return window.__VWS_GM_STORE__
}

function sendRequest<T>(method: string, args: unknown[], timeoutMs?: number): Promise<T> {
  return sendPageBridgeRequest<T>(method, args, timeoutMs)
}

function handleStorageChanged(payload: unknown): void {
  if (!payload || typeof payload !== 'object') {
    return
  }
  const { key, oldValue, newValue } = payload as { key?: unknown; oldValue?: GMValue; newValue?: GMValue }
  if (typeof key !== 'string') {
    return
  }
  const store = getStore()
  const logicalKey = activeGmScope && key.startsWith(`${activeGmScope}_`) ? key.slice(activeGmScope.length + 1) : key
  if (newValue === undefined) {
    delete store[key]
  } else {
    store[key] = newValue
  }
  if (logicalKey === SHELL_LOG_OUTPUT_MODE_KEY) {
    setCachedShellLogOutputMode(normalizeShellLogOutputMode(newValue))
  }
  notifyValueChange(logicalKey, oldValue, newValue)
}

function notifyValueChange(key: string, oldValue: GMValue, newValue: GMValue): void {
  const listeners = changeListeners.get(key)
  if (!listeners) {
    return
  }
  for (const fn of listeners.values()) {
    try {
      fn(key, oldValue, newValue)
    } catch {
      // ignore listener errors
    }
  }
}

function sanitizeXhrDetails(details: GMRequestDetails): Record<string, unknown> {
  const payload: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(details)) {
    if (XHR_CALLBACK_KEYS.has(key) || typeof value === 'function') {
      continue
    }
    payload[key] = value
  }
  return payload
}

function buildXhrPermissionRequest(details: GMRequestDetails, context: ReturnType<typeof getActiveScriptPermissionContext>): ScriptPermissionRequest | undefined {
  if (!context) {
    return undefined
  }
  const networkResource = normalizePermissionNetworkHost(String(details.url ?? ''))
  if (!networkResource) {
    return undefined
  }
  return {
    ...context,
    capability: 'network',
    resource: networkResource,
  }
}

function buildCapturePermissionRequest(context: ReturnType<typeof getActiveScriptPermissionContext>): ScriptPermissionRequest | undefined {
  if (!context) {
    return undefined
  }
  const resource = normalizePermissionNetworkHost(location.href)
  if (!resource) {
    return undefined
  }
  return {
    ...context,
    capability: 'capture-screenshot',
    resource,
  }
}

function dataUrlToBlob(dataUrl: string): Blob {
  const comma = dataUrl.indexOf(',')
  if (comma < 0) {
    throw new Error('Invalid capture data URL')
  }
  const header = dataUrl.slice(0, comma)
  const base64 = dataUrl.slice(comma + 1)
  const mime = header.match(/:(.*?);/)?.[1] ?? 'image/png'
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  return new Blob([bytes], { type: mime })
}

function createUnsafeWindowGate(): Window {
  type AccessState = 'idle' | 'pending' | 'granted' | 'denied'
  let state: AccessState = 'idle'

  const denyAccess = (): never => {
    throw new ScriptPermissionDeniedError('unsafe-window access denied')
  }

  const ensureAccess = (): void => {
    if (!isScriptPermissionEnforced()) {
      return
    }
    if (state === 'granted') {
      return
    }
    if (state === 'denied') {
      denyAccess()
    }
    if (state === 'pending') {
      throw new ScriptPermissionDeniedError('unsafe-window permission pending — retry after granting')
    }
    const request = (() => {
      const ctx = getActiveScriptPermissionContext()
      if (!ctx) {
        return null
      }
      return { ...ctx, capability: 'unsafe-window' as const, resource: '*' }
    })()
    if (!request) {
      throw new ScriptPermissionDeniedError('No active script permission context')
    }
    if (isPagePermissionAllowed(request)) {
      permissionLogger.debug('unsafeWindow:page-cached-allow', {
        file: request.file,
        capability: request.capability,
        resource: request.resource,
        scriptKey: request.scriptKey,
      })
      state = 'granted'
      return
    }
    state = 'pending'
    permissionLogger.info('unsafeWindow:request', {
      file: request.file,
      capability: request.capability,
      resource: request.resource,
      scriptKey: request.scriptKey,
    })
    void sendPageBridgeRequest<boolean>('permission', [request], 5 * 60 * 1000).then((allowed) => {
      state = allowed ? 'granted' : 'denied'
      if (allowed) {
        rememberPagePermissionAllow(request)
      }
      permissionLogger.info('unsafeWindow:result', { file: request.file, allowed })
      if (!allowed) {
        gmLogger.warn('unsafeWindow denied by user or policy')
      }
    })
    throw new ScriptPermissionDeniedError('unsafe-window permission required')
  }

  return new Proxy(window, {
    get(target, prop) {
      if (!isScriptPermissionEnforced() || state === 'granted') {
        return readBoundProxyTargetProperty(target, prop)
      }
      ensureAccess()
      return readBoundProxyTargetProperty(target, prop)
    },
    set(target, prop, value) {
      if (!isScriptPermissionEnforced() || state === 'granted') {
        return Reflect.set(target, prop, value, target)
      }
      ensureAccess()
      return Reflect.set(target, prop, value, target)
    },
  })
}

function isBlobLike(value: unknown): value is Blob {
  return typeof value === 'object' && value !== null && typeof (value as Blob).size === 'number' && typeof (value as Blob).slice === 'function'
}

function triggerBrowserDownload(url: string, filename: string): void {
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.rel = 'noopener'
  anchor.style.display = 'none'
  document.documentElement.appendChild(anchor)
  anchor.click()
  anchor.remove()
}

function buildXhrResponse(
  res: { status: number; statusText?: string; responseText: string; responseHeaders?: string; finalUrl?: string },
  responseType?: GMRequestDetails['responseType']
): GMResponse {
  let response: unknown = res.responseText
  if (responseType === 'json') {
    try {
      response = res.responseText ? JSON.parse(res.responseText) : null
    } catch {
      response = null
    }
  }
  return {
    finalUrl: res.finalUrl,
    readyState: 4,
    response,
    responseText: res.responseText,
    responseXML: null,
    status: res.status,
    statusText: res.statusText ?? '',
    responseHeaders: res.responseHeaders,
  }
}

window.addEventListener('vws-gm-storage-changed', ((event: CustomEvent<{ key: string; oldValue: GMValue; newValue: GMValue }>) => {
  handleStorageChanged(event.detail)
}) as EventListener)

window.addEventListener('message', (event: MessageEvent) => {
  if (event.source !== window || !event.data || typeof event.data !== 'object') {
    return
  }
  const { source, type, payload } = event.data as { source?: unknown; type?: unknown; payload?: unknown }
  if (source !== BRIDGE_MESSAGE_SOURCE) {
    return
  }
  if (type === STORAGE_CHANGED_EVENT) {
    handleStorageChanged(payload)
  }
})

/**
 * Install GM_* on globalThis for preset / remote scripts.
 * @returns GMApi reference (same objects as on globalThis)
 */
export function installGmApiOnPage(): GMApi {
  const store = getStore()
  const menuCommands = ((window as unknown as { __VWS_MENU_COMMANDS__?: Map<string, () => void> }).__VWS_MENU_COMMANDS__ ??= new Map())

  const api: GMApi = {
    GM_getValue<T = GMValue>(key: string, defaultValue?: T): T {
      const physical = physicalGmKey(key)
      if (physical in store) {
        return store[physical] as T
      }
      if (!activeGmScope && key in store) {
        return store[key] as T
      }
      return defaultValue as T
    },
    GM_setValue(key: string, value: GMValue): void {
      const physical = physicalGmKey(key)
      const oldValue = store[physical]
      store[physical] = value
      void sendRequest('setValue', [physical, value]).catch((e) => {
        gmLogger.error('setValue failed:', e)
      })
      notifyValueChange(key, oldValue, value)
    },
    GM_deleteValue(key: string): void {
      const physical = physicalGmKey(key)
      const oldValue = store[physical]
      delete store[physical]
      void sendRequest('deleteValue', [physical]).catch((e) => {
        gmLogger.error('deleteValue failed:', e)
      })
      notifyValueChange(key, oldValue, undefined)
    },
    GM_listValues(): string[] {
      return logicalGmKeys()
    },
    GM_setValues(values: Record<string, GMValue>): void {
      for (const [key, value] of Object.entries(values)) {
        api.GM_setValue(key, value)
      }
    },
    GM_getValues(keys: string[] | Record<string, GMValue>): Record<string, GMValue> {
      const result: Record<string, GMValue> = {}
      const entries = Array.isArray(keys) ? keys.map((key) => [key, undefined] as const) : Object.entries(keys)
      for (const [key, defaultValue] of entries) {
        result[key] = api.GM_getValue(key, defaultValue)
      }
      return result
    },
    GM_deleteValues(keys: string[]): void {
      for (const key of keys) {
        api.GM_deleteValue(key)
      }
    },
    GM_addValueChangeListener(name: string, listener: (n: string, o: GMValue, v: GMValue) => void): string {
      const id = `l${++listenerSeq}`
      if (!changeListeners.has(name)) {
        changeListeners.set(name, new Map())
      }
      changeListeners.get(name)!.set(id, listener)
      return id
    },
    GM_removeValueChangeListener(listenerId: string): void {
      for (const listeners of changeListeners.values()) {
        listeners.delete(listenerId)
      }
    },
    GM_xmlhttpRequest(details: GMRequestDetails): void {
      const { onload, onerror, onprogress, onreadystatechange, ontimeout, onabort } = details
      void onprogress
      const enforced = isScriptPermissionEnforced()
      const permissionContext = enforced ? getActiveScriptPermissionContext() : null
      const xhrPayload = sanitizeXhrDetails(details)
      const permissionRequest = enforced ? buildXhrPermissionRequest(details, permissionContext) : undefined
      void (async () => {
        try {
          if (enforced) {
            if (!permissionRequest) {
              throw new ScriptPermissionDeniedError('Invalid request URL for network permission')
            }
            await ensureScriptPermission('network', permissionRequest.resource, permissionContext)
          }
          const res = await sendRequest<{ status: number; statusText?: string; responseText: string; responseHeaders?: string; finalUrl?: string }>('xhr', [
            xhrPayload,
            permissionRequest,
          ])
          const response = buildXhrResponse(res, details.responseType)
          onreadystatechange?.(response)
          onload?.(response)
        } catch (err) {
          if (err instanceof ScriptPermissionDeniedError) {
            onerror?.(err)
            return
          }
          if (err instanceof Error && err.name === 'AbortError') {
            ontimeout?.(err)
            return
          }
          onabort?.(err)
          onerror?.(err)
        }
      })()
    },
    GM_registerMenuCommand(caption: string, onClick: () => void): string {
      gmLogger.debug('Menu registered:', caption)
      const id = `menu-${++listenerSeq}`
      menuCommands.set(id, onClick)
      return id
    },
    GM_unregisterMenuCommand(menuCmdId: string | number): void {
      menuCommands.delete(String(menuCmdId))
    },
    GM_addElement(parentOrTagName: Node | string, tagNameOrAttributes?: string | Record<string, unknown>, maybeAttributes?: Record<string, unknown>): HTMLElement {
      let parentNode: Node | null
      let tagName: string
      let attributes: Record<string, unknown>
      if (typeof parentOrTagName === 'string') {
        tagName = parentOrTagName
        attributes = tagNameOrAttributes && typeof tagNameOrAttributes === 'object' ? tagNameOrAttributes : {}
        parentNode = document.head || document.documentElement
      } else {
        parentNode = parentOrTagName || document.head || document.documentElement
        tagName = typeof tagNameOrAttributes === 'string' ? tagNameOrAttributes : 'div'
        attributes = maybeAttributes && typeof maybeAttributes === 'object' ? maybeAttributes : {}
      }

      const el = document.createElement(tagName)
      const isScript = tagName.toLowerCase() === 'script'
      let inlineScriptCode: string | null = null

      for (const [key, value] of Object.entries(attributes)) {
        if (key === 'textContent') {
          if (isScript) {
            inlineScriptCode = String(value ?? '')
          } else {
            el.textContent = String(value ?? '')
          }
        } else if (key in el) {
          try {
            ;(el as unknown as Record<string, unknown>)[key] = value
          } catch {
            if (value !== undefined && value !== null) {
              el.setAttribute(key, String(value))
            }
          }
        } else if (value !== undefined && value !== null) {
          el.setAttribute(key, String(value))
        }
      }

      if (isScript && inlineScriptCode !== null) {
        const scriptEl = el as HTMLScriptElement
        if (!scriptEl.nonce) {
          const nonce = getPageScriptNonce()
          if (nonce) scriptEl.nonce = nonce
        }
        try {
          try {
            scriptEl.textContent = inlineScriptCode
          } catch (err) {
            if (!isTrustedTypesAssignmentError(err)) {
              throw err
            }
            scriptEl.textContent = tryCreateTrustedScriptValue(inlineScriptCode) as string
          }
          parentNode?.appendChild(scriptEl)
          return scriptEl
        } catch (err) {
          if (isTrustedTypesAssignmentError(err)) {
            void requestExtensionUserScriptExecute({ mode: 'global', withBody: inlineScriptCode }).catch(() => undefined)
            return scriptEl
          }
          throw err
        }
      }

      parentNode?.appendChild(el)
      return el
    },
    GM_addStyle(css: string): HTMLStyleElement {
      const adopted = appendAdoptedStyles(document, css)
      if (adopted) {
        return document.createElement('style')
      }
      const style = document.createElement('style')
      style.textContent = css
      document.head.appendChild(style)
      return style
    },
    GM_log(...messages: unknown[]): void {
      gmLogger.info(...messages)
    },
    GM_notification(details: string | { text?: string; title?: string; timeout?: number; onclick?: () => void }, ondone?: () => void): void {
      const text = typeof details === 'string' ? details : details.text || details.title || ''
      gmLogger.info('Notification:', text)
      if (ondone) {
        const timeout = typeof details === 'string' ? 0 : details.timeout || 0
        setTimeout(ondone, timeout)
      }
    },
    GM_openInTab(url: string): Window | null {
      void (async () => {
        try {
          if (isScriptPermissionEnforced()) {
            const permissionContext = getActiveScriptPermissionContext()
            const tabResource = normalizePermissionNetworkHost(url)
            if (!tabResource) {
              throw new ScriptPermissionDeniedError('Invalid URL for open-tab permission')
            }
            await ensureScriptPermission('open-tab', tabResource, permissionContext)
          }
          window.open(url, '_blank', 'noopener,noreferrer')
        } catch (error) {
          gmLogger.warn('openInTab denied:', error)
        }
      })()
      return null
    },
    GM_setClipboard(data: string | Blob, _info?: unknown, cb?: () => void): void {
      void (async () => {
        try {
          if (isScriptPermissionEnforced()) {
            const permissionContext = getActiveScriptPermissionContext()
            await ensureScriptPermission('clipboard-write', '*', permissionContext)
          }
          if (isBlobLike(data)) {
            if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) {
              throw new Error('Image clipboard write is not supported in this browser')
            }
            const type = data.type || 'image/png'
            await navigator.clipboard.write([new ClipboardItem({ [type]: data })])
          } else {
            const write = navigator.clipboard?.writeText(data) ?? Promise.resolve()
            await write
          }
          cb?.()
        } catch (error) {
          gmLogger.error('setClipboard failed:', error)
        }
      })()
    },
    async GM_captureVisibleTab(options?: { format?: 'png' | 'jpeg'; quality?: number }): Promise<Blob> {
      const enforced = isScriptPermissionEnforced()
      const permissionContext = enforced ? getActiveScriptPermissionContext() : null
      const permissionRequest = enforced ? buildCapturePermissionRequest(permissionContext) : undefined
      if (enforced) {
        if (!permissionRequest) {
          throw new ScriptPermissionDeniedError('Invalid page URL for capture-screenshot permission')
        }
        await ensureScriptPermission('capture-screenshot', permissionRequest.resource, permissionContext)
      }
      const dataUrl = await sendRequest<string>('captureScreenshot', [options ?? {}, permissionRequest], 60_000)
      return dataUrlToBlob(dataUrl)
    },
    GM_download(
      details:
        | string
        | {
            url: string | Blob | File
            name?: string
            onerror?: (error: { error: string }) => void
            onload?: () => void
          },
      name?: string
    ): { abort: () => void } {
      const permissionContext = getActiveScriptPermissionContext()
      let aborted = false
      void (async () => {
        try {
          if (typeof details === 'string') {
            if (isScriptPermissionEnforced()) {
              const resource = normalizePermissionNetworkHost(details)
              if (!resource) {
                throw new ScriptPermissionDeniedError('Invalid URL for download permission')
              }
              await ensureScriptPermission('download', resource, permissionContext)
            }
            if (aborted) {
              return
            }
            triggerBrowserDownload(details, name ?? 'download')
            return
          }
          if (isBlobLike(details.url)) {
            if (isScriptPermissionEnforced()) {
              await ensureScriptPermission('download', '*', permissionContext)
            }
            if (aborted) {
              return
            }
            const blobUrl = URL.createObjectURL(details.url)
            triggerBrowserDownload(blobUrl, details.name ?? name ?? 'download')
            URL.revokeObjectURL(blobUrl)
            details.onload?.()
            return
          }
          if (isScriptPermissionEnforced()) {
            const resource = normalizePermissionNetworkHost(details.url)
            if (!resource) {
              throw new ScriptPermissionDeniedError('Invalid URL for download permission')
            }
            await ensureScriptPermission('download', resource, permissionContext)
          }
          if (aborted) {
            return
          }
          triggerBrowserDownload(details.url, details.name ?? name ?? 'download')
          details.onload?.()
        } catch (error) {
          if (typeof details !== 'string') {
            details.onerror?.({ error: error instanceof Error ? error.message : String(error) })
          } else {
            gmLogger.error('download failed:', error)
          }
        }
      })()
      return {
        abort: () => {
          aborted = true
        },
      }
    },
    GM_info: {
      script: {
        name: 'Magky Chrome Extension',
        version: window.__VWS_PAGE_CONFIG__?.extensionVersion ?? '0.0.0',
        description: 'Chrome shell for Magky preset',
      },
      scriptHandler: 'Magky',
      isIncognito: window.__VWS_PAGE_CONFIG__?.incognito === true,
    },
    unsafeWindow: createUnsafeWindowGate(),
  }

  const g = globalThis as Record<string, unknown>
  for (const [key, value] of Object.entries(api)) {
    g[key] = value
  }

  /**
   * Open MagickMonkey Agent side panel via the extension bridge.
   * Prefer keyboard shortcut (⌘⇧M / Ctrl+Shift+M) when Chrome drops the user gesture.
   */
  g.GME_openAgentSidePanel = async (): Promise<void> => {
    await sendRequest('openSidePanel', [])
  }

  /**
   * Authenticated `GME_requestAgent` / `GME_reportProbeStatus` backed by the per-page private `bridgeToken`
   * so arbitrary same-origin page JS cannot spoof `window.postMessage` wake signals.
   */
  g.GME_requestAgent = async (request: Record<string, unknown>): Promise<unknown> => {
    const mode = typeof request?.mode === 'string' ? request.mode : 'materialize'
    if (mode !== 'always_agent') {
      await new Promise((resolve) => setTimeout(resolve, 250))
      const ds = typeof document !== 'undefined' ? document.documentElement?.dataset : undefined
      if (ds && Object.entries(ds).some(([k, v]) => v === '1' && (k === 'fastSkip' || /adapted/i.test(k)))) {
        return { ok: false, decision: 'cooldown', message: 'Skipped wake: sibling site adapter already marked page as adapted.' }
      }
    }
    return sendRequest('requestAgentWake', [request])
  }
  g.GME_reportProbeStatus = (reason: string, detail?: Record<string, unknown>, script?: string): void => {
    void sendRequest('reportProbeNote', [reason, detail, script]).catch(() => undefined)
  }

  /**
   * Privileged userscript-only primitives (`GME_hasSiteAdapter`, `GME_askModel`, `GME_askSmallModel`).
   * Handed off ONCE to the Magky preset runtime (`with(global)` userscript sandbox) and deleted from `window`
   * so untrusted host-webpage JavaScript cannot access them or spend model quota.
   */
  const bridgeHasSiteAdapter = async (options?: GME_SiteAdapterCheckOptions): Promise<GME_SiteAdapterCheckResult> => {
    const ds = typeof document !== 'undefined' ? document.documentElement?.dataset : undefined
    if (ds) {
      const capSlug = options?.capabilityKey ? options.capabilityKey.replace(/[^A-Za-z0-9]/g, '').toLowerCase() : ''
      const hasDatasetMarker = Object.entries(ds).some(([k, v]) => {
        if (v !== '1') return false
        if (k === 'fastSkip') return true
        const lower = k.toLowerCase()
        if (!/adapted/.test(lower)) return false
        return !capSlug || lower.includes(capSlug)
      })
      if (hasDatasetMarker) {
        return { ok: true, adapted: true, matchedCount: 1 }
      }
    }
    const ctx = getActiveScriptPermissionContext()
    const excludeFiles = [...(options?.excludeFiles ?? []), ...(ctx?.file ? [ctx.file] : [])]
    return sendRequest<GME_SiteAdapterCheckResult>('hasSiteAdapter', [{ ...options, ...(excludeFiles.length > 0 ? { excludeFiles } : {}) }])
  }

  const bridgeAskModel = async <T = Record<string, unknown>>(request: GME_AskModelRequest): Promise<GME_AskModelResult<T>> => {
    const ctx = getActiveScriptPermissionContext()
    const capturePermission = request?.image === 'viewport' ? buildCapturePermissionRequest(ctx) : undefined
    return sendRequest<GME_AskModelResult<T>>('askScriptModel', [request, ctx?.file, capturePermission], 28_000)
  }

  const stampDomTargetToSelector = (target: string | HTMLElement | undefined): string | undefined => {
    if (!target) return undefined
    if (typeof target === 'string') return target.trim() || undefined
    if (typeof HTMLElement !== 'undefined' && target instanceof HTMLElement) {
      const token = `v_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
      target.setAttribute('data-magky-vault-target', token)
      return `[data-magky-vault-target="${token}"]`
    }
    return undefined
  }

  const buildVaultPermissionRequest = (secretKey: string): ScriptPermissionRequest | undefined => {
    const ctx = getActiveScriptPermissionContext()
    if (!ctx) return undefined
    return {
      scriptKey: ctx.scriptKey,
      file: ctx.file,
      contentHash: ctx.contentHash,
      capability: 'vault',
      resource: secretKey.trim(),
    }
  }

  const bridgeGetSecret = async (secretKey: string): Promise<GME_VaultSecretResult> => {
    const key = typeof secretKey === 'string' ? secretKey.trim() : ''
    if (!key) {
      throw new Error('GME_getSecret requires a non-empty secret key.')
    }
    return sendRequest<GME_VaultSecretResult>('vaultGetSecret', [key, buildVaultPermissionRequest(key)], 190_000)
  }

  const bridgeEnsureSecret = async (secretKey: string, options?: GME_EnsureSecretOptions): Promise<GME_VaultSecretResult> => {
    const key = typeof secretKey === 'string' ? secretKey.trim() : ''
    if (!key) {
      throw new Error('GME_ensureSecret requires a non-empty secret key.')
    }
    return sendRequest<GME_VaultSecretResult>('vaultEnsureSecret', [key, options, buildVaultPermissionRequest(key)], 190_000)
  }

  const bridgeFillSecret = async (target: GME_FillSecretTarget, secretKey: string, options?: GME_FillSecretOptions): Promise<GME_FillSecretResult> => {
    const key = typeof secretKey === 'string' ? secretKey.trim() : ''
    if (!key) {
      return { ok: false, filled: [], error: 'GME_fillSecret requires a non-empty secret key.' }
    }
    const isSingle = typeof target === 'string' || (typeof HTMLElement !== 'undefined' && target instanceof HTMLElement)
    const descriptor = isSingle
      ? {
          singleSelector: stampDomTargetToSelector(target as string | HTMLElement),
          singleField: options?.field === 'username' ? 'username' : 'value',
        }
      : {
          usernameSelector: stampDomTargetToSelector((target as { username?: string | HTMLElement })?.username),
          passwordSelector: stampDomTargetToSelector((target as { password?: string | HTMLElement })?.password),
          valueSelector: stampDomTargetToSelector((target as { value?: string | HTMLElement })?.value),
        }
    return sendRequest<GME_FillSecretResult>('vaultFillSecret', [descriptor, key, buildVaultPermissionRequest(key)], 190_000)
  }

  Object.defineProperty(g, '__VWS_CONSUME_PRIVILEGED_SCRIPT_APIS__', {
    configurable: true,
    enumerable: false,
    writable: false,
    value: () => {
      try {
        delete g.__VWS_CONSUME_PRIVILEGED_SCRIPT_APIS__
      } catch {
        // Ignore non-configurable fallback
      }
      return {
        GME_hasSiteAdapter: bridgeHasSiteAdapter,
        GME_askModel: bridgeAskModel,
        GME_askSmallModel: bridgeAskModel,
        GME_getSecret: bridgeGetSecret,
        GME_ensureSecret: bridgeEnsureSecret,
        GME_fillSecret: bridgeFillSecret,
      }
    },
  })

  return api
}
