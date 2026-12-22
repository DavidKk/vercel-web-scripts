# Engineering standards (code quality)

Normative rules for **technical-debt / refactor** work. These are not product features; they keep the codebase maintainable without changing user-visible behavior.

Related completed task snapshots: `tasks/done/large-file-split.md`, `tasks/done/css-logical-properties-review.md`.

---

## 1. Large file split

### Thresholds

| Lines    | Action                                                               |
| -------- | -------------------------------------------------------------------- |
| ≤ 800    | Acceptable; do not split for line count alone                        |
| 800–1000 | Watch list; split when next touch is large                           |
| > 1000   | Avoid single source file unless one class with no clean domain seams |

Generated files, global `.d.ts` aggregates, and test specs are excluded unless logic is reusable elsewhere.

### Split rules

1. **Same feature folder** — new files live next to the original; keep `customElements.define` names and public exports unchanged.
2. **Extract pure functions first**, then modules that need `this` via a **host interface** (see `extension/src/ui/servers/mm-options-*.ts`, `extension/src/ui/scripts/mm-scripts-*.ts`).
3. **One class per CE** — do not split one custom element into multiple CE classes; split by domain delegates.
4. **Independent PRs per phase** — easier review and rollback.
5. **No behavior change** — acceptance is line-count targets + existing tests + targeted manual smoke.

### Extension CSS (`tailwind.css`)

- Entry: `extension/src/ui/tailwind.css` (`@import` partials, then `@tailwind` directives).
- Partials: `extension/src/ui/styles/components-*.css`, each wrapped in `@layer components { … }`.
- Target: single partial **≤ 500 lines** where practical; domain split preferred over fixed-size chunks.
- Build check: `pnpm run build:extension` — `shell.css` size stable, no PostCSS `@import` order errors.

### Current baseline (2026-06-27)

| Area               | Status                               | Lines (main) |
| ------------------ | ------------------------------------ | ------------ |
| `mm-options-app`   | Split                                | 404          |
| `mm-scripts-app`   | Split                                | 610          |
| `background.ts`    | Split                                | 98           |
| `tailwind.css`     | Split into `styles/` partials        | 13 (entry)   |
| `NodeSelector.ts`  | Watch — under 1000 threshold         | 856          |
| Phase 6 watch list | Not started (`gistScripts.ts`, etc.) | —            |

---

## 2. CSS conventions (padding / margin / logical properties)

Project default: **LTR** UI (Extension Admin, Preset injected UI, WEB editor). See also `knowledge/glossary.md` → CSS conventions.

### Default (LTR)

- Use **physical** Tailwind utilities: `pl/pr/pt/pb/px/py`, `ml/mr`, `text-left/right`.
- Do not mix `px-*` with `pl-*`/`pr-*` on the same rule. When sides differ, use `pl-* pr-*` explicitly.

### CSS variables

- **Physical naming** (`-left`, `-right`, `-x`) → pair with `pl/pr/ml/mr`.
- **Logical naming** (`-start`, `-end`) → pair with `ps/pe/ms/me`.
- Do not mix logical variable names with physical utilities (e.g. `--foo-pad-end` + `pr-*`).

### Logical properties

- `padding-inline` / `padding-block`: use only when symmetric logical padding is intentional (RTL-ready).
- Vertical spacing: `py-*` or `padding-block`, not `padding-inline`.
- `inset: 0` / `inset-0` for full overlays is correct (not a padding/margin logical-property issue).

### Cleanup

- Remove redundant `border-*-width: 1px` after `@apply border-b` / `border-t`.
- Prefer `@apply` or a single shorthand consistently within a file block.
- RTL migration (`margin-left: auto` → `margin-inline-start: auto`, `translateX`) is a **future milestone**, not required for LTR-only work.

### Review scope

When touching Extension / Preset / WEB CSS, scan:

```bash
rg 'padding-inline|padding-block|margin-inline|margin-block' --glob '*.{css,tsx,ts}'
rg 'px-[^\s"\']+.*\bpr-|px-[^\s"\']+.*\bpl-' --glob '*.{css,tsx,ts}'
```

---

## 3. UI Form Components Standards (Zero Native Browser UI)

All form controls across the extension (Admin dashboard, Popup, Sidepanel, and injected In-Page UI) must strictly use custom components rather than browser/OS native controls.

### Native UI Prohibition

- **NEVER use native `<select>` and `<option>` elements**. Operating systems (macOS, Windows, Linux, iOS, Android) render native select popups using platform-specific, hardcoded overlays (e.g. detached blue menus, non-themeable background colors) that ignore CSS variables, break dark/light mode synchronization, and clash with the MagickMonkey design language.
- **NEVER use browser `alert()`, `confirm()`, or `prompt()`**. Always use custom modal dialogs (`.mm-modal-backdrop`), inline notifications (`showMmNotification`), or custom confirmation triggers (`data-action="...-confirm"`).

### Mandatory Custom Form Components

1. **Dropdown Selects**:
   - Always use the `<mm-select>` custom element with `.mm-select-trigger`, `.mm-select-menu`, and `.mm-select-option` (or `.mm-search-select` for filterable lists).
   - Use hidden input `<input type="hidden" ...>` to hold the value and emit native-compatible bubbling `change` and `mm-select-change` events.
   - For combined input + suggestion menus, use `.mm-*-input-suggestion-shell` with `.mm-model-suggestions-menu`.
2. **Inputs**:
   - Use `<mm-input>` wrapping an `<input>` or `.mm-native-input` with design token styling.
3. **Switches / Toggles**:
   - Use `<mm-switch>` (`.mm-switch-component` with `.mm-switch-track` and `.mm-switch-thumb`).
4. **Checkboxes & Radios**:
   - Use `<mm-checkbox>` with custom SVG checkmarks.
5. **Scrollbars in Dropdowns / Lists**:
   - Suppress OS default scrollbars with `scrollbar-width: none; -ms-overflow-style: none; ::-webkit-scrollbar { display: none; }` and bind `.mm-scroll-indicator-shell` via `bindScrollIndicator(...)`.

---

## 4. Extension UI Design Tokens & Component Sizing Standards

All extension pages (Admin dashboard, Popup, Sidepanel, and In-Page floating panels) must strictly adhere to the unified two-tier sizing scale and design token hierarchy. AI Agents and developers must NOT invent ad-hoc heights, paddings, or colors.

### Standard PC-Only Typography Scale

Extension UI is **PC-desktop only** (no mobile viewports). **NEVER** use responsive font breakpoints (`sm:text-*`, `md:text-*`) or arbitrary pixel font classes (`text-[8px]`, `text-[9px]`, `text-[13px]`). Always use these 5 semantic typography tokens defined in `base-preflight.css` and `extension/tailwind.config.ts`:

| Tailwind Class        | CSS Variable        |   Size   | Usage                                                                           |
| :-------------------- | :------------------ | :------: | :------------------------------------------------------------------------------ |
| **`text-mm-title`**   | `--mm-text-title`   | **14px** | Pane titles, page header titles, modal/empty-state titles                       |
| **`text-mm-body`**    | `--mm-text-body`    | **13px** | Popup menu rows, sidepanel chat messages & composer, toasts                     |
| **`text-mm-ui`**      | `--mm-text-ui`      | **12px** | All form inputs, selects, buttons, labels, section titles, toolbars, table rows |
| **`text-mm-caption`** | `--mm-text-caption` | **11px** | Field descriptions, hints, timestamps, logs, footers, pane subtitles            |
| **`text-mm-micro`**   | `--mm-text-micro`   | **10px** | Micro badges, version tags, section meta pills (`Required`/`Global`), kbd       |

### Two-Tier Sizing Scale

| Scenario                 |        Control Height         |      Font Size      | Horizontal Padding |   Inner Icon Size    | Target Controls                                                          |
| :----------------------- | :---------------------------: | :-----------------: | :----------------: | :------------------: | :----------------------------------------------------------------------- |
| **Standard Form Field**  |       **`h-8` (32px)**        | `text-mm-ui` (12px) |      `px-2.5`      | `h-3.5 w-3.5` (14px) | `mm-input > input`, `mm-select .mm-select-trigger`, form action buttons  |
| **Toolbar & Filter Bar** |       **`h-7` (28px)**        | `text-mm-ui` (12px) |       `px-2`       | `h-3.5 w-3.5` (14px) | `.mm-panel-toolbar` search inputs, policy/service selects, clear buttons |
| **Icon-Only Buttons**    | **`h-8 w-8`** / **`h-7 w-7`** |          —          |       `p-0`        |   `h-4 w-4` (16px)   | Header add buttons, subnav buttons, list action icons                    |

### Strict Negative Constraints (Prohibitions)

- **NEVER use ad-hoc Tailwind sizes** such as `h-9`, `h-10`, `h-11`, `h-12`, `p-6`, `space-y-6`, `gap-6` in extension UI.
- **NEVER hardcode arbitrary colors** (e.g. `bg-red-50`, `border-red-200`, `#ef4444`). Always use semantic Tailwind tokens:
  - Surfaces: `bg-mm-canvas`, `bg-mm-surface`, `bg-mm-muted`
  - Text: `text-mm-ink`, `text-mm-secondary`, `text-mm-text-muted`
  - Borders: `border-mm-border-light`, `border-mm-border`
  - Brand & Status: `bg-mm-accent`, `bg-mm-danger`, `bg-mm-warn`
- **NEVER scope generic form styling to a specific page or parent container** (e.g. `.mm-servers-detail-form .mm-options-field mm-input > input`). Form components (`mm-field`, `mm-input`, `mm-select`, `mm-switch`) must remain self-contained so they render identically in any container.
- **Solid buttons (`primary`, `danger`, `warn`) must enforce white font and white icon fills** (`color: #fff !important` on all children).

### Canonical Golden Templates (即抄即用黄金模板)

#### ① Standard Form Editor View (标准表单配置页模板)

Use for all settings panels, profile editors, and detail forms:

```html
<div class="mm-servers-main">
  <div class="mm-servers-pane-head">
    <div class="mm-servers-pane-head-copy">
      <h2 class="mm-servers-pane-title" data-i18n="xxx.title">Title</h2>
      <p class="mm-servers-pane-desc" data-i18n="xxx.desc">Description text.</p>
    </div>
  </div>
  <div class="mm-servers-detail-body">
    <div class="mm-servers-detail-form">
      <div class="mm-scroll-indicator-shell mm-servers-detail-scroll-shell flex-1 min-h-0 flex flex-col">
        <div class="mm-servers-detail-scroll mm-scroll-indicator-scroller">
          <section class="mm-options-section">
            <div class="mm-options-section-head">
              <h2 class="mm-options-section-title" data-i18n="xxx.section">Section Title</h2>
            </div>
            <div class="mm-options-field-grid">
              <mm-field class="mm-options-field">
                <label for="fieldNameInput" class="mm-label" data-i18n="xxx.label">Field Name</label>
                <p class="mm-field-desc" data-i18n="xxx.desc">Field hint description.</p>
                <mm-input>
                  <input id="fieldNameInput" type="text" data-ref="field-key" placeholder="..." autocomplete="off" />
                </mm-input>
              </mm-field>
            </div>
          </section>
        </div>
        <div class="mm-scroll-indicator-track" aria-hidden="true"><span class="mm-scroll-indicator-thumb"></span></div>
      </div>
      <div class="mm-servers-form-actions">
        <span data-ref="status" class="mm-servers-status"></span>
        <div class="mm-servers-form-actions-btns">
          <mm-button variant="primary">
            <button type="button" data-action="save">
              <span data-icon="check" class="mm-icon-slot"></span>
              <span data-i18n="common.save">Save</span>
            </button>
          </mm-button>
        </div>
      </div>
    </div>
  </div>
</div>
```

#### ② Standard Filter Toolbar (标准工具栏筛选模板)

Use for list headers, filter bars, and search inputs:

```html
<div class="mm-panel-toolbar" data-ref="toolbar">
  <mm-input>
    <span class="mm-input-icon" aria-hidden="true">
      <svg viewBox="0 0 20 20" fill="none">
        <path d="m14.1 14.1 3.4 3.4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" />
        <circle cx="8.7" cy="8.7" r="5.7" stroke="currentColor" stroke-width="1.7" />
      </svg>
    </span>
    <input type="text" inputmode="search" data-ref="search" placeholder="Search..." autocomplete="off" />
  </mm-input>
  <mm-select>
    <input type="hidden" data-ref="filter" value="all" />
    <button type="button" class="mm-select-trigger" data-ref="select-trigger" aria-haspopup="listbox" aria-expanded="false">
      <span class="mm-select-value" data-ref="select-value">All</span>
      <%- include('../partials/mm-select-chevron') %>
    </button>
    <div class="mm-select-menu" role="listbox">
      <button type="button" class="mm-select-option" data-value="all" aria-selected="true">All</button>
    </div>
  </mm-select>
</div>
```

#### ③ Standard Toggle Card & Shortcut (标准开关卡片与快捷键模板)

```html
<label class="mm-options-toggle-card">
  <span class="mm-options-toggle-copy">
    <span class="mm-options-toggle-title">Toggle Title</span>
    <span class="mm-options-toggle-text">Explanation text describing the toggle effect.</span>
  </span>
  <span class="mm-switch-control">
    <input type="checkbox" class="mm-switch-input" data-ref="setting-enabled" checked />
    <span class="mm-switch-track" aria-hidden="true"></span>
    <span class="mm-switch-thumb" aria-hidden="true"></span>
  </span>
</label>

<div class="mm-options-toggle-card cursor-default hover:bg-mm-muted">
  <span class="mm-options-toggle-copy">
    <span class="mm-options-toggle-title">Summon Shortcut</span>
    <span class="mm-options-toggle-text">Hotkey description.</span>
  </span>
  <kbd class="shrink-0 px-2 py-0.5 text-xs font-mono font-medium rounded border border-mm-border-light bg-mm-canvas text-mm-ink shadow-sm">⌘J / Ctrl+J</kbd>
</div>
```

---

## When to apply

- Voluntary refactor or tech-debt PRs.
- Any new file approaching **800 lines**.
- CSS changes in `extension/src/ui/styles/` or Preset `*.css`.
- Any form component or dropdown added to the extension or web UI.

Do **not** block product features on these rules unless the touched file already exceeds thresholds.
