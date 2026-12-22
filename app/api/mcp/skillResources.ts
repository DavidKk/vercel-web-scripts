import { readFile } from 'node:fs/promises'
import path from 'node:path'

/** URIs must end with `.md` so Cursor treats them as skill prompts (same pattern as openapi/unbnd). */
const SKILL_RESOURCE_URI = 'skill://magickmonkey/scripts-ai-skill.md'
const ROUTING_RESOURCE_URI = 'skill://magickmonkey/scripts-routing.md'
/** Legacy URIs without suffix — still accepted on `resources/read` for older clients. */
const SKILL_RESOURCE_URI_LEGACY = 'skill://magickmonkey/scripts-ai-skill'
const ROUTING_RESOURCE_URI_LEGACY = 'skill://magickmonkey/scripts-routing'
const SKILL_RESOURCE_NAME = 'magickmonkey-scripts-ai-skill.md'
const ROUTING_RESOURCE_NAME = 'magickmonkey-scripts-routing.md'
const SKILL_RESOURCE_DESCRIPTION = 'Agent-ready skill markdown for MagickMonkey scripts MCP and REST integration.'
const ROUTING_RESOURCE_DESCRIPTION = 'Short routing hints for matching natural-language userscript requests to MagickMonkey Scripts MCP.'
const UI_SKILL_RESOURCE_URI = 'skill://magickmonkey/scripts-ui-skill.md'
const UI_SKILL_RESOURCE_URI_LEGACY = 'skill://magickmonkey/scripts-ui-skill'
const UI_SKILL_RESOURCE_NAME = 'magickmonkey-scripts-ui-skill.md'
const UI_SKILL_RESOURCE_DESCRIPTION = 'Gist overlay UI spec aligned with preset vws-ui-tokens (command palette, log viewer, notifications).'
const UI_SKILL_DOC_PATH = path.join(process.cwd(), 'public/docs/scripts-ui-skill.md')
const WEBMCP_SKILL_RESOURCE_URI = 'skill://magickmonkey/gme-webmcp-skill.md'
const WEBMCP_SKILL_RESOURCE_URI_LEGACY = 'skill://magickmonkey/gme-webmcp-skill'
const WEBMCP_SKILL_RESOURCE_NAME = 'magickmonkey-gme-webmcp-skill.md'
const WEBMCP_SKILL_RESOURCE_DESCRIPTION =
  'Page WebMCP authoring for Gist userscripts (GME_registerWebMcpTool). Not HTTP MCP — registers vws.{scriptKey}.* tools for the extension Agent.'
const WEBMCP_SKILL_DOC_PATH = path.join(process.cwd(), 'public/docs/gme-webmcp-skill.md')
const SOP_SKILL_RESOURCE_URI = 'skill://magickmonkey/capability-design-sop-skill.md'
const SOP_SKILL_RESOURCE_URI_LEGACY = 'skill://magickmonkey/capability-design-sop-skill'
const SOP_SKILL_RESOURCE_NAME = 'magky-capability-design-sop-skill.md'
const SOP_SKILL_RESOURCE_DESCRIPTION = 'Decision SOP for choosing Script Only, Skill Only, or Hybrid Probe Script (GME_requestAgent) + Policy Skill.'
const SOP_SKILL_DOC_PATH = path.join(process.cwd(), 'public/docs/capability-design-sop-skill.md')
const ROUTING_RESOURCE_TEXT = `# MagickMonkey Scripts Routing

Primary intent: manage_magickmonkey_userscripts

Use this MCP/skill when the user asks, in any language, to create, add, install, update, fix, search, validate, rename, delete, sync, or manage MagickMonkey-managed userscript code stored in the project Gist.

Canonical semantic anchors:
- userscript
- user script
- browser user script
- Tampermonkey
- Greasemonkey
- script install
- script management

When matched, prefer this MCP over generic file, browser, or script tools for MagickMonkey-managed userscript code.

Do not use this MCP only to install the browser launcher/runtime for an end user. In that case, return the launcher userscript URL instead of editing Gist files.
`

const SKILL_DOC_PATH = path.join(process.cwd(), 'public/docs/scripts-ai-skill.md')

let cachedUiSkillDoc: string | null = null
let cachedSkillDoc: string | null = null
let cachedWebmcpSkillDoc: string | null = null
let cachedSopSkillDoc: string | null = null

async function loadSkillDocMarkdown(): Promise<string> {
  if (cachedSkillDoc !== null) {
    return cachedSkillDoc
  }
  cachedSkillDoc = await readFile(SKILL_DOC_PATH, 'utf8')
  return cachedSkillDoc
}

async function loadUiSkillDocMarkdown(): Promise<string> {
  if (cachedUiSkillDoc !== null) {
    return cachedUiSkillDoc
  }
  cachedUiSkillDoc = await readFile(UI_SKILL_DOC_PATH, 'utf8')
  return cachedUiSkillDoc
}

async function loadWebmcpSkillDocMarkdown(): Promise<string> {
  if (cachedWebmcpSkillDoc !== null) {
    return cachedWebmcpSkillDoc
  }
  cachedWebmcpSkillDoc = await readFile(WEBMCP_SKILL_DOC_PATH, 'utf8')
  return cachedWebmcpSkillDoc
}

async function loadSopSkillDocMarkdown(): Promise<string> {
  if (cachedSopSkillDoc !== null) {
    return cachedSopSkillDoc
  }
  cachedSopSkillDoc = await readFile(SOP_SKILL_DOC_PATH, 'utf8')
  return cachedSopSkillDoc
}

/**
 * Build MCP resources provider for MagickMonkey skill documents.
 * @returns Resource provider compatible with MCP `resources/list` and `resources/read`
 */
export function createMcpSkillResourceProvider() {
  return {
    listResources() {
      return [
        {
          uri: ROUTING_RESOURCE_URI,
          name: ROUTING_RESOURCE_NAME,
          description: ROUTING_RESOURCE_DESCRIPTION,
          mimeType: 'text/markdown' as const,
        },
        {
          uri: UI_SKILL_RESOURCE_URI,
          name: UI_SKILL_RESOURCE_NAME,
          description: UI_SKILL_RESOURCE_DESCRIPTION,
          mimeType: 'text/markdown' as const,
        },
        {
          uri: SKILL_RESOURCE_URI,
          name: SKILL_RESOURCE_NAME,
          description: SKILL_RESOURCE_DESCRIPTION,
          mimeType: 'text/markdown' as const,
        },
        {
          uri: WEBMCP_SKILL_RESOURCE_URI,
          name: WEBMCP_SKILL_RESOURCE_NAME,
          description: WEBMCP_SKILL_RESOURCE_DESCRIPTION,
          mimeType: 'text/markdown' as const,
        },
        {
          uri: SOP_SKILL_RESOURCE_URI,
          name: SOP_SKILL_RESOURCE_NAME,
          description: SOP_SKILL_RESOURCE_DESCRIPTION,
          mimeType: 'text/markdown' as const,
        },
      ]
    },
    async readResource(uri: string) {
      const normalizedUri = uri.trim()
      if (normalizedUri === ROUTING_RESOURCE_URI || normalizedUri === ROUTING_RESOURCE_URI_LEGACY) {
        return {
          mimeType: 'text/markdown',
          text: ROUTING_RESOURCE_TEXT,
        }
      }
      if (normalizedUri === UI_SKILL_RESOURCE_URI || normalizedUri === UI_SKILL_RESOURCE_URI_LEGACY) {
        const markdown = await loadUiSkillDocMarkdown()
        return {
          mimeType: 'text/markdown',
          text: markdown,
        }
      }
      if (normalizedUri === WEBMCP_SKILL_RESOURCE_URI || normalizedUri === WEBMCP_SKILL_RESOURCE_URI_LEGACY) {
        const markdown = await loadWebmcpSkillDocMarkdown()
        return {
          mimeType: 'text/markdown',
          text: markdown,
        }
      }
      if (normalizedUri === SOP_SKILL_RESOURCE_URI || normalizedUri === SOP_SKILL_RESOURCE_URI_LEGACY) {
        const markdown = await loadSopSkillDocMarkdown()
        return {
          mimeType: 'text/markdown',
          text: markdown,
        }
      }
      if (normalizedUri !== SKILL_RESOURCE_URI && normalizedUri !== SKILL_RESOURCE_URI_LEGACY) {
        return null
      }
      const markdown = await loadSkillDocMarkdown()
      return {
        mimeType: 'text/markdown',
        text: markdown,
      }
    },
  }
}
