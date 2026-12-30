/**
 * Minimal built-in read-only meta Skills bundled with MagickMonkey.
 * Site-specific and workflow Skills live on the edge/server (`*.skill.md` in Gist)
 * and are cached locally in the extension.
 */

import { parseSkillMarkdown } from './parser'
import type { SkillDescriptor } from './types'

declare const __EXTENSION_IS_STORE_BUILD__: boolean | undefined
const IS_STORE_BUILD = typeof __EXTENSION_IS_STORE_BUILD__ === 'boolean' && __EXTENSION_IS_STORE_BUILD__ === true

const SCRIPT_MAINTENANCE_CONTENT = `---
name: magickmonkey-web-scripts
description: Maintain persistent site Web Scripts on the user's behalf instead of telling them to code manually.
version: 1.0.0
compactHint: ${IS_STORE_BUILD ? 'Check ext_scripts_list/get/toggle first; persist changes via ext_scripts_upsert.' : 'Check ext_scripts_list/get/toggle first; prototype in page_execute_script, then persist via ext_scripts_upsert.'}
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
    - ext_rules_list
    - ext_rules_upsert
---

# Web Script Maintenance Workflow

1. Inspect existing scripts with \`ext_scripts_list\` (and \`ext_scripts_get\` when editing an existing file).
2. If a matching script is disabled, offer to enable it via \`ext_scripts_toggle\` before creating a duplicate.
3. ${IS_STORE_BUILD ? 'Inspect DOM via `vws.page.dom_find` / `vws.page.snapshot` and persist verified behavior via `ext_scripts_upsert`.' : 'For quick DOM/CSS tweaks, prototype safely using `page_execute_script`, then persist verified behavior via `ext_scripts_upsert`.'}
4. Bind URL matching rules via \`ext_rules_list\` / \`ext_rules_upsert\` — script \`// @match\` headers are metadata only, and scripts execute only on URLs matched by active URL rules.
5. Whenever a script exposes reusable page capabilities, register them with \`GME_registerWebMcpTool\` so future turns can call them directly.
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
version: 1.4.0
compactHint: Cross-site tasks ("all video/shopping sites") MUST use Pattern 3 (Global *://*/* Probe calling GME_requestAgent + .skill.md + per-site materialized adapter; NEVER naive *://*/* heuristic clicker!). Single known site = Pattern 1. Always-Agent = Pattern 4 (mandatory 2nd confirm).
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
    - ext_rules_upsert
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

## Pattern 3 Execution Rules (Four-Stage Hybrid Self-Healing Funnel)

1. **Never hardcode domain sniffers or brittle button keyword selectors.** Generate a lightweight global probe script using the **4-stage funnel**:
   - **Stage 1 — Programmatic Existing-Adapter Check (0ms / 0 Token)**: call \`await GME_hasSiteAdapter({ excludeFiles: [PROBE_FILE], capabilityKey })\` FIRST. It checks active non-global URL rules & enabled scripts natively in the extension (working even for legacy scripts without \`dataset\` markers) plus in-page \`dataset.fastSkip\` / \`dataset.mmAdapted_*\`. If \`adapted === true\`, call \`GME_reportProbeStatus('already_adapted', { host: location.hostname }, PROBE_FILE)\` and exit immediately.
   - **Stage 2 — Programmatic Media/DOM Signal Ladder (0 Token)**: verify the structural target exists (L1 semantic \`<video>\` with valid dimensions/duration; L2 \`navigator.mediaSession.playbackState\` or large visible \`<canvas>\` + playback UI; L3 cross-origin \`<iframe>\`). Do **NOT** guess engagement buttons via hardcoded text/aria keywords.
   - **Stage 3 — Single-Shot Model Judgment via \`GME_askModel\` / \`GME_askSmallModel\` (Small-to-Large Priority, Zero Skill/MCP, Fixed JSON)**: collect compact nearby interactive control descriptors (important: many SPA frameworks render buttons as nested \`<div>\`/\`<span>\` elements with NO \`<button>\`, \`role\`, \`title\`, or \`aria-label\`, styled only with \`getComputedStyle(el).cursor === 'pointer'\` — always include compact \`18..220 × 18..100\` \`cursor: 'pointer'\` elements spatially aligned below or along the right rail of the player/content container, exclude navigation \`<a href>\` recommendation links, and collapse nested children into the outermost button-sized interactive unit!) and call \`GME_askModel({ prompt, input, schema })\` to make a single semantic/visual decision (e.g. whether a positive appreciation control — Thumbs-up, Red Heart, Like, Love/Recommend — exists for the main content).
     - If \`!judge.ok && judge.skippedForConfirm\` (user has no small model configured and prefers confirmation first), skip the precheck call (saving 1 LLM call!) and proceed directly to Stage 4 \`GME_requestAgent\` with \`precheckSkipped: true\` and a clear \`confirmPrompt\`.
     - If \`judge.ok && !judge.data.exists\`, call \`GME_reportProbeStatus('no_target_control', ..., PROBE_FILE)\` and exit (path-pattern cache prevents re-querying on the same non-engagement route while re-checking after SPA navigation to detail pages).
   - **Stage 4 — Wake Large Model Once via \`GME_requestAgent\`**: when \`judge.data.exists === true\` (or \`skippedForConfirm === true\`), call \`GME_requestAgent({ skill, key, reason, confirmPrompt, precheckSkipped, context, mode: 'materialize' })\`.
2. **Strict Large-vs-Small Model Role Separation:**
   - \`GME_askModel\` / \`GME_askSmallModel\` is exclusively a **userscript runtime primitive** (isolated from host webpage JS).
   - Once you (the Large Model) are woken up via \`GME_requestAgent\` or manually invoked via \`/skill-xxx\`, **never call a small model** — directly inspect the live DOM (${IS_STORE_BUILD ? '`vws.page.dom_find`' : '`page_execute_script` / `vws.page.dom_find`'}), verify idempotency/active attributes (e.g. \`aria-pressed === 'true'\` or active class so an already-active toggle is never clicked twice), save the standalone zero-LLM-cost site-specific script via \`ext_scripts_upsert\` (without \`GME_requestAgent\`), and bind the domain URL rule (\`*://*.<target-domain>/*\`) via \`ext_rules_upsert\`.
3. **Manual \`/skill-xxx\` invocation always works:** users can also invoke \`/<skill-name>\` directly in \`<magky-agent-pill>\` or the Agent sidebar on any site (even if the global probe is disabled or no small model is configured) to materialize or update that site's adapter script immediately.
4. **Diagnosing "why didn't it trigger / adapt this page":** always call \`ext_probe_diagnose\` first to read real skip notes, cooldowns, pending wake, and live \`tabAudible\`. Explain the exact cause, offer to reset cooldown via \`ext_wake_reset\`, or patch the probe/adapter script in place.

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
