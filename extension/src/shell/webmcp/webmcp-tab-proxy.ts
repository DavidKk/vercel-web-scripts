import { isShellEnabledForTab } from '@ext/shared/extension-storage/shell-master-switch'
import { classifyWebMcpToolProvider } from '@shared/webmcp/provider'
import type { VwsWebMcpToolRecord } from '@shared/webmcp/types'

import { executeRawMainWorldCodeForTab, isUserScriptsApiAvailable } from '../csp-user-script-executor'
import { ensurePageToolsForTab, isVwsPageToolName } from './page-tools-ensure'

declare const __EXTENSION_IS_STORE_BUILD__: boolean | undefined
const IS_STORE_BUILD = typeof __EXTENSION_IS_STORE_BUILD__ === 'boolean' && __EXTENSION_IS_STORE_BUILD__ === true
import { buildExecuteToolCode, buildListToolsProbeCode } from './webmcp-inject-scripts'
import {
  buildRegistryMapFromProbeEntries,
  buildWebMcpSupportPayloadFromProbe,
  getTabById,
  isOperableHttpTabUrl,
  isOwnExtensionWebMcpTabUrl,
  listWebMcpCandidateTabs,
} from './webmcp-support'
import type {
  WebMcpExecuteToolPayload,
  WebMcpExecuteToolProbeResult,
  WebMcpListToolsPayload,
  WebMcpListToolsProbeResult,
  WebMcpProxyReason,
  WebMcpProxyResult,
  WebMcpRawListedTool,
  WebMcpSupportPayload,
} from './webmcp-types'

function failure<T>(reason: WebMcpProxyReason, message: string): WebMcpProxyResult<T> {
  return { ok: false, reason, message }
}

async function runListToolsProbe(tabId: number): Promise<WebMcpProxyResult<WebMcpListToolsProbeResult>> {
  if (!isUserScriptsApiAvailable()) {
    return failure('user_scripts_unavailable', 'User Scripts API is not available for this extension.')
  }

  const executeResult = await executeRawMainWorldCodeForTab(tabId, buildListToolsProbeCode())
  if (!executeResult.ok) {
    if (executeResult.cspBlocked) {
      return failure('csp_blocked', executeResult.message)
    }
    return failure('injection_failed', executeResult.message)
  }

  const probe = normalizeProbeResult(executeResult.value)
  if (!probe) {
    return failure('internal_error', 'WebMCP list probe returned an invalid payload.')
  }

  return { ok: true, reason: probe.ok ? 'supported' : mapProbeReason(probe.reason), data: probe }
}

function normalizeProbeResult(value: unknown): WebMcpListToolsProbeResult | null {
  if (!value || typeof value !== 'object') {
    return null
  }
  return value as WebMcpListToolsProbeResult
}

function mapProbeReason(reason: string | undefined): WebMcpProxyReason {
  switch (reason) {
    case 'no_secure_context':
      return 'no_secure_context'
    case 'api_missing':
      return 'api_missing'
    case 'internal_error':
      return 'internal_error'
    default:
      return 'api_missing'
  }
}

function mergeListedTools(probe: WebMcpListToolsProbeResult): WebMcpListToolsPayload {
  const registry = buildRegistryMapFromProbeEntries(probe.registryEntries ?? [])
  const pageHints = new Map<string, boolean>()
  for (const entry of probe.pageHintEntries ?? []) {
    if (entry.name && entry.readOnlyHint === true) {
      pageHints.set(entry.name, true)
    }
  }
  const rawTools = Array.isArray(probe.tools) ? probe.tools : []
  const tools = rawTools.map((raw) => mergeListedTool(raw, registry, pageHints)).filter((tool): tool is NonNullable<typeof tool> => tool != null)

  const filteredCount = tools.filter((tool) => tool.provider === 'magickmonkey').length
  return {
    tools,
    filteredCount,
    totalCount: tools.length,
  }
}

function mergeListedTool(raw: WebMcpRawListedTool, registry: Map<string, VwsWebMcpToolRecord>, pageHints: Map<string, boolean>) {
  const name = typeof raw.name === 'string' ? raw.name : ''
  if (!name) {
    return null
  }
  const record = registry.get(name)
  const provider = classifyWebMcpToolProvider(name, registry)
  return {
    name,
    description: typeof raw.description === 'string' ? raw.description : record?.description,
    inputSchema: raw.inputSchema && typeof raw.inputSchema === 'object' ? raw.inputSchema : undefined,
    provider,
    scriptKey: record?.scriptKey,
    scriptFile: record?.scriptFile,
    localName: record?.localName,
    readOnlyHint: raw.annotations?.readOnlyHint === true || record?.readOnlyHint === true || pageHints.get(name) === true,
  }
}

async function validateOperableTab(tabId: number): Promise<WebMcpProxyResult<{ tab: chrome.tabs.Tab; isOwnExtensionTab: boolean }>> {
  const tab = await getTabById(tabId)
  if (!tab) {
    return failure('invalid_tab', `Tab ${tabId} was not found.`)
  }
  if (isOwnExtensionWebMcpTabUrl(tab.url)) {
    return { ok: true, reason: 'supported', data: { tab, isOwnExtensionTab: true } }
  }
  if (!isOperableHttpTabUrl(tab.url)) {
    return failure('non_http_tab', 'WebMCP is only available on http(s) pages or Magky Admin pages.')
  }
  if (!(await isShellEnabledForTab(tabId, tab.url))) {
    return failure('shell_disabled', 'Extension is disabled on this tab.')
  }
  return { ok: true, reason: 'supported', data: { tab, isOwnExtensionTab: false } }
}

/**
 * Probe WebMCP availability for a tab.
 * @param tabId Target tab id
 */
export async function webMcpGetSupport(tabId: number): Promise<WebMcpProxyResult<WebMcpSupportPayload>> {
  const tabCheck = await validateOperableTab(tabId)
  if (!tabCheck.ok) {
    return failure(tabCheck.reason ?? 'invalid_tab', tabCheck.message ?? `Tab ${tabId} was not found.`)
  }

  if (tabCheck.data?.isOwnExtensionTab) {
    try {
      const res = (await chrome.tabs.sendMessage(tabId, { type: 'MAGICKMONKEY_ADMIN_WEBMCP_LIST' })) as { ok?: boolean; tools?: WebMcpListToolsPayload['tools'] } | undefined
      const count = Array.isArray(res?.tools) ? res.tools.length : 0
      return {
        ok: true,
        reason: 'supported',
        data: {
          supported: true,
          reason: 'supported',
          hints: [],
          details: {
            isSecureContext: true,
            hasModelContextTesting: true,
            hasListTools: true,
            hasExecuteTool: true,
            origin: tabCheck.data.tab.url ?? null,
            registrySize: count,
          },
        },
      }
    } catch (err) {
      return failure('injection_failed', err instanceof Error ? err.message : String(err))
    }
  }

  const probeResult = await runListToolsProbe(tabId)
  if (!probeResult.ok || !probeResult.data) {
    return failure(probeResult.reason ?? 'api_missing', probeResult.message ?? 'WebMCP support probe failed.')
  }

  return {
    ok: true,
    reason: probeResult.data.ok ? 'supported' : mapProbeReason(probeResult.data.reason),
    data: buildWebMcpSupportPayloadFromProbe(probeResult.data),
  }
}

/**
 * List WebMCP tools registered in a tab.
 * @param tabId Target tab id
 */
export async function webMcpListTools(tabId: number): Promise<WebMcpProxyResult<WebMcpListToolsPayload>> {
  const tabCheck = await validateOperableTab(tabId)
  if (!tabCheck.ok) {
    return failure(tabCheck.reason ?? 'invalid_tab', tabCheck.message ?? `Tab ${tabId} was not found.`)
  }

  if (tabCheck.data?.isOwnExtensionTab) {
    try {
      const res = (await chrome.tabs.sendMessage(tabId, { type: 'MAGICKMONKEY_ADMIN_WEBMCP_LIST' })) as { ok?: boolean; tools?: WebMcpListToolsPayload['tools'] } | undefined
      const tools = Array.isArray(res?.tools) ? res.tools : []
      return {
        ok: true,
        reason: 'supported',
        data: {
          tools,
          filteredCount: tools.length,
          totalCount: tools.length,
        },
      }
    } catch (err) {
      return failure('injection_failed', err instanceof Error ? err.message : String(err))
    }
  }

  // Store build: serve builtin `vws.page.*` tools strictly from content-script ISOLATED world (zero MAIN-world injection).
  if (IS_STORE_BUILD) {
    try {
      const res = (await chrome.tabs.sendMessage(tabId, { type: 'MAGICKMONKEY_LIST_ISOLATED_PAGE_TOOLS' })) as { ok?: boolean; tools?: WebMcpListToolsPayload['tools'] } | undefined
      const tools = Array.isArray(res?.tools) ? res.tools : []
      return {
        ok: true,
        reason: 'supported',
        data: {
          tools,
          filteredCount: tools.length,
          totalCount: tools.length,
        },
      }
    } catch (err) {
      return failure('injection_failed', err instanceof Error ? err.message : String(err))
    }
  }

  const pageToolsEnsure = await ensurePageToolsForTab(tabId, tabCheck.data?.tab.url)

  const probeResult = await runListToolsProbe(tabId)
  if (!probeResult.ok || !probeResult.data) {
    return failure(
      probeResult.reason ?? 'api_missing',
      pageToolsEnsure.attempted && !pageToolsEnsure.ok
        ? `${probeResult.message ?? 'WebMCP list probe failed.'} (page tools: ${pageToolsEnsure.message ?? 'ensure failed'})`
        : (probeResult.message ?? 'WebMCP list probe failed.')
    )
  }

  if (probeResult.data.ok !== true) {
    const probeMessage = probeResult.data.message ?? 'WebMCP tools are not available in this tab.'
    return {
      ok: false,
      reason: mapProbeReason(probeResult.data.reason),
      message: pageToolsEnsure.attempted && !pageToolsEnsure.ok ? `${probeMessage} (page tools: ${pageToolsEnsure.message ?? 'ensure failed'})` : probeMessage,
    }
  }

  const listed = mergeListedTools(probeResult.data)
  return {
    ok: true,
    reason: 'supported',
    data: {
      ...listed,
      pageToolsEnsure,
    },
  }
}

/**
 * Execute a WebMCP tool in a tab.
 * @param tabId Target tab id
 * @param name Canonical tool name
 * @param args Tool input object
 */
export async function webMcpExecuteTool(tabId: number, name: string, args: Record<string, unknown>): Promise<WebMcpProxyResult<WebMcpExecuteToolPayload>> {
  const tabCheck = await validateOperableTab(tabId)
  if (!tabCheck.ok) {
    return failure(tabCheck.reason ?? 'invalid_tab', tabCheck.message ?? `Tab ${tabId} was not found.`)
  }

  if (!name.trim()) {
    return failure('tool_not_found', 'Tool name is required.')
  }

  if (tabCheck.data?.isOwnExtensionTab) {
    try {
      const res = (await chrome.tabs.sendMessage(tabId, {
        type: 'MAGICKMONKEY_ADMIN_WEBMCP_EXEC',
        payload: { name, args },
      })) as { ok?: boolean; result?: unknown; error?: string } | undefined
      if (!res?.ok) {
        return failure('tool_execute_failed', res?.error ?? `Failed to execute Admin WebMCP tool "${name}".`)
      }
      return {
        ok: true,
        reason: 'supported',
        data: { name, result: res.result },
      }
    } catch (err) {
      return failure('injection_failed', err instanceof Error ? err.message : String(err))
    }
  }

  if (IS_STORE_BUILD && isVwsPageToolName(name)) {
    try {
      const res = (await chrome.tabs.sendMessage(tabId, {
        type: 'MAGICKMONKEY_EXEC_ISOLATED_PAGE_TOOL',
        payload: { name, args },
      })) as { ok?: boolean; result?: unknown; error?: string } | undefined
      if (!res?.ok) {
        return failure('tool_execute_failed', res?.error ?? `Failed to execute isolated tool "${name}".`)
      }
      return {
        ok: true,
        reason: 'supported',
        data: { name, result: res.result },
      }
    } catch (err) {
      return failure('injection_failed', err instanceof Error ? err.message : String(err))
    }
  }

  if (!isUserScriptsApiAvailable()) {
    return failure('user_scripts_unavailable', 'User Scripts API is not available for this extension.')
  }

  if (isVwsPageToolName(name)) {
    const ensured = await ensurePageToolsForTab(tabId, tabCheck.data?.tab.url)
    if (ensured.attempted && !ensured.ok && !/duplicate\s+tool|already\s+registered/i.test(ensured.message ?? '')) {
      return failure('tool_not_found', ensured.message ?? 'Failed to register builtin page tools on this tab.')
    }
  }

  const executeResult = await executeRawMainWorldCodeForTab(tabId, buildExecuteToolCode(name, args))
  if (!executeResult.ok) {
    if (executeResult.cspBlocked) {
      return failure('csp_blocked', executeResult.message)
    }
    return failure('injection_failed', executeResult.message)
  }

  const probe = executeResult.value as WebMcpExecuteToolProbeResult | null
  if (!probe || typeof probe !== 'object') {
    return failure('internal_error', 'WebMCP execute probe returned an invalid payload.')
  }

  if (probe.ok !== true) {
    const reason: WebMcpProxyReason = probe.reason === 'api_missing' ? 'api_missing' : probe.reason === 'tool_execute_failed' ? 'tool_execute_failed' : 'tool_execute_failed'
    return {
      ok: false,
      reason,
      message: probe.message ?? `Failed to execute tool "${name}".`,
    }
  }

  return {
    ok: true,
    reason: 'supported',
    data: {
      name,
      result: probe.result,
    },
  }
}

/**
 * List candidate tabs for WebMCP operations in the current window.
 */
export async function webMcpListCandidateTabs(): Promise<WebMcpProxyResult<{ tabs: Awaited<ReturnType<typeof listWebMcpCandidateTabs>> }>> {
  const tabs = await listWebMcpCandidateTabs()
  return {
    ok: true,
    reason: 'supported',
    data: { tabs },
  }
}
