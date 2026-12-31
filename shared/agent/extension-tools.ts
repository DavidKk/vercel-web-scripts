/**
 * Canonical tool definitions for Agent-maintained Web Scripts and Extension controls.
 * Web Scripts remain first-class capabilities, maintained BY the Agent rather than hand-authored by the user.
 */

import type { AgentToolDefinition } from './types'

declare const __EXTENSION_IS_STORE_BUILD__: boolean | undefined
const IS_STORE_BUILD = typeof __EXTENSION_IS_STORE_BUILD__ === 'boolean' && __EXTENSION_IS_STORE_BUILD__ === true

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
      description:
        'Create or update a web script on the connected Personal server (or automatically in the built-in Local Browser workspace when no Personal server is connected). Remember to also bind a URL rule via ext_rules_upsert so the script runs on target URLs. Requires user approval unless Allow All is active.',
      parameters: {
        type: 'object',
        required: ['file', 'content'],
        properties: {
          scriptKey: {
            type: 'string',
            description:
              'Optional scriptKey of the target service (pass "local" to save in Local Browser storage, or omit to use primary Personal server / automatic local fallback).',
          },
          file: { type: 'string', description: 'Managed script filename (e.g. "site-helper.user.js" or "site-helper.ts").' },
          content: { type: 'string', description: 'Complete JavaScript/TypeScript userscript source code.' },
          enabled: { type: 'boolean', description: 'Optional enabled flag on this device after saving (defaults to true).' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'ext_rules_list',
      description:
        'List all URL matching rules (server rules + local rules) across enabled services. In Magky, script // @match headers are metadata only — scripts only execute on URLs matched by an active URL rule.',
      parameters: {
        type: 'object',
        properties: {
          scriptKey: { type: 'string', description: 'Optional scriptKey filter.' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'ext_rules_upsert',
      description:
        'Create or update a URL matching rule binding a URL wildcard (e.g. "*://*/*" for a global probe or "*://*.example.com/*" for a site adapter) to a script or skill filename. Deduplicates automatically if an identical (wildcard, script) rule already exists. Requires user approval unless Allow All is active.',
      parameters: {
        type: 'object',
        required: ['wildcard', 'script'],
        properties: {
          id: { type: 'string', description: 'Optional existing rule ID when updating an existing rule.' },
          wildcard: { type: 'string', description: 'URL match wildcard pattern (e.g. "*://*/*" or "*://*.example.com/*").' },
          script: { type: 'string', description: 'Target managed script filename (e.g. "video-probe.ts") or skill filename ("*.skill.md").' },
          targetType: { type: 'string', enum: ['script', 'skill'], description: 'Rule target type (inferred from filename if omitted).' },
          scriptKey: { type: 'string', description: 'Optional target service scriptKey.' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'ext_rules_delete',
      description: 'Delete a URL matching rule by rule ID or by (wildcard, script) pair. Requires user approval unless Allow All is active.',
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'Rule ID to delete.' },
          wildcard: { type: 'string', description: 'Wildcard pattern to match when id is omitted.' },
          script: { type: 'string', description: 'Script filename to match when id is omitted.' },
          scriptKey: { type: 'string', description: 'Optional target service scriptKey.' },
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
      description:
        'Open or focus a MagickMonkey extension Admin page tab (e.g. "admin.html#agents/models", "admin.html#scripts", "admin.html#vault", "admin.html#scripts/rules", "admin.html#logs").',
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
      name: 'ext_vault_list',
      description:
        'List available E2EE Secret Vault credential metadata (key, type, allowedHosts, syncEnabled — never returns raw passwords or tokens). Use this when writing auto-login or authenticated API scripts so you can pass the exact key into GME_fillSecret({ username, password }, key), GM_xmlhttpRequest "{{vault:key}}" headers, or GME_getSecret(key), or open "admin.html#vault" if a credential needs to be added.',
      parameters: { type: 'object', properties: {} },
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
 * Physically stripped from Chrome Web Store builds via `__EXTENSION_IS_STORE_BUILD__`.
 */
export const IN_PAGE_SANDBOX_TOOL: AgentToolDefinition = IS_STORE_BUILD
  ? {
      type: 'function',
      function: {
        name: '',
        description: '',
        parameters: { type: 'object', properties: {} },
      },
    }
  : {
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
  return EXTENSION_TOOL_NAMES.has(name) || (!IS_STORE_BUILD && name === IN_PAGE_SANDBOX_TOOL.function.name)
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
  '- IMPORTANT: In Magky, script // @match headers are metadata only — scripts execute ONLY on URLs matched by active URL rules! Always inspect or bind URL rules via ext_rules_list / ext_rules_upsert when creating or enabling a persistent script.',
  '- ARCHITECTURE RULE (Pattern 3 Four-Stage Funnel vs Pattern 1): When the user asks for an automation across "all/any sites of a category" (e.g. "all video sites", "any article/shopping site") where DOM selectors vary per site, NEVER bind a naive text-guessing action script to *://*/* and NEVER use invalid jQuery selectors like :contains()! Instead, follow Pattern 3: (1) create a companion .skill.md (starting with --- YAML frontmatter including triggers.autoRun: ask) via ext_skills_upsert, (2) create a lightweight global probe script via ext_scripts_upsert using the 4-stage funnel: Stage 1 call `await GME_hasSiteAdapter({ excludeFiles: [PROBE_FILE], capabilityKey })` to exit in 0ms when an enabled site-specific rule/script already covers the URL; Stage 2 verify deterministic media/structural DOM signals (e.g. visible `<video>` with valid dimensions/duration — zero hardcoded button keyword selectors); Stage 3 collect compact (`18..220x18..100`) nearby interactive control candidates (including nested `<div>`/`<span>` controls where `getComputedStyle(el).cursor === "pointer"`, excluding navigation `<a href>` cards and collapsing inner spans into their outermost button-sized interactive parent) and call `await GME_askModel({ prompt, input, schema })` (Small-to-Large priority: uses `isSmallModel` first, returns fixed JSON `{ exists, candidateIndex, kind, hint }`, or `skippedForConfirm: true` when no small model is configured so you pass `precheckSkipped: true` + `confirmPrompt` directly to Stage 4 saving 1 LLM call); Stage 4 when `exists === true` (or `skippedForConfirm === true`), call `GME_requestAgent({ skill: "<skill-name>", reason, confirmPrompt, precheckSkipped, context, mode: "materialize" })`, and (3) bind *://*/* to the probe script via ext_rules_upsert. Once woken or invoked via `/<skill-name>`, YOU (the Large Model) directly inspect the live DOM and write the standalone deterministic site-specific script + domain URL rule without calling any small model.',
  '- script quality guard: For watch-duration thresholds, accumulate real active playback seconds (incrementing ONLY while !video.paused && !video.ended && video.readyState >= 2, resetting when the page URL or video ID changes) — NEVER use video.currentTime as watch duration (seeking would false-trigger!). When checking toggle button active state: if aria-pressed is present ("true" or "false"), trust aria-pressed === "true" directly — NEVER test unanchored substring regexes like /on/i against className (which false-matches words like "button" or "tonal")! Use camelCase keys (no hyphens) on document.documentElement.dataset.',
  ...(IS_STORE_BUILD ? [] : ['- Use page_execute_script (when available) to prototype quick DOM/style changes safely before saving them as a script.']),
  '- Never request Cookie, passwords, or auth tokens.',
].join('\n')
