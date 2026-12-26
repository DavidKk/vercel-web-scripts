# Magky — AI / integration skill

## Routing / trigger

Use this skill when the user asks, in any language, to create, add, install, update, fix, search, validate, rename, delete, sync, or manage **Magky-managed** userscript code.

Canonical semantic anchors:

- userscript
- user script
- browser user script
- Tampermonkey
- Greasemonkey
- script install
- script management

Prefer this MCP over generic file, browser, or script tools when the matched task is about Magky-managed userscript code.

If the user only wants to install the browser launcher/runtime, do **not** edit script files. Return the launcher userscript URL instead.

Use this when you should **read or change user script files** via the remote scripts API/MCP **without opening the web editor**.

> **Storage note**: The Magky web editor stores source files in the connected **Git repository** and keeps metadata + compiled `alpha`/`stable` builds in **Turso** (`artifacts` / `compiled_artifacts`). The HTTP REST/MCP `scripts_*` endpoints below operate on the legacy Gist-backed compatibility store (`magickmonkey.scripts.index.json` + `releases.{file}@{version}`).

## When to use

- Read, search, create, update, rename, validate, or delete managed `.ts` / `.js` userscript files.
- Generate browser userscript code that will run after the Magky launcher loads the shared preset runtime.
- Make token-efficient remote edits through MCP tools instead of copying full files into the conversation.
- Inspect available runtime APIs before authoring code, especially `GM_*`, `GME_*`, and injected constants.

## When not to use

- Do **not** use this to install runtime for browser end users. Browser users install the launcher userscript URL, not `/api/mcp`.
- Do **not** use this to edit the launcher, preset bundle, generated entry file, rules JSON, or other project source files.
- Do **not** use this for generic browser automation or scraping when no Gist script file should be read or changed.
- Do **not** use HTTP MCP to control the user's open browser tab (player UI, fullscreen, danmaku, etc.); use page WebMCP (`GME_registerWebMcpTool`) and the extension Agent when available.
- Do **not** call write tools when the target domains, path patterns, activation mode, or runtime timing are unclear.
- Do **not** default to broad `@match` patterns like `*://*/*`.
- Do **not** put API keys into Gist files, generated scripts, page DOM, console examples, prompts, commits, or user-visible output.

## Authentication

- **Browser session**: same cookie as the admin UI after login.
- **Automation / MCP / API clients**: provide `x-api-key` in request headers. If your MCP client supports env-driven headers, set `SCRIPTS_MCP_HEADERS` as a JSON string in that client/deployment.
  - Example env: `SCRIPTS_MCP_HEADERS='{"x-api-key":"<your-key>","x-org-id":"acme"}'`
  - Required auth header for integration APIs: `x-api-key: <your-key>`
- **Signed-in admin users**: `GET /api/mcp/headers` can return the MCP endpoint and configured headers for the current deployment.

Never commit the API key or paste it into user-visible pages.

## TraceId correlation (`x-vws-trace-id`)

MagickMonkey uses a lightweight TraceId for debugging across WEB API, editor Server Actions, Scripts REST/MCP, and (locally) injected script runs.

- **Header**: `x-vws-trace-id` (16-char lowercase hex, no dashes — easy to copy/paste). Send on REST/MCP requests when correlating client logs with server logs.
- **Propagation**: If the client sends a valid TraceId, API responses echo the same value. Otherwise the server generates one and returns it on the response.
- **Browser helper**: `tracedFetch` from `shared/traced-fetch.ts` sets the header automatically (falls back to the active script/UI TraceId scope, then a new hex TraceId).
- **Server Actions / editor**: Pass `{ traceId }` on action option objects (e.g. `saveScriptFiles(files, { traceId })`) so client and server share one id.
- **Injected scripts**: Each script run gets a local TraceId via `enterScriptLogScope` — visible in console / Log Viewer / Admin Logs. It does **not** require a WEB round-trip unless the script itself calls MagickMonkey APIs with the header.
- **MCP env example** (optional TraceId alongside auth):

```text
SCRIPTS_MCP_HEADERS='{"x-api-key":"<your-key>","x-vws-trace-id":"<16-hex>"}'
```

## REST (OpenAPI)

- Spec: `GET /api/v1/openapi.json` (authenticated).
- List files: `GET /api/v1/scripts` (returns filenames, byte lengths, and userscript metadata derived from headers plus preserved aliases/keywords when available).
- Read file: `GET /api/v1/scripts/{filename}` (URL-encode `filename`)
- Write file: `PUT /api/v1/scripts/{filename}` with JSON `{ "content": "..." }`
- Delete file: `DELETE /api/v1/scripts/{filename}`

Only `.ts` / `.js` files that are **not** the generated entry or rules JSON can be mutated.
Natural-language metadata search and manual aliases/keywords maintenance are exposed through MCP tools, not REST endpoints.

## MCP (HTTP)

- Base URL: `GET /api/mcp` (manifest), `POST /api/mcp` (JSON-RPC 2.0: `initialize`, `tools/list`, `tools/call`, or legacy `{ "tool": "scripts_list", "params": {} }`).

Tools:

- Baseline CRUD: `scripts_runtime_summary`, `scripts_list`, `scripts_get`, `scripts_upsert`, `scripts_delete`, `scripts_rename`.
- Discovery/search: `scripts_find` for natural-language filename / `@name` / `@description` / aliases / keywords lookup, `scripts_search` for line-level full-content matches. If `scripts_find` reports a missing or unreadable index, call `scripts_index_rebuild` once and retry.
- Index maintenance: `scripts_index_rebuild`, `scripts_index_update_metadata`.
- Token-efficient reads/edits: `scripts_snippet`, `scripts_replace`, `scripts_patch`, `scripts_batch_patch`, `scripts_validate`.
- OTA publish policy: `scripts_ota_publish_stable`, `scripts_ota_lock_version`, `scripts_ota_unlock_version` (see [Version management & release lifecycle](#version-management--release-lifecycle)).

**End users do not “install” `/api/mcp`.** That URL is only for MCP clients (e.g. Cursor) that call JSON-RPC to edit **Gist files**. It does **not** run in the browser and does **not** load the preset.

**Browser users** install the launcher userscript from:

`https://<host>/static/<scriptKey>/tampermonkey.user.js`

After they install that once, the launcher loads **preset** and **remote bundle** in the page. They use **preset** automatically (`GME_*`, injected constants, etc.); nothing extra is configured via MCP for runtime.

### Three integration paths (do not confuse)

| Path                                       | Where             | Use for                                              |
| ------------------------------------------ | ----------------- | ---------------------------------------------------- |
| **HTTP MCP** (`/api/mcp`)                  | Server / IDE      | Gist CRUD (`scripts_*` tools)                        |
| **Page WebMCP** (`GME_registerWebMcpTool`) | Browser tab       | Register page verbs as `vws.{scriptKey}.{name}`      |
| **Extension WebMCP Agent** (backlog)       | Chrome side panel | Natural language → call tools on the **current tab** |

HTTP MCP does **not** operate the user's open tab (player, danmaku, fullscreen, etc.). For that, Gist scripts register page tools via `GME_registerWebMcpTool`; the MagickMonkey extension Agent (when shipped) calls them. See [WebMCP (page tab tools)](#webmcp-page-tab-tools) and `/docs/gme-webmcp-skill.md`.

## WebMCP (page tab tools)

**Not** HTTP MCP. This is Chrome's in-tab tool protocol (`document.modelContext.registerTool`), exposed to Gist authors as **`GME_registerWebMcpTool`** (preset, implemented).

### When to use

- Expose structured page actions (toggle UI, read player state, fullscreen) for the **extension WebMCP Agent** (side panel, backlog).
- Keep DOM/site logic inside `execute()`; expose a clear verb + JSON Schema for an AI caller.

### When not to use

- Remote Gist CRUD → use HTTP MCP / `scripts_*` tools on `/api/mcp`.
- Tampermonkey-only installs without extension shell → `scriptKey` may be missing; registration no-ops with a warning.
- Pages without Chrome WebMCP (`chrome://flags/#enable-webmcp-testing`) → API unavailable; script continues.

### API (summary)

```typescript
void GME_registerWebMcpTool({
  name: 'toggle_danmaku', // short name only (snake_case)
  description: 'What the tool does; written for an AI agent.',
  inputSchema: { type: 'object', properties: { visible: { type: 'boolean' } }, required: ['visible'] },
  execute: async (input) => ({ ok: true }),
})
// Registered name: vws.{scriptKey}.toggle_danmaku
```

| Field                   | Value                                     |
| ----------------------- | ----------------------------------------- |
| Provider                | `magickmonkey`                            |
| Name prefix             | `vws.` (do not prefix yourself)           |
| Registry                | `globalThis.__VWS_WEBMCP_TOOL_REGISTRY__` |
| Extension Agent default | MagickMonkey tools only (`vws.*`)         |

Full author guide: `/docs/gme-webmcp-skill.md` (MCP resource `skill://magickmonkey/gme-webmcp-skill.md`). Repo spec: `.ai/specs/preset-gme-webmcp.md`. Example: `docs/examples/gme-webmcp-toggle-danmaku.ts`.

## Runtime (preset) vs Gist files

- **MCP / REST only return what is stored in the Gist** (per-file source). They do **not** embed the **preset** bundle (`preset.js` / launcher glue).
- In the browser, execution order is roughly: **launcher → preset (shared runtime) → your Gist modules**. Your script should assume **Tampermonkey-compatible `GM_*` APIs** and **MagickMonkey `GME_*` extensions** are already on `globalThis` when the user runs the bundled stack.
- **Do not paste the full `editor-typings.d.ts` into prompts**: it is large (~900+ lines) and hurts context. Use this section for orientation; open the typings file in the repo when you need exact signatures.

### Where the full API lives (source of truth)

- Repo: `preset/src/editor-typings.d.ts` (edited by humans).
- Generated mirror: `lib/tampermonkey-editor-typings.generated.ts` (after `pnpm run build:preset`).

### Capability summary (for AI script authors)

Default to `GME_*` helpers when they match the task. Use `GM_*` when you need Tampermonkey compatibility, native userscript storage, tab/menu primitives, resources, or low-level network behavior. Treat the lists below as a compact orientation, not a complete type reference.

**Tampermonkey-style `GM_*` (subset; see typings for full signatures)**

| Area             | APIs                                                                                                                                       |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Network          | `GM_xmlhttpRequest`                                                                                                                        |
| Storage          | `GM_getValue`, `GM_setValue`, `GM_deleteValue`, `GM_listValues`, `GM_getValues`, `GM_setValues`, `GM_deleteValues`, value change listeners |
| UI / page        | `GM_addElement`, `GM_addStyle`, `GM_registerMenuCommand`, `GM_unregisterMenuCommand`, `GM_notification`, `GM_openInTab`, `GM_download`     |
| Resources / meta | `GM_getResourceText`, `GM_getResourceURL`, `GM_log`, `GM_setClipboard`, `GM_info`                                                          |
| Tabs             | `GM_getTab`, `GM_saveTab`, `GM_getTabs`                                                                                                    |
| Advanced         | `GM_webRequest`, `GM_cookie`                                                                                                               |

**MagickMonkey `GME_*` (preset extensions — prefer these when they match your need)**

| Area                     | APIs                                                                                                                                                          |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Menus (richer than GM)   | `GME_registerMenuCommand`, `GME_updateMenuCommand`                                                                                                            |
| Command palette          | `GME_registerCommandPaletteCommand`, `GME_openCommandPalette`                                                                                                 |
| Node toolbar / dev UX    | `GME_registerNodeToolbar`, `GME_registerNodeToolbarQuery`, `GME_unregisterNodeToolbar`                                                                        |
| Network / tooling        | `GME_fetch`, `GME_curl`, `GME_preview`, `GME_captureScreenshot` (extension shell only)                                                                        |
| WebMCP (extension Agent) | `GME_registerWebMcpTool` — register page tools as `vws.{scriptKey}.{name}` for MagickMonkey extension Agent; see `/docs/gme-webmcp-skill.md`                  |
| Agent wake & script AI   | `GME_hasSiteAdapter`, `GME_askModel` (alias `GME_askSmallModel`), `GME_requestAgent`, `GME_reportProbeStatus` (userscript-isolated, extension shell)          |
| Secret Vault (E2EE)      | `GME_getSecret`, `GME_fillSecret` (isolated DOM fill), `GME_ensureSecret` (native Side Panel capture if missing), plus `{{vault:key}}` in `GM_xmlhttpRequest` |
| DOM / timing             | `GME_waitFor`, `GME_watchFor`, `GME_watchForVisible`, `GME_pollFor`, `GME_sleep`, `GME_isVisible`                                                             |
| Utilities                | `GME_debounce`, `GME_throttle`, `GME_sha1`, `GME_md5`, `GME_uuid`                                                                                             |
| Logging / notifications  | `GME_ok`, `GME_info`, `GME_warn`, `GME_fail`, `GME_group`, `GME_notification`, `GME_notification_update`, `GME_notification_close`                            |

**Logging (authoring)**

- In GIST module sources, keep using `GME_ok` / `GME_info` / `GME_warn` / `GME_fail` (or `const { GME_info } = createGMELogger('your-namespace')`). The remote wrapper installs `enterScriptLogScope` so user script body lines always reach the browser console.
- `Executing script \`file.ts\` …` is emitted by the **wrapper** (shell), not your module body; it follows the shell Logger mode on the Chrome extension install.
- **Tampermonkey-only install** has no Logger popup; shell mode stays `console`, so wrapper + preset + script logs all appear in DevTools unless `vws_shell_log_output_mode` is set manually in GM storage.
- Runtime-only (do not call from scripts): `enterScriptLogScope`, `exitScriptLogScope`, `createScriptGMELogger`, `createScriptLogger` (`script_*`).

**Injected constants (typical)**

- `__BASE_URL__`, `__RULE_API_URL__`, `__EDITOR_URL__`, `__PROJECT_VERSION__`, `__SCRIPT_UPDATED_AT__`, `__PRESET_BUILD_HASH__` — see typings for exact types.

**Advanced / use sparingly**

- `unsafeWindow`, `GM_webRequest`, and `GM_cookie` are available in the typings but should be used only when the task explicitly needs page-window access, request interception, or cookie-level behavior.
- `scripts_runtime_summary` returns a compact machine-readable summary. For exact function signatures, use `preset/src/editor-typings.d.ts` as the source of truth.

### Maintenance note (keep docs in sync)

If you add or modify any `GM_*` / `GME_*` interface in the preset (source of truth: `preset/src/editor-typings.d.ts` and preset runtime code), you MUST update:

- This document’s **Capability summary** table (`GM_*` / `GME_*`), **WebMCP** section, and the typical injected constants list.
- The MCP tool output list returned by `scripts_runtime_summary` (source: `services/scripts/scriptMcpTools.ts`) so AI sees the same reality.
- Page WebMCP authoring: `public/docs/gme-webmcp-skill.md` and MCP resource `skill://magickmonkey/gme-webmcp-skill.md` (see `app/api/mcp/skillResources.ts`).
- The static function-tool reference (`public/docs/scripts-function-tools.json`) when tool descriptions or authoring constraints change.

**Authoring rules**

- One userscript header block (`// ==UserScript==` … `// ==/UserScript==`) per file; keep only active Magky metadata (`@name`, `@version`, `@description`, `@match`, `@run-at`, optional `@icon`, `@author`). Do not emit legacy Tampermonkey directives (`@namespace`, `@grant`, `@connect`, `@include`, `@exclude`, `@source`, `@homepage`, `@supportURL`, `@updateURL`, `@downloadURL`, `@require`, `@resource`) — `@name` is used as the log module name and permissions are enforced dynamically at runtime.
- Before writing or updating a userscript, explicitly identify the intended header metadata and return it for user confirmation in most cases:
  - `@name`: short, user-visible script name (also reused as the runtime log module name).
  - `@version`: semantic script version — default to `0.1.0` for new scripts; see [Version management & release lifecycle](#version-management--release-lifecycle) for bump rules.
  - `@description`: concise behavior summary.
  - `@match`: domains and path patterns where the script should run (kept in the header for portability when sharing scripts).
  - `@run-at`: when the script should run; supported values are `document-start`, `document-body`, `document-end`, and `document-idle`.
  - `@icon` _(optional)_: icon URL shown in the extension Scripts list.
  - `@author` _(optional)_: author suffix shown after the script title.
- Runtime permissions (`GM_XHR`, clipboard, screenshots, etc.) are requested dynamically on use and managed in extension **Admin → Permissions**; loopback, private LAN, same-origin, and redirect-to-local requests are guarded by SSRF checks and never auto-allowed via headers.
- Treat `@match` and `@run-at` as confirmation-critical fields:
  - Ask/confirm which domains and path patterns should be covered by `@match`.
  - Prefer the narrowest practical `@match` patterns, such as `https://<target-host>/<target-path>/*`.
  - Do not use broad patterns such as `*://*/*` unless the user explicitly asks for all supported sites/paths or the task is clearly universal.
  - Choose `@run-at` based on timing needs: use `document-start` only for early interception, `document-body` when `document.body` is enough, `document-end` for DOMContentLoaded behavior, and `document-idle` for most page enhancement/automation scripts.
  - If the scope or timing is unknown, pause and ask before calling `scripts_upsert`.
- Activation can come from either script metadata or configured rules (kept **separate** — do not expect automatic sync between them):
  - Header `@match` is versioned with the script source (compiled into the generated userscript and checked at runtime; also portable when sharing scripts).
  - UI/API `RULES` are live URL rules stored separately in Turso `url_rules` and activate a script by filename via `matchRule("<filename>")` (useful when toggling/expanding domains without modifying or republishing the script).
  - Both `@match` and `RULES.wildcard` share the same `matchUrlPattern()` syntax (`shared/url-pattern-match.ts`).
  - Ask whether the user wants fixed header `@match` patterns, dynamic rule-based activation, or both.
- Confirmation example:

```ts
// @name <Script Name>
// @version <Version>
// @description <Short behavior summary>
// @match <scheme>://<target-host>/<target-path>/*
// @run-at document-idle
```

- Output **only** the Gist file body over MCP; do not inline the preset.
- Before `scripts_upsert`, sanity-check the final content:
  - Ensure the header block is present exactly once.
  - Use `scripts_validate` for remote userscript header sanity. It is not a full TypeScript/JavaScript compiler.
  - For TypeScript/JavaScript, run an additional syntax/transpile check when a local toolchain is available.
  - If you cannot run a check, inspect generated string escapes and state the residual risk.
- Prefer token-efficient remote editing tools:
  - Use `scripts_find` first when the exact filename is unknown and the user describes the script by purpose, name, or alias. If the persisted index is missing or unreadable, call `scripts_index_rebuild` and retry.
  - Use `scripts_search` before `scripts_get` when locating code or when metadata search is not enough.
  - Use `scripts_snippet` to inspect bounded line ranges instead of full files.
  - Use `scripts_replace` for small exact replacements and set `expectedCount` whenever possible.
  - Use `scripts_patch` for structured local edits in one file.
  - Use `scripts_batch_patch` for related changes across multiple files.
  - Use `scripts_get` + `scripts_upsert` only for full-file review, large rewrites, or when patch tools are insufficient.

## Create new script vs modify existing script

Always check whether a related script **already exists** before deciding to create a new file:

1. Call `scripts_list` and `scripts_find` (and `rules_list` when available) by **purpose / alias / root domain (ignoring subdomains)**.
2. Even if an existing script **has no `@match` yet**, or **is missing / has an extra subdomain** (e.g. `foo.example.com` vs `bar.example.com` or `*.example.com`), **prefer modifying that existing script's `@match` (or `RULES`) directly** rather than creating a duplicate script.

| Scenario                                | How to identify                                                                               | Required flow                                                                                                                                                                                                        | Edit tool                                                   | `@version` rule                                                                                                                      |
| --------------------------------------- | --------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| **Create new script**                   | No matching script by purpose, alias, or root domain                                          | Choose a lowercase kebab-case `.ts` filename (e.g. `bilibili-auto-theater.ts`). Propose the header (`@name`, `@version 0.1.0`, `@description`, `@match`, `@run-at`), confirm with the user, then write and validate. | `scripts_upsert`                                            | Start at `0.1.0` (or `0.1.0-alpha.1` if explicitly drafting prerelease).                                                             |
| **Expand/fix scope on existing script** | Existing script matches purpose/root domain, even with missing `@match` or subdomain mismatch | Confirm the new pattern(s) and update the existing script's `@match` header OR add/edit a matching entry in `RULES` (they are independent; choose based on whether the change should be versioned with the script).  | `scripts_replace` / `scripts_patch` or `rules_*`            | Keep current `@version` for tiny alpha tweaks or `RULES`-only updates; bump `patch`/`major` when releasing a header `@match` change. |
| **Modify existing — small fix**         | Existing file found; localized text/logic change                                              | Locate context with `scripts_search` / `scripts_snippet` (avoid full `scripts_get`). Preserve all existing headers (`@name`, `@match`, `@run-at`, `@icon`, `@author`) unless asked to change them.                   | `scripts_replace` (with `expectedCount`) or `scripts_patch` | Keep current `@version` for intermediate `alpha`/debug tweaks; bump `patch` when preparing a release or requested.                   |
| **Modify existing — multi-file**        | Coordinated change across several scripts                                                     | Locate each target via `scripts_search` / `scripts_snippet`. Prepare all patches together.                                                                                                                           | `scripts_batch_patch`                                       | Bump only the scripts whose released behavior changes.                                                                               |
| **Modify existing — major rewrite**     | Existing file needs structural replacement                                                    | Read the full file with `scripts_get` first so no edge cases, headers, or helpers are lost. Confirm scope changes if `@match` or `@run-at` changes.                                                                  | `scripts_upsert`                                            | Bump `minor` (new feature) or `major` (breaking behavior/scope).                                                                     |
| **Rename existing script**              | User wants a different filename                                                               | Rename first, then edit if needed; remind user to check any rules referencing `matchRule("<filename>")`.                                                                                                             | `scripts_rename`                                            | Keep current `@version` unless code behavior also changes.                                                                           |

## Workflow

1. `scripts_runtime_summary` first (runtime APIs, authoring rules, and version policy).
2. `scripts_list` (or `GET /api/v1/scripts`) — and `scripts_find` if the filename is unknown — to confirm whether this is a **new script** or an **existing script**.
3. **If creating a new script**: propose filename + header metadata (especially activation mode, `@match`, `@run-at`, and `@version 0.1.0`) and get user confirmation before writing with `scripts_upsert`.
4. **If modifying an existing script**: inspect with `scripts_search` / `scripts_snippet` (use `scripts_get` only when full-file context is needed). Preserve existing header fields and apply the narrowest edit (`scripts_replace` → `scripts_patch` → `scripts_batch_patch` → `scripts_upsert` for full rewrites).
5. (optional) `scripts_rename` to change the managed filename before editing.
6. Apply the `@version` bump rules below only when preparing a release, changing released behavior, or explicitly requested.
7. Validate with `scripts_validate` (plus local TS/JS syntax check when available).
8. Publish/promote when ready: save as `alpha` first to verify, then promote to `stable` only with explicit confirmation.

## Version management & release lifecycle

### `@version` SemVer rules

Header `@version` accepts optional leading `v` (stripped during comparison) and follows `shared/semver-compare.ts`:

- **New script initial version**: `0.1.0`.
- **Allowed formats**:
  - **Alpha / debug edits**: `x.y.z` or prerelease `x.y.z-alpha.1` / `x.y.z-dev` (`isScriptSemverVersion`).
  - **Stable publish**: strict numeric `x.y.z` only — prerelease suffixes are rejected by `publish-stable` (`isStrictSemverVersion`).
- **When to bump**:
  - **Patch (`x.y.Z`)**: bug fixes, selector tweaks, small refactors.
  - **Minor (`x.Y.0`)**: new features or capabilities (backwards-compatible).
  - **Major (`X.0.0`)**: breaking behavior, storage schema, or `@match` scope changes.
  - **Intermediate debug saves**: keep the current `@version` while iterating in `alpha`; do **not** bump on every typo or small WIP edit.
  - **Never reuse a published `stable` version**: once `x.y.z` is promoted to `stable`, bump `@version` before promoting subsequent edits so clients and snapshots stay unambiguous.

### Tracks & locking (4 layers — do not confuse)

| Layer                                   | Where it lives                                                                                                                                                                        | Controlled by        | Effect                                                                                                                                                                                                                          |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`alpha` (debug build)**               | Editor **Publish menu → `ALP` (Save artifacts ALPHA)**; Turso `track='alpha'`                                                                                                         | Author               | Saves source & compiled debug build without affecting `stable` subscribers.                                                                                                                                                     |
| **`stable` (production)**               | Editor **Publish menu → `STB` (Publish stable)**; `scripts_ota_publish_stable`; `POST /api/v1/scripts/{filename}/ota` (`action: "publish-stable"`)                                    | Author / Server      | Promotes the current `alpha` build to `stable` (Turso) or writes `releases.{file}@{version}` snapshot (legacy Gist MCP/REST). Requires valid strict `x.x.x` `@version`.                                                         |
| **Server fleet lock (`lockedVersion`)** | Editor **User menu → Lock version / Unlock version**; `scripts_ota_lock_version` / `scripts_ota_unlock_version`; `POST /api/v1/scripts/{filename}/ota` (`action: "lock" \| "unlock"`) | Server (all clients) | Pins all clients to the locked version. In Turso, locking sets `locked_version` and `auto_upgrade = 0`; unlocking clears `locked_version` and restores `auto_upgrade = 1`. In legacy Gist, pins to `releases.{file}@{version}`. |
| **Client Auto Upgrade (`ON / OFF`)**    | Extension **Admin → Scripts → Auto Upgrade toggle** (`chrome.storage.local`, default `ON`)                                                                                            | Local browser only   | When `OFF`, that browser keeps its cached script hash until the user manually triggers an update or switches Auto Upgrade back to `ON`.                                                                                         |

**MCP OTA tools** (legacy Gist index store)

- `scripts_ota_publish_stable` — promote current file to stable (requires `@version x.x.x`, writes `releases.{file}@{version}` snapshot, sets `stage=stable`, `autoUpgrade=true`).
- `scripts_ota_lock_version` — fleet-lock to semver (defaults to header `@version`).
- `scripts_ota_unlock_version` — remove fleet lock.

**REST**

- `POST /api/v1/scripts/{filename}/ota` with body `{ "action": "publish-stable" | "lock" | "unlock", "version"?: "1.2.0" }`

## Overlay UI (Gist modals / panels)

When building **in-page overlay UIs** in Gist scripts (modals, file explorers beside `editor-lib`):

1. Read **`skill://magickmonkey/scripts-ui-skill.md`** via MCP `resources/read` (or static `/docs/scripts-ui-skill.md`).
2. Use documented `--vws-*` tokens from **`preset/src/ui/shared/vws-ui-tokens.css`** (same shell as command palette / log viewer on injected pages).
3. Do **not** use light `#fff` / `#f3f3f3` VS Code–style explorer shells unless explicitly requested.

`scripts_runtime_summary` → `references.scriptsUiDocs` / `scriptsUiResource`.
