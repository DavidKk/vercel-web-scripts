<div align="center">

<img src="./public/logo.svg" alt="Magky Logo" width="104" height="104" />

# Magky

**Proactive AI Skills, typed TypeScript userscripts & Kiki (`⌘J`) for Chrome — backed by your own sync server.**

Chat with **Kiki** on any webpage via the `⌘J` Floating Pill or native Chrome Side Panel, let **Proactive Skill + Probe Scripts** detect unadapted pages and materialize zero-token site scripts on demand, and sync capabilities seamlessly between the **Chrome MV3 Extension**, your **Web Studio Server**, **GitHub**, and external **HTTP MCP** coding agents.

**Chrome MV3 Extension First · Proactive Skills & WebMCP · Self-Hosted Studio · Open Source**

<p>
  <a href="https://magky.vercel.app/#extension"><strong>Install Extension</strong></a>
  &nbsp;·&nbsp;
  <a href="https://magky.vercel.app"><strong>Try Demo Workspace</strong></a>
  &nbsp;·&nbsp;
  <a href="https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fmagky-ai%2Fmagky"><strong>Deploy Server on Vercel</strong></a>
</p>

<p>
  <a href="./README.md">English</a> · <a href="./docs/readme/README.zh-CN.md">简体中文</a> · <a href="./docs/readme/README.zh-TW.md">繁體中文</a> · <a href="./docs/readme/README.ja.md">日本語</a> · <a href="./docs/readme/README.ko.md">한국어</a> · <a href="./docs/readme/README.fr.md">Français</a> · <a href="./docs/readme/README.de.md">Deutsch</a> · <a href="./docs/readme/README.es.md">Español</a> · <a href="./docs/readme/README.pt-BR.md">Português (Brasil)</a> · <a href="./docs/readme/README.ru.md">Русский</a>
</p>

<p>
  <a href="https://github.com/magky-ai/magky/actions/workflows/coverage.workflow.yml"><img src="https://github.com/magky-ai/magky/actions/workflows/coverage.workflow.yml/badge.svg" alt="CI Status" /></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-3B82F6?style=flat-square" alt="MIT License" /></a>
  <a href="./extension/README.md"><img src="https://img.shields.io/badge/Chrome-MV3-06B6D4?style=flat-square&logo=googlechrome&logoColor=white" alt="Chrome MV3" /></a>
  <a href="https://www.typescriptlang.org/"><img src="https://img.shields.io/badge/TypeScript-5.9-2563EB?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript 5.9" /></a>
</p>

</div>

---

## Why Magky?

Generic browser AI sidebars only read and summarize text passively, while classic userscript managers run static JavaScript snippets with zero agent collaboration. Magky is built **Extension-first** around a closed loop between **natural-language Agent chat**, **proactive Skill + Script sensing**, and **self-hosted workspace sync**:

- **Chat & Act Directly on Any Webpage (`⌘J`)** — Summon **Kiki** via the in-page Shadow DOM Floating Pill or native Chrome Side Panel to inspect structured DOM state and call typed **WebMCP tools** (`GME_registerWebMcpTool`) exposed by your scripts.
- **Proactive Skill + Probe Triggering (Zero-Token Site Materialization)** — Combine a reusable `*.skill.md` playbook with a lightweight probe script (for example, `video-chapter-notes` detecting unadapted video sites like YouTube). When you visit a new site, the probe **proactively reminds you via the Kiki Floating Pill** asking whether to support the domain; once confirmed, Kiki generates a deterministic site-specific TypeScript adapter (`video-chapter-notes.youtube.com.ts`) that runs at **zero LLM token cost** on every future visit.
- **Extension + Self-Hosted Service in Sync** — Use the Chrome MV3 Extension standalone offline, or connect your own **Personal** (read-write) and **Team Demo** (read-only shared Skills) servers backed by local Docker SQLite or Vercel + Turso + GitHub two-way sync.

---

## Core Capabilities (Extension → Proactive Skills → Sync Server)

### 1. Chat-First In-Page Problem Solving: Floating Pill (`⌘J`) → Native Chrome Side Panel

Start directly from the lightweight **In-Page Floating Pill (`⌘J` / `Ctrl+J`)** on any tab: ask **Kiki** to inspect live DOM data and execute typed **WebMCP tools** (such as highlighting high-growth revenue regions and exporting a table to CSV right on the page), then expand seamlessly into Chrome's docked **Side Panel** with full conversation continuity and local-model startup progress bars.

<p><img src="./docs/readme/demos/01-chat-pill-and-sidepanel.gif" alt="In-Page Kiki Floating Pill Solving a Live WebMCP Task & Expanding to Docked Chrome Side Panel" width="880" /></p>

### 2. Proactive Site-Support Reminder: Capability Suite + Floating Pill Wake (e.g. YouTube Smart Video Chapters)

Don't repeat the same prompt on every website. Install a **Capability Suite** (`📁 video-chapter-notes` uniting `skill.md` + `probe.ts`). When you open a new unadapted video site like **YouTube**, the probe exits in `0ms` on already-supported domains or **proactively pops up a Floating Pill reminder** asking whether to support `youtube.com`. One click on **Generate** lets Kiki inspect the player and materialize a standalone site adapter (`video-chapter-notes.youtube.com.ts`) that mounts interactive **Smart Video Chapters** at **zero LLM tokens** thereafter.

<p><img src="./docs/readme/demos/02-proactive-video-skill-wake.gif" alt="Proactive Capability Suite Reminding via Kiki Floating Pill on YouTube & Auto-Generating Smart Video Chapters" width="880" /></p>

### 3. Extension Capability Center: Grouped Suites, Interactive Safety Switches & Built-in TS 5.9 IDE

Everything lives transparently inside the Chrome MV3 Extension (`admin.html`): inspect grouped **Capability Suites** (`📁 video-chapter-notes` uniting `skill.md`, `probe.ts`, and generated site adapters like `youtube.com.ts`), toggle explicit **Install / Enable / Auto-Upgrade** switches (newly synced server scripts never auto-run silently), store host-scoped secrets in a local **AES-256-GCM + 2FA TOTP Vault**, and open any script inside the Extension's built-in **TypeScript 5.9 CodeMirror 6 IDE**.

<p><img src="./docs/readme/demos/03-extension-capabilities-and-editor.gif" alt="Chrome Extension Capability Suites, Three Safety Switches & Built-in TypeScript Editor" width="880" /></p>

### 4. Backend Service Studio: Centralized Script & Skill Management with Kiki Agent

Deploy the companion Magky Web Server for a full-screen **Studio IDE** (`/editor`) sharing the exact same CodeMirror 6 + TypeScript 5.9 Web Worker language service (`GM_*` and `GME_*` typings built in). Manage your entire library of `.ts` scripts, `*.skill.md` playbooks, URL match rules, and encrypted AI model channels alongside the **Kiki Workspace Agent**.

<p><img src="./docs/readme/demos/04-server-studio-scripts-and-skills.gif" alt="Magky Web Server Studio IDE — Centralized Scripts, Markdown Skills & Kiki Co-Editing" width="880" /></p>

### 5. Mutual Extension ⇄ Server Sync, GitHub Repository & Remote HTTP MCP

Changes flow seamlessly across your entire toolchain: publish or update Scripts and Skills in the **Web Server** (backed by two-way **GitHub OAuth** repository sync in `/settings/git` and remote **HTTP MCP** `/api/mcp` for **Cursor**, **Claude Code**, and **Antigravity**), or push custom scripts from a paired **Personal** Extension — then pull OTA updates into Chrome with explicit per-script opt-in control.

<p><img src="./docs/readme/demos/05-bidirectional-extension-server-sync.gif" alt="Mutual Sync Between Magky Server, GitHub Repository & Chrome MV3 Extension" width="880" /></p>

---

### Bring Your Own AI

Connect local or cloud models freely without vendor lock-in:

- **Browser Built-in AI** — Zero-key on-device W3C `LanguageModel` (Chrome Gemini Nano, Edge AI) with live download & cold-start progress bars across Side Panel, Floating Pill, and Homepage.
- **Browser Local WebGPU / WASM** — Offline ONNX open models (`Qwen3.5`, `LFM2.5`) inside dedicated browser Web Workers.
- **Local Desktop Gateways** — Native **Ollama**, **LM Studio**, and **llama.cpp** support.
- **Cloud & OpenAI-Compatible APIs** — Google Gemini, OpenAI, DeepSeek, Anthropic proxies, and custom OpenAPI endpoints encrypted with AES-256-GCM.
- **Remote HTTP MCP & OpenAPI REST** — Scoped `mm_...` bearer tokens let external coding agents read, patch, and TypeScript-validate scripts via `/api/mcp` and `/api/v1`.

---

## Extension + Server Collaboration Modes

| Mode                        | How It Works                                                | Best For                                                                                 |
| --------------------------- | ----------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| **Extension Local-Only**    | `chrome.storage.local` + in-browser TS 5.9 compiler         | Zero-server offline script & Skill authoring directly inside Chrome / Edge / Brave / Arc |
| **Docker + Local SQLite**   | Self-hosted server (`localhost:7272`) + `magky_data` volume | 100% private local/LAN Personal Studio with zero cloud database dependency               |
| **Vercel + Turso + GitHub** | Cloud server + two-way GitHub OAuth sync (`/admin/git`)     | Cross-device Personal read-write sync or curated read-only **Team Demo** catalog sharing |

---

## Install Chrome MV3 Extension First

1. **Download & Unzip** — Grab the latest extension `.zip` from [`https://magky.vercel.app/#extension`](https://magky.vercel.app/#extension) (or run `pnpm pack:extension` locally) and unzip it.
2. **Enable Developer Mode** — Open `chrome://extensions` in Chrome, Edge, Arc, or Brave and turn on **Developer mode** (top-right).
3. **Load Unpacked** — Click **Load unpacked** and select the unzipped folder.
4. **Code Offline or Pair a Workspace** — Start creating local scripts & Skills with Kiki immediately, or connect `https://magky.vercel.app` (official Team Demo Skills) and your own Personal Server in `#servers`.

---

## Self-Host the Companion Server (Optional)

### Option 1: Docker + Local SQLite (No Cloud DB Required)

```bash
git clone https://github.com/magky-ai/magky.git
cd magky && cp .env.example .env
docker compose up -d --build
```

Open [http://localhost:7272](http://localhost:7272) (`/setup` on first run) to initialize your admin account. All scripts, Skills, and encrypted settings persist inside the local `magky_data` SQLite volume.

### Option 2: One-Click Deploy to Vercel

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fmagky-ai%2Fmagky)

Configure `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`, `JWT_SECRET`, and `SETTINGS_ENCRYPTION_KEY` from [`.env.example`](./.env.example), then optionally bind a GitHub repository in `/admin/git`.

### Option 3: Local Source Development (`Node.js ≥ 22` & `pnpm`)

```bash
git clone https://github.com/magky-ai/magky.git
cd magky && cp .env.example .env
pnpm install
pnpm dev
```

<details>
<summary>Common development, Extension packaging, Store asset, and testing commands</summary>

| Command                     | Purpose                                                                                      |
| --------------------------- | -------------------------------------------------------------------------------------------- |
| `pnpm dev`                  | Start Next.js Studio (`:7272`), injected CSS watcher, Preset builder, and Extension dev mode |
| `pnpm build`                | Build Explorer lib, package Chrome Extension ZIP, and build production Next.js bundle        |
| `pnpm pack:extension`       | Build and package `public/downloads/magickmonkey-chrome-extension.zip`                       |
| `pnpm pack:extension:store` | Build and audit Chrome Web Store production bundle (`verify-store-bundle.mjs`)               |
| `pnpm build:store:assets`   | Regenerate 24-bit RGB Chrome Web Store promo tiles and `1280×800` screenshots                |
| `pnpm ok`                   | Run Prettier format, ESLint, full monorepo TypeScript typecheck, and Jest test suite         |
| `pnpm check:all`            | Validate 10-locale i18n dictionary completeness and Agent security guardrails                |

</details>

---

## Documentation

- [Environment Configuration Template](./.env.example) — Secrets, local SQLite vs. Turso setup, GitHub OAuth, and LAN SSRF options.
- [AI & HTTP MCP Integration Skill](./public/docs/scripts-ai-skill.md) — Connect Cursor, Claude Code, or custom agents over REST v1 and Streamable HTTP MCP.
- [In-Page WebMCP Tool Authoring Guide](./public/docs/gme-webmcp-skill.md) — Register typed `GME_registerWebMcpTool` capabilities inside userscripts for Kiki (`⌘J`).
- [OpenAPI & Function Calling Schema](./public/docs/scripts-function-tools.json) — Machine-readable tool definitions for external agent runtimes.

## Contributing & License

Issues and Pull Requests are welcome — please run `pnpm ok` before submitting changes. Released under the [MIT License](./LICENSE).
