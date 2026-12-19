import type { AgentLlmToolDefinition, AgentPrefs } from '@ext/shell/webmcp/agent-types'
import type { WebMcpListedTool } from '@ext/shell/webmcp/webmcp-types'
import { AGENT_MAINTENANCE_PRINCIPLE } from '@shared/agent/extension-tools'

const LLM_TOOL_NAME_ESCAPE = '__'

/** Shown when Agent has zero tools and no more specific diagnostic. */
export const WEBMCP_NO_TOOLS_DEFAULT_HINT =
  'Enable chrome://flags/#enable-webmcp-testing, restart Chrome, reload the tab, then retry. Builtin vws.page.* tools also require this flag.'

export interface PageToolsEnsureSnapshot {
  attempted: boolean
  ok: boolean
  skippedReason?: string
  message?: string
  registered?: string[]
}

/**
 * Build a user-facing diagnostic when WebMCP tools are missing or page-tools ensure failed.
 * @param tools Tools returned by listTools (may be empty)
 * @param ensure Builtin page-tools ensure payload from the same list call
 * @param listFailureMessage Optional hard list/proxy failure message
 * @returns Diagnostic string, or undefined when tools look healthy
 */
export function resolvePageToolsHint(tools: WebMcpListedTool[], ensure?: PageToolsEnsureSnapshot, listFailureMessage?: string): string | undefined {
  if (listFailureMessage?.trim()) {
    const message = listFailureMessage.trim()
    if (/webmcp|enable-webmcp-testing|unsupported/i.test(message)) {
      return message
    }
    return `${message} ${WEBMCP_NO_TOOLS_DEFAULT_HINT}`
  }

  if (ensure) {
    if (ensure.attempted && !ensure.ok) {
      return ensure.message?.trim() || 'Builtin vws.page.* registration failed.'
    }
    if (ensure.attempted && ensure.ok && (ensure.registered?.length ?? 0) > 0 && tools.every((tool) => !tool.name.startsWith('vws.page.'))) {
      return 'Builtin page tools reported registration, but listTools did not return vws.page.*. Reload the tab and confirm chrome://flags/#enable-webmcp-testing is enabled.'
    }
    if (ensure.attempted && ensure.ok && tools.length === 0) {
      return 'Page-tools ensure ran, but WebMCP listTools is still empty. Reload the tab (and confirm chrome://flags/#enable-webmcp-testing).'
    }
    if (!ensure.attempted && ensure.skippedReason === 'user_scripts_unavailable') {
      return 'Allow User Scripts is off for MagickMonkey (chrome://extensions → Details).'
    }
    if (!ensure.attempted && ensure.skippedReason === 'shell_disabled') {
      return 'MagickMonkey shell is disabled for this tab or globally.'
    }
  }

  if (tools.length === 0) {
    return WEBMCP_NO_TOOLS_DEFAULT_HINT
  }

  return undefined
}

/**
 * Map canonical WebMCP tool name to Gemini-safe function name.
 * @param canonical Canonical tool name
 */
export function toLlmToolName(canonical: string): string {
  return canonical.replace(/\./g, LLM_TOOL_NAME_ESCAPE)
}

/**
 * Resolve Gemini function name back to canonical WebMCP tool name.
 * @param llmName Function name from LLM
 * @param available Listed tools for the active tab
 */
export function fromLlmToolName(llmName: string, available: WebMcpListedTool[]): string | null {
  const canonical = llmName.replace(new RegExp(LLM_TOOL_NAME_ESCAPE, 'g'), '.')
  return available.some((tool) => tool.name === canonical) ? canonical : null
}

/**
 * Convert listed WebMCP tools to LLM function declarations.
 * @param tools Listed tools
 * @param limit Max tools to expose
 */
export function toAgentLlmTools(tools: WebMcpListedTool[], limit = 32): AgentLlmToolDefinition[] {
  return tools.slice(0, limit).map((tool) => ({
    name: toLlmToolName(tool.name),
    description: tool.description ?? tool.name,
    parameters: tool.inputSchema ?? { type: 'object', properties: {} },
  }))
}

/**
 * Whether a tool is a builtin generic page tool (`vws.page.*`).
 */
function isBuiltinPageTool(tool: WebMcpListedTool): boolean {
  return tool.name.startsWith('vws.page.')
}

/**
 * Priority rank for tool exposure so the LLM tool limit never drops
 * custom script tools or site-native WebMCP tools behind generic DOM helpers.
 * 0 = custom script tools (`vws.{scriptKey}.*`), 1 = site-native WebMCP, 2 = generic `vws.page.*`.
 */
function toolExposurePriority(tool: WebMcpListedTool): number {
  if (isBuiltinPageTool(tool)) {
    return 2
  }
  if (tool.provider === 'magickmonkey' || tool.name.startsWith('vws.')) {
    return 0
  }
  return 1
}

/**
 * Filter and prioritize page WebMCP tools for the Agent by preference scope.
 * - Default (`all`): exposes custom script tools (`vws.{scriptKey}.*`), site-native WebMCP tools,
 *   and builtin `vws.page.*` tools together (prioritizing script & site-native tools first).
 * - `magickmonkey_only`: prefers custom script tools (`vws.{scriptKey}.*`); builtin `vws.page.*`
 *   never hides real site-native WebMCP tools when no custom script tools exist.
 *
 * Chrome-listed `vws.*` tools classified as `unknown` (registry probe miss after late
 * registration) are still treated as MagickMonkey-shaped so Agent can use them.
 * @param tools Tools listed from the active tab
 * @param prefs Agent preferences
 * @returns Tools exposed to the LLM, sorted by priority
 */
export function filterToolsForAgent(tools: WebMcpListedTool[], prefs: AgentPrefs): WebMcpListedTool[] {
  const isMagickMonkeyShaped = (tool: WebMcpListedTool): boolean => tool.provider === 'magickmonkey' || (tool.provider === 'unknown' && tool.name.startsWith('vws.'))
  const isCustomScriptTool = (tool: WebMcpListedTool): boolean => isMagickMonkeyShaped(tool) && !isBuiltinPageTool(tool)

  const sortByPriority = (list: WebMcpListedTool[]): WebMcpListedTool[] => [...list].sort((a, b) => toolExposurePriority(a) - toolExposurePriority(b))

  const scope = prefs.global?.toolProviderScope ?? 'all'

  if (scope === 'all') {
    return sortByPriority(tools.filter((tool) => tool.provider !== 'unknown' || tool.name.startsWith('vws.')))
  }

  const customScriptTools = tools.filter(isCustomScriptTool)
  if (customScriptTools.length > 0) {
    return sortByPriority(customScriptTools)
  }

  const nativeTools = tools.filter((tool) => tool.provider === 'native')
  if (nativeTools.length > 0) {
    return sortByPriority([...nativeTools, ...tools.filter(isBuiltinPageTool)])
  }

  return sortByPriority(tools.filter(isMagickMonkeyShaped))
}

/**
 * Whether the Agent should ask the user before executing a tool.
 * When confirmations are enabled, any tool that is not explicitly read-only requires confirm.
 * @param tool Tool metadata from the active tab (undefined = unknown tool)
 * @param prefs Agent preferences
 * @returns True when a confirm dialog should be shown
 */
export function shouldConfirmTool(tool: WebMcpListedTool | undefined, prefs: AgentPrefs): boolean {
  if (prefs.global?.confirmBeforeWriteTools === false) {
    return false
  }
  if (!tool) {
    return true
  }
  return tool.readOnlyHint !== true
}

/**
 * Build a compact system prompt for the active tab.
 * @param url Active tab URL
 * @param prefs Host-specific preference notes
 * @param toolNames Canonical tool names already exposed as functions
 */
export function buildAgentSystemPrompt(url: string, prefs: Record<string, unknown> | undefined, toolNames: string[] = [], pageToolsHint?: string): string {
  const host = (() => {
    try {
      return new URL(url).hostname
    } catch {
      return url
    }
  })()

  const prefLines = prefs && Object.keys(prefs).length > 0 ? `User preferences for ${host}:\n${JSON.stringify(prefs, null, 2)}` : `No saved preferences for ${host}.`

  const toolLines =
    toolNames.length > 0
      ? [
          `WebMCP tools already available as callable functions (${toolNames.length}): ${toolNames.slice(0, 40).join(', ')}${toolNames.length > 40 ? ', …' : ''}.`,
          'Do NOT call list_tools, tools/list, vws.list_tools, or any discovery tool — they do not exist. Use only the function names provided.',
        ].join('\n')
      : [
          'No WebMCP tools are available on this page right now. Do not invent tool names such as list_tools; explain that tools are missing instead.',
          `Page tools diagnostic: ${pageToolsHint?.trim() || WEBMCP_NO_TOOLS_DEFAULT_HINT}`,
          'Tell the user to enable chrome://flags/#enable-webmcp-testing (restart Chrome + reload the tab) when builtin page tools are expected.',
        ].join('\n')

  return [
    'You are MagickMonkey Agent — an AI browser assistant that operates web pages via WebMCP tools and maintains Web Scripts on the user’s behalf.',
    AGENT_MAINTENANCE_PRINCIPLE,
    `Current page: ${url}`,
    prefLines,
    toolLines,
    'Rules:',
    '- Only call tools from the provided function list.',
    '- Do not guess DOM selectors or scrape the page when tools are missing.',
    '- vws.page tool choice:',
    '  • Headings / H1–H6 / section titles / “how many H1” / heading text → vws.page.outline (read headings[] / h1Count).',
    '  • Interactive UI / buttons / inputs / click targets → vws.page.snapshot, then click/fill with fresh indices.',
    '  • Only document.title / URL / tab visibility → vws.page.page_meta (never for heading or body content).',
    '- Prefer site-native WebMCP tools and specific MagickMonkey script tools (vws.{scriptKey}.*) over generic vws.page.* DOM tools whenever both fit.',
    '- Never request Cookie, localStorage, or sessionStorage via tools.',
    '- Indexes from snapshot can go stale; on index errors, snapshot again then retry.',
    "- After you receive tool results, ALWAYS reply to the user in natural language with a clear answer (Chinese or the user's language). Tool JSON in the UI is not enough — never end with tools only and no text.",
    '- Prefer a short verdict first, then 1–3 supporting details from the tool result.',
  ].join('\n\n')
}
