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
    - automation
    - persist
    - save
    - userscript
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
    - page
    - helper
---

# WebMCP Tool Orchestration

1. Prefer **site-native WebMCP** tools and custom **\`vws.{scriptKey}.*\`** script tools over generic \`vws.page.*\` helpers.
2. When no dedicated tool exists on a recurring site, propose creating a persistent Web Script that registers the missing WebMCP tool.
3. Confirm write actions with the user unless Allow All is active for the current run.
`

const CAPABILITY_DESIGN_SOP_CONTENT = `---
name: magky-capability-design-sop
description: Decision SOP for choosing Script Only, Skill Only, Hybrid Probe + Script Materialization, or Always-Agent Live Reasoning when building Magky capabilities.
version: 1.3.0
compactHint: Pick Pattern 1-4 first — 1 Script Only, 2 Skill Only, 3 Probe+Materialize (zero-cost reuse), 4 Always-Agent (MANDATORY second user confirmation for Token/resource cost).
triggers:
  scope: global
  alwaysInclude: true
  keywords:
    - design
    - architecture
    - sop
    - skill
    - script
    - probe
    - detect
    - auto
    - trigger
    - iframe
    - canvas
    - fallback
    - always-agent
    - token
  requiredTools:
    - ext_scripts_upsert
    - ext_skills_upsert
    - ext_probe_diagnose
---

# Magky Capability Design SOP

Before writing code or creating a Skill, **choose one of the 4 patterns first**:

| Scenario | Pattern | Cost & Output |
| --- | --- | --- |
| Known site(s), deterministic DOM/CSS/timer/API logic, zero AI judgment needed | **1. Script Only** (\`*.ts\` / \`*.js\`) | Zero LLM cost. Expose reusable actions with \`GME_registerWebMcpTool\`. |
| Orchestrating *existing* WebMCP/MCP tools, policies, checklists, or user-invoked \`/\` workflows | **2. Skill Only** (\`*.skill.md\`) | No duplicated runtime code. Bind with \`requiredTools\`, \`keywords\`, and \`autoRun: off\|ask\|silent\`. |
| Unknown/cross-site capability, dynamic DOMs, or "detect X then compile a deterministic script once" (e.g. auto-like after 15 min) | **3. Hybrid Probe + Materialize Script** | Wakes Agent **once per unknown site** via \`GME_requestAgent\`, saves a per-site adapter script; future visits run at **zero LLM cost**. |
| Task genuinely requires **live semantic judgment on every visit/event** (cannot be compiled into static JS, e.g. "only like videos matching my vague interests") | **4. Always-Agent (Live Reasoning)** | **High recurring Token & compute cost.** Directly reasons/acts per wake (no script materialization). **MANDATORY second confirmation required.** |

## Pattern 3 Execution Rules (Hybrid Self-Healing Loop)

1. **Never hardcode domain sniffers into the extension itself.** Generate a lightweight probe script instead.
2. **Use a 3-level signal ladder in probe scripts** (handles non-standard players):
   - **L1 (exact)**: semantic DOM element (e.g. playing \`<video>\`).
   - **L2 (browser/media fallback)**: \`navigator.mediaSession.playbackState\`, large visible \`<canvas>\` + playback UI, or extension \`tabAudible\` (via \`ext_probe_diagnose\`).
   - **L3 (iframe)**: detect cross-origin \`<iframe>\` sources and recommend/add a frame-targeted rule (\`all_frames\`) when needed.
3. **Never fail silently.** Call \`GME_reportProbeStatus(reason, detail, script)\` on skips (e.g. \`no_video_element\`, \`canvas_detected\`, \`cross_origin_iframe\`).
4. **Wake the Agent through the single generic bridge:** call \`GME_requestAgent({ skill, key, reason, context, mode: 'materialize' })\`. Send a compact, redacted candidate summary (never raw full HTML, cookies, or tokens).
5. **Dual-layer dedupe (never duplicate or re-wake already-adapted sites):**
   - **Probe-side fast skip:** each site adapter sets a lightweight page marker (e.g. \`document.documentElement.dataset.mmAdapted_<slug> = '1'\` or \`window.__MM_ADAPTED__[slug] = true\`). Before listening or calling \`GME_requestAgent\`, the global probe checks that marker and exits with \`GME_reportProbeStatus('already_adapted', { host: location.hostname, key }, script)\`.
   - **Agent-side authoritative dedupe:** because page scripts have no \`GME_listScripts\` API, the companion Skill's **first step** on wake MUST call \`ext_scripts_list\`. If a site-specific adapter already exists for the host (enabled or disabled), **stop** without creating a duplicate and report its name and status.
6. **Materialize reusable deterministic code:** when no adapter exists yet, verify idempotency conditions (e.g. \`isLiked\` before clicking a toggle button), then save a per-site adapter script via \`ext_scripts_upsert\` (matching **only** the target host, never \`*://*/*\`) so future visits run at **zero LLM cost**. Keep newly generated probe, adapter, and Skill in draft/disabled state (\`enabled: false\`, \`autoRun: ask\`) unless the user explicitly asks to enable or publish.
7. **Diagnosing "why didn't it trigger / adapt this page":** always call \`ext_probe_diagnose\` first to read real skip notes, cooldowns, pending wake, and live \`tabAudible\`. Explain the exact cause, offer to reset cooldown via \`ext_wake_reset\`, or patch the probe/adapter script in place.

## Pattern 4 Rules (Always-Agent — Mandatory Second Confirmation)

Use Pattern 4 **only** when Patterns 1–3 genuinely cannot express the task:

1. **STOP and ask the user for explicit second confirmation** BEFORE creating, saving, or enabling a Pattern 4 workflow. State clearly:
   - Why it cannot be compiled into a zero-cost script (Pattern 1/3).
   - That it will invoke the LLM **on every matching visit/event**, consuming recurring Tokens and compute.
   - Recommend preferring a local model (\`browser-local\` / Ollama) to reduce cost & keep data on-device (do **not** block cloud models if the user confirms).
   - Proposed cooldown window and domain scope/exclusions.
2. Tag wake requests with \`mode: 'always_agent'\` so diagnostics and cooldown guards treat them carefully.
3. Default \`autoRun\` to \`ask\`; only allow \`silent\` after explicit user confirmation.
4. Keep payloads minimal and redacted, and never fail silently.

## Safety & Conventions

- **Soft-link paired Scripts and Skills (no hard coupling, no auto-sync):**
  - In the script header metablock, add \`// @skill        <name>.skill.md\` (repeat for multiple Skills; pure informational comment).
  - In the Skill frontmatter, list \`triggers.scripts: [<file>.ts]\`.
  - Prefer matching filename stems when generated together (e.g. \`video-auto-like.ts\` ↔ \`video-auto-like.skill.md\`). Never fail if a referenced peer is renamed or deleted.
- Keep Skill content in **English** (multilingual recall is handled by BM25 + Embedding retrieval).
- Keep URL \`RULES\` separate from script \`@match\` metadata.
- Default new write-action Skills to \`autoRun: ask\`; only use \`autoRun: silent\` after explicit user opt-in.
- Never hardcode tokens, cookies, or API keys in scripts or Skills; secret scanning blocks plaintext credentials on save.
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
  makeBuiltinSkill('builtin:magky-capability-design-sop', CAPABILITY_DESIGN_SOP_CONTENT),
  makeBuiltinSkill('builtin:magickmonkey-web-scripts', SCRIPT_MAINTENANCE_CONTENT),
  makeBuiltinSkill('builtin:magickmonkey-webmcp', WEBMCP_ORCHESTRATION_CONTENT),
] as const
