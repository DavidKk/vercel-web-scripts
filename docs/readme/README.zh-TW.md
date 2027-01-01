<div align="center">

<img src="../../public/logo.svg" alt="Magky Logo" width="104" height="104" />

# Magky

**以 Chrome 擴充功能為核心的主動式 AI Skill、TypeScript 網頁腳本與小精靈 Kiki（`⌘J`）——配套可自託管雙向同步服務。**

在任意網頁按 `⌘J`（`Ctrl+J`）透過懸浮小藥丸或 Chrome 原生側邊欄與 **Kiki** 對話解決頁面問題；藉由 **Skill + 探針腳本主動感知機制** 在造訪新網站（如 YouTube 影片頁）時透過小藥丸主動提醒是否支援該網站，並一鍵產生零 Token 專屬腳本；在 **Chrome MV3 擴充功能**、**私有 Web 工作台服務**、**GitHub 儲存庫**與外部 **HTTP MCP** 編碼智慧體之間雙向無縫同步。

**Chrome MV3 擴充功能核心優先 · 主動式 Skill + 腳本觸發 · 配套同步服務 · 開源自託管**

<p>
  <a href="https://magky.vercel.app/#extension"><strong>安裝瀏覽器擴充功能</strong></a>
  &nbsp;·&nbsp;
  <a href="https://magky.vercel.app"><strong>線上體驗工作台</strong></a>
  &nbsp;·&nbsp;
  <a href="https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fmagky-ai%2Fmagky"><strong>一鍵部署伺服器至 Vercel</strong></a>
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

## 為什麼選擇 Magky？

一般的瀏覽器側欄 AI 只能被動閱讀與摘要文字，而傳統腳本管理器只能執行孤立的靜態 JS 片段。Magky **以瀏覽器擴充功能為核心**，串聯起**自然語言對話操控**、**Skill + 探針腳本主動觸發**與**後台服務雙向同步**的完整閉環：

- **隨時對話操控網頁（`⌘J`）** — 透過零樣式衝突的頁內懸浮小藥丸或 Chrome 原生側邊欄喚起 **Kiki**，即時讀取結構化 DOM 並呼叫腳本註冊的 **WebMCP 工具**（`GME_registerWebMcpTool`）。
- **Skill + 探針腳本主動提醒適配（將日常能力擴展至新網站，0 Token 執行）** — 用一份能力套件（`*.skill.md` + 輕量 `probe.ts`，例如「智慧影片章節導覽」），造訪尚未支援的新網站（如 YouTube）時，**Kiki 懸浮小藥丸會主動提醒詢問是否支援該網站**；確認後立即產生該網站的專屬 TypeScript 腳本（`video-chapter-notes.youtube.com.ts`），後續造訪全程 **0 模型 Token 消耗**。
- **擴充功能單機可用，接入服務即可跨端同步** — 擴充功能內建完整編輯器與本地編譯執行環境，不綁伺服器也能直接運作；接入自建或雲端服務後即可集中管理腳本與 Skill、共享團隊 Demo 能力並與 GitHub / 外部編碼 Agent 雙向同步。

---

## 核心特性（從擴充功能互動、主動觸發到後台管理與雙向同步）

### 1. 聊天互動優先：從頁內懸浮小藥丸（`⌘J`）直接解決問題，無縫展開至 Chrome 原生側邊欄

在任意網頁按下 `⌘J`（`Ctrl+J`），即可從**頁內懸浮小藥丸**直接讓 **Kiki** 呼叫 **WebMCP 工具**處理當前頁面任務（如高亮高成長區域並匯出 CSV 報表），再一鍵無縫展開至右側 **Chrome 原生側邊欄**延續對話；啟動本地瀏覽器模型時具備**即時下載與冷啟動進度條**。

<p><img src="./demos/01-chat-pill-and-sidepanel.gif" alt="從頁內 Kiki 懸浮小藥丸解決任務並展開至 Chrome 原生側邊欄" width="880" /></p>

### 2. 主動互動（核心亮點）：能力套件 + 小藥丸主動提醒支援新網站（如 YouTube 智慧影片章節）

安裝包含 `skill.md` 與 `probe.ts` 的能力套件（`📁 video-chapter-notes`）後，造訪尚未適配的 **YouTube** 影片頁時，探針會迅速透過**頁內 Kiki 懸浮小藥丸主動彈出提醒：「是否支援此網站？」**。點擊確認後，Kiki 自動解析播放器並產生掛載 YouTube 智慧章節面板（`video-chapter-notes.youtube.com.ts`），後續造訪皆以 **0 Token 自動運作**。

<p><img src="./demos/02-proactive-video-skill-wake.gif" alt="造訪 YouTube 時小藥丸主動提醒支援該網站並自動產生智慧影片章節" width="880" /></p>

### 3. 擴充功能本地能力中心：能力套件分組、互動式安全開關與內建 TS 5.9 編輯器

在 Chrome MV3 擴充功能管理頁（`admin.html`）集中檢視 **`📁 video-chapter-notes` 能力套件**（聚合 `skill.md`、全域探針 `probe.ts` 與 `youtube.com.ts` 站點腳本）；提供明確的**安裝 / 啟用 / 自動更新**三態開關（伺服器新同步下來的腳本預設絕不靜默開啟）；點擊編輯即可開啟 **TypeScript 5.9 內建程式碼編輯器**，並內建本地 **AES-256-GCM + 2FA TOTP 保險箱**。

<p><img src="./demos/03-extension-capabilities-and-editor.gif" alt="Chrome 擴充功能能力套件分組、三態安全開關與內建 TypeScript 5.9 編輯器" width="880" /></p>

### 4. 後台服務管理：Web 工作台腳本 / Skill 集中編排與 Studio Agent

配套的 Magky 伺服器提供全螢幕 **Web Studio IDE**（`/editor`），與擴充功能共用一致的 CodeMirror 6 + TypeScript 5.9 Web Worker 語言服務（內建 `GM_*` 與 `GME_*` 型別提示）。在後台集中維護 `.ts` 腳本、`*.skill.md` 技能手冊、網址規則與多模型加密閘道，並與右側 **Kiki 工作台智慧體**協同編寫。

<p><img src="./demos/04-server-studio-scripts-and-skills.gif" alt="後台 Web Studio IDE — 腳本與 Skill 集中管理及 Kiki 協同編排" width="880" /></p>

### 5. 擴充功能 ⇄ 伺服器（及 GitHub / HTTP MCP）雙向同步閉環

打通擴充功能與後台服務的雙向流轉：在 **Web 伺服器**更新腳本與 Skill（支援 `/settings/git` 綁定 **GitHub 儲存庫雙向同步**，或透過 `/api/mcp` 讓 **Cursor**、**Claude Code**、**Antigravity** 遠端編輯驗證），亦可在**個人模式（Personal）**下由擴充功能回推伺服器；切換回 **Chrome 擴充功能**一鍵同步即可 OTA 拉取最新能力並按需啟用。

<p><img src="./demos/05-bidirectional-extension-server-sync.gif" alt="Magky 伺服器、GitHub 儲存庫與 Chrome 擴充功能之間的雙向能力同步" width="880" /></p>

---

### Bring Your Own AI — 自由接入本地與雲端模型

- **瀏覽器內建 AI（Browser Built-in AI）** — 免 API Key 呼叫 W3C `LanguageModel`（Chrome Gemini Nano、Edge AI），側邊欄、懸浮小藥丸與首頁皆內建下載與冷啟動進度條。
- **瀏覽器離線推論（WebGPU / WASM ONNX）** — 於獨立 Web Worker 離線執行 `Qwen3.5`、`LFM2.5`。
- **本機推論服務** — 原生支援 **Ollama**、**LM Studio** 與 **llama.cpp**。
- **雲端與 OpenAI 相容閘道** — 支援 Google Gemini、OpenAI、DeepSeek 及自訂 OpenAPI 端點（金鑰以 AES-256-GCM 加密儲存）。
- **遠端 HTTP MCP 與 OpenAPI REST** — 簽發最小權限 `mm_...` 權杖，透過 `/api/mcp` 與 `/api/v1` 向外部編碼 Agent 開放能力。

---

## 第一步：安裝 Chrome MV3 瀏覽器擴充功能

1. **下載並解壓縮** — 前往 [`https://magky.vercel.app/#extension`](https://magky.vercel.app/#extension) 下載最新擴充功能 `.zip`（或本地執行 `pnpm pack:extension`）並解壓縮。
2. **開啟開發人員模式** — 於 Chrome、Edge、Arc 或 Brave 開啟 `chrome://extensions`，開啟右上角 **開發人員模式**。
3. **載入未封裝項目** — 點擊 **載入未封裝項目**，選擇解壓縮後的資料夾。
4. **即刻使用或綁定工作台** — 可直接離線創作本地腳本，亦可於 `#servers` 接入官方 Demo `https://magky.vercel.app` 或你的私有伺服器。

---

## 第二步：私有部署配套伺服器（可選）

```bash
git clone https://github.com/magky-ai/magky.git
cd magky && cp .env.example .env
docker compose up -d --build
```

啟動後造訪 [http://localhost:7272](http://localhost:7272)（首次開啟 `/setup` 初始化管理員帳號），或點擊上方按鈕一鍵部署至個人 Vercel（參照 [`.env.example`](../../.env.example)）。

---

## 文件索引與授權條款

- [`.env.example` 設定範本](../../.env.example) · [AI 與 HTTP MCP 整合指南](../../public/docs/scripts-ai-skill.md) · [頁內 WebMCP 工具手冊](../../public/docs/gme-webmcp-skill.md) · [OpenAPI Tools Schema](../../public/docs/scripts-function-tools.json)
- 依據 [MIT License](../../LICENSE) 開源發佈。
