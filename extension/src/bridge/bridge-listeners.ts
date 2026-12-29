import {
  CSP_EXTENSION_EXECUTE_EVENT,
  CSP_EXTENSION_EXECUTE_RESPONSE_TYPE,
  DEBUG_LOG_BOOT_FLUSH_MESSAGE_TYPE,
  DEBUG_LOG_MESSAGE_TYPE,
  PAGE_TRACE_ID_MESSAGE_TYPE,
  SCRIPT_FAILED_MESSAGE_TYPE,
} from '@shared/launcher-constants'

import { permissionLogger } from '../shared/logger'
import { handleAgentToolMessage, isAgentToolMessage } from './agent-bridge'
import { handleAgentRelayMessage, isAgentRelayMessage } from './agent-llm-relay'
import { handleAgentWakeMessage, isAgentWakeMessage } from './agent-wake-bridge'
import { isValidBridgeToken } from './bridge-token'
import { BRIDGE_MESSAGE_SOURCE, REQUEST_EVENT } from './constants'
import { handleCspExtensionExecuteRequest } from './csp-scripting-bridge'
import { handleDebugLogMessage } from './debug-log-relay'
import { getRuntimeId, requestOpenAdminPage } from './extension-context'
import { handleBridgeRequest } from './gm-storage-bridge'
import { handleScriptLifecycleMessage } from './script-trigger-reporter'
import { handleWebInstallMessage, isWebInstallMessage } from './web-install-bridge'

function handlePageBridgeMessage(event: MessageEvent): void {
  if (!getRuntimeId()) {
    uninstallBridgeListeners()
    return
  }
  if (!event.data || typeof event.data !== 'object') {
    return
  }
  const data = event.data as { source?: unknown; type?: unknown; payload?: unknown }

  // 1. Direct open admin page request from In-Page Agent (supports cross-world communication)
  if (data.type === 'MAGICKMONKEY_OPEN_ADMIN' || (data.source === 'MAGICKMONKEY_PAGE_AGENT' && data.type === 'MAGICKMONKEY_OPEN_ADMIN')) {
    const page = typeof (data.payload as { page?: unknown })?.page === 'string' ? (data.payload as { page: string }).page : 'admin.html#agents/inpage'
    requestOpenAdminPage(page)
    return
  }

  // 2. Agent tool invocations, wake signals & LLM/WebMCP relays
  if (isAgentWakeMessage(data)) {
    void handleAgentWakeMessage(event, data).catch(() => undefined)
    return
  }
  if (isAgentRelayMessage(data)) {
    void handleAgentRelayMessage(event, data).catch(() => undefined)
    return
  }
  if (isAgentToolMessage(data)) {
    void handleAgentToolMessage(event, data).catch(() => undefined)
    return
  }

  if (isWebInstallMessage(data)) {
    void handleWebInstallMessage(event, data).catch(() => undefined)
    return
  }

  if (event.source !== window || event.origin !== window.location.origin) {
    return
  }

  if (data.source !== BRIDGE_MESSAGE_SOURCE) {
    return
  }

  if (typeof data.type === 'string') {
    if (data.type === DEBUG_LOG_MESSAGE_TYPE || data.type === DEBUG_LOG_BOOT_FLUSH_MESSAGE_TYPE || data.type === PAGE_TRACE_ID_MESSAGE_TYPE) {
      handleDebugLogMessage(data.type, data.payload)
      return
    }
    handleScriptLifecycleMessage(data.type, data.payload)
    if (data.type !== REQUEST_EVENT) {
      return
    }
  }

  if (data.type === REQUEST_EVENT) {
    const bridgeToken = (data as { bridgeToken?: unknown }).bridgeToken
    if (!isValidBridgeToken(bridgeToken)) {
      const payload = data.payload as { method?: unknown } | undefined
      if (payload?.method === 'permission' || payload?.method === 'seedTrustTier1') {
        permissionLogger.warn('bridge:token-rejected', {
          method: payload.method,
          hasToken: typeof bridgeToken === 'string' && bridgeToken.length > 0,
        })
      }
      return
    }
    handleBridgeRequest(data.payload)
  }
}

let bridgeListenersInstalled = false

const handleCustomBridgeRequest = ((event: CustomEvent<{ id: number; method: string; args: unknown[]; bridgeToken?: string }>) => {
  if (!getRuntimeId()) {
    uninstallBridgeListeners()
    return
  }
  if (!isValidBridgeToken(event.detail?.bridgeToken)) {
    return
  }
  handleBridgeRequest(event.detail)
}) as EventListener

const handleCustomCspExecute = ((event: CustomEvent<unknown>) => {
  if (!getRuntimeId()) {
    uninstallBridgeListeners()
    return
  }
  void handleCspExtensionExecuteRequest(event.detail).catch((error) => {
    const requestId =
      event.detail && typeof event.detail === 'object' && typeof (event.detail as { requestId?: unknown }).requestId === 'number'
        ? (event.detail as { requestId: number }).requestId
        : null
    if (requestId != null) {
      window.postMessage(
        {
          source: BRIDGE_MESSAGE_SOURCE,
          type: CSP_EXTENSION_EXECUTE_RESPONSE_TYPE,
          payload: {
            id: requestId,
            ok: false,
            error: error instanceof Error ? error.message : String(error),
          },
        },
        '*'
      )
    }
  })
}) as EventListener

const handleCustomScriptFailed = ((event: CustomEvent<unknown>) => {
  if (!getRuntimeId()) {
    uninstallBridgeListeners()
    return
  }
  handleScriptLifecycleMessage(SCRIPT_FAILED_MESSAGE_TYPE, event.detail)
}) as EventListener

/**
 * Remove all GM custom event and window message listeners installed by the content bridge.
 * @returns Nothing
 */
export function uninstallBridgeListeners(): void {
  if (!bridgeListenersInstalled) {
    return
  }
  bridgeListenersInstalled = false
  window.removeEventListener(REQUEST_EVENT, handleCustomBridgeRequest)
  window.removeEventListener(CSP_EXTENSION_EXECUTE_EVENT, handleCustomCspExecute)
  window.removeEventListener(SCRIPT_FAILED_MESSAGE_TYPE, handleCustomScriptFailed)
  window.removeEventListener('message', handlePageBridgeMessage)
}

/** Wire GM custom event + window.postMessage handlers once per content script instance. */
export function installBridgeListeners(): void {
  if (bridgeListenersInstalled || !getRuntimeId()) {
    return
  }
  bridgeListenersInstalled = true

  window.addEventListener(REQUEST_EVENT, handleCustomBridgeRequest)
  window.addEventListener(CSP_EXTENSION_EXECUTE_EVENT, handleCustomCspExecute)
  window.addEventListener(SCRIPT_FAILED_MESSAGE_TYPE, handleCustomScriptFailed)
  window.addEventListener('message', handlePageBridgeMessage)
}
