# Magky Capability Design SOP

Use this SOP **before** creating any Magky userscript or `*.skill.md` file. Always choose the right pattern first instead of defaulting to hardcoded site selectors, manual MCP generation, or unnecessary recurring LLM calls.

## Decision Matrix (Pick 1 of 4)

| Scenario                                                                                                                                                         | Pattern                                  | Cost & Output                                                                                                                                         |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Known site(s), deterministic DOM/CSS/timer/API logic, zero AI judgment needed                                                                                    | **1. Script Only** (`*.ts` / `*.js`)     | Zero LLM cost, fast, predictable. Expose reusable actions with `GME_registerWebMcpTool`.                                                              |
| Orchestrating _existing_ WebMCP/MCP tools, policies, checklists, or user-invoked `/` workflows                                                                   | **2. Skill Only** (`*.skill.md`)         | No duplicated runtime code. Bind via `requiredTools`, `keywords`, and `autoRun: off \| ask \| silent`.                                                |
| Unknown/cross-site capability, dynamic DOMs, or "detect X then compile a deterministic script once" (e.g. auto-like on any video site after 15 min)              | **3. Hybrid Probe + Materialize Script** | Wakes Agent **once per unknown site** via `GME_requestAgent`, saves a per-site adapter script; future visits run at **zero LLM cost**.                |
| Task genuinely requires **live semantic judgment on every visit/event** (cannot be compiled into static JS, e.g. "only like videos matching my vague interests") | **4. Always-Agent (Live Reasoning)**     | **High recurring Token & compute cost.** Directly reasons/acts per wake (no script materialization). **MANDATORY second user confirmation required.** |

## Pattern 3 Execution Rules (Four-Stage Hybrid Self-Healing Funnel)

1. **Keep the extension generic & follow the 4-stage probe funnel:**
   - **Stage 1 — Native Site-Adapter Check (0ms / 0 Token)**: call `await GME_hasSiteAdapter({ excludeFiles: [PROBE_FILE], capabilityKey })` first. It checks active non-global URL rules and enabled scripts natively in the extension (covering legacy scripts without `dataset` markers as well as `dataset.fastSkip` / `dataset.mmAdapted_*`). Exit immediately when `adapted === true`.
   - **Stage 2 — Deterministic Structural/Media Signal Ladder (0 Token)**: check L1 semantic `<video>` (valid dimensions/duration), L2 `navigator.mediaSession.playbackState` or large visible `<canvas>`, or L3 cross-origin `<iframe>`. Never rely on brittle hardcoded button keyword selectors.
   - **Stage 3 — Single-Shot Model Judgment (`GME_askModel` / `GME_askSmallModel`)**: pass compact nearby interactive control candidates (or `image: 'viewport'`) plus a fixed JSON `schema` to `GME_askModel`. It routes Small-to-Large (`isSmallModel` channels first, ready on-device fallback, or user-configured single-model policy) with zero Skills, zero MCP/tools, and path-pattern result caching. When `judge.skippedForConfirm === true` (no small model configured under confirm-first policy), skip the precheck call (saving 1 LLM call) and proceed directly to Stage 4 with `precheckSkipped: true` and a friendly `confirmPrompt`.
   - **Stage 4 — Wake Large Model Once (`GME_requestAgent`)**: call `GME_requestAgent({ skill, key, reason, confirmPrompt, precheckSkipped, context, mode: 'materialize' })` with compact redacted context.
2. **Materialize deterministic code & bind URL rules (Large Model never calls Small Model):**
   - Once woken via `GME_requestAgent` or manually triggered via `/<skill-name>`, inspect the live DOM directly, verify idempotency guards (e.g. `aria-pressed === 'true'` / active state before clicking a toggle), save a standalone zero-LLM-cost per-site script via `ext_scripts_upsert`, and bind its domain URL rule (`*://*.<target-domain>/*`) via `ext_rules_upsert`.
3. **When a user asks "why didn't it trigger / adapt this page":**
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
