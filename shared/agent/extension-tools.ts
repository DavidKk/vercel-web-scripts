/**
 * Canonical tool definitions for Agent-maintained Web Scripts and Extension controls.
 * Web Scripts remain first-class capabilities, maintained BY the Agent rather than hand-authored by the user.
 */

import type { AgentToolDefinition } from './types'

/**
 * Tools executed by the extension background / bridge to manage scripts and config.
 */
export const AGENT_EXTENSION_TOOLS: readonly AgentToolDefinition[] = [
  {
    type: 'function',
    function: {
      name: 'ext_scripts_list',
      description: 'List all Agent-maintained web scripts across enabled services with enabled state, scriptKey, file name, version, and description.',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'ext_scripts_get',
      description: 'Read the full source code of an existing web script from the connected server so you can inspect, debug, or update it.',
      parameters: {
        type: 'object',
        required: ['file'],
        properties: {
          scriptKey: { type: 'string', description: 'Optional scriptKey of the target service (defaults to primary enabled service).' },
          file: { type: 'string', description: 'Managed script filename (e.g. "helper.user.js" or "feature.ts").' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'ext_scripts_toggle',
      description: 'Enable or disable a web script in the Chrome extension.',
      parameters: {
        type: 'object',
        required: ['scriptKey', 'file', 'enabled'],
        properties: {
          scriptKey: { type: 'string', description: 'Service scriptKey owning the script.' },
          file: { type: 'string', description: 'Managed script filename.' },
          enabled: { type: 'boolean', description: 'True to enable, false to disable.' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'ext_scripts_upsert',
      description: 'Create or update a web script on the connected server on the user’s behalf. Requires user approval unless Allow All is active.',
      parameters: {
        type: 'object',
        required: ['file', 'content'],
        properties: {
          scriptKey: { type: 'string', description: 'Optional scriptKey of the target service (defaults to primary enabled service).' },
          file: { type: 'string', description: 'Managed script filename (e.g. "site-helper.user.js" or "site-helper.ts").' },
          content: { type: 'string', description: 'Complete JavaScript/TypeScript userscript source code.' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'ext_config_update',
      description: 'Update an allowed MagickMonkey extension setting (shellNetwork, logOutputMode, or agentPillEnabled). Requires user approval.',
      parameters: {
        type: 'object',
        required: ['key', 'value'],
        properties: {
          key: { type: 'string', enum: ['shellNetwork', 'logOutputMode', 'agentPillEnabled'], description: 'Setting key to update.' },
          value: { type: 'string', description: 'New value (boolean string "true"/"false", or "console"/"logviewer"/"none" for logOutputMode).' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'ext_open_admin',
      description: 'Open or focus a MagickMonkey extension Admin page tab (e.g. "admin.html#agents/models", "admin.html#agents/skills", "admin.html#scripts", "admin.html#logs").',
      parameters: {
        type: 'object',
        properties: {
          page: { type: 'string', description: 'Extension admin URL with hash route.' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'ext_skills_list',
      description: 'List all available Agent Skills (remote Gist cache, local drafts, and builtin meta Skills) with triggers and enabled state.',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'ext_skills_get',
      description: 'Read the full SKILL.md content and triggers of a Skill by id, name, or filename.',
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'Skill ID or name.' },
          filename: { type: 'string', description: 'Remote `.skill.md` filename.' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'ext_skills_toggle',
      description: 'Enable or disable a Skill on this device.',
      parameters: {
        type: 'object',
        required: ['id', 'enabled'],
        properties: {
          id: { type: 'string', description: 'Skill ID.' },
          enabled: { type: 'boolean', description: 'True to enable, false to disable.' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'ext_skills_upsert',
      description: 'Create or update a SKILL.md file on the connected server (or local draft when target="local"). Requires user approval.',
      parameters: {
        type: 'object',
        required: ['content'],
        properties: {
          filename: { type: 'string', description: 'Managed Skill filename ending with .skill.md.' },
          content: { type: 'string', description: 'Full SKILL.md markdown including YAML frontmatter.' },
          scriptKey: { type: 'string', description: 'Optional target service scriptKey.' },
          target: { type: 'string', enum: ['remote', 'local'], description: 'Defaults to remote (server/edge Gist).' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'ext_probe_diagnose',
      description:
        'Inspect why an auto-trigger or probe script did not wake Kiki on the active page. Returns recent probe skip reasons (e.g. no_video_element, canvas_detected, cross_origin_iframe), cooldown state, pending wake payload, and live tabAudible flag.',
      parameters: {
        type: 'object',
        properties: {
          host: { type: 'string', description: 'Optional hostname filter (defaults to active tab host).' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'ext_wake_reset',
      description: 'Reset Agent wake cooldown for a specific key or all keys so an updated probe script can re-trigger immediately.',
      parameters: {
        type: 'object',
        properties: {
          key: { type: 'string', description: 'Optional cooldown key to clear (omit to clear all).' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'app_set_theme',
      description: 'Switch Magky extension theme between light, dark, and auto (system).',
      parameters: {
        type: 'object',
        required: ['mode'],
        properties: {
          mode: { type: 'string', enum: ['light', 'dark', 'auto'], description: 'Target theme mode.' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'app_navigate',
      description: 'Open Admin view: servers=服务, models=模型/Agent, scripts, skills, rules, logs, agent_logs.',
      parameters: {
        type: 'object',
        required: ['view'],
        properties: {
          view: {
            type: 'string',
            enum: ['servers', 'scripts', 'skills', 'permissions', 'rules', 'models', 'embedding', 'inpage', 'logs', 'agent_logs', 'settings'],
            description: 'Target Admin view key.',
          },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'page_navigate',
      description: 'Navigate the active browser tab (back, forward, reload, or goto an http(s) URL).',
      parameters: {
        type: 'object',
        required: ['action'],
        properties: {
          action: { type: 'string', enum: ['back', 'forward', 'reload', 'goto'] },
          url: { type: 'string', description: 'Required when action="goto"; http(s) URL only.' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'page_screenshot',
      description: 'Capture a screenshot of the active tab viewport as a data URL (throttled safely).',
      parameters: {
        type: 'object',
        properties: {
          format: { type: 'string', enum: ['jpeg', 'png'] },
          quality: { type: 'integer', minimum: 20, maximum: 95 },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'tabs_manage',
      description: 'List, switch, open, or close browser tabs in the current window.',
      parameters: {
        type: 'object',
        required: ['action'],
        properties: {
          action: { type: 'string', enum: ['list', 'switch', 'open', 'close'] },
          tabId: { type: 'integer' },
          url: { type: 'string' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'page_vision_analyze',
      description: 'Capture the active tab viewport for vision-capable L2 analysis of canvas/icon-only controls.',
      parameters: {
        type: 'object',
        properties: {
          question: { type: 'string', description: 'What to inspect or locate in the captured screenshot.' },
          format: { type: 'string', enum: ['jpeg', 'png'] },
        },
      },
    },
  },
] as const

/**
 * In-page sandbox execution tool for quick prototyping and immediate DOM changes.
 */
export const IN_PAGE_SANDBOX_TOOL: AgentToolDefinition = {
  type: 'function',
  function: {
    name: 'page_execute_script',
    description:
      'Execute JavaScript directly in the current page sandbox to inspect/modify DOM or prototype behavior before saving as a persistent web script. document.cookie is masked.',
    parameters: {
      type: 'object',
      required: ['code'],
      properties: {
        code: { type: 'string', description: 'JavaScript code to run in the current page context.' },
      },
    },
  },
}

const EXTENSION_TOOL_NAMES = new Set(AGENT_EXTENSION_TOOLS.map((tool) => tool.function.name))

/**
 * Check whether a tool name belongs to the extension management toolset.
 * @param name Tool function name
 * @returns True if handled by extension bridge/background
 */
export function isExtensionAgentToolName(name: string): boolean {
  return EXTENSION_TOOL_NAMES.has(name)
}

/**
 * Check whether a tool name is handled by either extension tools or the in-page sandbox.
 * @param name Tool function name
 * @returns True if built-in (non-WebMCP) agent tool
 */
export function isBuiltinAgentToolName(name: string): boolean {
  return EXTENSION_TOOL_NAMES.has(name) || name === IN_PAGE_SANDBOX_TOOL.function.name
}

/**
 * Shared system prompt framing MagickMonkey as an Agent-first workspace
 * where Web Scripts are maintained BY the Agent.
 */
export const AGENT_MAINTENANCE_PRINCIPLE = [
  'Web Scripts are kept in MagickMonkey as reusable site capabilities, and YOU (the Agent) maintain them on the user’s behalf — do not tell the user to manually write or edit scripts when you can inspect, create, update, or toggle them via tools.',
  'When modifying or automating a page:',
  '- Prefer existing WebMCP tools (vws.{scriptKey}.*) or vws.page.* first when available.',
  '- Use ext_scripts_list / ext_scripts_get / ext_scripts_toggle / ext_scripts_upsert to inspect and maintain persistent web scripts.',
  '- Use page_execute_script (when available) to prototype quick DOM/style changes safely before saving them as a script.',
  '- Never request Cookie, passwords, or auth tokens.',
].join('\n')
