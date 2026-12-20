# Magky Capability Design SOP

Use this SOP **before** creating any Magky userscript or `*.skill.md` file. Always choose the right pattern first instead of defaulting to hardcoded site selectors, manual MCP generation, or unnecessary recurring LLM calls.

## Decision Matrix (Pick 1 of 4)

| Scenario                                                                                                                                                         | Pattern                                  | Cost & Output                                                                                                                                         |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Known site(s), deterministic DOM/CSS/timer/API logic, zero AI judgment needed                                                                                    | **1. Script Only** (`*.ts` / `*.js`)     | Zero LLM cost, fast, predictable. Expose reusable actions with `GME_registerWebMcpTool`.                                                              |
| Orchestrating _existing_ WebMCP/MCP tools, policies, checklists, or user-invoked `/` workflows                                                                   | **2. Skill Only** (`*.skill.md`)         | No duplicated runtime code. Bind via `requiredTools`, `keywords`, and `autoRun: off \| ask \| silent`.                                                |
| Unknown/cross-site capability, dynamic DOMs, or "detect X then compile a deterministic script once" (e.g. auto-like on any video site after 15 min)              | **3. Hybrid Probe + Materialize Script** | Wakes Agent **once per unknown site** via `GME_requestAgent`, saves a per-site adapter script; future visits run at **zero LLM cost**.                |
| Task genuinely requires **live semantic judgment on every visit/event** (cannot be compiled into static JS, e.g. "only like videos matching my vague interests") | **4. Always-Agent (Live Reasoning)**     | **High recurring Token & compute cost.** Directly reasons/acts per wake (no script materialization). **MANDATORY second user confirmation required.** |

## Pattern 3 Execution Rules (Hybrid Self-Healing Loop)

1. **Keep the extension generic.** Never hardcode feature-specific sniffers (video, table, checkout, form, etc.) in the extension shell; generate a probe script instead.
2. **Use a 3-level signal ladder in probe scripts** so unusual players are still covered:
   - **L1 (exact)**: semantic DOM element (e.g. playing `<video>`).
   - **L2 (browser/media fallback)**: `navigator.mediaSession.playbackState`, large visible `<canvas>` + playback UI, or extension `tabAudible` (via `ext_probe_diagnose`).
   - **L3 (iframe)**: detect cross-origin `<iframe>` sources and add/recommend a frame-targeted rule (`all_frames`) when needed.
3. **Never fail silently.** Emit lightweight deduplicated skip notes with `GME_reportProbeStatus(reason, detail, script)` (e.g. `no_video_element`, `canvas_detected`, `cross_origin_iframe`).
4. **Wake the Agent via `GME_requestAgent({ skill, key, reason, context, mode: 'materialize' })`.**
   - Pass only compact, redacted summaries (candidate labels/attributes/states — never raw full HTML, cookies, or auth tokens).
   - The extension enforces cooldowns, Skill `autoRun` policy (`off` / `ask` / `silent`), and secret redaction.
5. **Materialize deterministic code after discovery.**
   - Verify idempotency guards (e.g. check `isLiked` before clicking a toggle button).
   - Save a minimal per-site adapter script via `ext_scripts_upsert` so subsequent visits run at **zero LLM cost**.
6. **When a user asks "why didn't it trigger / adapt this page":**
   - Call `ext_probe_diagnose` first to inspect real skip notes, cooldown state, pending wake payload, and live `tabAudible`.
   - Explain the exact root cause, offer `ext_wake_reset` if blocked by cooldown, or patch the probe/adapter script directly.

## Pattern 4 Rules (Always-Agent — Mandatory Second Confirmation)

Use Pattern 4 **only** when Patterns 1–3 genuinely cannot express the task:

1. **STOP and ask the user for explicit second confirmation** BEFORE creating, saving, or enabling a Pattern 4 workflow. Clearly state:
   - Why it cannot be compiled into a zero-cost script (Pattern 1/3).
   - That it will invoke the LLM **on every matching visit/event**, consuming recurring Tokens and compute resources.
   - Recommend preferring a local model (`browser-local` / Ollama) to reduce cost & keep data on-device (do **not** block cloud models if the user explicitly confirms).
   - Proposed cooldown window and domain scope/exclusions.
2. Tag wake requests with `mode: 'always_agent'` so extension guards and logs clearly identify recurring wake paths.
3. Default `autoRun` to `ask`; only allow `silent` after explicit user confirmation.
4. Keep wake payloads minimal and redacted, and never fail silently.

## Example Pair: Video Auto-Like (15 min) — Pattern 3

- **Probe / Adapter Script (`video-watch-like.ts`)**: adds soft header `// @skill        video-auto-like.skill.md`, accumulates real playback time (L1 `<video>`, L2 `mediaSession` / large `<canvas>`), calls `GME_reportProbeStatus` when skipped, calls `GME_requestAgent({ ..., mode: 'materialize' })` when missing an adapter, and registers `get_watch_state` + idempotent `like_video`.
- **Policy Skill (`video-auto-like.skill.md`)**: defines threshold (`900s`), `requiredTools: [like_video]`, `scripts: [video-watch-like.ts]`, `autoRun: ask`, and step-by-step adapter discovery rules.

## Safety & Repository Conventions

- **Soft-link paired Scripts and Skills (zero hard coupling, zero auto-sync):**
  - Add `// @skill        <name>.skill.md` in the `// ==UserScript==` header (repeat the line for multiple Skills; pure informational metadata).
  - Keep `triggers.scripts: [<file>.ts]` in the Skill YAML frontmatter.
  - Prefer matching filename stems when creating a pair together (e.g. `video-auto-like.ts` ↔ `video-auto-like.skill.md`). Missing or renamed peers must never break execution.
- Author all preset/platform Skill documents in **English** (multilingual queries are matched via BM25 + Embedding).
- Keep URL `RULES` strictly separate from script `@match` headers.
- Default new write-action Skills to `autoRun: ask`.
- Never commit or save plaintext tokens, passwords, or API keys — programmatic secret scanning blocks them.
