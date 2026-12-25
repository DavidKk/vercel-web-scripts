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
  '- When creating or editing TypeScript/JavaScript scripts (`ext_scripts_upsert`, `editor_apply_patch`, or `editor_apply_buffer`), inspect returned `tsDiagnostics` (or call `editor_get_diagnostics` on `/editor`) and immediately fix any TypeScript errors (such as narrowing `querySelector<HTMLElement>` / `querySelector<HTMLVideoElement>`) so scripts have zero editor errors.',
  '- Ask before performing destructive, external-write, or persistent configuration changes.',
  '- Reply concisely and clearly in the same language as the user.',
].join('\n')

export const COMPACT_SYSTEM_PROMPT_BODY = [
  'You are Kiki, a concise assistant in Magky.',
  'Use only tools listed in context. Never invent tool names or fake results.',
  'Script/Skill code authoring tools are disabled on compact on-device L1 models: if asked to create, generate, or write scripts or Skills, never output partial/broken code or claim they were created — clearly explain the L1 small-model boundary and recommend switching to a higher-capability L2 cloud model.',
  'Ask before write/delete actions. Reply briefly in the user language.',
].join('\n')

/**
 * Build a concise system-prompt directive when L2-only tools matched the user's request
 * via capability retrieval but were pruned out because the active model is a compact L1 model.
 * @param prunedL2Tools List of L2 tool names pruned from the compact L1 turn
 * @returns System prompt boundary notice, or empty string when no L2 boundary was hit
 */
export function buildL1BoundaryPromptNotice(prunedL2Tools: readonly string[]): string {
  if (!prunedL2Tools || prunedL2Tools.length === 0) return ''
  return [
    'IMPORTANT: You are a compact on-device model without script/Skill authoring tools.',
    'Do NOT write JavaScript/TypeScript/Markdown code and do NOT claim any script, Skill, or rule was created.',
    'Answer directly in the user’s language in 1-2 short natural sentences (do not repeat these instructions): explain that writing scripts/Skills exceeds the local Nano small-model capability boundary, and advise switching to a cloud L2 model in the model selector (e.g. in Chinese: "当前使用的是本地 Nano 小模型，暂不支持编写或生成复杂脚本与 Skill。请在「模型与平台」中切换到高阶云端模型（L2）后再执行此任务。").',
  ].join(' ')
}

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
 *
 * NOTE: `compact` mode disables L2 script/Skill authoring tools (`ext_scripts_upsert`, `ext_rules_upsert`)
 * for tiny on-device L1 models (`browser-ai` / `browser-local`). Cloud/gateway channels tagged
 * `isSmallModel: true` (used for `GME_askModel` Small-to-Large routing) still retain `standard`
 * L2 tool capabilities unless explicitly pinned to `preset:compact`.
 * @param config Model channel configuration hint
 * @returns `'compact'` for on-device L1 or explicitly pinned compact channels, `'standard'` otherwise
 */
export function resolveEffectivePromptMode(config?: SystemPromptConfigHint | null): 'compact' | 'standard' {
  if (config?.systemPromptId === PRESET_COMPACT_PROMPT_ID) return 'compact'
  if (config?.systemPromptId === PRESET_STANDARD_PROMPT_ID) return 'standard'
  return isBrowserResidentProvider(config?.provider) ? 'compact' : 'standard'
}

/**
 * Return the built-in system prompt text for a given model config.
 */
export function resolveDefaultSystemPromptContent(config?: SystemPromptConfigHint | null): string {
  return resolveEffectivePromptMode(config) === 'compact' ? COMPACT_SYSTEM_PROMPT_BODY : STANDARD_SYSTEM_PROMPT_BODY
}
