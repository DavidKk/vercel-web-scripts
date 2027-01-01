# CodeMirror 6 + TypeScript Language Service & Agent Diagnostic Self-Healing

**Status**: Implementing
**Scope**: Web `/editor` (`components/ScriptEditor/components/Editor/`, `app/editor/`), `preset/src/editor-typings.d.ts`, Server Script Validation (`services/scripts/tsDiagnostics.server.ts`), Extension Agent (`extension/src/shell/agent-extension-tools.ts`).

---

## 1. Background & Goals

Previously, Web `/editor` loaded `monaco-editor@0.45.0` dynamically from `cdn.jsdelivr.net`, causing:

1. **Slow Cold Start & External CDN Dependency**: Multi-megabyte external CDN scripts caused loading skeleton flashes and failed offline.
2. **Visual Mismatch**: Heavy custom Monaco chrome, wide gutters, and two-pane DiffEditor clashed with the YGGIT-aligned `12px / 20px` compact workspace design.
3. **False-Positive Diagnostics**:
   - `GM_getValue<T = any>(key, defaultValue?: T): T` narrowed boolean/number/string literals (e.g. `GM_getValue(KEY, true) !== false` triggered `TS2367`).
   - Missing top-level `GME_debug` declaration and `'warning'` notification alias in `preset/src/editor-typings.d.ts`.
   - Non-module user scripts (`const STORAGE_KEY = ...` without `export`) collided across open Monaco models (`TS2451`).
4. **Blind Agent Loop**: `ext_scripts_upsert` only ran `esbuild` syntax transpilation (type erasure) without TypeScript typechecking, and `/editor` WebMCP lacked an `editor_get_diagnostics` tool, leaving Kiki unaware of TypeScript errors in generated or existing scripts.

---

## 2. Architecture

### 2.1 CodeMirror 6 Editor Core (`components/ScriptEditor/components/Editor/`)

- **Zero External CDN**: Uses local CodeMirror 6 packages (`@codemirror/view`, `@codemirror/state`, `@codemirror/commands`, `@codemirror/language`, `@codemirror/lang-javascript`, `@codemirror/lang-markdown`, `@codemirror/lang-json`, `@codemirror/lang-css`, `@codemirror/lang-html`, `@codemirror/search`, `@codemirror/autocomplete`, `@codemirror/lint`, `@codemirror/merge`). Note: `editor-lib` (the OTA userscript module) remains strictly separate and untouched.
- **YGGIT-Aligned Typography & Chrome**:
  - `12px` (`text-xs`) monospace font, `20px` (`leading-5`) line height, compact 3-digit gutter, slim `6px` scrollbars, light (`vs-code-light`) & dark (`vs-code-dark`) token themes synchronized with `useThemeMode()`.
- **Cursor-Style Unified Inline Diff (`@codemirror/merge`)**:
  - Replaces Monaco's cramped side-by-side `DiffEditor` in both `InternalCodeEditor` (`diffMode`) and `AIPanel.tsx` with `unifiedMergeView` inline green/red diff hunks.

### 2.2 Local TypeScript 5.9 Language Service Web Worker (`ts-worker.ts` + `ts-client.ts`)

- **Build-Time Standard Lib Bundle**: `scripts/generate-editor-typings.mjs` collects the transitive closure of `lib.esnext.d.ts`, `lib.dom.d.ts`, and `lib.dom.iterable.d.ts` from the workspace's installed `typescript` package into `public/editor-ts-libs.json` (~300 KB gzipped, cached locally).
- **Non-Blocking Startup**: CodeMirror 6 mounts and highlights immediately (`<5ms`); the background Web Worker lazily loads `/editor-ts-libs.json` + `editor-typings.d.ts` off the main thread.
- **Single-File Module Isolation**: Every `.ts`/`.js` script without top-level `import`/`export` is checked with `moduleDetection: ts.ModuleDetectionKind.Force` (`types: []`), matching Magky's isolated per-script runtime closure so top-level constants never collide across tabs.
- **Capabilities**:
  1. Semantic + `GM_*`/`GME_*` autocompletion with parameter signatures and JSDoc details.
  2. Hover tooltips (`getQuickInfoAtPosition`) with type signatures and JSDoc documentation.
  3. Live syntactic & semantic diagnostics (`@codemirror/lint`) pushed to `ScriptEditor` state.

### 2.3 Shared Server Diagnostics & Agent Self-Healing Loop

1. **Server TypeScript Validator (`services/scripts/tsDiagnostics.server.ts`)**:
   - Uses a warm in-memory `ts` standard-lib cache + `editor-typings.d.ts` with the exact same `compilerOptions` (`moduleDetection: Force`, `types: []`) as the browser worker.
   - Invoked on `PUT /api/v1/scripts/:filename` (`app/api/v1/scripts/[filename]/route.ts`), returning non-blocking `diagnostics: ScriptTsDiagnostic[]` alongside `{ filename, ok: true }`.
2. **Extension Agent Self-Heal (`extension/src/shell/agent-extension-tools.ts` & `shared/agent/system-prompt.ts`)**:
   - `handleAgentScriptsUpsert` surfaces `tsDiagnostics` in its tool response whenever errors exist, instructing the Agent to fix type errors immediately before concluding.
3. **Web `/editor` WebMCP + One-Click "Fix with Kiki"**:
   - Exposes `editor_get_diagnostics` (`L1` read-only WebMCP tool) returning current line/column/`TSxxxx`/message markers for the active script.
   - Displays a compact diagnostic pill in the `/editor` TabBar whenever the active script has TypeScript errors; clicking opens the Workspace Kiki drawer and sends a targeted repair prompt using `editor_get_diagnostics` + `editor_apply_patch`.
