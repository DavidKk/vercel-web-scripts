/**
 * Built-in OpenAPI platform presets (DeepSeek, OpenAI, Claude, Gemini, Ollama, Custom).
 * Contains default base URLs, recommended models, and configuration metadata.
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
  defaultModel: string
  models: ModelPresetItem[]
  requiresKey: boolean
  description: string
}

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
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    defaultModel: 'gemini-2.5-flash',
    models: [
      { id: 'gemini-2.5-flash', name: 'Gemini 2.5 Flash (High-Speed & Massive Context)' },
      { id: 'gemini-2.5-pro', name: 'Gemini 2.5 Pro (Deep Reasoning & Analysis)' },
    ],
    requiresKey: true,
    description: 'Google Gemini REST API endpoint.',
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
    description: 'Local self-hosted Ollama service with OpenAI-compatible API.',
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
