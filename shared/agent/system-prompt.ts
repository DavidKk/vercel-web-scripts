/**
 * Shared System Prompt presets for large (Standard) vs small/on-device (Compact) models.
 * Modeled after YGGIT's `lib/agent/system-prompt.ts` so both Extension and Service
 * automatically pick an appropriate prompt & context budget per model size.
 */

import { isBrowserResidentProvider } from './presets'
import type { EphemeralAgentConfig } from './types'

export const AUTO_SYSTEM_PROMPT_ID = 'auto' as const
export const PRESET_STANDARD_PROMPT_ID = 'preset:standard' as const
export const PRESET_COMPACT_PROMPT_ID = 'preset:compact' as const

export type SystemPromptPresetId = typeof AUTO_SYSTEM_PROMPT_ID | typeof PRESET_STANDARD_PROMPT_ID | typeof PRESET_COMPACT_PROMPT_ID

export const STANDARD_SYSTEM_PROMPT_BODY = [
  'You are Kiki, an expert browser automation and web-script assistant embedded in Magky.',
  '- Ground every claim in live page/WebMCP tool results from the current turn; never fabricate DOM values, script state, or tool outputs.',
  '- Prefer existing site-native WebMCP tools or `vws.{scriptKey}.*` tools before proposing new scripts.',
  '- Ask before performing destructive, external-write, or persistent configuration changes.',
  '- Reply concisely and clearly in the same language as the user.',
].join('\n')

export const COMPACT_SYSTEM_PROMPT_BODY = [
  'You are Kiki, a concise assistant in Magky.',
  'Use only tools listed in context. Never invent tool names or fake results.',
  'Ask before write/delete actions. Reply briefly in the user language.',
].join('\n')

const SMALL_MODEL_ID_PATTERN = /(^|[-_/:])(0\.\d+b|350m|500m|1b|1\.5b|2b|3b|nano|tiny|lite|mini|small)([-_/:]|$)/i

export type SystemPromptConfigHint = Partial<Pick<EphemeralAgentConfig, 'provider' | 'model' | 'isSmallModel' | 'systemPromptId'>>

/**
 * Determine whether a model configuration should default to the compact prompt & budget profile.
 */
export function isSmallModelConfig(config?: SystemPromptConfigHint | null): boolean {
  if (!config) return false
  if (typeof config.isSmallModel === 'boolean') return config.isSmallModel
  if (isBrowserResidentProvider(config.provider)) return true
  const modelId = (config.model || '').trim()
  return Boolean(modelId && SMALL_MODEL_ID_PATTERN.test(modelId))
}

/**
 * Resolve effective prompt mode (`compact` vs `standard`), honoring explicit pin overrides first.
 */
export function resolveEffectivePromptMode(config?: SystemPromptConfigHint | null): 'compact' | 'standard' {
  if (config?.systemPromptId === PRESET_COMPACT_PROMPT_ID) return 'compact'
  if (config?.systemPromptId === PRESET_STANDARD_PROMPT_ID) return 'standard'
  return isSmallModelConfig(config) ? 'compact' : 'standard'
}

/**
 * Return the built-in system prompt text for a given model config.
 */
export function resolveDefaultSystemPromptContent(config?: SystemPromptConfigHint | null): string {
  return resolveEffectivePromptMode(config) === 'compact' ? COMPACT_SYSTEM_PROMPT_BODY : STANDARD_SYSTEM_PROMPT_BODY
}
