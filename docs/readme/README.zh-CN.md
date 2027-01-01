<div align="center">

<img src="../../public/logo.svg" alt="Magky Logo" width="104" height="104" />

# Magky

**以 Chrome 扩展为核心的主动式 AI Skill、TypeScript 网页脚本与小精灵 Kiki（`⌘J`）——配套可自托管双向同步服务。**

在任意网页按 `⌘J`（`Ctrl+J`）通过悬浮小药丸或 Chrome 原生侧边栏与 **Kiki** 自然语言对话解决页面任务；借助 **Skill + 探针脚本主动感知机制** 在访问新站点（如 YouTube 视频页）时通过小药丸主动提醒是否支持该网站，并一键生成零 Token 站点专属能力；在 **Chrome MV3 扩展**、**私有 Web 工作台服务**、**GitHub 仓库**与外部 **HTTP MCP** 编码智能体之间双向无缝同步。

**Chrome MV3 插件核心优先 · 主动式 Skill + 脚本触发 · 配套同步服务 · 开源自托管**

<p>
  <a href="https://magky.vercel.app/#extension"><strong>安装浏览器扩展</strong></a>
  &nbsp;·&nbsp;
  <a href="https://magky.vercel.app"><strong>在线体验工作台</strong></a>
  &nbsp;·&nbsp;
  <a href="https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fmagky-ai%2Fmagky"><strong>一键部署服务端至 Vercel</strong></a>
</p>

<p>
  <a href="../../README.md">English</a> · <a href="./README.zh-CN.md">简体中文</a> · <a href="./README.zh-TW.md">繁體中文</a> · <a href="./README.ja.md">日本語</a> · <a href="./README.ko.md">한국어</a> · <a href="./README.fr.md">Français</a> · <a href="./README.de.md">Deutsch</a> · <a href="./README.es.md">Español</a> · <a href="./README.pt-BR.md">Português (Brasil)</a> · <a href="./README.ru.md">Русский</a>
</p>

<p>
  <a href="https://github.com/magky-ai/magky/actions/workflows/coverage.workflow.yml"><img src="https://github.com/magky-ai/magky/actions/workflows/coverage.workflow.yml/badge.svg" alt="CI Status" /></a>
  <a href="../../LICENSE"><img src="https://img.shields.io/badge/license-MIT-3B82F6?style=flat-square" alt="MIT License" /></a>
  <a href="../../extension/README.md"><img src="https://img.shields.io/badge/Chrome-MV3-06B6D4?style=flat-square&logo=googlechrome&logoColor=white" alt="Chrome MV3" /></a>
  <a href="https://www.typescriptlang.org/"><img src="https://img.shields.io/badge/TypeScript-5.9-2563EB?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript 5.9" /></a>
</p>

</div>

---

## 为什么选择 Magky？

普通的浏览器侧栏 AI 只能被动阅读和总结网页文字，而传统的油猴扩展只能跑孤立的静态 JS 脚本。Magky **以浏览器扩展为核心**，打通了**自然语言聊天操控**、**Skill + 探针脚本主动触发**与**后台服务双向同步**的完整闭环：

- **随时聊天操控网页（`⌘J`）** — 通过零样式冲突的页内悬浮小药丸或 Chrome 原生侧边栏唤起 **Kiki**，实时读取结构化 DOM 并调用脚本注册的 **WebMCP 工具**（`GME_registerWebMcpTool`）。
- **Skill + 探针脚本主动感知提醒（把日常能力自动扩展到新网站，0 Token 运行）** — 不必在每个新网站重复输提示词：用一份能力套件（`*.skill.md` + 轻量 `probe.ts`，例如「智能视频章节导览」），当你进入尚未适配的网站（如 YouTube）时，**Kiki 悬浮小药丸会主动弹出提醒询问是否支持该网站**；点击确认后自动生成该站点的专属 TypeScript 脚本（如 `video-chapter-notes.youtube.com.ts`），后续访问全程 **0 模型 Token 消耗**。
- **插件单机可用，接入服务即可跨端同步** — 扩展内置完整编辑器与本地编译运行时，不绑服务端也能直接玩；接入自建或云端服务后，即可集中管理脚本与 Skill、共享团队 Demo 能力并与 GitHub / 外部编码 Agent 双向同步。

---

## 核心特性（从插件交互、主动触发到后台管理与双向同步）

### 1. 聊天交互优先：从页内悬浮小药丸（`⌘J`）直接解决问题，无缝展开至 Chrome 原生侧边栏

在任意网页按下 `⌘J`（`Ctrl+J`），即可从轻量的**页内悬浮小药丸**直接让 **Kiki** 处理当前网页任务（例如自动调用页面 **WebMCP 工具**高亮高增长区域并一键导出 CSV 报表），随后可一键无缝展开至右侧 **Chrome 原生侧边栏**继续深度多轮对话；启动本地浏览器模型时配备**实时下载与冷启动进度条**。

<p><img src="./demos/01-chat-pill-and-sidepanel.gif" alt="从页内 Kiki 悬浮小药丸直接解决页面任务并无缝展开至 Chrome 原生侧边栏" width="880" /></p>

### 2. 主动互动（核心亮点）：能力套件 + 小药丸主动提醒适配新网站（如 YouTube 智能视频章节）

先装好一套由 `skill.md` 与 `probe.ts` 组成的能力套件（如 `📁 video-chapter-notes` 智能视频章节笔记）：在已支持的网站 `0ms` 直接运行；当你打开尚未适配的 **YouTube** 视频页时，探针会迅速通过**页内 Kiki 悬浮小药丸主动提醒「是否需要支持该网站？」**。点击确认后，Kiki 自动分析播放器结构并生成挂载 YouTube 专属智能章节面板（`video-chapter-notes.youtube.com.ts`），此后每次看视频均 **0 Token 自动生效**。

<p><img src="./demos/02-proactive-video-skill-wake.gif" alt="进入 YouTube 时小药丸主动提醒支持该网站并自动生成智能视频章节能力" width="880" /></p>

### 3. 插件本地能力中心：能力套件分组、交互式安全开关与内置 TS 5.9 编辑器

所有能力在 Chrome MV3 扩展管理页（`admin.html`）一目了然：自动将关联的 `skill.md`、全局探针 `probe.ts` 与生成的站点适配脚本（如 `youtube.com.ts`）聚合为 **`📁 video-chapter-notes` 能力套件**；提供显式的**安装 / 启用 / 自动更新**三态开关（服务端新同步下来的脚本默认绝不静默开启）；随时点击编辑即可在扩展内置的 **TypeScript 5.9 代码编辑器**中修改源码，并配有本地 **AES-256-GCM + 2FA TOTP 保险箱**。

<p><img src="./demos/03-extension-capabilities-and-editor.gif" alt="Chrome 扩展能力套件分组、三态安全开关与内置 TypeScript 5.9 编辑器" width="880" /></p>

### 4. 后台服务管理：Web 工作台脚本 / Skill 集中编排与 Studio Agent

配套的 Magky 服务端提供全屏 **Web Studio IDE**（`/editor`），与扩展共享完全一致的 CodeMirror 6 + TypeScript 5.9 Web Worker 语言服务（内置 `GM_*` 与 `GME_*` 类型提示）。在后台集中管理个人或团队的 `.ts` 脚本、`*.skill.md` 技能手册、网址匹配规则与多模型加密网关，并随时唤起右侧 **Kiki 工作台智能体**协同编写与自动修复。

<p><img src="./demos/04-server-studio-scripts-and-skills.gif" alt="后台 Web Studio IDE — 脚本与 Skill 集中管理及 Kiki 协同编排" width="880" /></p>

### 5. 插件 ⇄ 服务端（及 GitHub / HTTP MCP）双向同步闭环

真正打通插件与后台服务的双向流转：在 **Web 服务端**编写更新脚本与 Skill（支持 `/settings/git` 绑定 **GitHub 仓库双向版本同步**，或通过 `/api/mcp` 让 **Cursor**、**Claude Code**、**Antigravity** 远程编辑校验），亦可在**个人模式（Personal）**下由插件端 Kiki 生成脚本回推服务端；切换回 **Chrome 扩展**一键同步即可 OTA 拉取最新能力版本并按需开启。

<p><img src="./demos/05-bidirectional-extension-server-sync.gif" alt="Magky 服务端、GitHub 仓库与 Chrome 扩展之间的双向能力同步" width="880" /></p>

---

### Bring Your Own AI — 自由接入你的本地与云端模型

- **浏览器内置 AI（Browser Built-in AI）** — 免 API Key 调用 W3C `LanguageModel`（Chrome Gemini Nano、Edge AI），侧边栏、悬浮小药丸与首页均配备下载与冷启动进度条。
- **浏览器离线推理（WebGPU / WASM ONNX）** — 在独立 Web Worker 中离线运行 `Qwen3.5`、`LFM2.5` 等开源轻量模型。
- **本机推理服务** — 原生支持 **Ollama**、**LM Studio** 与 **llama.cpp**。
- **云端与 OpenAI 兼容网关** — 支持 Google Gemini、OpenAI、DeepSeek 及任意 OpenAPI 兼容接口（密钥采用 AES-256-GCM 加密存储）。
- **远程 HTTP MCP 与 OpenAPI REST** — 签发最小权限 `mm_...` 令牌，通过 `/api/mcp` 与 `/api/v1` 向外部编码 Agent 开放工作区能力。

---

## 插件与服务端运行模式

| 模式                          | 工作方式                                            | 适用场景                                                                               |
| ----------------------------- | --------------------------------------------------- | -------------------------------------------------------------------------------------- |
| **插件纯本地模式**            | `chrome.storage.local` + 浏览器内置 TS 5.9 编译器   | 无需部署任何服务端，装好扩展即可在 Chrome / Edge / Brave / Arc 内离线写脚本与玩转 Kiki |
| **Docker + 本地 SQLite 服务** | 自托管容器（`localhost:7272`）+ `magky_data` 数据卷 | 零第三方云数据库依赖，适合本机或内网 NAS / VPS 搭建完全私有的个人同步工作台            |
| **Vercel + Turso + GitHub**   | 云端服务 + GitHub OAuth 双向仓库同步                | 跨设备个人读写同步，或搭建只读共享基础 Skill 的**团队 / 公开 Demo 服务**               |

---

## 第一步：安装 Chrome MV3 浏览器扩展

1. **下载并解压** — 前往 [`https://magky.vercel.app/#extension`](https://magky.vercel.app/#extension) 下载最新扩展 `.zip`（或本地执行 `pnpm pack:extension`）并解压。
2. **开启开发者模式** — 在 Chrome、Edge、Arc 或 Brave 打开 `chrome://extensions`，开启右上角 **开发者模式**。
3. **加载已解压的扩展程序** — 点击左上角 **加载已解压的扩展程序**，选择解压后的目录。
4. **即刻使用或绑定工作台** — 可直接离线用内置编辑器和 Kiki 创作本地脚本，也可在 `#servers` 接入官方 Demo 库 `https://magky.vercel.app` 或你的私有服务。

---

## 第二步：私有部署配套服务端（可选）

### 方式一：Docker + 本地 SQLite（一条命令启动，无需云数据库）

```bash
git clone https://github.com/magky-ai/magky.git
cd magky && cp .env.example .env
docker compose up -d --build
```

访问 [http://localhost:7272](http://localhost:7272)（首次访问 `/setup` 初始化管理员账号），所有脚本、Skill 与加密配置自动持久化在本地 `magky_data` 数据卷中。

### 方式二：一键部署至个人 Vercel

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fmagky-ai%2Fmagky)

参照 [`.env.example`](../../.env.example) 配置 `TURSO_DATABASE_URL`、`TURSO_AUTH_TOKEN`、`JWT_SECRET` 与 `SETTINGS_ENCRYPTION_KEY`，按需在 `/admin/git` 绑定 GitHub 仓库实现双向同步。

### 方式三：本地源码开发（`Node.js ≥ 22` & `pnpm`）

```bash
git clone https://github.com/magky-ai/magky.git
cd magky && cp .env.example .env
pnpm install
pnpm dev
```

<details>
<summary>常用本地开发、扩展打包、商店素材生成与测试命令</summary>

| 命令                        | 说明                                                                        |
| --------------------------- | --------------------------------------------------------------------------- |
| `pnpm dev`                  | 同时启动 Next.js 工作台（`:7272`）、注入样式监听、Preset 构建与扩展开发监听 |
| `pnpm build`                | 构建 Explorer 库、打包 Chrome 扩展 ZIP 并执行 Next.js 生产构建              |
| `pnpm pack:extension`       | 构建并打包 `public/downloads/magickmonkey-chrome-extension.zip`             |
| `pnpm pack:extension:store` | 构建并通过 Chrome Web Store 合规审计（`verify-store-bundle.mjs`）           |
| `pnpm build:store:assets`   | 一键重新生成符合 Chrome 商店规范的 24-bit RGB 宣传图与 `1280×800` 截图      |
| `pnpm ok`                   | 一键执行 Prettier 格式化、ESLint、全仓 TypeScript 类型检查与 Jest 单元测试  |
| `pnpm check:all`            | 校验 10 语言 i18n 词条完整性与 Agent 安全护栏规则                           |

</details>

---

## 文档索引

- [环境变量配置模板（`.env.example`）](../../.env.example) — 核心密钥、本地 SQLite / Turso、GitHub OAuth 与局域网 SSRF 配置说明。
- [AI 与 HTTP MCP 集成指南](../../public/docs/scripts-ai-skill.md) — 通过 REST v1 与 HTTP MCP 接入 Cursor、Claude Code 等外部编码智能体。
- [页内 WebMCP 工具开发手册](../../public/docs/gme-webmcp-skill.md) — 在脚本中使用 `GME_registerWebMcpTool` 为 Kiki（`⌘J`）暴露结构化页面工具。
- [OpenAPI 与函数调用 Schema](../../public/docs/scripts-function-tools.json) — 面向外部 Agent 运行时的标准工具定义 JSON。

## 参与贡献与开源协议

欢迎提交 Issue 与 Pull Request（提交前请运行 `pnpm ok`）。本项目基于 [MIT License](../../LICENSE) 开源发布。
