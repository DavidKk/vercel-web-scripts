import { openExtensionSecret, type SealedExtensionSecret, sealExtensionSecret } from '@ext/shared/credential-vault'
import { hasStoredExtensionModelProfiles, loadExtensionModelProfilesStore, saveExtensionModelProfilesStore } from '@ext/shared/model-profiles-vault'
import { isAgentLlmProviderId } from '@ext/shell/webmcp/agent-llm-providers'
import { normalizeProxyHeaders } from '@ext/shell/webmcp/agent-llm-proxy-headers'
import type { AgentLlmConfig, AgentPrefs } from '@ext/shell/webmcp/agent-types'
import { DEFAULT_AGENT_LLM_CONFIG, DEFAULT_AGENT_PREFS, syncActiveProviderIntoByProvider, VWS_AGENT_LLM_CONFIG_KEY, VWS_AGENT_PREFS_KEY } from '@ext/shell/webmcp/agent-types'
import { getActiveModelProfile, upsertModelProfile } from '@shared/agent/model-profiles'

/** Serialize all LLM config writes to avoid load→mutate→save races. */
let agentLlmConfigWriteChain: Promise<unknown> = Promise.resolve()

/**
 * Normalize stored LLM config (legacy flat rows without byProvider / proxyHeaders).
 * @param raw Partial stored value
 * @returns Full config with active provider stashed in byProvider
 */
function normalizeAgentLlmConfig(raw: Partial<AgentLlmConfig> | undefined): AgentLlmConfig {
  const provider = raw?.provider && isAgentLlmProviderId(raw.provider) ? raw.provider : DEFAULT_AGENT_LLM_CONFIG.provider
  const merged: AgentLlmConfig = {
    ...DEFAULT_AGENT_LLM_CONFIG,
    ...raw,
    provider,
    proxyHeaders: normalizeProxyHeaders(raw?.proxyHeaders ?? DEFAULT_AGENT_LLM_CONFIG.proxyHeaders),
    byProvider: {
      ...DEFAULT_AGENT_LLM_CONFIG.byProvider,
      ...raw?.byProvider,
    },
  }
  return syncActiveProviderIntoByProvider(merged)
}

/**
 * Load agent LLM config from extension storage (preferring Admin Model Channels).
 */
export async function loadAgentLlmConfig(): Promise<AgentLlmConfig> {
  if (await hasStoredExtensionModelProfiles()) {
    const store = await loadExtensionModelProfilesStore()
    const active = getActiveModelProfile(store)
    if (active.config.provider === 'browser-ai' || active.config.provider === 'browser-local') {
      return normalizeAgentLlmConfig({
        provider: 'openai',
        apiKey: '',
        model: active.config.model?.trim() ?? '',
        baseUrl: '',
        proxyEnabled: false,
        proxyHeaders: {},
      })
    }
    const provider: AgentLlmConfig['provider'] =
      active.config.provider === 'claude' ? 'anthropic' : active.config.provider === 'gemini' ? 'gemini' : active.config.provider === 'ollama' ? 'ollama' : 'openai'
    const baseUrl = active.config.baseUrl?.trim() ?? ''
    return normalizeAgentLlmConfig({
      provider,
      apiKey: active.config.apiKey?.trim() ?? '',
      model: active.config.model?.trim() ?? '',
      baseUrl,
      proxyEnabled: Boolean(baseUrl),
      proxyHeaders: {},
    })
  }
  const stored = await chrome.storage.local.get(VWS_AGENT_LLM_CONFIG_KEY)
  const raw = stored?.[VWS_AGENT_LLM_CONFIG_KEY] as (Omit<Partial<AgentLlmConfig>, 'apiKey'> & { apiKey?: string | SealedExtensionSecret }) | undefined
  const apiKey = raw?.apiKey ? ((await openExtensionSecret(raw.apiKey, `legacy-llm:${raw.provider ?? 'default'}`)) ?? '') : ''
  return normalizeAgentLlmConfig({ ...raw, apiKey })
}

/**
 * Update the selected model ID in the active Admin Model Channel profile (or legacy storage).
 */
export async function updateActiveModelId(modelId: string): Promise<void> {
  if (await hasStoredExtensionModelProfiles()) {
    const store = await loadExtensionModelProfilesStore()
    const active = getActiveModelProfile(store)
    const nextStore = upsertModelProfile(store, {
      ...active,
      config: {
        ...active.config,
        model: modelId,
      },
    })
    await saveExtensionModelProfilesStore(nextStore)
    return
  }
  await updateAgentLlmConfig((current) => ({ ...current, model: modelId }))
}

/**
 * Persist agent LLM config.
 * @param config LLM config
 */
export async function saveAgentLlmConfig(config: AgentLlmConfig): Promise<void> {
  const normalized = normalizeAgentLlmConfig(config)
  const sealedApiKey = normalized.apiKey ? await sealExtensionSecret(normalized.apiKey, `legacy-llm:${normalized.provider}`) : ''
  await chrome.storage.local.set({
    [VWS_AGENT_LLM_CONFIG_KEY]: {
      ...normalized,
      apiKey: sealedApiKey,
      byProvider: Object.fromEntries(
        Object.entries(normalized.byProvider ?? {}).map(([key, val]) => [key, val ? { ...val, apiKey: key === normalized.provider ? '' : val.apiKey ? '' : '' } : val])
      ),
    },
  })
}

/**
 * Read-modify-write LLM config on a serialized queue.
 * Mutator runs after the latest load inside the queue — re-read form values inside mutator when needed.
 */
export async function updateAgentLlmConfig(mutator: (current: AgentLlmConfig) => AgentLlmConfig | Promise<AgentLlmConfig>): Promise<AgentLlmConfig> {
  const run = agentLlmConfigWriteChain.then(async () => {
    const current = await loadAgentLlmConfig()
    const next = await mutator(current)
    await saveAgentLlmConfig(next)
    return next
  })
  agentLlmConfigWriteChain = run.then(
    () => undefined,
    () => undefined
  )
  return run
}

/** Test helper: wait until queued LLM writes settle. */
export async function flushAgentLlmConfigWritesForTests(): Promise<void> {
  await agentLlmConfigWriteChain
}

/**
 * Load agent preferences from extension storage.
 */
export async function loadAgentPrefs(): Promise<AgentPrefs> {
  const stored = await chrome.storage.local.get(VWS_AGENT_PREFS_KEY)
  const raw = stored[VWS_AGENT_PREFS_KEY] as AgentPrefs | undefined
  return {
    ...DEFAULT_AGENT_PREFS,
    ...raw,
    global: {
      ...DEFAULT_AGENT_PREFS.global,
      ...raw?.global,
    },
    byHost: raw?.byHost ?? {},
  }
}

/**
 * Persist agent preferences.
 * @param prefs Preferences object
 */
export async function saveAgentPrefs(prefs: AgentPrefs): Promise<void> {
  await chrome.storage.local.set({ [VWS_AGENT_PREFS_KEY]: prefs })
}
