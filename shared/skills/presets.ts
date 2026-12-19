/**
 * Minimal built-in read-only meta Skills bundled with MagickMonkey.
 * Site-specific and workflow Skills live on the edge/server (`*.skill.md` in Gist)
 * and are cached locally in the extension.
 */

import { parseSkillMarkdown } from './parser'
import type { SkillDescriptor } from './types'

const SCRIPT_MAINTENANCE_CONTENT = `---
name: magickmonkey-web-scripts
description: Maintain persistent site Web Scripts on the user's behalf instead of telling them to code manually.
version: 1.0.0
compactHint: Check ext_scripts_list/get/toggle first; prototype in page_execute_script, then persist via ext_scripts_upsert.
triggers:
  scope: global
  alwaysInclude: true
  keywords:
    - script
    - 脚本
    - automation
    - 自动化
    - persist
    - 保存
  requiredTools:
    - ext_scripts_list
    - ext_scripts_upsert
---

# Web Script Maintenance Workflow

1. Inspect existing scripts with \`ext_scripts_list\` (and \`ext_scripts_get\` when editing an existing file).
2. If a matching script is disabled, offer to enable it via \`ext_scripts_toggle\` before creating a duplicate.
3. For quick DOM/CSS tweaks, prototype safely using \`page_execute_script\`, then persist verified behavior via \`ext_scripts_upsert\`.
4. Whenever a script exposes reusable page capabilities, register them with \`GME_registerWebMcpTool\` so future turns can call them directly.
`

const WEBMCP_ORCHESTRATION_CONTENT = `---
name: magickmonkey-webmcp
description: Discover and prioritize site-native WebMCP tools, script tools, and builtin page helpers.
version: 1.0.0
compactHint: Prefer site-native WebMCP and vws.{scriptKey}.* tools before generic vws.page.* helpers.
triggers:
  scope: page
  alwaysInclude: true
  keywords:
    - webmcp
    - tool
    - 工具
    - page
    - 页面
---

# WebMCP Tool Orchestration

1. Prefer **site-native WebMCP** tools and custom **\`vws.{scriptKey}.*\`** script tools over generic \`vws.page.*\` helpers.
2. When no dedicated tool exists on a recurring site, propose creating a persistent Web Script that registers the missing WebMCP tool.
3. Confirm write actions with the user unless Allow All is active for the current run.
`

function makeBuiltinSkill(id: string, content: string): SkillDescriptor {
  const parsed = parseSkillMarkdown(content)
  return {
    id,
    name: parsed.name,
    description: parsed.description,
    version: parsed.version,
    compactHint: parsed.compactHint,
    triggers: parsed.triggers,
    content,
    body: parsed.body,
    source: { type: 'builtin', uri: `builtin://${id}` },
    readOnly: true,
    enabled: true,
  }
}

export const BUILTIN_SKILLS: readonly SkillDescriptor[] = [
  makeBuiltinSkill('builtin:magickmonkey-web-scripts', SCRIPT_MAINTENANCE_CONTENT),
  makeBuiltinSkill('builtin:magickmonkey-webmcp', WEBMCP_ORCHESTRATION_CONTENT),
] as const
