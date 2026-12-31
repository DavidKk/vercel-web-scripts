import type { AgentWakeRequest } from '@shared/agent/agent-wake'
import type { GME_AskModelRequest, GME_SiteAdapterCheckOptions } from '@shared/agent/small-model-judge'
import type { AgentRunTrace, LogPruneResult, LogRetentionConfig } from '@shared/logging/types'
import type {
  ScriptPermissionAdminPolicy,
  ScriptPermissionCapability,
  ScriptPermissionContext,
  ScriptPermissionDecision,
  ScriptPermissionRegistryEntry,
  ScriptPermissionRemember,
  ScriptPermissionRequest,
} from '@shared/script-permission'
import type { ShellLogOutputMode } from '@shared/shell-log-output'
import type { VaultSecretPayload, VaultSecretType } from '@shared/vault/vault-crypto'
import type {
  GME_EnsureSecretOptions,
  PendingVaultSidepanelPrompt,
  VaultPasskeySummary,
  VaultPublicItemSummary,
  VaultStatusSnapshot,
  VaultTotpSetupDraft,
} from '@shared/vault/vault-types'

import type { RuntimeLoadResult } from '../runtime/loader-types'
import type { PermissionModalResultPayload } from '../shell/permission-manager'
import type { AgentLlmGenerateResult, AgentLlmMessage, AgentLlmModelInfo, AgentLlmToolDefinition } from '../shell/webmcp/agent-types'
import type { WebMcpProxyResult } from '../shell/webmcp/webmcp-types'
import type { DebugLogAppendInput, DebugLogEntry } from './debug-log-types'
import type { PublicExtensionServiceAuthSession } from './extension-auth'

/** Background ↔ popup/content message types (MVP). */
export interface BridgeXhrDetails {
  method?: string
  url: string
  headers?: Record<string, string>
  data?: string
  timeout?: number
  responseType?: 'arraybuffer' | 'blob' | 'json' | 'stream' | 'text'
  /** Permission context verified in background before fetch (defense in depth). */
  permission?: ScriptPermissionRequest
}

export interface BridgeXhrResponse {
  status: number
  statusText: string
  responseText: string
  responseHeaders?: string
  finalUrl?: string
}

export interface WebConnectDetails {
  baseUrl: string
  scriptKey: string
  developMode?: boolean
}

export interface ScriptTriggeredDetails {
  file: string
  runAt: string
  url: string
  /** Capability scriptKey; used for multi-scriptKey dedupe. */
  scriptKey?: string
}

export interface QuickAddRuleContextItem {
  scriptKey: string
  serviceLabels: string[]
  scripts: Array<{ file: string; name: string; matchedOnActiveTab?: boolean }>
}

export type ShellMessage =
  | { type: 'GET_STATUS'; network?: boolean }
  | { type: 'SET_NETWORK'; enabled: boolean }
  | { type: 'SET_SHELL_ENABLED'; enabled: boolean; scope?: 'tab' | 'domain' | 'global' }
  | { type: 'GET_SHELL_ENABLED_FOR_SENDER'; url?: string }
  | { type: 'GET_SHELL_DISABLED_DOMAINS' }
  | { type: 'SET_SHELL_DISABLED_DOMAINS'; domains: string[] }
  | { type: 'SYNC_CLOUDFLARE_CHALLENGE_SHELL_DISABLE'; details: { url: string } }
  | { type: 'SET_LOG_OUTPUT_MODE'; mode: ShellLogOutputMode }
  | { type: 'UPDATE_RUNTIME'; traceId?: string }
  | { type: 'RESET_RUNTIME'; traceId?: string }
  | { type: 'OPEN_EDITOR' }
  | { type: 'OPEN_SCRIPTS_PAGE' }
  | { type: 'OPEN_RULES_PAGE' }
  | { type: 'OPEN_OPTIONS' }
  | { type: 'OPEN_ADMIN_PAGE'; page?: string }
  | { type: 'RELOAD_ACTIVE_TAB' }
  | { type: 'SYNC_RULES' }
  | { type: 'GET_QUICK_ADD_RULE_CONTEXT' }
  | { type: 'GET_LOCAL_RULES' }
  | { type: 'ADD_LOCAL_RULE'; details: { scriptKey: string; script: string; wildcard: string; mode: 'include' | 'exclude' } }
  | { type: 'REMOVE_LOCAL_RULE'; details: { scriptKey: string; script: string; wildcard: string; mode: 'include' | 'exclude' } }
  | { type: 'SCRIPT_PERMISSION_ENSURE'; request: ScriptPermissionRequest }
  | { type: 'GET_SCRIPT_PERMISSION_REGISTRY' }
  | { type: 'GET_PAGE_PERMISSION_ALLOW_KEYS' }
  | { type: 'CLEAR_ALL_SCRIPT_PERMISSIONS' }
  | { type: 'REMOVE_SCRIPT_PERMISSION_ENTRY'; key: string }
  | { type: 'REMOVE_SESSION_PERMISSION_ENTRY'; tabId: number; key: string }
  | {
      type: 'UPDATE_SCRIPT_PERMISSION_ENTRY'
      registryKey: string
      request: ScriptPermissionRequest
      scope: 'persistent' | 'session'
      tabId?: number
      decision: ScriptPermissionDecision
      policy?: ScriptPermissionAdminPolicy
    }
  | {
      type: 'UPDATE_SCRIPT_PERMISSION_ENTRIES'
      updates: Array<{
        registryKey: string
        request: ScriptPermissionRequest
        scope: 'persistent' | 'session'
        tabId?: number
        decision: ScriptPermissionDecision
        policy?: ScriptPermissionAdminPolicy
      }>
    }
  | {
      type: 'SCRIPT_PERMISSION_SEED_TRUST_TIER1'
      context: ScriptPermissionContext
    }
  | {
      type: 'DEBUG_PERMISSION_PROMPT'
      details: {
        capability: ScriptPermissionCapability
        resource: string
        file?: string
        scriptKey?: string
        batch?: boolean
        /** `http` = storefront tab (default); `sender` = tab that sent this message (e.g. admin). */
        target?: 'http' | 'sender'
        focusTab?: boolean
        forcePrompt?: boolean
      }
    }
  | { type: 'DEBUG_CLEAR_TAB_SESSION_PERMISSIONS' }
  | {
      type: 'DEBUG_RUN_GM_PERMISSION_TEST'
      details?: {
        resource?: string
        file?: string
        scriptKey?: string
        /** Defaults to `xhr`. */
        test?: 'xhr' | 'clipboard-write' | 'clipboard-read'
        text?: string
        focusTab?: boolean
      }
    }
  | { type: 'VWS_PERMISSION_MODAL_RESULT'; payload: PermissionModalResultPayload }
  | { type: 'GM_XHR'; details: BridgeXhrDetails }
  | {
      type: 'CAPTURE_VISIBLE_TAB'
      options: { format?: 'png' | 'jpeg'; quality?: number }
      permission?: ScriptPermissionRequest
    }
  | { type: 'WEB_CONNECT_EXTENSION'; details: WebConnectDetails }
  | { type: 'EXT_AUTH_STATUS'; serviceId: string }
  | { type: 'EXT_AUTH_LOGIN'; serviceId: string; baseUrl: string; label?: string }
  | { type: 'EXT_AUTH_LOGOUT'; serviceId: string; baseUrl: string }
  | { type: 'TAB_PAGE_LOAD'; details: { url: string } }
  | { type: 'PAGE_BOOTSTRAP_READY'; details: { url: string } }
  | { type: 'PAGE_BOOTSTRAP_SKIPPED'; details: { url: string; reason: 'no-config' | 'non-html' } }
  | { type: 'SCRIPT_TRIGGERED'; details: ScriptTriggeredDetails }
  | { type: 'SCRIPT_FAILED'; details: ScriptTriggeredDetails }
  | { type: 'APPEND_DEBUG_LOG'; details: DebugLogAppendInput | { entries: DebugLogAppendInput[] } }
  | { type: 'GET_DEBUG_LOGS' }
  | { type: 'GET_DEBUG_LOG_RETENTION' }
  | { type: 'SET_DEBUG_LOG_RETENTION'; retention: Partial<LogRetentionConfig> }
  | { type: 'APPEND_AGENT_TRACE'; trace: Omit<AgentRunTrace, 'id' | 'timestamp'> }
  | { type: 'GET_AGENT_TRACES' }
  | { type: 'CLEAR_AGENT_TRACES' }
  | { type: 'GET_AGENT_TRACE_RETENTION' }
  | { type: 'SET_AGENT_TRACE_RETENTION'; retention: Partial<LogRetentionConfig> }
  | { type: 'GET_INCOGNITO_LOG_COLLECTION' }
  | { type: 'SET_INCOGNITO_LOG_COLLECTION'; enabled: boolean }
  | { type: 'CLEAR_DEBUG_LOGS' }
  | {
      type: 'EXECUTE_USER_SCRIPT'
      details: { mode: 'preset'; decls: string; presetCode: string } | { mode: 'global'; withBody: string } | { mode: 'bundled-preset-ui' }
    }
  | { type: 'ENSURE_CSP_STRIP_RELOAD_FOR_INJECTION'; details: { pageUrl: string } }
  | {
      type: 'RUNTIME_ENSURE_LOAD'
      details: {
        pageUrl: string
        /** Content/bootstrap TraceId so background ModuleLoad correlates with page. */
        traceId?: string
        entries: Array<{
          scriptKey: string
          baseUrl: string
          gmScope: string
          developMode: boolean
          enabledScripts: Record<string, boolean>
          acceptAlphaByFile?: Record<string, boolean>
          autoUpgradeByFile?: Record<string, boolean>
          acceptAlpha?: boolean
          contentHashByFile?: Record<string, string>
        }>
      }
    }
  | { type: 'OPEN_SIDE_PANEL' }
  | { type: 'WEBMCP_GET_SUPPORT'; tabId: number }
  | { type: 'WEBMCP_LIST_TOOLS'; tabId?: number }
  | { type: 'WEBMCP_EXECUTE_TOOL'; tabId?: number; name: string; args: Record<string, unknown> }
  | { type: 'WEBMCP_LIST_CANDIDATE_TABS' }
  | { type: 'AGENT_SCRIPTS_LIST' }
  | { type: 'AGENT_SCRIPTS_GET'; details: { scriptKey?: string; file?: string } }
  | { type: 'AGENT_SCRIPTS_TOGGLE'; details: { scriptKey?: string; file?: string; enabled?: boolean } }
  | { type: 'AGENT_SCRIPTS_UPSERT'; details: { scriptKey?: string; file?: string; content?: string; enabled?: boolean; wildcardRule?: string } }
  | { type: 'AGENT_SCRIPTS_DELETE'; details: { scriptKey?: string; file?: string } }
  | { type: 'AGENT_RULES_LIST'; details?: { scriptKey?: string } }
  | { type: 'AGENT_RULES_UPSERT'; details: { id?: string; wildcard?: string; script?: string; targetType?: 'script' | 'skill'; scriptKey?: string } }
  | { type: 'AGENT_RULES_DELETE'; details: { id?: string; wildcard?: string; script?: string; scriptKey?: string } }
  | { type: 'AGENT_CONFIG_UPDATE'; details: { key?: string; value?: string } }
  | { type: 'AGENT_BROWSER_CONTROL'; tool: string; details: Record<string, unknown>; tabId?: number }
  | { type: 'AGENT_SKILLS_LIST' }
  | { type: 'AGENT_SKILLS_GET'; details: { id?: string; filename?: string } }
  | { type: 'AGENT_SKILLS_TOGGLE'; details: { id?: string; enabled?: boolean } }
  | { type: 'AGENT_SKILLS_UPSERT'; details: { id?: string; scriptKey?: string; filename?: string; content?: string; target?: 'remote' | 'local' } }
  | { type: 'AGENT_SKILLS_DELETE'; details: { id?: string; scriptKey?: string; filename?: string } }
  | { type: 'AGENT_SKILLS_SYNC' }
  | {
      type: 'AGENT_SKILLS_MATCH'
      details: { url?: string; userText?: string; toolNames?: string[]; mode?: 'full' | 'compact'; maxMatched?: number; intent?: 'agent' | 'manual' | 'auto' }
    }
  | { type: 'REQUEST_AGENT_WAKE'; details: AgentWakeRequest }
  | { type: 'CHECK_SITE_ADAPTER'; details?: GME_SiteAdapterCheckOptions }
  | {
      type: 'ASK_SCRIPT_MODEL'
      details: {
        request: GME_AskModelRequest
        scriptFile?: string
        permission?: ScriptPermissionRequest
      }
    }
  | { type: 'RECORD_PROBE_NOTE'; details: { reason: string; script?: string; detail?: Record<string, unknown> } }
  | { type: 'GET_PROBE_DIAGNOSTICS'; details?: { host?: string; tabId?: number } }
  | { type: 'RESET_WAKE_COOLDOWN'; details?: { key?: string } }
  | { type: 'VAULT_GET_STATUS' }
  | { type: 'VAULT_SETUP'; details: { passphrase: string; autoLockMinutes?: number } }
  | { type: 'VAULT_PAIR'; details: { vaultKey: string; passphrase: string; totpCode?: string } }
  | { type: 'VAULT_UNLOCK'; details: { passphrase: string } }
  | { type: 'VAULT_TOTP_BEGIN_SETUP' }
  | { type: 'VAULT_TOTP_CONFIRM_SETUP'; details: { code: string } }
  | { type: 'VAULT_TOTP_DISABLE'; details: { code: string } }
  | { type: 'VAULT_TOTP_UNLOCK'; details: { code: string } }
  | { type: 'VAULT_WEBAUTHN_BEGIN_CHALLENGE'; details: { purpose: 'register' | 'unlock' } }
  | {
      type: 'VAULT_WEBAUTHN_FINISH_REGISTER'
      details: {
        challengeId: string
        credentialId: string
        label: string
        clientDataJSON: string
        prfOutput?: string
        spkiPublicKey?: string
        coseAlg?: number
        transports?: string[]
      }
    }
  | {
      type: 'VAULT_WEBAUTHN_UNLOCK'
      details: {
        challengeId: string
        credentialId: string
        clientDataJSON: string
        authenticatorData: string
        signature: string
        prfOutput?: string
      }
    }
  | { type: 'VAULT_WEBAUTHN_DELETE'; details: { credentialId: string } }
  | { type: 'VAULT_UNLOCK_CANCEL'; details?: { requestId?: string } }
  | { type: 'VAULT_GET_PENDING_PROMPT'; details?: { tabId?: number } }
  | {
      type: 'VAULT_RESOLVE_PROMPT'
      details: {
        requestId: string
        passphrase?: string
        totpCode?: string
        type?: VaultSecretType
        username?: string
        value?: string
        syncEnabled?: boolean
      }
    }
  | { type: 'VAULT_LOCK' }
  | { type: 'VAULT_RESET'; details?: { purgeCloud?: boolean; totpCode?: string } }
  | { type: 'VAULT_CHANGE_PASSPHRASE'; details: { currentPassphrase: string; newPassphrase: string } }
  | { type: 'VAULT_SET_AUTO_LOCK'; details: { autoLockMinutes: number } }
  | {
      type: 'VAULT_UPSERT_ITEM'
      details: {
        key: string
        type: VaultSecretType
        allowedHosts: string[]
        syncEnabled: boolean
        requireConfirmEachUse?: boolean
        payload: VaultSecretPayload
      }
    }
  | { type: 'VAULT_READ_ADMIN_ITEM'; details: { key: string } }
  | { type: 'VAULT_DELETE_ITEM'; details: { key: string } }
  | { type: 'VAULT_SYNC'; details?: { pullOnly?: boolean } }
  | { type: 'VAULT_CONSUME_SECRET'; details: { key: string; permission?: ScriptPermissionRequest } }
  | { type: 'VAULT_ENSURE_SECRET'; details: { key: string; options?: GME_EnsureSecretOptions; permission?: ScriptPermissionRequest } }
  | { type: 'AGENT_VAULT_LIST' }
  | {
      type: 'AGENT_LLM_GENERATE'
      requestId: string
      messages: AgentLlmMessage[]
      tools?: AgentLlmToolDefinition[]
    }
  | {
      type: 'AGENT_LLM_LIST_MODELS'
      /** Optional unsaved API key from the settings form. */
      apiKey?: string
      /** Optional unsaved proxy toggle from the settings form. */
      proxyEnabled?: boolean
      /** Optional unsaved proxy base URL from the settings form. */
      baseUrl?: string
      /** Optional unsaved custom proxy headers from the settings form. */
      proxyHeaders?: Record<string, string>
      /** Optional unsaved provider from the settings form. */
      provider?: 'gemini' | 'openai' | 'anthropic' | 'ollama'
    }

export interface ShellStatus {
  configured: boolean
  /** Primary OTA representative baseUrl (legacy field). */
  baseUrl: string
  /** Primary enabled scriptKey (legacy field). */
  scriptKey: string
  enabledServiceCount: number
  enabledScriptKeyCount: number
  /** Per-file enabled scripts across all enabled scriptKeys (Manage scripts toggles). */
  enabledScriptCount: number
  networkEnabled: boolean
  /** console | logviewer | none */
  logOutputMode: ShellLogOutputMode
  /** Scripts that actually executed on the active tab for the current URL (not RULE match count). */
  triggeredCountOnActiveTab: number
  activeTabUrl: string
  extensionVersion: string
  /** True when server reports a newer extension semver than installed. */
  extensionUpdateAvailable: boolean
  /** Latest extension semver from server when check succeeded. */
  latestExtensionVersion: string | null
  /** Absolute ZIP download URL when server check succeeded. */
  extensionDownloadUrl: string | null
  /** Project version last reported by preset on an http(s) tab; null before first page load. */
  presetVersion: string | null
  /** Runtime OTA stage (stable | alpha) from launcher or manifest; null when unknown. */
  runtimeStage: 'stable' | 'alpha' | null
  /** False when master switch is off globally, for the active tab, or by excluded domain. */
  shellEnabledOnActiveTab: boolean
  /** False when master switch is off for all tabs. */
  shellGloballyEnabled: boolean
  /** True when the active tab's hostname matches the persistent excluded-domains list. */
  shellDisabledByDomain: boolean
  /** Normalized hostname of the active tab when on an HTTP(S) page; empty string otherwise. */
  activeTabHost: string
}

export type ShellResponse =
  | { ok: true; status?: ShellStatus }
  | { ok: true; message?: string }
  | { ok: true; ruleMutation?: { created?: boolean; removed?: boolean } }
  | {
      ok: true
      localRules?: Array<{
        id: string
        scriptKey: string
        script: string
        scriptName: string
        scriptFile: string
        wildcard: string
        mode: 'include' | 'exclude'
      }>
    }
  | { ok: true; xhr: BridgeXhrResponse }
  | { ok: true; dataUrl: string }
  | { ok: true; quickAddRuleContext?: { activeTabUrl: string; items: QuickAddRuleContextItem[] } }
  | { ok: true; shellEnabled?: boolean; incognito?: boolean }
  | { ok: true; disabledDomains?: string[] }
  | { ok: true; debugLogs?: DebugLogEntry[] }
  | { ok: true; debugLogRetention?: LogRetentionConfig; debugLogPruneResult?: LogPruneResult }
  | { ok: true; agentTraces?: AgentRunTrace[]; agentTraceRetention?: LogRetentionConfig; agentTracePruneResult?: LogPruneResult }
  | { ok: true; incognitoLogCollection?: boolean }
  | { ok: true; allowed?: boolean }
  | { ok: true; permissionAllowKeys?: string[] }
  | { ok: true; grantedKeys?: string[] }
  | {
      ok: true
      scriptPermissionEntries?: Array<{
        key: string
        request: ScriptPermissionRequest
        entry: ScriptPermissionRegistryEntry
      }>
      sessionPermissionEntries?: Array<{
        tabId: number
        key: string
        request: ScriptPermissionRequest | null
        decision: ScriptPermissionDecision
      }>
      permissionHistoryEntries?: Array<{
        id: string
        tabId: number
        key: string
        request: ScriptPermissionRequest
        decision: ScriptPermissionDecision
        remember: ScriptPermissionRemember
        decidedAt: number
      }>
    }
  | { ok: true; removed?: boolean }
  | { ok: true; runtimeLoadResults?: RuntimeLoadResult[] }
  | { ok: true; cspReloadScheduled?: boolean }
  | { ok: true; webmcp?: WebMcpProxyResult<unknown> }
  | { ok: true; agentLlm?: AgentLlmGenerateResult }
  | { ok: true; agentLlmModels?: AgentLlmModelInfo[] }
  | { ok: true; extAuthSession?: PublicExtensionServiceAuthSession | null }
  | { ok: true; vaultStatus?: VaultStatusSnapshot; vaultKey?: string; vaultRecoveryCodes?: string[] }
  | { ok: true; vaultTotpDraft?: VaultTotpSetupDraft }
  | {
      ok: true
      vaultWebAuthnChallenge?: {
        challengeId: string
        challenge: string
        prfSalt: string
        vaultId: string
        passkeys: VaultPasskeySummary[]
      }
    }
  | { ok: true; vaultItem?: { summary: VaultPublicItemSummary; payload: VaultSecretPayload } }
  | { ok: true; vaultPendingPrompt?: PendingVaultSidepanelPrompt | null }
  | { ok: true; data?: unknown }
  | { ok: false; error: string }

export async function sendShellMessage(message: ShellMessage): Promise<ShellResponse> {
  return chrome.runtime.sendMessage(message) as Promise<ShellResponse>
}
