# Unified Theme & Typography Specification (Web + Extension + Preset)

Status: **Implemented (Phase 1 + Phase 2 complete)**

## 1. Current Audit Findings

Three separate token systems currently exist across the repository:

| Package                         | File                                         | Current State                                                                                                            | Issues                                                                                                                                                                                                                                                                                                                                                                                                                      |
| :------------------------------ | :------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Web (`app/`, `components/`)** | `app/globals.css`                            | `--mm-*` hex tokens (graphite dark `#0e1015`/`#111318`, light `#f4f6fa`/`#ffffff`)                                       | `tailwind.config.ts` missing `darkMode: ['selector', '[data-theme="dark"]']`; `--mm-shadow` referenced by UI components but never defined; `input:-webkit-autofill` hardcoded dark; `ConfirmDialog`, `NotificationItem`, `FileListContextMenu`, `TabBar` context menu, `app/login/Form.tsx`, `Vercel2FALoginButton.tsx` still contain hardcoded dark VS Code hexes (`#1e1e1e`, `#2d2d2d`, `#3e3e42`, `#007acc`, `#1f3b63`). |
| **Extension (`extension/`)**    | `extension/src/ui/styles/base-preflight.css` | `--mm-color-*` RGB triplet tokens (navy-slate dark `#0b0f17`/`#141c2b`, light `#f6f8fb`/`#ffffff`) + `--mm-text-*` scale | Hue differs noticeably from Web (`#141c2b` blue-navy vs `#14171f` neutral graphite); separate border/muted/accent values; separate maintenance.                                                                                                                                                                                                                                                                             |
| **Preset (`preset/`)**          | `preset/src/ui/shared/vws-ui-tokens.css`     | `--vws-*` hex tokens                                                                                                     | **Dark-only** (no light theme support); values differ slightly from both Web and Extension.                                                                                                                                                                                                                                                                                                                                 |

## 2. Proposed Single Source of Truth (`shared/theme/tokens.css`)

One canonical set of neutral graphite-cool colors, brand accents, shadows, radii, and PC-tool typography shared by **Web**, **Extension**, and **Preset**.

### 2.1 Color Palette (Light & Dark)

| Role                  | Token                            | Light                                                           | Dark                                                       | Notes                                       |
| :-------------------- | :------------------------------- | :-------------------------------------------------------------- | :--------------------------------------------------------- | :------------------------------------------ |
| App backdrop          | `--mm-canvas`                    | `#f6f8fb` (`246 248 251`)                                       | `#0e1015` (`14 16 21`)                                     | Clean neutral canvas, low glare in dark IDE |
| Top bar / Left rail   | `--mm-header` / `--mm-rail`      | `#f8fafc` (`248 250 252`)                                       | `#111318` (`17 19 24`)                                     | Subtle elevation step vs canvas             |
| Card / Editor / Modal | `--mm-surface`                   | `#ffffff` (`255 255 255`)                                       | `#151821` (`21 24 33`)                                     | Primary reading & editing surface           |
| Nested / Inactive tab | `--mm-surface-2` (`muted`)       | `#f1f5f9` (`241 245 249`)                                       | `#1b1f2a` (`27 31 42`)                                     | Secondary container / table header          |
| Row hover             | `--mm-hover`                     | `#e8edf5` (`232 237 245`)                                       | `#222735` (`34 39 53`)                                     | Interactive hover background                |
| Input bg              | `--mm-input-bg`                  | `#ffffff` (`255 255 255`)                                       | `#0e1015` (`14 16 21`)                                     | Inset control background                    |
| Primary border        | `--mm-border`                    | `#d5dde8` (`213 221 232`)                                       | `#2a303d` (`42 48 61`)                                     | Controls, panel dividers, cards             |
| Subtle divider        | `--mm-border-subtle`             | `#e5eaf2` (`229 234 242`)                                       | `#202531` (`32 37 49`)                                     | Row separators inside cards                 |
| Hover border          | `--mm-border-hover`              | `#b6c2d4` (`182 194 212`)                                       | `#3a4354` (`58 67 84`)                                     | Active/hover control border                 |
| Primary heading text  | `--mm-ink-strong`                | `#0f172a` (`15 23 42`)                                          | `#f1f5f9` (`241 245 249`)                                  | Titles, active labels                       |
| Body text             | `--mm-ink`                       | `#1e293b` (`30 41 59`)                                          | `#e2e8f0` (`226 232 240`)                                  | Default copy                                |
| Secondary text        | `--mm-ink-muted`                 | `#475569` (`71 85 105`)                                         | `#94a3b8` (`148 163 184`)                                  | Descriptions, subtitles                     |
| Subtle / Hint / Icon  | `--mm-ink-subtle`                | `#64748b` (`100 116 139`)                                       | `#64748b` (`100 116 139`)                                  | Placeholders, empty hints, icons            |
| Brand primary         | `--mm-accent`                    | `#2563eb` (`37 99 235`)                                         | `#3b82f6` (`59 130 246`)                                   | Buttons, active bar, focus ring             |
| Brand hover           | `--mm-accent-hover`              | `#1d4ed8` (`29 78 216`)                                         | `#60a5fa` (`96 165 250`)                                   | Primary hover                               |
| Brand soft bg         | `--mm-accent-soft`               | `rgba(37, 99, 235, 0.10)`                                       | `rgba(59, 130, 246, 0.16)`                                 | Selected rows, Script badges                |
| Brand text            | `--mm-accent-text`               | `#1d4ed8`                                                       | `#60a5fa`                                                  | Links, active nav text                      |
| Magic / Skill / Agent | `--mm-magic` / `--mm-magic-text` | `#7c3aed` / `#6d28d9`                                           | `#8b5cf6` / `#c4b5fd`                                      | Skills & AI Agent accents                   |
| Magic soft bg         | `--mm-magic-soft`                | `rgba(124, 58, 237, 0.10)`                                      | `rgba(139, 92, 246, 0.16)`                                 | Skill badges & pills                        |
| Cyan / Info           | `--mm-info`                      | `#0891b2`                                                       | `#22d3ee`                                                  | Auxiliary info accent                       |
| Success (`STB`)       | `--mm-success-*`                 | `#16a34a` / text `#15803d`                                      | `#22c55e` / text `#4ade80`                                 | Stable, connected, saved                    |
| Warning (`ALP`)       | `--mm-warning-*`                 | `#d97706` / text `#b45309`                                      | `#f59e0b` / text `#fbbf24`                                 | Alpha, warnings                             |
| Danger                | `--mm-danger-*`                  | `#dc2626` / text `#b91c1c`                                      | `#ef4444` / text `#f87171`                                 | Delete, errors                              |
| Modal backdrop        | `--mm-overlay`                   | `rgba(15, 23, 42, 0.35)`                                        | `rgba(0, 0, 0, 0.55)`                                      | Dialog overlay scrim                        |
| Shadow (sm)           | `--mm-shadow-sm`                 | `0 1px 2px rgba(15,23,42,0.06)`                                 | `0 1px 3px rgba(0,0,0,0.35)`                               | Popovers, compact cards                     |
| Shadow (lg)           | `--mm-shadow`                    | `0 8px 24px rgba(15,23,42,0.10), 0 1px 3px rgba(15,23,42,0.06)` | `0 10px 30px rgba(0,0,0,0.48), 0 1px 3px rgba(0,0,0,0.32)` | Dropdowns, modals, menus                    |

### 2.2 Unified Typography Scale

- **Sans**: `var(--font-geist-sans), system-ui, -apple-system, 'Segoe UI', 'PingFang SC', sans-serif` (Extension uses `system-ui, -apple-system, ...`).
- **Mono**: `var(--font-geist-mono), ui-monospace, 'SFMono-Regular', Menlo, monospace`.
- **Sizes (desktop tool scale)**:
  - `--mm-text-page`: `15px` / `600` (`line-height: 1.35`) — page title
  - `--mm-text-title`: `14px` / `600` (`line-height: 1.35`) — card / dialog title
  - `--mm-text-body`: `13px` / `400` (`line-height: 1.5`) — prose, dialog message, list items
  - `--mm-text-ui`: `12px` / `400` (`line-height: 1.4`) — forms, buttons, menus, sidebar rows, tables
  - `--mm-text-caption`: `11px` / `400` (`line-height: 1.4`) — field descriptions, hints, timestamps
  - `--mm-text-micro`: `10px` / `500` (`line-height: 1.2`) — badges, counters, uppercase group headers

### 2.3 Control Heights & Radii

- Control heights: `md` = `36px` (`h-9`), `sm` = `32px` (`h-8`), `xs` = `26px` (compact tree/table rows)
- Radii: `--mm-radius-sm: 4px`, `--mm-radius-md: 6px`, `--mm-radius-lg: 8px`, `--mm-radius-xl: 12px`

## 3. Rollout Plan

- **Phase 1 (Immediate Web Light-Mode Fixes — Done)**:
  - Enable `darkMode: ['selector', '[data-theme="dark"]']` in root `tailwind.config.ts`.
  - Add missing `--mm-shadow`, `--mm-shadow-sm`, `--mm-overlay`, `--mm-magic*` and theme-aware `input:-webkit-autofill` in `app/globals.css`.
  - Convert `ConfirmDialog`, `NotificationItem`, `FileListContextMenu`, and `TabBar` context menu to `--mm-*` tokens.
- **Phase 2 (Pending Confirmation — Cross-Package Token Unification)**:
  - Create `shared/theme/tokens.css` as single source of truth (exposing both `--mm-*` hex vars and `--mm-color-*` RGB triplets for Extension Tailwind opacity modifiers).
  - Wire Web (`app/globals.css`), Extension (`extension/src/ui/styles/base-preflight.css`), and Preset (`preset/src/ui/shared/vws-ui-tokens.css`, adding light mode support!).
  - Align `app/login/Form.tsx`, `components/Vercel2FALoginButton.tsx`, Monaco light/dark themes (`components/ScriptEditor/components/Editor/config.ts`), and Extension typography (`--mm-text-*`) to the exact same values.
  - Keep existing layouts unchanged — only unify colors, font sizes, font colors, borders, and shadows.
