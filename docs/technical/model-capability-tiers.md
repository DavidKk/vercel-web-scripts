# Model Capability Tiers & Browser-Local Baseline Goal

> Status: Active product goal & engineering baseline (2026-12-20; P0–P2 tools implemented & unit-tested)
> Applies to: Magky Extension (`#agents/models`, Side Panel, In-Page Agent Pill) & Magky Service (Kiki Drawer)

## 1. Core Principle

Magky separates AI models into two clear capability tiers so that **zero-API-key browser models remain genuinely useful**, while **high-capability models handle full scripting and complex orchestration**:

1. **Baseline Guarantee (On-device / Small Models)**: Browser-resident models (`browser-ai` Gemini Nano, `browser-local` Qwen3.5 0.8B / LFM2.5 350M) are **not** required to author complex code, but they **must** reliably execute common low-complexity actions, UI/app controls, and targeted DOM operations (such as detecting and closing unexpected popups).
2. **Advanced Tier (High-Capability Models)**: Cloud OpenAPI models and self-hosted gateways (GPT, Claude, Gemini, DeepSeek, CPA, Magpie, etc.) unlock code generation, Skill authoring, multi-step diagnostics, and complex tool chaining.

## 2. Capability Matrix

| Capability                        | L1: Browser / Small Models (Baseline)                                                                                                            | L2: High-Capability Models (Advanced)                                               |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------- |
| **App & Extension Control**       | **Required** — switch theme (`light` / `dark` / `auto`), navigate pages/tabs (settings, rules, scripts, logs), toggle basic switches             | Full support                                                                        |
| **Simple Page DOM Actions**       | **Required** — detect and dismiss unexpected popups/modals/banners (click close/dismiss), basic click/scroll/focus/input, read simple page state | Full support (incl. complex DOM inspection)                                         |
| **Invoking Existing Tools**       | **Required** — call deterministic, well-named WebMCP / `vws.{scriptKey}.*` tools with simple flat schemas                                        | Full multi-step chaining                                                            |
| **Short Q&A / Summaries**         | **Required** — answer concise questions about the current page or visible controls                                                               | Full long-context analysis                                                          |
| **Script & Skill Authoring**      | Out of scope — gracefully advise switching to an L2 model rather than hallucinating code                                                         | **Primary** — write/edit `*.user.js` & `*.skill.md` following Capability Design SOP |
| **Complex Debugging / Refactors** | Out of scope                                                                                                                                     | **Primary** — probe iframe/canvas edge cases, root-cause errors, refactor scripts   |

## 3. Architectural Guardrails Supporting L1 Baseline

1. **Compact Prompt & Budget Preset** (`shared/agent/system-prompt.ts`)
   - Browser-resident channels default to `isSmallModel: true` and `systemPromptId: 'preset:compact'`.
   - Compact mode injects `COMPACT_SYSTEM_PROMPT_BODY`, reduces capability retrieval `topK` (e.g., `6` vs `12`), truncates tool descriptions more tightly, and uses `compact` Skill prompt mode to protect small context windows.
2. **Atomic, Flat-Schema Tools**
   - Frequent L1 actions (theme switch, page navigation, popup detection & dismissal) should be exposed as simple, single-purpose tools with minimal flat arguments rather than asking a small model to write JavaScript.
   - Popup dismissal tools must prefer safe close/dismiss controls (`aria-label` / close icon / dismiss text) and avoid clicking destructive or purchase confirmation buttons.
3. **Hybrid Capability Retrieval** (`shared/agent/capability-retrieval.ts`)
   - L0 zero-dependency BM25 runs by default; optional Granite 97M INT8 multilingual Embedding (`#agents/embedding`) improves recall for natural-language requests like "关掉刚才的弹窗" or "切到暗色".
4. **Structured Tool-Call Fallback & Safety**
   - Models without native OpenAI `tools` support use controlled fenced ` ```tool_code ` JSON parsing restricted strictly to tools present in the active turn context.
   - Sensitive/write/delete operations remain gated by user confirmation, and all prompts/logs pass through programmatic secret redaction (`shared/security/secret-rules.ts`).
5. **Graceful Escalation**
   - When an L1 model receives a task clearly beyond its baseline (e.g., writing a new paired script + Skill), it must clearly explain the limitation and suggest switching to a configured L2 model instead of generating broken code or looping.

## 4. Minimum Acceptance Scenarios (L1 Regression Suite)

- **Theme control**: User says _"切换到深色模式"_ / _"Switch to dark mode"_ → invokes theme control tool and updates theme cleanly.
- **Navigation**: User says _"打开日志页"_ / _"Go to model settings"_ → navigates to the matching page without fabricating routes.
- **Popup dismissal**: An unexpected modal, announcement overlay, or cookie banner appears; user says _"帮我关闭弹窗"_ / _"Close this popup"_ → identifies the visible close/dismiss button and clicks it (or clearly reports if no safe close button exists).
- **Existing WebMCP tool call**: Given a registered site tool with simple arguments, selects the right tool and summarizes the real result.
- **Out-of-scope escalation**: User asks to generate a complex paired script + Skill → does not fabricate broken code; clearly recommends switching to an L2 model.

## 5. Built-in WebMCP Page Control Roadmap (Vector-Indexed Tools)

Goal: Expand deterministic, flat-schema built-in WebMCP tools so the Agent **selects a ready-made tool via BM25 + Embedding hybrid retrieval** (`shared/agent/capability-retrieval.ts`) instead of spending extra reasoning turns or generating ad-hoc JavaScript.

### Existing Baseline (Already Implemented)

- **Page tools** (`extension/src/shell/webmcp/page-tools/page-tools-definitions.ts`): `snapshot`, `outline`, `page_meta`, `click`, `fill`, `scroll`
- **Extension control tools** (`shared/agent/extension-tools.ts`): `ext_scripts_{list,get,toggle,upsert}`, `ext_skills_{list,get,toggle,upsert}`, `ext_config_update`, `ext_open_admin`, `ext_probe_diagnose`, `ext_wake_reset`
- **Sandbox fallback**: `page_execute_script` (L2 prototyping only; cookie masked)

### Planned Tools by Complexity & Priority

#### A. Simple (Flat schema, single-purpose, L1-safe)

| Priority | Tool Name        | Purpose                                                                                                                                     | Read-Only / Gate        |
| -------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- |
| **P0**   | `dom_find`       | Find visible elements by text, role, label, placeholder, or CSS selector; returns compact matches with snapshot indices & bounding boxes    | Read-only               |
| **P0**   | `dom_get_text`   | Read visible text, value, or safe attributes (`aria-*`, `href`, `src`, `title`) of an indexed element or selector (never secrets/passwords) | Read-only               |
| **P0**   | `popup_detect`   | Detect visible modals, dialogs, cookie banners, announcement overlays, and candidate safe close/dismiss buttons                             | Read-only               |
| **P0**   | `popup_dismiss`  | Click the safest verified close/dismiss control on an active popup/overlay (refuses destructive/payment buttons)                            | Low-risk action         |
| **P0**   | `app_set_theme`  | Switch Magky / extension theme (`light` / `dark` / `auto`) without opening settings                                                         | Low-risk action         |
| **P0**   | `app_navigate`   | Navigate to a known extension/admin view (`models`, `embedding`, `scripts`, `skills`, `logs`, `rules`, etc.)                                | Low-risk action         |
| **P1**   | `page_navigate`  | Navigate active tab URL (`back` / `forward` / `reload` / `url`)                                                                             | Confirm on external URL |
| **P1**   | `dom_highlight`  | Briefly highlight matching element(s) on page so the user can visually confirm target nodes                                                 | Read-only visual        |
| **P1**   | `form_select`    | Choose an option in `<select>` or ARIA combobox/listbox by label or value                                                                   | Low-risk action         |
| **P1**   | `keyboard_press` | Dispatch safe keystrokes (`Escape`, `Enter`, `Tab`, arrow keys) to active/indexed element                                                   | Low-risk action         |
| **P2**   | `clipboard_copy` | Copy explicit non-sensitive text to clipboard upon user request                                                                             | Low-risk action         |

#### B. Medium (Multi-element read/write, timing, or visual capture)

| Priority | Tool Name           | Purpose                                                                                                                 | Read-Only / Gate                |
| -------- | ------------------- | ----------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| **P0**   | `dom_wait_for`      | Wait for a selector/text/condition to appear or disappear (with bounded timeout, e.g. 5–10s)                            | Read-only                       |
| **P1**   | `page_screenshot`   | Capture active tab viewport or element crop (`chrome.tabs.captureVisibleTab`) for vision-capable models or user preview | Read-only (redact/confirm note) |
| **P1**   | `dom_extract_table` | Extract visible HTML table or repeated list cards into structured JSON rows                                             | Read-only                       |
| **P1**   | `dom_hover`         | Trigger hover/pointerover on an indexed element to reveal menus or tooltips                                             | Low-risk action                 |
| **P1**   | `tabs_manage`       | List, switch, or open browser tabs (restricted to current window)                                                       | Confirm on close                |
| **P1**   | `media_control`     | Inspect/control active `<video>` / `<audio>` (play, pause, mute, progress, seek)                                        | Low-risk action                 |
| **P2**   | `page_storage_read` | Read non-sensitive site preferences (`localStorage` keys filtered through secret redaction)                             | Read-only + redacted            |

#### C. Complex (Vision/AI pipelines, cross-frame, or multi-step workflows — primarily L2)

| Priority | Tool Name             | Purpose                                                                                                                        | Read-Only / Gate            |
| -------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------ | --------------------------- |
| **P1**   | `page_vision_analyze` | Capture viewport/region screenshot and pass to a vision-capable L2 model (or OCR fallback) to locate canvas/icon-only controls | Read-only + L2/vision check |
| **P1**   | `dom_batch_actions`   | Execute an ordered sequence of simple actions (wait → fill → click → verify) with stop-on-error                                | Approval gate               |
| **P2**   | `iframe_probe`        | Inspect accessible same-origin iframes (and clearly report cross-origin boundaries for SOP Pattern 3/4)                        | Read-only                   |
| **P2**   | `console_error_watch` | Capture recent page runtime errors / failed fetch statuses for debugging & script repair                                       | Read-only + redacted        |
| **P2**   | `dom_mutation_watch`  | Register a bounded watcher for dynamic popups/banners or lazy-loaded content changes                                           | Approval / bounded TTL      |

### Vector Database / Hybrid Retrieval Conventions

- Every built-in tool must be indexed in `shared/agent/capability-retrieval.ts` using:
  1. **Concise English `name` + `description`** (for tool schema & prompt tokens)
  2. **Bilingual semantic aliases / keywords** (e.g. `关弹窗 / close popup / dismiss modal`, `深浅模式 / dark mode`, `截屏 / screenshot`, `查找节点 / find element`) inside retrieval text so Granite 97M INT8 multilingual Embedding + BM25 both hit accurately.
  3. **Flat JSON schema** with explicit `readOnlyHint`, `tier` (`L1` | `L2`), and `risk` metadata so small models only receive relevant L1-safe tools within compact `topK` budgets.
  4. **Dynamic vector cache reuse**: tool embeddings are keyed by `stableTextFingerprint()` so unchanged built-in tools are embedded once and persisted in IndexedDB.

## 6. Related Specs

- `shared/agent/system-prompt.ts` — Standard vs Compact prompt presets & `isSmallModelConfig`
- `shared/agent/browser-ai-client.ts` — Chrome Built-in AI (`LanguageModel` / Gemini Nano)
- `shared/agent/browser-local-client.ts` — Transformers.js WebGPU / WASM ONNX runtime
- `shared/agent/capability-retrieval.ts` — Hybrid BM25 + Embedding capability discovery
- `public/docs/capability-design-sop-skill.md` — L2 Script / Skill design SOP (Patterns 1–4)
