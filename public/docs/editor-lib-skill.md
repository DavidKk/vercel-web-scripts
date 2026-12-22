# editor-lib (Gist Script Code Editor)

Optional OTA module providing CodeMirror 6 rich text / code editing capabilities. Sibling to `preset-ui` with zero coupling.

## When to Use

| Scenario                                | Recommendation                      |
| --------------------------------------- | ----------------------------------- |
| Multiline code/JSON + syntax highlight  | `GME_ensureEditorLib()` + `profile` |
| Simple single-line input                | `textarea` / `input`                |
| Web IDE (`/editor`)                     | Monaco (unrelated to this module)   |
| Third-party admin sites (e.g. Shopline) | `isolated: true` (iframe isolation) |

## Do Not

- Embed cdnjs CodeMirror srcdoc inside Gist scripts (unless explicitly needed for legacy/offline exceptions).
- Assemble custom CM6 extensions inside scripts (v1 supports `profile` only).

## Usage

```ts
async function mountEditor(host: HTMLElement, initial: string) {
  const editor = await GME_ensureEditorLib()
  if (!editor) {
    GME_fail('[my-script] editor-lib unavailable')
    return null
  }
  return editor.create({
    parent: host,
    profile: 'javascript',
    value: initial,
    isolated: true,
    onChange: GME_debounce((v) => save(v), 300),
  })
}
```

## Profiles (v1)

`plain`, `json`, `javascript`, `html`, `css`, `markdown`

## Keyboard Shortcuts (Built-in, VS Code-aligned)

### Find / Replace

| Shortcut                        | Action                                             |
| ------------------------------- | -------------------------------------------------- |
| Cmd/Ctrl+F                      | Open find panel                                    |
| Cmd/Ctrl+H                      | Open find and expand replace (Windows/Linux)       |
| Cmd/Ctrl+Alt+F / Cmd/Ctrl+Alt+H | Open find and expand replace (macOS)               |
| Cmd/Ctrl+G / F3                 | Next match (when find panel is open)               |
| Cmd/Ctrl+Shift+G / Shift+F3     | Previous match                                     |
| Enter (in find input)           | Next match; Shift+Enter for previous match         |
| Enter (in replace input)        | Replace current match                              |
| Cmd/Ctrl+D                      | Add next occurrence to selection (multi-cursor)    |
| Cmd/Ctrl+Shift+L                | Select all occurrences                             |
| Escape                          | Close find panel                                   |
| Cmd/Ctrl+Alt+R/C/W              | Toggle RegExp / Match Case / Whole Word (in panel) |

The search panel uses a compact two-row layout **floating over the top-right corner of the editor** (~420px wide, zero document flow height): the find box embeds Aa / Whole Word / RegExp **MDI icon** toggles (`editor-lib/src/search-icons.ts`, same source as preset `~icons/mdi/*?raw`); Replace and Replace All are icon buttons. Next, Previous, and Select All have no panel buttons — use the shortcuts above. See `scripts-ui-skill.md` for Gist script icon guidelines.

### Editing

| Shortcut                  | Action              |
| ------------------------- | ------------------- |
| Cmd/Ctrl+L                | Select current line |
| Alt+↑ / Alt+↓             | Move line up / down |
| Shift+Alt+↑ / Shift+Alt+↓ | Copy line up / down |
| Shift+Cmd/Ctrl+K          | Delete line         |
| Cmd/Ctrl+[ / ]            | Outdent / indent    |
| Cmd/Ctrl+/                | Toggle line comment |
| Cmd/Ctrl+Z / Shift+Z      | Undo / redo         |

When **RegExp** is enabled in the search panel, the query is parsed as a JavaScript `RegExp` (capture groups like `$1` are supported in replacements). Invalid syntax safely skips jumping to matches.

The search panel and scrollbars align with the VWS dark shell tokens (`vws-ui-tokens`).

## Local Debugging (Maintainers)

`pnpm dev` serves the OTA build artifacts. Test on the **currently injected page** without opening an extra dev page:

**Cmd/Ctrl+Shift+P** → `ota` → **DEBUG OTA: Test editor-lib**

This mounts a floating panel on the current page (`profile` / `direct·iframe` / `readOnly` / `Remount`) using the real `GME_ensureEditorLib()` pipeline.

Registered in: `preset/src/ui/command-palette/debug-ota.ts` (develop mode only).

## Loading Mechanism

1. Read the `editor-lib` URL + hash from `module-manifest.json`.
2. GM cache + ETag verification.
3. CSP-safe execute, registering `editor-lib` onto `__VWS_CORE__`.
4. Load failures **do not block** `preset-core` or `script-bundle`.

## Related Docs

- Technical spec: `.ai/tasks/done/editor-lib.md`
- Typings: `preset/src/editor-typings.d.ts` (`GME_ensureEditorLib`, `EditorLibApi`)
