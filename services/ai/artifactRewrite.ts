/**
 * Unified server-side AI rewrite service for Web Scripts (.ts/.js) and Skills (*.skill.md).
 * Reuses the zero-SDK OpenAPI client so OpenAI-compatible gateways (CPA, Magpie, DeepSeek,
 * Ollama, OpenRouter, Gemini OpenAI compat) all work through a single fetch-based code path.
 */

import type { Client } from '@libsql/client'

import { getActiveResolvedAiChannel } from '@/services/turso/aiChannels'
import { getTursoClient } from '@/services/turso/client'
import { getWorkspaceType } from '@/services/turso/workspace'
import { sendOpenApiChatCompletion } from '@/shared/agent/openapi-client'
import { AGENT_PRESETS } from '@/shared/agent/presets'
import type { AgentProviderType, EphemeralAgentConfig } from '@/shared/agent/types'

import { createSafeFetch, resolveModelOutboundPolicy } from '../security/ssrfGuard'

export type ArtifactRewriteLanguage = 'typescript' | 'javascript' | 'markdown'

export interface ArtifactRewriteRequest {
  /** Current file content */
  content: string
  /** File path/name */
  filePath: string
  /** User's rewrite instruction */
  instruction: string
  /** Available Tampermonkey API types (only used for script files) */
  tampermonkeyTypings?: string
  /** File language */
  language: ArtifactRewriteLanguage
}

export interface ServerAiStatus {
  configured: boolean
  provider: string
  model: string
}

const VALID_PROVIDERS = new Set<string>(Object.keys(AGENT_PRESETS))

const GEMINI_OPENAI_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/openai'

function parseProvider(raw: string | undefined): AgentProviderType | null {
  if (!raw) return null
  const normalized = raw.trim().toLowerCase()
  return VALID_PROVIDERS.has(normalized) ? (normalized as AgentProviderType) : 'custom'
}

function isLoopbackUrl(url: string): boolean {
  return /^https?:\/\/(localhost|127\.0\.0\.1|\[\:\:1\])/i.test(url.trim())
}

/**
 * Resolve server-side OpenAPI configuration from environment variables.
 * Priority:
 * 1. Generic OpenAPI vars: `AI_BASE_URL` / `AI_API_KEY` / `AI_MODEL` / `AI_PROVIDER`
 * 2. Legacy Gemini fallback: `GEMINI_API_KEY` (via Gemini's OpenAI-compatible endpoint)
 */
export function resolveServerAiRewriteConfig(): EphemeralAgentConfig | null {
  const aiBaseUrl = process.env.AI_BASE_URL?.trim()
  const aiApiKey = process.env.AI_API_KEY?.trim() || ''
  const aiModel = process.env.AI_MODEL?.trim()
  const aiProvider = parseProvider(process.env.AI_PROVIDER)

  if (aiBaseUrl && aiModel && (aiApiKey || isLoopbackUrl(aiBaseUrl))) {
    return {
      provider: aiProvider ?? 'custom',
      baseUrl: aiBaseUrl,
      apiKey: aiApiKey,
      model: aiModel,
      temperature: 0.2,
      maxTokens: 8192,
    }
  }

  const geminiKey = process.env.GEMINI_API_KEY?.trim()
  if (geminiKey) {
    return {
      provider: 'gemini',
      baseUrl: GEMINI_OPENAI_BASE_URL,
      apiKey: geminiKey,
      model: aiModel || process.env.GEMINI_MODEL?.trim() || 'gemini-2.5-flash',
      temperature: 0.2,
      maxTokens: 8192,
    }
  }

  return null
}

/**
 * Return public AI status metadata for the editor UI (never exposes API keys).
 */
export function getServerAiStatus(): ServerAiStatus {
  const config = resolveServerAiRewriteConfig()
  if (!config) {
    return {
      configured: false,
      provider: 'unconfigured',
      model: 'Not configured',
    }
  }
  return {
    configured: true,
    provider: config.provider,
    model: config.model,
  }
}

function buildSystemPrompt(request: ArtifactRewriteRequest): string {
  const { filePath, language, tampermonkeyTypings } = request
  if (language === 'markdown') {
    return `You are an expert AI workflow designer maintaining MagickMonkey Agent Skill files (*.skill.md).

Context:
- File path: ${filePath}
- Format: Markdown with YAML frontmatter (\`---\n...\n---\`)

Requirements:
1. Preserve the YAML frontmatter delimiters (\`---\`) and valid fields (\`name\`, \`description\`, \`version\`, \`compactHint\`, \`triggers\`).
2. Keep instructions clear, concise, actionable, and safe for an autonomous browser Agent.
3. Preserve existing structure and triggers unless the user asks to change them.
4. Return ONLY the complete updated \`*.skill.md\` content without wrapping it in extra explanation.`
  }

  return `You are an expert TypeScript/JavaScript developer maintaining MagickMonkey Web Scripts (browser automation scripts compatible with Tampermonkey APIs).

Context:
- File path: ${filePath}
- Language: ${language}
${tampermonkeyTypings ? '- Available APIs: The script has access to GM_* / GME_* APIs (including WebMCP registration).' : ''}

Requirements:
1. Maintain the original code structure and style.
2. Preserve all metadata headers (// ==UserScript== ... // ==/UserScript==).
3. Keep the code functional, safe, and valid ${language === 'typescript' ? 'TypeScript' : 'JavaScript'}.
4. Only modify the code according to the user's instruction.
5. Return ONLY the complete rewritten file content without explanation.`
}

function buildUserPrompt(request: ArtifactRewriteRequest): string {
  const { content, instruction, language } = request
  return `Apply the following instruction to this file: "${instruction}"

Current file content:
\`\`\`${language}
${content}
\`\`\`

Return only the complete updated file content.`
}

/**
 * Strip outer markdown code fences when a model wraps its full response in a single fence.
 */
function stripOuterCodeFence(raw: string, language: ArtifactRewriteLanguage): string {
  const trimmed = raw.trim()
  if (language === 'markdown') {
    // Only strip an outer ```markdown / ```md fence wrapping the entire document
    const mdFence = trimmed.match(/^```(?:markdown|md)?\r?\n([\s\S]*?)\r?\n```$/i)
    return mdFence ? mdFence[1].trim() : trimmed
  }
  const codeFence = trimmed.match(/^```(?:typescript|javascript|ts|js)?\r?\n([\s\S]*?)\r?\n```$/i)
  return codeFence ? codeFence[1].trim() : trimmed
}

/**
 * Resolve the active AI rewrite configuration from Turso `ai_channels` (configured in `/admin/models`).
 */
export async function resolveActiveAiRewriteConfig(db?: Client): Promise<EphemeralAgentConfig | null> {
  const client = db ?? getTursoClient()
  if (client) {
    const channel = await getActiveResolvedAiChannel(client).catch(() => null)
    if (channel) {
      return {
        provider: channel.provider,
        baseUrl: channel.baseUrl,
        modelsEndpoint: channel.modelsEndpoint ?? undefined,
        apiKey: channel.apiKey ?? '',
        model: channel.defaultModel,
        temperature: 0.2,
        maxTokens: 8192,
      }
    }
  }
  return null
}

/**
 * Return public AI status metadata from Turso `ai_channels` (never exposes API keys).
 */
export async function getActiveServerAiStatus(db?: Client): Promise<ServerAiStatus> {
  const config = await resolveActiveAiRewriteConfig(db)
  if (!config) {
    return {
      configured: false,
      provider: 'unconfigured',
      model: 'Not configured',
    }
  }
  return {
    configured: true,
    provider: config.provider,
    model: config.model,
  }
}

/**
 * Rewrite a Web Script or Skill file using the enabled AI channel stored in Turso `ai_channels`.
 */
export async function rewriteArtifactContent(request: ArtifactRewriteRequest): Promise<string> {
  const config = (await resolveActiveAiRewriteConfig()) ?? resolveServerAiRewriteConfig()
  if (!config) {
    throw new Error('No enabled AI model channel configured. Add one in /admin/models.')
  }

  const db = getTursoClient()
  const workspaceType = db ? await getWorkspaceType(db).catch(() => 'personal' as const) : 'personal'
  const safeModelFetch = createSafeFetch(resolveModelOutboundPolicy(workspaceType, 'artifact-rewrite'))

  const response = await sendOpenApiChatCompletion({
    config,
    messages: [
      { role: 'system', content: buildSystemPrompt(request) },
      { role: 'user', content: buildUserPrompt(request) },
    ],
    fetchImpl: safeModelFetch,
  })

  const rawText = response.text?.trim()
  if (!rawText) {
    throw new Error('AI returned empty content; editor file was left unchanged.')
  }

  return stripOuterCodeFence(rawText, request.language)
}
