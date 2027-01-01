# Chrome Web Store Submission Pack (Magky)

Copy-paste-ready materials for Chrome Web Store Developer Dashboard (**Store Listing** & **Privacy Practices** tabs).

---

## 1. Single Purpose Description

> Magky is an AI web automation assistant, userscript manager, and local end-to-end encrypted credential vault that helps users customize and automate web pages using user-managed scripts and user-configured AI models.

---

## 2. Permission Justifications (Store Build Manifest)

| Permission                            | Justification (paste directly into CWS dashboard)                                                                                                                                                                                                                                                                                                                                                                |
| :------------------------------------ | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`host_permissions` (`<all_urls>`)** | Magky is a userscript manager and in-page automation assistant (similar to Tampermonkey). Users define arbitrary `@match` URL rules at runtime and invoke the in-page Kiki assistant on websites of their choice. Users can also disable injection per tab, globally, or permanently via the Excluded Domains list.                                                                                              |
| **`userScripts`**                     | Like Tampermonkey, Magky executes only user-authored and user-managed userscripts (created locally or synced from the user's own optional self-hosted workspace) via Chrome's official User Scripts API once the user enables "Allow User Scripts". Magky operates zero developer-controlled remote script servers and fetches zero code by default. Ad-hoc dynamic JS execution is disabled in the store build. |
| **`storage`**                         | Stores extension preferences (theme, locale, excluded domains, log retention), user-managed scripts, URL rules, per-script capability permissions, user-configured AI provider profiles, and locally encrypted Vault items.                                                                                                                                                                                      |
| **`unlimitedStorage`**                | Prevents users with many userscripts, `GM_setValue` script data, and encrypted Vault records from hitting Chrome's default 10 MB `chrome.storage.local` quota.                                                                                                                                                                                                                                                   |
| **`tabs`**                            | Reads the active tab's URL/ID to check per-tab/per-domain disable status, update the toolbar badge with script execution counts, reload tabs on user toggle, route Side Panel / in-page Agent commands to the active tab, and capture a visible-tab screenshot (`captureVisibleTab`) strictly when the user explicitly runs an Agent vision query.                                                               |
| **`sidePanel`**                       | Renders the native Kiki Agent Side Panel and the isolated Secret Vault unlock/capture view without injecting sensitive credential forms into untrusted web pages.                                                                                                                                                                                                                                                |
| **`webNavigation`**                   | Detects top-level navigation and SPA history transitions (`onHistoryStateUpdated`) so the toolbar badge, Cloudflare challenge auto-disable, and Side Panel context stay synchronized with the active page.                                                                                                                                                                                                       |
| **`scripting`**                       | Re-attaches the isolated content bridge on already-open tabs after extension install/update and delivers script permission confirmation modals when a tab's bridge is not yet active.                                                                                                                                                                                                                            |
| **`contextMenus`**                    | Adds a single "Open Kiki Agent" right-click context menu entry on web pages as an accessible alternative to the `Cmd/Ctrl+J` shortcut.                                                                                                                                                                                                                                                                           |

---

## 3. Privacy Policy URL

- Production HTTPS URL: `https://<your-production-domain>/privacy` (implemented in `app/privacy/page.tsx`, accessible without sign-in).

---

## 4. Remote Code Declaration

- **Are you using remote code?** → **No.**
- All extension runtime code (`background.js`, `popup.js`, `admin.js`, `sidepanel.js`, `content-bridge.js`, `page-launcher.js`, `preset.js`, `preset-ui.js`) is 100% bundled locally inside the uploaded ZIP package.
- Verified automatically by `pnpm run pack:extension:store` (`extension/scripts/verify-store-bundle.mjs`, outputs `public/downloads/magickmonkey-chrome-extension-store.zip` from `extension/dist-store/`): zero sourcemaps, zero debug panels, zero remote `preset-core`/`preset-ui` OTA fetch paths, zero `declarativeNetRequest*`, zero `wasm-unsafe-eval`, zero ONNX WASM blobs, zero `http://localhost:7272` defaults, zero `eval(` / `new Function`.
- Separate self-installed Full/OTA release (`pnpm run pack:extension` → `public/downloads/magickmonkey-chrome-extension.zip` from `extension/dist/`) retains remote kernel OTA and full local capabilities while stripping dev-only debug panels, sourcemaps, and `localhost:7272` defaults.
- Ad-hoc LLM JavaScript execution (`page_execute_script` / `run-code`) is physically disabled in the store build; generated snippets can only be saved as user-managed scripts and executed via `chrome.userScripts`.

---

## 5. Reviewer Testing Guide (No Login / No API Key Required)

Paste into **Notes for Reviewer**:

1. **Toolbar Popup & Disable Controls (No Login Required):**
   - Open any `https://` website (e.g. `https://example.com`).
   - Click the Magky toolbar icon to inspect the popup menu.
   - Click the Power icon (top-right) to test **This tab only**, **Disable on this domain**, and **All tabs**. When disabled on a tab or domain, zero scripts or UI elements are injected.
2. **Admin Dashboard & Settings (No Login Required):**
   - Open Extension Options (or click **Excluded domains…** from the Power menu) to view `admin.html`.
   - Navigate through **Servers**, **Capabilities**, **Vault**, **Agents**, **Logs**, and **Settings** (including **General → Excluded Domains** and **Logs → Output / Retention**).
3. **In-Page Assistant & Side Panel (Optional AI Provider):**
   - On any enabled `https://` page, click the **Kiki floating pill** (bottom-right), click **Summon In-Page Agent** / **Agent Side Panel** in the toolbar popup, or right-click the page and choose **Open Kiki Agent**.
   - The UI works offline without login. To test live AI chat, configure any OpenAI-compatible API key in **Admin → Agents → Model Channels** (stored only in local browser storage).
4. **Credential Vault (Local E2EE, No Server Required):**
   - Open **Admin → Vault** and initialize a local passphrase to verify client-side AES-256-GCM encryption and instant locking from the toolbar popup.
