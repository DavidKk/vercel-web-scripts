/**
 * Shared types for OpenAPI Agent, model channel profiles, and tool calling protocols.
 * Adheres strictly to Zero-SDK (pure standard OpenAPI/OpenAI-compatible schemas).
 */

export type AgentProviderType =
  'gpt' | 'openai' | 'deepseek' | 'claude' | 'gemini' | 'cpa' | 'magpie' | 'ollama' | 'lm-studio' | 'vercel-free' | 'kilo-free' | 'browser-ai' | 'browser-local' | 'custom'

/**
 * Whitelist and blacklist filtering rules for models.
 */
export interface ModelFilterOptions {
  whitelist?: string[]
  blacklist?: string[]
}

/**
 * Ephemeral Agent configuration containing endpoint, credentials, and parameters.
 */
export interface EphemeralAgentConfig {
  provider: AgentProviderType
  model: string
  baseUrl?: string
  modelsEndpoint?: string
  apiKey?: string
  /** Set by content-script vault sanitizer (`stripSecretsFromModelProfilesJson`) when an encrypted API key exists in extension storage. */
  hasApiKey?: boolean
  stream?: boolean
  temperature?: number
  maxTokens?: number
  /** Mark this channel as a small/compact model so Agent defaults to the compact system prompt & budget. */
  isSmallModel?: boolean
  /** System prompt preset selection: auto-matched by model size, or pinned to standard/compact. */
  systemPromptId?: 'auto' | 'preset:standard' | 'preset:compact'
}

/**
 * Model channel profile managed by the user.
 */
export interface AgentModelProfile {
  id: string
  name: string
  config: EphemeralAgentConfig
  filter?: ModelFilterOptions
  isDefault?: boolean
}

/**
 * Storage envelope for persisted model channel profiles and active selection.
 */
export interface ModelChannelStore {
  activeProfileId: string
  profiles: AgentModelProfile[]
}

/**
 * OpenAPI-compatible Function tool definition.
 */
export interface AgentToolDefinition {
  type: 'function'
  function: {
    name: string
    description: string
    parameters: Record<string, unknown>
  }
}

/**
 * OpenAPI-compatible Tool Call payload from assistant message.
 */
export interface AgentToolCall {
  id: string
  type: 'function'
  function: {
    name: string
    arguments: string
  }
  /** Gemini thinking models attach this to functionCall parts; echoed back across turns. */
  thoughtSignature?: string
}

/**
 * Standard Agent chat message representation.
 */
export interface AgentChatMessage {
  role: 'user' | 'assistant' | 'system' | 'tool'
  content: string | null
  name?: string
  tool_call_id?: string
  tool_calls?: AgentToolCall[]
}

/**
 * Response object returned by Agent completion client.
 */
export interface AgentCompletionResponse {
  text: string
  toolCalls?: AgentToolCall[]
  latencyMs?: number
  finishReason?: string
  emptyReason?: string
}

/**
 * Audit record for operations permitted by the Agent during a run.
 */
export interface AgentAuditRecord {
  id: string
  timestamp: number
  actionType: 'rewrite_script' | 'run_script' | 'manage_script' | 'manage_config' | 'live_execute'
  action?: string
  target: string
  paramsSummary?: string
  status: 'allowed' | 'prompted' | 'rejected' | 'failed' | 'granted_allow_all' | 'granted_manual' | 'rejected_manual' | 'rejected_timeout'
  details?: Record<string, unknown>
}
