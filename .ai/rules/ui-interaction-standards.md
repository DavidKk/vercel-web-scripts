# UI Interaction Standards

These rules are mandatory for all Web UI pages (`/admin`, `/setup`, `/editor`, `/settings`, and new React UI components).

## 1. Always use custom UI primitives (`components/ui/`)

Do **not** render raw native `<input>`, `<select>`, `<input type="checkbox">`, `<button>` form controls, or raw `window.alert` / `window.confirm` dialogs in application pages.

Use the shared primitives exported from `@/components/ui`:

- `Input` — text/email/password inputs (`components/ui/Input.tsx`)
- `Select` — custom listbox dropdown with keyboard `Escape`, click-outside close, and rotating chevron (`components/ui/Select.tsx`)
- `Button` — `primary` / `secondary` / `ghost` / `danger` variants (`components/ui/Button.tsx`)
- `Checkbox` — custom checkbox (`components/ui/Checkbox.tsx`)
- `ScrollArea` — custom styled scroll container (`components/ui/ScrollArea.tsx`)
- `ConfirmDialog` — modal confirmation dialog (`components/ConfirmDialog`)
- `Tooltip` — portal-rendered viewport-safe tooltip (`components/Tooltip`)

## 2. Same-row control height parity (mandatory)

All interactive controls placed in the same horizontal row **must share identical outer height** (`box-border` + `border` included on every variant):

| Size token     | Exact height   | Usage                                                          |
| :------------- | :------------- | :------------------------------------------------------------- |
| `md` (default) | `h-9` (`36px`) | Forms, toolbars, `Input` + `Select` + `Button` in the same row |
| `sm`           | `h-8` (`32px`) | Compact table row actions and dense secondary toolbars         |

- Never mix padding-only buttons with bordered inputs or native `<select>` elements.
- Use `items-end` on labeled form rows so inputs, selects, and submit buttons lock cleanly onto the same baseline.

## 3. Every disabled control MUST explain why on hover (`disabledReason`)

Because browsers do **not** dispatch hover events on native disabled elements (`<button disabled>`, `<input disabled>`), always pass **`disabledReason`** to `Button`, `Input`, `Select`, and `Checkbox` whenever a control can be disabled:

```tsx
<Button variant="secondary" size="sm" disabled={isSelf} disabledReason={isSelf ? 'You cannot disable your own account.' : undefined}>
  Disable
</Button>
```

How the primitives enforce this:

- When `disabled && disabledReason` is set, the control receives `pointer-events-none` and is wrapped in `<Tooltip content={disabledReason} placement="top" wrapperClassName="cursor-not-allowed">`, guaranteeing hover works reliably in every browser.
- `disabledReason` must be concise, concrete, and actionable (e.g. `"Select at least one permission scope first."`, `"You cannot change your own admin role."`, `"Set ADMIN_BOOTSTRAP_TOKEN in server environment variables first."`).

## 4. Layout consistency (`/admin` & config pages)

- Keep the top header aligned with `EditorHeader` (`h-11 bg-[#111318] border-b border-[#2a303a]` with `/logo.png` 24×24 + `MagickMonkey`, without extra redundant subtitle text beside the logo).
- Follow the YGGIT config console pattern: compact left vertical icon rail (`w-12 md:w-14`, grouped dividers, active left accent bar, right-side tooltips, bottom-pinned About) + right `ScrollArea` main pane with section title/subtitle header.

## 5. Custom scrollbars (aligned with YGGIT)

- Native OS scrollbars are globally hidden in `app/globals.css` (`scrollbar-width: none` and `*::-webkit-scrollbar { width: 0; height: 0; display: none; }`).
- **Always** wrap scrollable panels, dropdown menus (including `Select`), modals, and tables in `<ScrollArea>` from `@/components/ui` (which renders the auto-fading overlay indicator).
- Only for rare native overflow containers that cannot use `<ScrollArea>`, explicitly opt into the `.custom-scrollbar` utility (6px rounded thumb on transparent track). Never leave raw white browser scrollbars visible.

## 6. i18n & Light/Dark Theme (aligned with YGGIT)

- **Multi-language**: Reuse `@/components/i18n/LocaleProvider` (`useT()` / `useLocale()`) and `@/shared/i18n/messages/{types,en,zh}.ts`. Never hardcode user-facing copy on new pages; add typed keys to `types.ts`, `en.ts`, and `zh.ts`.
- **Theme modes (`auto` / `light` / `dark`)**: Reuse `@/components/theme/ThemeProvider` and semantic CSS variables (`--mm-canvas`, `--mm-header`, `--mm-rail`, `--mm-surface`, `--mm-surface-2`, `--mm-hover`, `--mm-input-bg`, `--mm-border`, `--mm-ink`, `--mm-ink-strong`, `--mm-ink-muted`, `--mm-accent`, `--mm-success-*`, `--mm-warning-*`, `--mm-danger-*`) defined in `app/globals.css`. Avoid hardcoded `#111318` / `#e6eaf0` colors in shared UI primitives or new pages.
- **Header switchers**: Include `<ThemeSwitcher compact />` and `<LocaleSwitcher compact />` on management/config headers (`/admin`, `/settings`, etc.).

## 7. Action feedback via Toast (`useNotification`)

- All action results (success / error / warning, including OAuth callback results) **must** use the global toast system (`NotificationProvider` + `NotificationStack` + `useNotification()` from `@/components/Notification`).
- Do **not** render inline success/error alert banners that push layout down or require manual dismissal.

## 8. Settings card rows (aligned with YGGIT)

- Inside settings cards, use a **left-right horizontal row layout** (`flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 py-3.5`) separated by `divide-y divide-[var(--mm-border-subtle)]`:
  - **Left**: concise title + muted helper description.
  - **Right**: right-aligned fixed-width control (`w-full sm:w-80 shrink-0`).
- Card footer actions (`Save` / `Bind` / destructive `Disconnect`) sit right-aligned at the bottom (`flex items-center justify-end gap-2.5`). All buttons in the same footer row **must** use consistent iconography (either every button has a `h-3.5 w-3.5 shrink-0` icon relying on `Button`'s `gap-1.5`, with no extra `mr-*`, or none do).

## 9. Standard NoData / Empty States (aligned with YGGIT `EmptyState`)

- Do **not** render bare unstyled text lines like `"None yet"` or `"No matches"` for empty lists, tables, or sidebar groups.
- Always use `<EmptyState />` from `@/components/ui` (`components/ui/EmptyState.tsx`), matching extension `mm-nodata` (`LuInbox` default icon) and YGGIT `EmptyState`:
  - `density="panel"` (default): fills remaining pane area centered (`min-h-48 py-12 px-6`) for full-page or main list empty states.
  - `density="compact"`: tight centered layout (`py-5 px-4`) for cards, sidebar groups (e.g. `SCRIPTS` / `SKILLS`), and inline sections.
- Always pair the concise `title` with an actionable `hint` (e.g. how to create the first item or adjust the search query).
- When an expanded sidebar group is empty, give the group wrapper `flex flex-1 min-h-[140px] flex-col` inside a `flex flex-col` scroll container and pass `className="flex-1"` to `<EmptyState density="compact" />` so it centers vertically as well as horizontally in the remaining space.

## 10. Skeleton loading for initial loads

- Use theme-aware skeleton components from `@/components/ui` (`Skeleton`, `FileListSkeleton`, `CodeEditorSkeleton`, `EditorPageSkeleton`, `PageListSkeleton`) for initial page/route (`loading.tsx`) and panel initialization states instead of centered `<Spinner />` + loading text.
- Reserve `<Spinner />` for small inline action feedback (e.g. buttons while submitting/saving).

## 11. Stable selection styling

- Selecting a row in file trees, skill lists, tabs, or dropdown options must **never** change `font-size` or `font-weight` (no `font-medium` / `font-semibold` shift on selected state).
- Use subtle background tint (`bg-[var(--mm-accent-soft)]`) plus a crisp left accent indicator (`shadow-[inset_2px_0_0_var(--mm-accent)]` or top accent for tabs) and accent text color only.

## 12. Shared flat `CardList` with integrated header, search & infinite scroll

- Every settings/admin list page renders `<CardList />` directly inside `<AdminPageFrame>` with **no outer wrapper card**.
- `CardList` header holds: left = title (`text-xs font-semibold`) + bordered pill count badge + optional `description` (`text-[11px]`) underneath; right = compact search `<Input size="sm" />` + primary `+` icon button with `Tooltip` (`addAction`).
- Default list body uses a one-screen max height (`max-h-[calc(100vh-240px)]`) inside `<ScrollArea>` with progressive `InfiniteScrollSentinel` batching (`batchSize = 20`); empty states render via `<EmptyState density="compact" />`.

## 13. Shared `ConnectionTestButton` for all probe/test actions (aligned with YGGIT)

- Every connectivity / health / channel test button **must** use `<ConnectionTestButton />` from `@/components/ui` (`components/ui/ConnectionTestButton.tsx`).
- State presentation rules:
  - `idle`: secondary button with `LuActivity` icon + concise text `label` (e.g. `测试` / `Test`).
  - `loading`: **icon only** (spinning loader), no text.
  - `success`: **icon only** (green `LuCheck` with `--mm-success-*` border/tint), no text.
  - `failure`: **icon only** (red `LuTriangleAlert` with `--mm-danger-*` border/tint), no text.
- **Mandatory Toast feedback**: Every test invocation **must** call `useNotification()` (`notifySuccess` / `notifyError`) to report the outcome (e.g. latency or error message) via global Toast.

## 14. Custom Confirmation Dialogs (No Native `window.confirm`)

- **Never call native `window.confirm()` / `confirm()`** anywhere in web pages, extension pages, popup, sidepanel, or injected scripts.
- **Web (React)**: Use [`components/ConfirmDialog/index.tsx`](../../components/ConfirmDialog/index.tsx).
- **Extension / Vanilla DOM / Page Host / Agent Bridge**: Use [`showCustomConfirm()`](../../shared/ui/confirm-dialog.ts) (Shadow DOM, automatic light/dark theme, `Esc` and backdrop cancel, `danger` focuses Cancel by default to prevent accidental destructive Enter).
