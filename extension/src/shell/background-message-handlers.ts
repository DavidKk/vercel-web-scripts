import { setBadgeRuntimeHint } from '@ext/shared/badge-runtime-hint'
import {
  addScriptKeyRule,
  addShellDisabledDomain,
  clearAllRuntimeCachesForEnabledScriptKeys,
  disableShellForTab,
  disableShellGlobally,
  enableShellMaster,
  ensureExtensionServicesState,
  extractHttpHostname,
  getEnabledScriptKeys,
  getIncognitoLogCollectionEnabled,
  getShellDisabledDomains,
  getShellGloballyEnabled,
  getShellNetworkEnabled,
  isShellEnabledForTab,
  isUrlDisabledByDomainList,
  listScriptPermissionRegistryRows,
  loadLocalRulesForEnabledScriptKeys,
  loadQuickAddRuleContext,
  readScriptPermissionRegistry,
  refreshScriptListsForEnabledScriptKeys,
  removePersistentPermissionEntryByKey,
  removeScriptKeyRule,
  removeShellDisabledDomain,
  resetRuntimeStateForEnabledScriptKeys,
  resolveEditorServiceConfig,
  setIncognitoLogCollectionEnabled,
  setShellDisabledDomains,
  setShellLogOutputMode,
  setShellNetworkEnabled,
  syncRulesForEnabledScriptKeys,
  syncShellDisableForCloudflareChallenge,
  writeScriptPermissionRegistry,
} from '@ext/shared/extension-storage'
import { focusOrOpenExtensionPage, focusOrOpenTab } from '@ext/shared/focus-or-open-tab'
import type { ShellMessage, ShellResponse } from '@ext/shared/messages'
import { invalidateTabMatchCache, scheduleTabMatchRefreshForEnabledScriptKeys } from '@ext/shared/tab-match-cache'
import {
  clearAllTabTriggerCounts,
  ensureTabTriggerHydrated,
  getTabBadgePhase,
  getTabTriggerCount,
  getTabTriggerHasError,
  incrementTabTriggerCount,
  markTabTriggerError,
  resetTabTriggerCountsForPageLoad,
  setTabBadgePhase,
} from '@ext/shared/tab-trigger-badge'
import { buildPresetUiExecDecls } from '@shared/preset-launcher-decls'

import { ensureRuntimeLoad } from '../runtime/module-loader'
import { loadServiceAuth, toPublicAuthSession } from '../shared/extension-auth'
import { extensionLogger, permissionLogger } from '../shared/logger'
import { refreshIncognitoLogCollectionCache, refreshShellLogOutputModeCache } from '../shared/shell-log-output-cache'
import {
  handleAgentConfigUpdate,
  handleAgentRulesDelete,
  handleAgentRulesList,
  handleAgentRulesUpsert,
  handleAgentScriptsDelete,
  handleAgentScriptsGet,
  handleAgentScriptsList,
  handleAgentScriptsToggle,
  handleAgentScriptsUpsert,
} from './agent-extension-tools'
import {
  appendExtensionAgentTrace,
  clearExtensionAgentTraces,
  getExtensionAgentTraceRetention,
  getExtensionAgentTraces,
  initExtensionAgentLogStore,
  setExtensionAgentTraceRetention,
} from './agent-log-store'
import {
  handleAgentSkillsDelete,
  handleAgentSkillsGet,
  handleAgentSkillsList,
  handleAgentSkillsMatch,
  handleAgentSkillsSync,
  handleAgentSkillsToggle,
  handleAgentSkillsUpsert,
} from './agent-skill-tools'
import { getProbeDiagnostics, handleAgentWakeRequest, recordAgentProbeNote, resetWakeCooldown } from './agent-wake-store'
import { enrichDebugLogFromSender, handleBridgeXhr, handleCaptureVisibleTab, handleWebConnect } from './background-bridge'
import { executeBackgroundBrowserTool } from './background-browser-tools'
import { handleDebugClearTabSessionPermissions, handleDebugPermissionPrompt, handleDebugRunGmPermissionTest } from './background-debug-permission'
import { buildStatus, refreshAllBadges, updateBadgeForTab } from './background-status'
import { getActiveTab, isReloadableTabUrl, reloadAllReloadableTabs, reloadTab } from './background-tab-utils'
import { applyBootstrapRuntimeHint, scheduleInitializingIdleFallback } from './badge-controller'
import { executeInMainWorldScriptForTab } from './csp-user-script-executor'
import {
  appendDebugLog,
  clearDebugLogs,
  getDebugLogRetention,
  getDebugLogSnapshot,
  initDebugLogStore,
  normalizeDebugLogAppendDetails,
  setDebugLogRetention,
} from './debug-log-store'
import { logoutExtensionAuth, startExtensionAuthLogin } from './extension-auth-flow'
import {
  applyPermissionModalResult,
  clearAllScriptPermissions,
  ensureScriptPermissionForTab,
  listAllowedPermissionKeysForTab,
  listPermissionHistoryEntries,
  listSessionPermissionEntries,
  PERMISSION_MODAL_RESULT_MESSAGE_TYPE,
  PERMISSION_REGISTRY_CHANGED_MESSAGE_TYPE,
  removeSessionPermissionByKey,
  removeSessionPermissionByKeyAllTabs,
  seedTrustedTier1Permissions,
  updateAdminScriptPermissionEntriesBatch,
  updateAdminScriptPermissionEntry,
} from './permission-manager'
import { checkTabSiteAdapter } from './site-adapter-check'
import { executeScriptModelJudgment } from './small-model-executor'
import {
  beginVaultTotpSetup,
  beginVaultWebAuthnChallenge,
  cancelPendingVaultUnlockPrompts,
  changeVaultPassphrase,
  completeVaultWebAuthnUnlock,
  confirmVaultTotpSetup,
  consumeVaultSecretForTab,
  deleteVaultSecretItem,
  deleteVaultWebAuthnPasskey,
  disableVaultTotp,
  ensureVaultSecretForTab,
  finishVaultWebAuthnRegistration,
  getPendingVaultSidepanelPrompt,
  getVaultStatus,
  lockVaultSession,
  pairExistingVault,
  readVaultItemForAdmin,
  resetVaultCompletely,
  resolvePendingVaultSidepanelPrompt,
  setupNewVault,
  syncVaultWithServer,
  unlockVaultSession,
  unlockVaultWithTotp,
  updateVaultAutoLockMinutes,
  upsertVaultSecretItem,
} from './vault-manager'
import { handleWebMcpShellMessage, isWebMcpShellMessage } from './webmcp/webmcp-message-handlers'

declare const __EXTENSION_IS_STORE_BUILD__: boolean | undefined
const IS_STORE_BUILD = typeof __EXTENSION_IS_STORE_BUILD__ === 'boolean' && __EXTENSION_IS_STORE_BUILD__ === true

let cachedBundledPresetUiText: string | null = null

async function loadBundledPresetUiText(): Promise<string | null> {
  if (cachedBundledPresetUiText) {
    return cachedBundledPresetUiText
  }
  if (typeof chrome === 'undefined' || !chrome.runtime?.getURL) {
    return null
  }
  try {
    const res = await fetch(chrome.runtime.getURL('preset-ui.js'))
    if (!res.ok) {
      return null
    }
    const text = await res.text()
    if (text) {
      cachedBundledPresetUiText = text
    }
    return text || null
  } catch {
    return null
  }
}

export async function handleShellMessage(message: ShellMessage, sender: chrome.runtime.MessageSender): Promise<ShellResponse | void> {
  if (isWebMcpShellMessage(message)) {
    return handleWebMcpShellMessage(message, sender)
  }

  switch (message.type) {
    case 'AGENT_SCRIPTS_LIST': {
      return handleAgentScriptsList()
    }
    case 'AGENT_SCRIPTS_GET': {
      return handleAgentScriptsGet(message.details)
    }
    case 'AGENT_SCRIPTS_TOGGLE': {
      return handleAgentScriptsToggle(message.details)
    }
    case 'AGENT_SCRIPTS_UPSERT': {
      return handleAgentScriptsUpsert(message.details)
    }
    case 'AGENT_SCRIPTS_DELETE': {
      return handleAgentScriptsDelete(message.details)
    }
    case 'AGENT_RULES_LIST': {
      return handleAgentRulesList(message.details)
    }
    case 'AGENT_RULES_UPSERT': {
      return handleAgentRulesUpsert(message.details)
    }
    case 'AGENT_RULES_DELETE': {
      return handleAgentRulesDelete(message.details)
    }
    case 'AGENT_CONFIG_UPDATE': {
      return handleAgentConfigUpdate(message.details)
    }
    case 'AGENT_SKILLS_LIST': {
      return handleAgentSkillsList()
    }
    case 'AGENT_SKILLS_GET': {
      return handleAgentSkillsGet(message.details)
    }
    case 'AGENT_SKILLS_TOGGLE': {
      return handleAgentSkillsToggle(message.details)
    }
    case 'AGENT_SKILLS_UPSERT': {
      return handleAgentSkillsUpsert(message.details)
    }
    case 'AGENT_SKILLS_DELETE': {
      return handleAgentSkillsDelete(message.details)
    }
    case 'AGENT_SKILLS_SYNC': {
      return handleAgentSkillsSync()
    }
    case 'AGENT_SKILLS_MATCH': {
      return handleAgentSkillsMatch(message.details)
    }
    case 'AGENT_VAULT_LIST': {
      const status = await getVaultStatus()
      const summary =
        status.items.length > 0
          ? `${status.items.length} Vault credential(s) (${status.state}): ${status.items.map((i) => `${i.key} [${i.type}] -> ${i.allowedHosts.join(', ')}`).join('; ')}.`
          : `0 Vault credentials (${status.state}). Direct user to Extension Admin -> Vault (admin.html#vault) to add credentials.`
      return {
        ok: true,
        data: {
          state: status.state,
          count: status.items.length,
          summary,
          items: status.items,
        },
      }
    }
    case 'VAULT_GET_STATUS': {
      return { ok: true, vaultStatus: await getVaultStatus() }
    }
    case 'VAULT_SETUP': {
      try {
        const { vaultKey, status } = await setupNewVault(message.details.passphrase, { autoLockMinutes: message.details.autoLockMinutes })
        return { ok: true, vaultKey, vaultStatus: status }
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) }
      }
    }
    case 'VAULT_PAIR': {
      try {
        const status = await pairExistingVault(message.details.vaultKey, message.details.passphrase, message.details.totpCode)
        return { ok: true, vaultStatus: status }
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) }
      }
    }
    case 'VAULT_UNLOCK': {
      try {
        const status = await unlockVaultSession(message.details.passphrase)
        return { ok: true, vaultStatus: status }
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) }
      }
    }
    case 'VAULT_TOTP_BEGIN_SETUP': {
      try {
        const vaultTotpDraft = await beginVaultTotpSetup()
        return { ok: true, vaultTotpDraft }
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) }
      }
    }
    case 'VAULT_TOTP_CONFIRM_SETUP': {
      try {
        const { recoveryCodes, status } = await confirmVaultTotpSetup(message.details.code)
        return { ok: true, vaultStatus: status, vaultRecoveryCodes: recoveryCodes }
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) }
      }
    }
    case 'VAULT_TOTP_DISABLE': {
      try {
        const status = await disableVaultTotp(message.details.code)
        return { ok: true, vaultStatus: status }
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) }
      }
    }
    case 'VAULT_TOTP_UNLOCK': {
      try {
        const status = await unlockVaultWithTotp(message.details.code)
        return { ok: true, vaultStatus: status }
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) }
      }
    }
    case 'VAULT_WEBAUTHN_BEGIN_CHALLENGE': {
      try {
        const vaultWebAuthnChallenge = await beginVaultWebAuthnChallenge(message.details.purpose)
        return { ok: true, vaultWebAuthnChallenge }
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) }
      }
    }
    case 'VAULT_WEBAUTHN_FINISH_REGISTER': {
      try {
        const status = await finishVaultWebAuthnRegistration(message.details)
        return { ok: true, vaultStatus: status }
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) }
      }
    }
    case 'VAULT_WEBAUTHN_UNLOCK': {
      try {
        const status = await completeVaultWebAuthnUnlock(message.details)
        return { ok: true, vaultStatus: status }
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) }
      }
    }
    case 'VAULT_WEBAUTHN_DELETE': {
      try {
        const status = await deleteVaultWebAuthnPasskey(message.details.credentialId)
        return { ok: true, vaultStatus: status }
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) }
      }
    }
    case 'VAULT_UNLOCK_CANCEL': {
      cancelPendingVaultUnlockPrompts(message.details?.requestId)
      return { ok: true }
    }
    case 'VAULT_GET_PENDING_PROMPT': {
      return { ok: true, vaultPendingPrompt: await getPendingVaultSidepanelPrompt(message.details?.tabId) }
    }
    case 'VAULT_RESOLVE_PROMPT': {
      try {
        const status = await resolvePendingVaultSidepanelPrompt(message.details)
        return { ok: true, vaultStatus: status }
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) }
      }
    }
    case 'VAULT_LOCK': {
      return { ok: true, vaultStatus: await lockVaultSession() }
    }
    case 'VAULT_RESET': {
      try {
        return { ok: true, vaultStatus: await resetVaultCompletely(message.details) }
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) }
      }
    }
    case 'VAULT_CHANGE_PASSPHRASE': {
      try {
        const status = await changeVaultPassphrase(message.details.currentPassphrase, message.details.newPassphrase)
        return { ok: true, vaultStatus: status }
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) }
      }
    }
    case 'VAULT_SET_AUTO_LOCK': {
      try {
        const status = await updateVaultAutoLockMinutes(message.details.autoLockMinutes)
        return { ok: true, vaultStatus: status }
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) }
      }
    }
    case 'VAULT_UPSERT_ITEM': {
      try {
        await upsertVaultSecretItem(message.details)
        return { ok: true, vaultStatus: await getVaultStatus() }
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) }
      }
    }
    case 'VAULT_READ_ADMIN_ITEM': {
      try {
        const vaultItem = await readVaultItemForAdmin(message.details.key)
        return { ok: true, vaultItem }
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) }
      }
    }
    case 'VAULT_DELETE_ITEM': {
      try {
        const status = await deleteVaultSecretItem(message.details.key)
        return { ok: true, vaultStatus: status }
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) }
      }
    }
    case 'VAULT_SYNC': {
      try {
        const status = await syncVaultWithServer(message.details)
        return { ok: true, vaultStatus: status }
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) }
      }
    }
    case 'VAULT_CONSUME_SECRET': {
      try {
        const { secret } = await consumeVaultSecretForTab({
          tabId: sender.tab?.id,
          tabUrl: sender.tab?.url,
          secretKey: message.details.key,
          permission: message.details.permission,
        })
        return { ok: true, data: secret }
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) }
      }
    }
    case 'VAULT_ENSURE_SECRET': {
      try {
        const secret = await ensureVaultSecretForTab({
          tabId: sender.tab?.id,
          tabUrl: sender.tab?.url,
          secretKey: message.details.key,
          options: message.details.options,
          permission: message.details.permission,
        })
        return { ok: true, data: secret }
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) }
      }
    }
    case 'GM_XHR': {
      return handleBridgeXhr(message.details, sender.tab?.id, sender.tab?.url)
    }
    case 'CAPTURE_VISIBLE_TAB': {
      try {
        return await handleCaptureVisibleTab(message, sender.tab?.id, sender.tab?.windowId, sender.tab?.url)
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error)
        return { ok: false, error: msg }
      }
    }
    case 'RUNTIME_ENSURE_LOAD': {
      const tabId = sender.tab?.id
      if (tabId == null) {
        return { ok: false, error: 'No tab for runtime load.' }
      }
      if (!(await isShellEnabledForTab(tabId))) {
        return { ok: false, error: 'Extension is disabled on this tab.' }
      }
      try {
        const runtimeLoadResults = await ensureRuntimeLoad({
          tabId,
          pageUrl: message.details.pageUrl,
          entries: message.details.entries,
          traceId: message.details.traceId,
        })
        return { ok: true, runtimeLoadResults }
      } catch (error) {
        const log = message.details.traceId ? extensionLogger.withTrace(message.details.traceId) : extensionLogger
        log.error('[ModuleLoad] RUNTIME_ENSURE_LOAD failed:', error)
        return { ok: false, error: error instanceof Error ? error.message : String(error) }
      }
    }
    case 'SCRIPT_PERMISSION_ENSURE': {
      const tabId = sender.tab?.id
      if (tabId == null) {
        permissionLogger.warn('ensure:no-tab')
        return { ok: false, error: 'No tab for permission request.' }
      }
      permissionLogger.debug('message:SCRIPT_PERMISSION_ENSURE', {
        tabId,
        file: message.request.file,
        capability: message.request.capability,
        resource: message.request.resource,
      })
      const allowed = await ensureScriptPermissionForTab(tabId, message.request)
      return { ok: true, allowed }
    }
    case PERMISSION_MODAL_RESULT_MESSAGE_TYPE: {
      await applyPermissionModalResult(message.payload)
      return { ok: true }
    }
    case 'GET_PAGE_PERMISSION_ALLOW_KEYS': {
      const tabId = sender.tab?.id
      if (tabId == null) {
        return { ok: false, error: 'No tab for permission allow keys.' }
      }
      const permissionAllowKeys = await listAllowedPermissionKeysForTab(tabId)
      return { ok: true, permissionAllowKeys }
    }
    case 'CLEAR_ALL_SCRIPT_PERMISSIONS': {
      await clearAllScriptPermissions()
      return { ok: true, message: 'All script permissions cleared.' }
    }
    case 'GET_SCRIPT_PERMISSION_REGISTRY': {
      const registry = await readScriptPermissionRegistry()
      return {
        ok: true,
        scriptPermissionEntries: listScriptPermissionRegistryRows(registry),
        sessionPermissionEntries: listSessionPermissionEntries(),
        permissionHistoryEntries: await listPermissionHistoryEntries(),
      }
    }
    case 'REMOVE_SCRIPT_PERMISSION_ENTRY': {
      const registry = await readScriptPermissionRegistry()
      const next = removePersistentPermissionEntryByKey(registry, message.key)
      const removedRegistry = Object.keys(registry.entries).length !== Object.keys(next.entries).length
      if (removedRegistry) {
        await writeScriptPermissionRegistry(next)
      }
      const removedSession = removeSessionPermissionByKeyAllTabs(message.key)
      if (removedRegistry || removedSession) {
        void chrome.runtime.sendMessage({ type: PERMISSION_REGISTRY_CHANGED_MESSAGE_TYPE }).catch(() => undefined)
      }
      return { ok: true, removed: removedRegistry || removedSession }
    }
    case 'REMOVE_SESSION_PERMISSION_ENTRY': {
      const removed = removeSessionPermissionByKey(message.tabId, message.key)
      return { ok: true, removed }
    }
    case 'UPDATE_SCRIPT_PERMISSION_ENTRY': {
      try {
        await updateAdminScriptPermissionEntry({
          registryKey: message.registryKey,
          request: message.request,
          scope: message.scope,
          tabId: message.tabId,
          decision: message.decision,
          policy: message.policy,
        })
        return { ok: true }
      } catch (error) {
        return {
          ok: false,
          error: error instanceof Error ? error.message : String(error),
        }
      }
    }
    case 'UPDATE_SCRIPT_PERMISSION_ENTRIES': {
      try {
        await updateAdminScriptPermissionEntriesBatch(message.updates)
        return { ok: true }
      } catch (error) {
        return {
          ok: false,
          error: error instanceof Error ? error.message : String(error),
        }
      }
    }
    case 'SCRIPT_PERMISSION_SEED_TRUST_TIER1': {
      const tabId = sender.tab?.id
      if (tabId == null) {
        return { ok: false, error: 'No tab for trust tier-1 seed.' }
      }
      const grantedKeys = await seedTrustedTier1Permissions(tabId, message.context)
      return { ok: true, grantedKeys }
    }
    case 'DEBUG_PERMISSION_PROMPT': {
      return handleDebugPermissionPrompt(message, sender)
    }
    case 'DEBUG_CLEAR_TAB_SESSION_PERMISSIONS': {
      return handleDebugClearTabSessionPermissions()
    }
    case 'DEBUG_RUN_GM_PERMISSION_TEST': {
      return handleDebugRunGmPermissionTest(message, sender)
    }
    case 'WEB_CONNECT_EXTENSION': {
      return handleWebConnect(message.details)
    }
    case 'EXT_AUTH_STATUS': {
      const session = await loadServiceAuth(message.serviceId)
      return { ok: true, extAuthSession: toPublicAuthSession(session) }
    }
    case 'EXT_AUTH_LOGIN': {
      return startExtensionAuthLogin(message.serviceId, message.baseUrl, message.label)
    }
    case 'EXT_AUTH_LOGOUT': {
      await logoutExtensionAuth(message.serviceId, message.baseUrl)
      return { ok: true, extAuthSession: null }
    }
    case 'GET_STATUS': {
      return { ok: true, status: await buildStatus({ network: message.network }) }
    }
    case 'GET_SHELL_ENABLED_FOR_SENDER': {
      const tabId = sender?.tab?.id
      const incognito = sender?.tab?.incognito === true
      const senderUrl = message.url || sender?.tab?.url
      if (tabId == null) {
        const [globalEnabled, disabledDomains] = await Promise.all([getShellGloballyEnabled(), getShellDisabledDomains()])
        return { ok: true, shellEnabled: globalEnabled && !isUrlDisabledByDomainList(senderUrl, disabledDomains), incognito }
      }
      return { ok: true, shellEnabled: await isShellEnabledForTab(tabId, senderUrl), incognito }
    }
    case 'GET_SHELL_DISABLED_DOMAINS': {
      return { ok: true, disabledDomains: await getShellDisabledDomains() }
    }
    case 'SET_SHELL_DISABLED_DOMAINS': {
      const previous = await getShellDisabledDomains()
      const disabledDomains = await setShellDisabledDomains(message.domains)
      const allTabs = await chrome.tabs.query({}).catch(() => [])
      for (const openTab of allTabs) {
        if (openTab.id == null || !openTab.url) continue
        const wasDisabled = isUrlDisabledByDomainList(openTab.url, previous)
        const nowDisabled = isUrlDisabledByDomainList(openTab.url, disabledDomains)
        if (!wasDisabled && nowDisabled) {
          chrome.tabs
            .sendMessage(openTab.id, {
              type: 'MAGICKMONKEY_SHELL_ENABLED_CHANGED',
              payload: { enabled: false },
            })
            .catch(() => undefined)
        }
      }
      await refreshAllBadges()
      return { ok: true, disabledDomains }
    }
    case 'SYNC_CLOUDFLARE_CHALLENGE_SHELL_DISABLE': {
      const tabId = sender?.tab?.id
      const url = message.details.url || sender?.tab?.url || ''
      if (tabId == null) {
        return { ok: false, error: 'No sender tab for Cloudflare challenge shell sync.' }
      }
      await syncShellDisableForCloudflareChallenge(tabId, url)
      await updateBadgeForTab(tabId, url)
      return { ok: true }
    }
    case 'SET_NETWORK': {
      const previous = await getShellNetworkEnabled()
      await setShellNetworkEnabled(message.enabled)
      const next = await getShellNetworkEnabled()
      extensionLogger.debug(`[Shell network] toggle requested=${message.enabled} previous=${previous} next=${next}`)
      return { ok: true }
    }
    case 'SET_SHELL_ENABLED': {
      const tab = await getActiveTab()
      if (message.enabled) {
        const wasGlobalOff = !(await getShellGloballyEnabled())
        await enableShellMaster(tab?.id, {
          clearAllTabDisables: wasGlobalOff || tab?.id == null,
        })
        const activeHost = extractHttpHostname(tab?.url)
        if (activeHost) {
          const disabledDomains = await getShellDisabledDomains()
          if (isUrlDisabledByDomainList(tab?.url, disabledDomains)) {
            await removeShellDisabledDomain(activeHost)
          }
        }
        if (wasGlobalOff) {
          await reloadAllReloadableTabs()
        } else {
          await reloadTab(tab)
        }
        await refreshAllBadges()
        return { ok: true, message: 'Extension enabled.' }
      }
      if (message.scope === 'domain') {
        const host = extractHttpHostname(tab?.url)
        if (!host) {
          return { ok: false, error: 'Current tab has no HTTP(S) domain.' }
        }
        const disabledDomains = await addShellDisabledDomain(host)
        const allTabs = await chrome.tabs.query({}).catch(() => [])
        const matchingTabs = allTabs.filter((openTab) => openTab.id != null && isUrlDisabledByDomainList(openTab.url, disabledDomains))
        for (const openTab of matchingTabs) {
          if (openTab.id != null) {
            chrome.tabs
              .sendMessage(openTab.id, {
                type: 'MAGICKMONKEY_SHELL_ENABLED_CHANGED',
                payload: { enabled: false },
              })
              .catch(() => undefined)
          }
        }
        await Promise.all(matchingTabs.map((openTab) => reloadTab(openTab)))
        await refreshAllBadges()
        return { ok: true, message: `Extension disabled on ${host}.` }
      }
      if (message.scope === 'global') {
        await disableShellGlobally()
        const allTabs = await chrome.tabs.query({}).catch(() => [])
        for (const openTab of allTabs) {
          if (openTab.id != null) {
            chrome.tabs
              .sendMessage(openTab.id, {
                type: 'MAGICKMONKEY_SHELL_ENABLED_CHANGED',
                payload: { enabled: false },
              })
              .catch(() => undefined)
          }
        }
        await reloadAllReloadableTabs()
        await refreshAllBadges()
        return { ok: true, message: 'Extension disabled on all tabs.' }
      }
      if (message.scope === 'tab') {
        if (tab?.id == null) {
          return { ok: false, error: 'No active tab.' }
        }
        await disableShellForTab(tab.id)
        chrome.tabs
          .sendMessage(tab.id, {
            type: 'MAGICKMONKEY_SHELL_ENABLED_CHANGED',
            payload: { enabled: false },
          })
          .catch(() => undefined)
        await reloadTab(tab)
        await refreshAllBadges()
        return { ok: true, message: 'Extension disabled on this tab.' }
      }
      return { ok: false, error: 'Choose this tab or all tabs to disable.' }
    }
    case 'SET_LOG_OUTPUT_MODE': {
      await setShellLogOutputMode(message.mode)
      await refreshShellLogOutputModeCache()
      extensionLogger.debug(`[Shell log output] mode=${message.mode}`)
      return { ok: true }
    }
    case 'UPDATE_RUNTIME': {
      const enabledKeys = getEnabledScriptKeys((await ensureExtensionServicesState()).services)
      if (enabledKeys.length === 0) {
        return { ok: false, error: 'Configure at least one enabled service first.' }
      }
      const cleared = await clearAllRuntimeCachesForEnabledScriptKeys()
      await refreshScriptListsForEnabledScriptKeys()
      await invalidateTabMatchCache()
      await clearAllTabTriggerCounts()
      await setBadgeRuntimeHint('update')
      const activeAfterUpdate = await getActiveTab()
      if (activeAfterUpdate?.id != null) {
        await updateBadgeForTab(activeAfterUpdate.id, activeAfterUpdate.url)
      }
      await reloadTab(activeAfterUpdate)
      return {
        ok: true,
        message: cleared > 1 ? `Runtime cache cleared for ${cleared} script keys.` : 'Runtime cache cleared.',
      }
    }
    case 'RESET_RUNTIME': {
      const enabledKeys = getEnabledScriptKeys((await ensureExtensionServicesState()).services)
      if (enabledKeys.length === 0) {
        return { ok: false, error: 'Configure at least one enabled service first.' }
      }
      await resetRuntimeStateForEnabledScriptKeys()
      await invalidateTabMatchCache()
      await clearAllTabTriggerCounts()
      await setBadgeRuntimeHint('reset')
      const activeAfterReset = await getActiveTab()
      if (activeAfterReset?.id != null) {
        await updateBadgeForTab(activeAfterReset.id, activeAfterReset.url)
      }
      await reloadTab(activeAfterReset)
      return {
        ok: true,
        message: enabledKeys.length > 1 ? `Runtime state reset for ${enabledKeys.length} script keys.` : 'Runtime state reset.',
      }
    }
    case 'OPEN_EDITOR': {
      const editorConfig = await resolveEditorServiceConfig()
      if (!editorConfig?.baseUrl) {
        return { ok: false, error: 'Configure at least one enabled service first.' }
      }
      await focusOrOpenTab(`${editorConfig.baseUrl.replace(/\/$/, '')}/editor`)
      return { ok: true }
    }
    case 'OPEN_SCRIPTS_PAGE': {
      await focusOrOpenExtensionPage('admin.html#scripts')
      return { ok: true }
    }
    case 'OPEN_RULES_PAGE': {
      await focusOrOpenExtensionPage('admin.html#rules')
      return { ok: true }
    }
    case 'OPEN_OPTIONS': {
      await focusOrOpenExtensionPage('admin.html#servers')
      return { ok: true }
    }
    case 'OPEN_ADMIN_PAGE': {
      const page = typeof (message as { page?: unknown }).page === 'string' && (message as { page?: string }).page ? (message as { page: string }).page : 'admin.html#agents/inpage'
      await focusOrOpenExtensionPage(page)
      return { ok: true }
    }
    case 'AGENT_BROWSER_CONTROL': {
      const m = message as { tool?: string; details?: Record<string, unknown>; tabId?: number }
      return await executeBackgroundBrowserTool(m.tool ?? '', m.details ?? {}, m.tabId ?? sender.tab?.id, focusOrOpenExtensionPage)
    }
    case 'RELOAD_ACTIVE_TAB': {
      const tab = await getActiveTab()
      if (tab?.id == null) {
        return { ok: false, error: 'No active tab.' }
      }
      if (!isReloadableTabUrl(tab.url)) {
        return { ok: false, error: 'Cannot reload this tab (system pages are not supported).' }
      }
      await chrome.tabs.reload(tab.id)
      return { ok: true, message: 'Tab reloaded.' }
    }
    case 'SYNC_RULES': {
      const enabledKeys = getEnabledScriptKeys((await ensureExtensionServicesState()).services)
      if (enabledKeys.length === 0) {
        return { ok: false, error: 'Configure at least one enabled service first.' }
      }
      const results = await syncRulesForEnabledScriptKeys()
      if (IS_STORE_BUILD) {
        await clearAllRuntimeCachesForEnabledScriptKeys()
        await refreshScriptListsForEnabledScriptKeys()
        await invalidateTabMatchCache()
      }
      const total = results.reduce((sum, row) => sum + row.count, 0)
      const tab = await getActiveTab()
      if (tab?.url?.startsWith('http')) {
        await scheduleTabMatchRefreshForEnabledScriptKeys(tab.url)
      }
      return {
        ok: true,
        message: results.length > 1 ? `Synced ${total} rule(s) across ${results.length} script keys.` : `Synced ${total} rule(s).`,
      }
    }
    case 'GET_QUICK_ADD_RULE_CONTEXT': {
      const tab = await getActiveTab()
      const activeTabUrl = tab?.url ?? ''
      const items = await loadQuickAddRuleContext(activeTabUrl)
      return {
        ok: true,
        quickAddRuleContext: {
          activeTabUrl,
          items,
        },
      }
    }
    case 'GET_LOCAL_RULES': {
      const localRules = await loadLocalRulesForEnabledScriptKeys()
      return {
        ok: true,
        localRules,
      }
    }
    case 'ADD_LOCAL_RULE': {
      const created = await addScriptKeyRule(message.details.scriptKey, message.details.script, message.details.wildcard, message.details.mode)
      const tab = await getActiveTab()
      if (tab?.url?.startsWith('http')) {
        await scheduleTabMatchRefreshForEnabledScriptKeys(tab.url)
      }
      return {
        ok: true,
        message: created ? 'Local rule added.' : 'Local rule already exists.',
        ruleMutation: { created },
      }
    }
    case 'REMOVE_LOCAL_RULE': {
      const removed = await removeScriptKeyRule(message.details.scriptKey, message.details.script, message.details.wildcard, message.details.mode)
      const tab = await getActiveTab()
      if (tab?.url?.startsWith('http')) {
        await scheduleTabMatchRefreshForEnabledScriptKeys(tab.url)
      }
      return {
        ok: true,
        message: removed ? 'Local rule removed.' : 'Local rule not found.',
        ruleMutation: { removed },
      }
    }
    case 'TAB_PAGE_LOAD': {
      const tab = sender?.tab
      if (tab?.id == null) {
        return { ok: true }
      }
      const url = tab.url ?? message.details.url
      await syncShellDisableForCloudflareChallenge(tab.id, url)
      await resetTabTriggerCountsForPageLoad(tab.id, url)
      scheduleInitializingIdleFallback(tab.id, updateBadgeForTab)
      await updateBadgeForTab(tab.id, url)
      return { ok: true }
    }
    case 'PAGE_BOOTSTRAP_READY': {
      const tab = sender?.tab
      if (tab?.id == null) {
        return { ok: true }
      }
      const url = tab.url ?? message.details.url
      await ensureTabTriggerHydrated()
      await applyBootstrapRuntimeHint(tab.id, url, updateBadgeForTab)
      if (getTabTriggerCount(tab.id) === 0 && !getTabTriggerHasError(tab.id)) {
        const phase = getTabBadgePhase(tab.id)
        if (phase !== 'reset-done' && phase !== 'update-done') {
          await setTabBadgePhase(tab.id, url, 'idle')
        }
      }
      await updateBadgeForTab(tab.id, url)
      return { ok: true }
    }
    case 'PAGE_BOOTSTRAP_SKIPPED': {
      const tab = sender?.tab
      if (tab?.id == null) {
        return { ok: true }
      }
      const url = tab.url ?? message.details.url
      await ensureTabTriggerHydrated()
      if (getTabTriggerCount(tab.id) === 0 && !getTabTriggerHasError(tab.id)) {
        await setTabBadgePhase(tab.id, url, message.details.reason === 'no-config' ? 'no-config' : 'idle')
      }
      await updateBadgeForTab(tab.id, url)
      return { ok: true }
    }
    case 'SCRIPT_TRIGGERED': {
      const tab = sender?.tab
      if (tab?.id == null) {
        return { ok: true }
      }
      const { file, runAt, scriptKey } = message.details
      const dedupeKey = `${scriptKey ?? ''}|${file}|${runAt}`
      await incrementTabTriggerCount(tab.id, tab.url, dedupeKey)
      await updateBadgeForTab(tab.id, tab.url)
      return { ok: true }
    }
    case 'SCRIPT_FAILED': {
      const tab = sender?.tab
      if (tab?.id == null) {
        return { ok: true }
      }
      await markTabTriggerError(tab.id, tab.url)
      await updateBadgeForTab(tab.id, tab.url)
      return { ok: true }
    }
    case 'APPEND_DEBUG_LOG': {
      await initDebugLogStore()
      const entries = normalizeDebugLogAppendDetails(message.details).map((entry) => enrichDebugLogFromSender(entry, sender))
      appendDebugLog(entries)
      return { ok: true }
    }
    case 'GET_DEBUG_LOGS': {
      await initDebugLogStore()
      return { ok: true, debugLogs: getDebugLogSnapshot() }
    }
    case 'GET_DEBUG_LOG_RETENTION': {
      await initDebugLogStore()
      return { ok: true, debugLogRetention: getDebugLogRetention() }
    }
    case 'SET_DEBUG_LOG_RETENTION': {
      await initDebugLogStore()
      const result = await setDebugLogRetention(message.retention)
      return {
        ok: true,
        debugLogRetention: result.retention,
        debugLogPruneResult: { deletedCount: result.deletedCount, remainingCount: result.remainingCount },
      }
    }
    case 'APPEND_AGENT_TRACE': {
      await initExtensionAgentLogStore()
      appendExtensionAgentTrace(message.trace)
      return { ok: true }
    }
    case 'REQUEST_AGENT_WAKE': {
      const result = await handleAgentWakeRequest(message.details, {
        tabId: sender?.tab?.id,
        url: sender?.tab?.url,
      })
      if (result.ok && result.decision === 'allowed' && result.pending && sender?.tab?.id != null) {
        void chrome.tabs
          .sendMessage(sender.tab.id, {
            type: 'MAGICKMONKEY_AGENT_WAKE',
            payload: result.pending,
          })
          .catch(() => undefined)
      }
      return { ok: true, data: result }
    }
    case 'CHECK_SITE_ADAPTER': {
      const result = await checkTabSiteAdapter(message.details, {
        tabId: sender?.tab?.id,
        url: sender?.tab?.url,
      })
      return { ok: true, data: result }
    }
    case 'ASK_SCRIPT_MODEL': {
      const result = await executeScriptModelJudgment(message.details, {
        tabId: sender?.tab?.id,
        url: sender?.tab?.url,
      })
      return { ok: true, data: result }
    }
    case 'RECORD_PROBE_NOTE': {
      const note = await recordAgentProbeNote({
        reason: message.details.reason,
        script: message.details.script,
        detail: message.details.detail,
        tabId: sender?.tab?.id,
        url: sender?.tab?.url,
      })
      return { ok: true, data: note }
    }
    case 'GET_PROBE_DIAGNOSTICS': {
      const diagnostics = await getProbeDiagnostics({
        host: message.details?.host,
        tabId: message.details?.tabId ?? sender?.tab?.id,
      })
      return { ok: true, data: diagnostics }
    }
    case 'RESET_WAKE_COOLDOWN': {
      const cleared = await resetWakeCooldown(message.details?.key)
      return { ok: true, data: cleared }
    }
    case 'GET_AGENT_TRACES': {
      await initExtensionAgentLogStore()
      return { ok: true, agentTraces: getExtensionAgentTraces() }
    }
    case 'CLEAR_AGENT_TRACES': {
      await initExtensionAgentLogStore()
      clearExtensionAgentTraces()
      return { ok: true }
    }
    case 'GET_AGENT_TRACE_RETENTION': {
      await initExtensionAgentLogStore()
      return { ok: true, agentTraceRetention: getExtensionAgentTraceRetention() }
    }
    case 'SET_AGENT_TRACE_RETENTION': {
      await initExtensionAgentLogStore()
      const result = await setExtensionAgentTraceRetention(message.retention)
      return {
        ok: true,
        agentTraceRetention: result.retention,
        agentTracePruneResult: { deletedCount: result.deletedCount, remainingCount: result.remainingCount },
      }
    }
    case 'GET_INCOGNITO_LOG_COLLECTION': {
      return { ok: true, incognitoLogCollection: await getIncognitoLogCollectionEnabled() }
    }
    case 'SET_INCOGNITO_LOG_COLLECTION': {
      await setIncognitoLogCollectionEnabled(message.enabled)
      await refreshIncognitoLogCollectionCache()
      return { ok: true, incognitoLogCollection: message.enabled }
    }
    case 'CLEAR_DEBUG_LOGS': {
      clearDebugLogs()
      return { ok: true }
    }
    case 'ENSURE_CSP_STRIP_RELOAD_FOR_INJECTION': {
      return { ok: true, cspReloadScheduled: false }
    }
    case 'EXECUTE_USER_SCRIPT': {
      const tabId = sender?.tab?.id
      if (tabId == null) {
        return { ok: false, error: 'No sender tab for main-world execute.' }
      }
      if (!(await isShellEnabledForTab(tabId))) {
        return { ok: false, error: 'Extension is disabled on this tab.' }
      }
      const { mode } = message.details
      if (mode === 'bundled-preset-ui') {
        const bundledUiText = await loadBundledPresetUiText()
        if (!bundledUiText) {
          return { ok: false, error: 'Failed to load bundled preset-ui.js.' }
        }
        const uiResult = await executeInMainWorldScriptForTab(tabId, 'global', {
          withBody: `${buildPresetUiExecDecls()}\n${bundledUiText}`,
        })
        if (uiResult.ok) {
          return { ok: true, message: 'Bundled preset-ui execute complete.' }
        }
        return { ok: false, error: uiResult.cspBlocked ? 'CSP blocked main-world script execution on this page.' : uiResult.message }
      }
      const source = mode === 'preset' ? { decls: message.details.decls, presetCode: message.details.presetCode } : { withBody: message.details.withBody }
      const result = await executeInMainWorldScriptForTab(tabId, mode, source)
      if (result.ok) {
        return { ok: true, message: 'Main-world execute complete.' }
      }
      if (result.cspBlocked) {
        return {
          ok: false,
          error: 'CSP blocked main-world script execution on this page.',
        }
      }
      return { ok: false, error: result.message }
    }
    default:
      return { ok: false, error: 'Unknown message' }
  }
}
