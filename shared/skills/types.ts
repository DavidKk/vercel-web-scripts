/**
 * Agent Skills Standard Types (aligned with Yggdrasil & https://agentskills.io/).
 * Extended with browser-specific triggers (`matches` and `scripts`) so one SKILL.md
 * orchestrates Web Scripts, WebMCP tools, and MCP servers together.
 */

export type SkillSourceType = 'builtin' | 'remote' | 'local'

export type SkillExecutionScope = 'page' | 'global'

export type SkillPromptInjectionMode = 'full' | 'compact'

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
