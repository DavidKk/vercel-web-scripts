import { defaultDevelopModeForBaseUrl } from '@ext/shared/extension-services'
import { ensureExtensionServicesState, syncRulesFromServer, upsertService } from '@ext/shared/extension-storage'
import type { ShellMessage, ShellResponse } from '@ext/shared/messages'
import type { ExtensionConfig } from '@ext/types'
import { PERMISSION_DENIED_CODE, permissionResourceMatchesUrl } from '@shared/script-permission'
import {
  classifyExtensionOutboundUrl,
  isDevelopModeAllowlistedHost,
  isTrustedPresetRuntimeServiceUrl,
  MAX_GM_XHR_REDIRECTS,
  REDIRECT_STATUS_CODES,
  stripSensitiveHeadersForCrossOrigin,
} from '@shared/security/url-risk'
import { doesUrlMatchVaultAllowedHosts } from '@shared/vault/host-matcher'
import { applyVaultTemplateReplacements, extractVaultTemplateMatches } from '@shared/vault/vault-types'

import type { DebugLogAppendInput } from '../shared/debug-log-types'
import { buildDebugLogMetaFromTab } from '../shared/debug-log-utils'
import { buildStatus } from './background-status'
import { getActiveTab, reloadTab } from './background-tab-utils'
import { captureVisibleTabThrottled } from './capture-visible-tab-throttle'
import { ensureScriptPermissionForTab } from './permission-manager'
import { consumeVaultSecretForTab } from './vault-manager'

declare const __EXTENSION_IS_DEV_BUILD__: boolean | undefined
const IS_LOCAL_DEV_BUILD = typeof __EXTENSION_IS_DEV_BUILD__ === 'boolean' && __EXTENSION_IS_DEV_BUILD__ === true

export function enrichDebugLogFromSender(entry: DebugLogAppendInput, sender: chrome.runtime.MessageSender): DebugLogAppendInput {
  const tab = sender.tab
  if (!tab) {
    if (entry.meta?.incognito != null) {
      return entry
    }
    try {
      if (typeof chrome.extension?.inIncognitoContext === 'boolean') {
        return { ...entry, meta: { ...entry.meta, incognito: chrome.extension.inIncognitoContext } }
      }
    } catch {
      // ignore
    }
    return entry
  }
  const tabMeta = buildDebugLogMetaFromTab(tab.url, tab.id, tab.incognito)
  return {
    ...entry,
    meta: {
      ...tabMeta,
      ...entry.meta,
      incognito: entry.meta?.incognito ?? tab.incognito,
    },
  }
}

export async function handleBridgeXhr(details: Extract<ShellMessage, { type: 'GM_XHR' }>['details'], tabId?: number, tabUrl?: string): Promise<ShellResponse> {
  let currentMethod = (details.method ?? 'GET').toUpperCase()
  let currentUrl = details.url?.trim() ?? ''
  if (!currentUrl) {
    throw new Error('GM_XHR missing URL')
  }

  let currentRisk = classifyExtensionOutboundUrl(currentUrl, { tabUrl })
  if (currentRisk.kind === 'always-blocked') {
    throw new Error(`SSRF_BLOCKED: ${currentRisk.reason}`)
  }

  if (tabId != null && details.permission) {
    if (!permissionResourceMatchesUrl(details.permission.resource, currentUrl)) {
      throw new Error(PERMISSION_DENIED_CODE)
    }
    // Never let wildcard `*` cover local/private targets; always prompt with exact host[:port].
    const effectivePermission =
      currentRisk.isLocalOrPrivate && details.permission.resource.trim() === '*' ? { ...details.permission, resource: currentRisk.targetHost } : details.permission
    const allowed = await ensureScriptPermissionForTab(tabId, effectivePermission, {
      riskKind: currentRisk.kind,
      redirectFromHost: currentRisk.redirectFromHost,
      disallowPersistent: currentRisk.blockPersistentAllow,
    })
    if (!allowed) {
      throw new Error(PERMISSION_DENIED_CODE)
    }
  } else if (currentRisk.isLocalOrPrivate) {
    // Preset Runtime itself runs outside user-script permission scope (`details.permission` is unset)
    // and legitimately fetches rules, script bundles, and optional UI modules from user-configured
    // local/LAN Magky services. All other un-scoped local/private targets remain SSRF-blocked.
    const servicesState = await ensureExtensionServicesState()
    if (
      !isTrustedPresetRuntimeServiceUrl(currentUrl, currentMethod, servicesState.services) &&
      !isDevelopModeAllowlistedHost(currentUrl, servicesState.services, { isLocalDevBuild: IS_LOCAL_DEV_BUILD })
    ) {
      throw new Error(`SSRF_BLOCKED: ${currentRisk.reason}`)
    }
  }

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : undefined
  const timeout = typeof details.timeout === 'number' && details.timeout > 0 ? details.timeout : 0
  const timer = timeout && controller ? setTimeout(() => controller.abort(), timeout) : undefined
  let currentHeaders = details.headers ? { ...details.headers } : undefined
  let currentBody = currentMethod === 'GET' || currentMethod === 'HEAD' ? undefined : details.data

  // Expand `{{vault:key}}` / `{{vault:key.username}}` / `{{vault:key.value}}` placeholders inside Background
  // so raw tokens never touch page JS, enforcing destination `allowedHosts` before outbound transmission.
  const vaultMatches = extractVaultTemplateMatches(currentHeaders, typeof currentBody === 'string' ? currentBody : undefined)
  const vaultBoundHostSets: string[][] = []
  if (vaultMatches.length > 0) {
    const replacements = new Map<string, string>()
    const resolvedByKey = new Map<string, Awaited<ReturnType<typeof consumeVaultSecretForTab>>>()
    for (const match of vaultMatches) {
      let resolved = resolvedByKey.get(match.key)
      if (!resolved) {
        resolved = await consumeVaultSecretForTab({
          tabId,
          tabUrl,
          outboundUrl: currentUrl,
          secretKey: match.key,
          permission: details.permission,
        })
        resolvedByKey.set(match.key, resolved)
        vaultBoundHostSets.push(resolved.allowedHosts)
      }
      const fieldVal = match.field === 'username' ? (resolved.secret.username ?? '') : resolved.secret.value
      replacements.set(match.rawToken, fieldVal)
    }
    if (currentHeaders) {
      const expandedHeaders: Record<string, string> = {}
      for (const [hk, hv] of Object.entries(currentHeaders)) {
        expandedHeaders[hk] = typeof hv === 'string' ? applyVaultTemplateReplacements(hv, replacements) : hv
      }
      currentHeaders = expandedHeaders
    }
    if (typeof currentBody === 'string') {
      currentBody = applyVaultTemplateReplacements(currentBody, replacements)
    }
  }

  let res: Response
  try {
    let hops = 0
    for (;;) {
      res = await fetch(currentUrl, {
        method: currentMethod,
        headers: currentHeaders,
        body: currentMethod === 'GET' || currentMethod === 'HEAD' ? undefined : currentBody,
        credentials: 'omit',
        redirect: 'manual',
        signal: controller?.signal,
      })

      if (!REDIRECT_STATUS_CODES.has(res.status)) {
        break
      }
      const location = res.headers.get('location')
      if (!location) {
        break
      }
      hops += 1
      if (hops > MAX_GM_XHR_REDIRECTS) {
        throw new Error('TOO_MANY_REDIRECTS: GM_XHR exceeded maximum redirect hops')
      }

      let nextUrl: string
      try {
        nextUrl = new URL(location, currentUrl).toString()
      } catch {
        throw new Error('SSRF_BLOCKED: Invalid redirect Location header')
      }

      const nextRisk = classifyExtensionOutboundUrl(nextUrl, {
        tabUrl,
        isRedirect: true,
        redirectFromHost: currentRisk.targetHost,
      })
      if (nextRisk.kind === 'always-blocked') {
        throw new Error(`SSRF_BLOCKED: ${nextRisk.reason}`)
      }
      if (vaultBoundHostSets.length > 0 && vaultBoundHostSets.some((hosts) => !doesUrlMatchVaultAllowedHosts(nextUrl, hosts))) {
        throw new Error('SSRF_BLOCKED: Redirect destination is outside Vault secret allowedHosts')
      }

      const nextMethod = res.status === 303 || ((res.status === 301 || res.status === 302) && currentMethod === 'POST') ? 'GET' : currentMethod

      if (nextRisk.targetHost !== currentRisk.targetHost || nextRisk.kind === 'redirect-local') {
        if (nextRisk.isLocalOrPrivate && (tabId == null || !details.permission)) {
          const servicesState = await ensureExtensionServicesState()
          if (!isTrustedPresetRuntimeServiceUrl(nextUrl, nextMethod, servicesState.services)) {
            throw new Error(`SSRF_BLOCKED: Redirected to local/private host ${nextRisk.targetHost}`)
          }
        }
        if (tabId != null && details.permission) {
          const hopAllowed = await ensureScriptPermissionForTab(
            tabId,
            { ...details.permission, resource: nextRisk.targetHost },
            {
              riskKind: nextRisk.kind,
              redirectFromHost: nextRisk.redirectFromHost,
              disallowPersistent: nextRisk.blockPersistentAllow,
            }
          )
          if (!hopAllowed) {
            throw new Error(PERMISSION_DENIED_CODE)
          }
        }
      }

      currentHeaders = stripSensitiveHeadersForCrossOrigin(currentHeaders, currentUrl, nextUrl)
      if (nextMethod !== currentMethod) {
        currentMethod = nextMethod
        currentBody = undefined
      }
      currentUrl = nextUrl
      currentRisk = nextRisk
    }
  } catch (error) {
    if (error instanceof Error && (error.message === PERMISSION_DENIED_CODE || error.message.startsWith('SSRF_BLOCKED:') || error.message.startsWith('TOO_MANY_REDIRECTS:'))) {
      throw error
    }
    const message = error instanceof Error ? error.message : String(error)
    throw new Error(`GM_XHR fetch failed: ${message} url=${currentUrl.slice(0, 180)}`)
  } finally {
    if (timer) {
      clearTimeout(timer)
    }
  }
  const responseText = await res.text()
  const responseHeaders = Array.from(res.headers.entries())
    .map(([k, v]) => `${k}: ${v}`)
    .join('\r\n')

  return {
    ok: true,
    xhr: {
      status: res.status,
      statusText: res.statusText,
      responseText,
      responseHeaders,
      finalUrl: res.url || currentUrl,
    },
  }
}

export async function handleCaptureVisibleTab(
  message: Extract<ShellMessage, { type: 'CAPTURE_VISIBLE_TAB' }>,
  tabId: number | undefined,
  windowId: number | undefined,
  tabUrl: string | undefined
): Promise<ShellResponse> {
  if (tabId == null || windowId == null) {
    throw new Error('CAPTURE_VISIBLE_TAB missing tab')
  }
  if (message.permission) {
    if (!tabUrl || !permissionResourceMatchesUrl(message.permission.resource, tabUrl)) {
      throw new Error(PERMISSION_DENIED_CODE)
    }
    const allowed = await ensureScriptPermissionForTab(tabId, message.permission)
    if (!allowed) {
      throw new Error(PERMISSION_DENIED_CODE)
    }
  }
  const format = message.options.format === 'jpeg' ? 'jpeg' : 'png'
  const quality = typeof message.options.quality === 'number' ? message.options.quality : undefined
  const dataUrl = await captureVisibleTabThrottled(windowId, { format, quality })
  return { ok: true, dataUrl }
}

export function normalizeWebConnectConfig(details: Extract<ShellMessage, { type: 'WEB_CONNECT_EXTENSION' }>['details']): ExtensionConfig {
  const baseUrl = details.baseUrl.trim().replace(/\/+$/, '')
  return {
    baseUrl,
    scriptKey: details.scriptKey.trim(),
    developMode: defaultDevelopModeForBaseUrl(baseUrl),
  }
}

export async function handleWebConnect(details: Extract<ShellMessage, { type: 'WEB_CONNECT_EXTENSION' }>['details']): Promise<ShellResponse> {
  const nextConfig = normalizeWebConnectConfig(details)
  if (!nextConfig.baseUrl || !nextConfig.scriptKey) {
    return { ok: false, error: 'Missing Server URL or Script Key.' }
  }

  const { created, service } = await upsertService({
    baseUrl: nextConfig.baseUrl,
    scriptKey: nextConfig.scriptKey,
    developMode: nextConfig.developMode,
    enabled: true,
  })

  if (created) {
    try {
      await syncRulesFromServer({ baseUrl: service.baseUrl, scriptKey: service.scriptKey, developMode: nextConfig.developMode })
    } catch {
      // Connected; user can sync manually.
    }
    await reloadTab(await getActiveTab())
  }

  return {
    ok: true,
    status: await buildStatus(),
    message: created ? 'Extension connected.' : 'Service updated.',
  }
}
