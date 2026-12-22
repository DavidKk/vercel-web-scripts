/**
 * Agent Skills Standard Types (aligned with Yggdrasil & https://agentskills.io/).
 * Extended with browser-specific triggers (`matches` and `scripts`) so one SKILL.md
 * orchestrates Web Scripts, WebMCP tools, and MCP servers together.
 */

export type SkillSourceType = 'builtin' | 'remote' | 'local'

export type SkillExecutionScope = 'page' | 'global'

export type SkillPromptInjectionMode = 'full' | 'compact'

/**
 * How a Skill behaves when its URL `matches` condition hits on page load:
 * - `off`: never auto-run (default).
 * - `ask`: show a lightweight one-click banner above the pill.
 * - `silent`: invoke Kiki immediately with the full Skill (no hidden downgrade).
 */
export type SkillAutoRunMode = 'off' | 'ask' | 'silent'

export interface SkillSource {
  type: SkillSourceType
  /** Logical identifier: `builtin://...`, `gist://<scriptKey>/<filename>`, or `local://<id>`. */
  uri: string
  scriptKey?: string
  filename?: string
  baseUrl?: string
}

export interface SkillTriggerSpec {
  scope?: SkillExecutionScope
  /** URL wildcard patterns (e.g. `*://www.bilibili.com/video/*`) activating this Skill on matching tabs. */
  matches?: string[]
  /** Natural-language keywords / phrases matching user requests. */
  keywords?: string[]
  /** Expected WebMCP or extension tool names referenced by this Skill. */
  requiredTools?: string[]
  /** Managed Web Script filenames orchestrated by this Skill (Agent-maintained). */
  scripts?: string[]
  /** Optional external MCP server IDs required by this Skill. */
  mcpServers?: string[]
  /** Include whenever scope matches (use sparingly). */
  alwaysInclude?: boolean
  /** Whether the user can explicitly pick this Skill via `/` in the Kiki pill (default `true`). */
  allowManual?: boolean
  /** Whether Kiki can passively select this Skill during regular chat turns (default `true`). */
  allowAgentSelect?: boolean
  /** Auto-run behavior when URL `matches` hits (`off` | `ask` | `silent`; default `off`). */
  autoRun?: SkillAutoRunMode
}

export interface SkillDescriptor {
  id: string
  name: string
  description: string
  source: SkillSource
  /** Full SKILL.md markdown including optional YAML frontmatter. */
  content: string
  /** Markdown body without frontmatter (derived if omitted). */
  body?: string
  version?: string
  compactHint?: string
  triggers?: SkillTriggerSpec
  /** Marks builtin meta-Skills as view-only in UI. */
  readOnly?: boolean
  /** Device-local enabled flag. */
  enabled: boolean
  updatedAt?: number
}

export interface ParsedSkillMd {
  name: string
  description: string
  version?: string
  compactHint?: string
  body: string
  triggers?: SkillTriggerSpec
  metadata: Record<string, unknown>
}
