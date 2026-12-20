/**
 * Built-in model provider presets & endpoint suggestions aligned with Yggdrasil (YGGIT).
 * Supports official OpenAPI providers, CPA (CLIProxyAPI), Magpie, Ollama, LM Studio / vLLM,
 * free gateways, and custom OpenAI-compatible endpoints.
 */

import type { AgentProviderType } from './types'

export interface ModelPresetItem {
  id: string
  name: string
}

export interface ModelPresetDefinition {
  name: string
  provider: AgentProviderType
  baseUrl: string
  /** Optional custom default URL/path for fetching available models (e.g. Magpie `/v1/codex/models`). */
  modelsEndpoint?: string
  defaultModel: string
  models: ModelPresetItem[]
  requiresKey: boolean
  isLocal?: boolean
  description: string
}

export interface EndpointSuggestionPreset {
  id: string
  label: string
  baseUrl: string
  modelsEndpoint?: string
}

/** Canonical quick-fill endpoint suggestions shared across Extension & Web model editors. */
export const OPENAPI_ENDPOINT_SUGGESTIONS: readonly EndpointSuggestionPreset[] = [
  {
    id: 'cpa',
    label: 'CPA (CLIProxyAPI: localhost:8317)',
    baseUrl: 'http://localhost:8317/v1',
  },
  {
    id: 'magpie',
    label: 'Magpie (127.0.0.1:3425)',
    baseUrl: 'http://127.0.0.1:3425/v1',
    modelsEndpoint: 'http://127.0.0.1:3425/v1/codex/models',
  },
  {
    id: 'ollama',
    label: 'Ollama (localhost:11434)',
    baseUrl: 'http://localhost:11434/v1',
  },
  {
    id: 'lm-studio',
    label: 'LM Studio (127.0.0.1:1234)',
    baseUrl: 'http://127.0.0.1:1234/v1',
  },
] as const

export const AGENT_PRESETS: Record<AgentProviderType, ModelPresetDefinition> = {
  gpt: {
    name: 'OpenAI GPT (OpenAPI)',
    provider: 'gpt',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o',
    models: [
      { id: 'gpt-4o', name: 'GPT-4o (Omni Multimodal Flagship)' },
      { id: 'gpt-4o-mini', name: 'GPT-4o mini (Fast & Lightweight)' },
      { id: 'chatgpt-4o-latest', name: 'ChatGPT-4o-latest (Latest Dynamic Alignment)' },
      { id: 'o3-mini', name: 'o3-mini (High-Speed Code Reasoning)' },
      { id: 'o1', name: 'o1 (Complex Multi-Step Reasoning)' },
      { id: 'o1-mini', name: 'o1-mini (Fast Reasoning)' },
      { id: 'gpt-4-turbo', name: 'GPT-4 Turbo' },
    ],
    requiresKey: true,
    description: 'OpenAI GPT official standard OpenAPI Chat Completions interface.',
  },
  openai: {
    name: 'OpenAI (OpenAPI)',
    provider: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    models: [
      { id: 'gpt-4o-mini', name: 'GPT-4o mini (Fast & Lightweight)' },
      { id: 'gpt-4o', name: 'GPT-4o (Omni Multimodal Flagship)' },
      { id: 'o3-mini', name: 'o3-mini (High-Speed Code Reasoning)' },
      { id: 'o1', name: 'o1 (Complex Multi-Step Reasoning)' },
    ],
    requiresKey: true,
    description: 'OpenAI official OpenAPI Chat Completions endpoint.',
  },
  deepseek: {
    name: 'DeepSeek (OpenAPI)',
    provider: 'deepseek',
    baseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
    models: [
      { id: 'deepseek-chat', name: 'DeepSeek-V3 (General Flagship)' },
      { id: 'deepseek-reasoner', name: 'DeepSeek-R1 (Reasoning & Code Chain-of-Thought)' },
    ],
    requiresKey: true,
    description: 'DeepSeek official OpenAPI standard interface.',
  },
  claude: {
    name: 'Anthropic Claude (OpenAPI)',
    provider: 'claude',
    baseUrl: 'https://api.anthropic.com/v1',
    defaultModel: 'claude-3-5-sonnet-20241022',
    models: [
      { id: 'claude-3-5-sonnet-20241022', name: 'Claude 3.5 Sonnet (State-of-the-Art Coding)' },
      { id: 'claude-3-5-haiku-20241022', name: 'Claude 3.5 Haiku (Ultra-Low Latency)' },
    ],
    requiresKey: true,
    description: 'Anthropic official REST Messages API.',
  },
  gemini: {
    name: 'Google Gemini (OpenAPI)',
    provider: 'gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    defaultModel: 'gemini-2.5-flash',
    models: [
      { id: 'gemini-2.5-flash', name: 'Gemini 2.5 Flash (High-Speed & Massive Context)' },
      { id: 'gemini-2.5-pro', name: 'Gemini 2.5 Pro (Deep Reasoning & Analysis)' },
    ],
    requiresKey: true,
    description: 'Google Gemini OpenAPI-compatible endpoint.',
  },
  cpa: {
    name: 'CPA (CLIProxyAPI)',
    provider: 'cpa',
    baseUrl: 'http://localhost:8317/v1',
    defaultModel: 'gpt-4o',
    models: [],
    requiresKey: false,
    isLocal: true,
    description: 'Local CPA (CLIProxyAPI) OpenAI-compatible proxy endpoint (default localhost:8317/v1).',
  },
  magpie: {
    name: 'Magpie (Local / Enterprise Gateway)',
    provider: 'magpie',
    baseUrl: 'http://127.0.0.1:3425/v1',
    modelsEndpoint: 'http://127.0.0.1:3425/v1/codex/models',
    defaultModel: 'workbuddy/deepseek-v4-pro',
    models: [
      { id: 'codex/gpt-6.1-sol', name: 'codex/gpt-6.1-sol' },
      { id: 'workbuddy/deepseek-v4-pro', name: 'workbuddy/deepseek-v4-pro' },
      { id: 'workbuddy/deepseek-v4.1-flash', name: 'workbuddy/deepseek-v4.1-flash' },
    ],
    requiresKey: false,
    isLocal: true,
    description: 'Magpie gateway with dedicated models list URL and routing groups.',
  },
  ollama: {
    name: 'Ollama (Local OpenAPI)',
    provider: 'ollama',
    baseUrl: 'http://localhost:11434/v1',
    defaultModel: 'qwen2.5-coder',
    models: [
      { id: 'qwen2.5-coder', name: 'Qwen 2.5 Coder (Local Coding Specialist)' },
      { id: 'deepseek-r1:14b', name: 'DeepSeek R1 14B (Local Quantized Reasoning)' },
      { id: 'llama3.3', name: 'Llama 3.3 70B' },
    ],
    requiresKey: false,
    isLocal: true,
    description: 'Local self-hosted Ollama service with OpenAI-compatible API.',
  },
  'lm-studio': {
    name: 'LM Studio / vLLM (Local)',
    provider: 'lm-studio',
    baseUrl: 'http://127.0.0.1:1234/v1',
    defaultModel: 'local-model',
    models: [
      { id: 'local-model', name: 'Default Local Model' },
      { id: 'qwen2.5-coder-7b-instruct', name: 'Qwen 2.5 Coder 7B' },
    ],
    requiresKey: false,
    isLocal: true,
    description: 'Local LM Studio or vLLM server speaking OpenAI Chat Completions.',
  },
  'vercel-free': {
    name: 'Vercel AI Gateway (Free)',
    provider: 'vercel-free',
    baseUrl: 'https://ai-gateway.vercel.sh/v1',
    defaultModel: 'reflection/beam-free',
    models: [{ id: 'reflection/beam-free', name: 'Reflection Beam 1.0 (Free, 1M Context)' }],
    requiresKey: false,
    description: 'Vercel AI Gateway endpoint (OpenAI-compatible).',
  },
  'kilo-free': {
    name: 'Kilo AI Gateway (Free)',
    provider: 'kilo-free',
    baseUrl: 'https://ai-gateway.kilo.ai/api/v1',
    defaultModel: 'kilo-auto/free',
    models: [
      { id: 'kilo-auto/free', name: 'Kilo Auto Free' },
      { id: 'nvidia/nemotron-3.5-super-vl:free', name: 'NVIDIA Nemotron 3.5 Super VL (Free)' },
    ],
    requiresKey: false,
    description: 'Kilo AI Gateway free tier (OpenAI-compatible).',
  },
  'browser-ai': {
    name: 'Browser AI (Chrome Built-in)',
    provider: 'browser-ai',
    baseUrl: 'browser://language-model',
    defaultModel: 'gemini-nano',
    models: [{ id: 'gemini-nano', name: 'Gemini Nano (Browser Built-in)' }],
    requiresKey: false,
    isLocal: true,
    description: 'Chrome built-in Prompt API (LanguageModel / Gemini Nano). Shares browser-managed weights with zero API key.',
  },
  'browser-local': {
    name: 'Browser Local (WebGPU / WASM)',
    provider: 'browser-local',
    baseUrl: 'browser://local-onnx',
    defaultModel: 'qwen3.5-0.8b-q4',
    models: [
      { id: 'qwen3.5-0.8b-q4', name: 'Qwen3.5 0.8B (Q4 · ~635MB)' },
      { id: 'lfm2.5-350m-q4', name: 'LFM2.5 350M (Q4 · ~283MB)' },
    ],
    requiresKey: false,
    isLocal: true,
    description: 'Runs ONNX models directly in your browser via WebGPU / WASM (Transformers.js). Zero API key or server required.',
  },
  custom: {
    name: 'Custom OpenAPI / AI Gateway',
    provider: 'custom',
    baseUrl: '',
    defaultModel: '',
    models: [],
    requiresKey: true,
    description: 'Custom AI gateway or proxy complying with OpenAI Chat Completions.',
  },
}

/**
 * Get the preset definition for a given provider.
 * @param provider Provider identifier
 * @returns Model preset definition or custom fallback
 */
export function getModelPreset(provider: AgentProviderType): ModelPresetDefinition {
  return AGENT_PRESETS[provider] ?? AGENT_PRESETS.custom
}

/**
 * Returns true when a provider executes entirely inside the browser runtime
 * (`browser-ai` / `browser-local`) and does not use HTTP endpoints, API keys, or model allow/deny filters.
 */
export function isBrowserResidentProvider(provider: AgentProviderType | string | undefined): boolean {
  return provider === 'browser-ai' || provider === 'browser-local'
}

export interface AgentProviderGroup {
  id: 'local' | 'self-hosted' | 'openapi'
  labelKey: 'models.groupLocal' | 'models.groupSelfHosted' | 'models.groupOpenApi'
  providers: readonly AgentProviderType[]
}

/**
 * Canonical 3-group provider taxonomy shared across Service & Extension:
 *   1. Local / Browser on-device models (`browser-ai`, `browser-local`)
 *   2. Self-hosted / Gateway endpoints (`cpa`, `magpie`, `ollama`, `lm-studio`, `custom`)
 *   3. OpenAPI / Cloud services (`gpt`, `openai`, `claude`, `gemini`, `deepseek`, `vercel-free`, `kilo-free`)
 */
export const AGENT_PROVIDER_GROUPS: readonly AgentProviderGroup[] = [
  {
    id: 'local',
    labelKey: 'models.groupLocal',
    providers: ['browser-ai', 'browser-local'],
  },
  {
    id: 'self-hosted',
    labelKey: 'models.groupSelfHosted',
    providers: ['cpa', 'magpie', 'ollama', 'lm-studio', 'custom'],
  },
  {
    id: 'openapi',
    labelKey: 'models.groupOpenApi',
    providers: ['gpt', 'openai', 'claude', 'gemini', 'deepseek', 'vercel-free', 'kilo-free'],
  },
] as const
