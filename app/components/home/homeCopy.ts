import type { Locale } from '@/shared/i18n'

/** Structured copy deck for the Magky homepage across all 10 locales. */
export interface HomeCopyDeck {
  /** Navigation labels. */
  nav: {
    features: string
    extension: string
    pipeline: string
    deploy: string
    openWorkspace: string
  }
  /** Hero section text and interactive 3D Kiki labels. */
  hero: {
    eyebrow: string
    titleLead: string
    titleAccent: string
    subtitle: string
    primaryCta: string
    extensionCta: string
    secondaryCta: string
    vercelCta: string
    highlights: readonly [string, string, string]
    kikiIdleLabel: string
    kikiWorkingLabel: string
    kikiHint: string
    chipAsk: string
    chipRuntime: string
    chipMcp: string
    nanoChat: {
      readyBadge: string
      introText: string
      quickPrompts: readonly [string, string, string]
      placeholder: string
      sendLabel: string
      stopLabel: string
      activateCta: string
      preparingLabel: string
      coldStartLabel: string
      thinkingLabel: string
      errorLabel: string
    }
  }
  /** Three core product pillars. */
  pillarsSection: {
    eyebrow: string
    title: string
    subtitle: string
    cards: readonly [
      {
        title: string
        badge: string
        summary: string
        bullets: readonly string[]
      },
      {
        title: string
        badge: string
        summary: string
        bullets: readonly string[]
      },
      {
        title: string
        badge: string
        summary: string
        bullets: readonly string[]
      },
    ]
  }
  /** Chrome extension download & 4-step installation guide. */
  extension: {
    eyebrow: string
    title: string
    subtitle: string
    downloadCta: string
    storeComingSoon: string
    copyUrlLabel: string
    copiedUrlLabel: string
    steps: readonly [{ title: string; body: string }, { title: string; body: string }, { title: string; body: string }, { title: string; body: string }]
    tip: string
  }
  /** End-to-end runtime pipeline strip. */
  pipeline: {
    eyebrow: string
    title: string
    subtitle: string
    steps: ReadonlyArray<{ label: string; detail: string }>
  }
  /** Self-hosting & deployment section. */
  deploy: {
    eyebrow: string
    title: string
    subtitle: string
    tabDocker: string
    tabVercel: string
    dockerTitle: string
    dockerDesc: string
    dockerBadge: string
    vercelTitle: string
    vercelDesc: string
    vercelButton: string
    copyLabel: string
    copiedLabel: string
    notes: readonly [{ title: string; body: string }, { title: string; body: string }, { title: string; body: string }]
    links: {
      envExample: string
      deployGuide: string
      sourceCode: string
    }
  }
  /** Footer strings. */
  footer: {
    tagline: string
    deployGuide: string
    aiSkillDoc: string
    webmcpSkillDoc: string
    toolsJson: string
  }
}

const EN_COPY: HomeCopyDeck = {
  nav: {
    features: 'Capabilities',
    extension: 'Extension',
    pipeline: 'Architecture',
    deploy: 'Self-Host',
    openWorkspace: 'Open Workspace',
  },
  hero: {
    eyebrow: 'Scripts · Skills · WebMCP Agent',
    titleLead: 'Give every webpage',
    titleAccent: 'your scripts, Skills & Kiki.',
    subtitle: 'Run proactive AI Skills, typed TypeScript userscripts, and live WebMCP page tools in Chrome — backed by your own sync studio.',
    primaryCta: 'Open Workspace',
    extensionCta: 'Install Extension',
    secondaryCta: 'Self-Host',
    vercelCta: 'Deploy on Vercel',
    highlights: ['Proactive Skills & WebMCP', 'TypeScript 5.9 Studio IDE', 'Docker SQLite or Vercel Sync'],
    kikiIdleLabel: 'Idle',
    kikiWorkingLabel: 'Working',
    kikiHint: 'Move cursor — Kiki follows in 3D · Click to squish',
    chipAsk: 'Ask Kiki',
    chipRuntime: 'TS 5.9 Runtime',
    chipMcp: 'Live WebMCP',
    nanoChat: {
      readyBadge: 'Local AI Ready',
      introText: 'Hi, I’m Kiki! Running locally in your browser—ask me about Magky:',
      quickPrompts: ['What is Magky?', 'How does it beat sidebar AI?', 'How to install & self-host?'],
      placeholder: 'Chat with Kiki via your local model…',
      sendLabel: 'Send',
      stopLabel: 'Stop',
      activateCta: 'Enable built-in local AI chat',
      preparingLabel: 'Downloading local AI model',
      coldStartLabel: 'First-run cold start: loading browser model…',
      thinkingLabel: 'Kiki is thinking…',
      errorLabel: 'Local model could not respond right now.',
    },
  },
  pillarsSection: {
    eyebrow: 'Capabilities',
    title: 'Three surfaces, one private library',
    subtitle: 'Full ownership of your scripts, Skills, and model keys—locally via Docker or synced with GitHub and Turso.',
    cards: [
      {
        title: 'Kiki In-Page & Side Panel Agent',
        badge: 'WebMCP & Skills',
        summary: 'Solve live page tasks via the Floating Pill or Chrome Side Panel, and let proactive Skill probes materialize zero-token site adapters.',
        bullets: [
          'Isolated Shadow DOM pill & native Side Panel',
          'Proactive Skill + Probe site adaptation',
          'Typed in-page WebMCP tool execution',
          'Local browser AI or your own model keys',
        ],
      },
      {
        title: 'TypeScript 5.9 Studio IDE',
        badge: 'Web & Extension',
        summary: 'Author .ts, .js, and .skill.md files with full IntelliSense—shared identically across Web and Extension.',
        bullets: ['CodeMirror 6 + TS 5.9 Web Worker', 'Built-in GM_* and GME_* typings', 'Domain match rules & instant compile', 'Personal read-write or Team Demo mode'],
      },
      {
        title: 'OTA Sync & Remote MCP',
        badge: 'Self-Hosted',
        summary: 'Deliver compiled modules OTA to Chrome while external agents like Cursor or Claude Code edit via HTTP MCP.',
        bullets: ['1-command Docker with local SQLite', 'Vercel deploy + Turso & GitHub sync', 'Explicit per-script install & enable', 'Authenticated HTTP MCP & REST API'],
      },
    ],
  },
  extension: {
    eyebrow: 'Browser Extension',
    title: 'Install in 4 quick steps',
    subtitle: 'Download the OTA extension package, load it in any Chromium browser, and pair with the Demo or your own server.',
    downloadCta: 'Download Extension ZIP',
    storeComingSoon: 'Chrome Web Store · Coming Soon',
    copyUrlLabel: 'Copy',
    copiedUrlLabel: 'Copied',
    steps: [
      {
        title: 'Download & Unzip',
        body: 'Download the extension ZIP above and extract it to a permanent local folder.',
      },
      {
        title: 'Developer Mode',
        body: 'Open chrome://extensions and enable Developer mode in the top-right corner.',
      },
      {
        title: 'Load Unpacked',
        body: 'Click Load unpacked to select the folder. On Chrome 138+, enable Allow User Scripts in details.',
      },
      {
        title: 'Pair Workspace or Run Offline',
        body: 'Author scripts locally right away, or connect the Official Demo and your own sync server in Servers.',
      },
    ],
    tip: 'Keep the extracted folder on disk—future script and Skill updates sync automatically via OTA.',
  },
  pipeline: {
    eyebrow: 'Architecture',
    title: 'From workspace source to live page execution',
    subtitle: 'Clean separation between authoring, OTA delivery, and isolated runtime execution.',
    steps: [
      { label: 'Workspace Store', detail: 'Local SQLite or Turso + GitHub' },
      { label: 'Studio IDE / MCP', detail: 'Editor, Kiki, or external AI' },
      { label: 'Esbuild & Manifest', detail: 'Bundling + SHA-256 OTA manifest' },
      { label: 'Chrome MV3 Shell', detail: 'URL rules & GM/GME bridge' },
      { label: 'Live Page & Kiki', detail: 'Floating Pill, Side Panel & WebMCP' },
    ],
  },
  deploy: {
    eyebrow: 'Open Source · Self-Hosted',
    title: 'Run locally with Docker or deploy on Vercel',
    subtitle: 'Start a zero-cloud SQLite container in seconds, or deploy globally on Vercel with Turso and GitHub.',
    tabDocker: 'Docker + Local SQLite',
    tabVercel: 'Vercel + Cloud Sync',
    dockerTitle: 'Zero-cloud local container',
    dockerDesc: 'Stores scripts, Skills, and encrypted settings in a local SQLite volume on port 7272—no cloud DB needed.',
    dockerBadge: 'Zero cloud DB',
    vercelTitle: 'Serverless global workspace',
    vercelDesc: 'Deploys to your Vercel account. Pair with Turso and bind a GitHub repo in Admin → Git for version sync.',
    vercelButton: 'Deploy with Vercel',
    copyLabel: 'Copy',
    copiedLabel: 'Copied',
    notes: [
      {
        title: 'Your infrastructure',
        body: 'Runs in your own Docker container or Vercel account—never a shared cloud.',
      },
      {
        title: 'Encrypted credentials',
        body: 'Admin tokens and AI provider keys stay encrypted inside your own instance.',
      },
      {
        title: 'Personal or Team Demo',
        body: 'Use Personal mode for full editing or Team mode for curated read-only sharing.',
      },
    ],
    links: {
      envExample: '.env.example',
      deployGuide: 'Deploy Guide',
      sourceCode: 'GitHub Repo',
    },
  },
  footer: {
    tagline: 'Open-source script, Skill & Kiki WebMCP workspace · MIT License',
    deployGuide: 'Deploy Guide',
    aiSkillDoc: 'AI Skill Doc',
    webmcpSkillDoc: 'WebMCP Spec',
    toolsJson: 'Tools JSON',
  },
}
const ZH_CN_COPY: HomeCopyDeck = {
  nav: {
    features: '核心能力',
    extension: '安装插件',
    pipeline: '运行架构',
    deploy: '私有部署',
    openWorkspace: '进入工作台',
  },
  hero: {
    eyebrow: '浏览器脚本 · Skill · WebMCP 灵体',
    titleLead: '让每一个网页，',
    titleAccent: '拥有你的脚本、技能与 Kiki。',
    subtitle: '在 Chrome 中运行主动式 AI Skill、TypeScript 5.9 网页脚本与实时 WebMCP 页面工具，配套可自托管双向同步工作台。',
    primaryCta: '进入工作台',
    extensionCta: '安装插件',
    secondaryCta: '私有部署',
    vercelCta: '部署到 Vercel',
    highlights: ['主动式 Skill 与 WebMCP', 'TS 5.9 双端同源编辑器', 'Docker 本地库 / Vercel 云同步'],
    kikiIdleLabel: '待机 · Idle',
    kikiWorkingLabel: '施法 · Working',
    kikiHint: '移动鼠标 — Kiki 3D 跟随注视 · 点击触发 Q 弹互动',
    chipAsk: '召唤 Kiki',
    chipRuntime: 'TS 5.9 运行时',
    chipMcp: '实时 WebMCP',
    nanoChat: {
      readyBadge: '本地模型已就绪',
      introText: '嗨，我是 Kiki！正用你的本地模型运行，点一下或直接问我项目信息：',
      quickPrompts: ['Magky 是什么？', '和普通侧栏 AI 有何区别？', '怎么安装插件和私有部署？'],
      placeholder: '已检测到本地模型，直接和 Kiki 聊聊…',
      sendLabel: '发送',
      stopLabel: '停止',
      activateCta: '激活浏览器内置本地模型与 Kiki 对话',
      preparingLabel: '正在下载浏览器模型',
      coldStartLabel: '首次冷启动，正在加载浏览器模型…',
      thinkingLabel: 'Kiki 正在思考…',
      errorLabel: '本地模型暂时无法响应，请稍后再试。',
    },
  },
  pillarsSection: {
    eyebrow: '核心能力',
    title: '三大终端表面，同一套私有能力库',
    subtitle: '脚本源码、Skill 与模型密钥完全由你掌控，支持本地 Docker 或 GitHub 云端同步。',
    cards: [
      {
        title: 'Kiki 页内浮球与侧边栏智能体',
        badge: 'WebMCP & Skills',
        summary: '通过悬浮小药丸或 Chrome 原生侧边栏直接调用页面 WebMCP 工具，并借助主动探针为新网站生成零 Token 专属脚本。',
        bullets: ['零冲突 Shadow DOM 悬浮胶囊与原生侧栏', 'Skill + 探针主动提醒并适配新网站', '直接执行结构化页面 WebMCP 工具', '支持浏览器本地模型与自有云端密钥'],
      },
      {
        title: 'TypeScript 5.9 编辑器',
        badge: 'Web & 插件同源',
        summary: 'Web 工作台与插件内页共享同一套 CodeMirror 6 + TS 5.9 语言服务，开箱即享完整类型提示。',
        bullets: ['内置 GM_* 与 GME_* 完整类型补全', '统一管理 .ts、.js 脚本与 .skill.md', '细粒度域名规则与保存即时编译', '支持个人读写与团队 Demo 模式'],
      },
      {
        title: 'OTA 下发与远程 MCP',
        badge: '开源自托管',
        summary: '编译产物通过增量清单 OTA 同步至浏览器，同时支持 Cursor、Claude Code 通过 HTTP MCP 远程协作。',
        bullets: ['Docker 一键启动（内置本地 SQLite）', 'Vercel 部署 + Turso & GitHub 同步', '新脚本需显式确认安装开启，更安全', '内置鉴权 HTTP MCP 与 OpenAPI 接口'],
      },
    ],
  },
  extension: {
    eyebrow: 'Chrome MV3 扩展',
    title: '4 步安装并接入浏览器插件',
    subtitle: '下载当前站点的 OTA 扩展包，加载至任意 Chromium 浏览器，即可体验官方 Demo 或连接私有服务。',
    downloadCta: '下载 Chrome 扩展 ZIP',
    storeComingSoon: 'Chrome 应用商店 · 审核上架中',
    copyUrlLabel: '复制',
    copiedUrlLabel: '已复制',
    steps: [
      {
        title: '下载并解压',
        body: '下载右上方扩展 ZIP 包，解压到本地固定文件夹（使用期间请勿删除）。',
      },
      {
        title: '开启开发者模式',
        body: '打开浏览器扩展管理页，开启右上角的「开发者模式」开关。',
      },
      {
        title: '加载解压目录',
        body: '点击「加载已解压的扩展程序」选中目录；Chrome 138+ 请在详情页开启「允许用户脚本」。',
      },
      {
        title: '离线即用或接入同步服务',
        body: '可直接在扩展内离线编写脚本，也可在「服务器」页一键接入官方 Demo 或私有工作台。',
      },
    ],
    tip: '提示：首次加载后，后续所有脚本与 Skill 更新均通过 OTA 自动同步，无需重复重装插件。',
  },
  pipeline: {
    eyebrow: '运行架构',
    title: '从源码存储到网页注入的清晰闭环',
    subtitle: '存储、编译、扩展沙箱与页面运行时严格解耦，轻量且安全。',
    steps: [
      { label: '私有存储层', detail: '本地 SQLite 或 Turso + GitHub' },
      { label: '编辑器 / MCP', detail: '人工编写、Kiki 或外部 Agent' },
      { label: '编译与清单', detail: 'Esbuild 打包 + SHA-256 清单' },
      { label: 'Chrome MV3 扩展', detail: 'URL 规则匹配与 GM/GME 桥接' },
      { label: '页面与 Kiki', detail: '悬浮小药丸、侧边栏与 WebMCP' },
    ],
  },
  deploy: {
    eyebrow: '100% 开源 · 自主可控',
    title: '本地 Docker 一键启动，或部署至 Vercel',
    subtitle: '无需绑定第三方云平台：本地一条命令启动自带 SQLite 的容器，也可部署至个人 Vercel 并同步 GitHub。',
    tabDocker: 'Docker + 本地 SQLite',
    tabVercel: 'Vercel + 云端同步',
    dockerTitle: '零云端本地容器部署',
    dockerDesc: '所有脚本、Skill 与加密配置默认持久化至本地 SQLite 数据卷（端口 7272），无需任何云数据库。',
    dockerBadge: '零外部云依赖',
    vercelTitle: 'Serverless 全球工作台',
    vercelDesc: '克隆至你的个人 Vercel 账号，配合 Turso 并在管理后台绑定 GitHub 仓库即可实现多端版本同步。',
    vercelButton: '部署到 Vercel',
    copyLabel: '复制命令',
    copiedLabel: '已复制',
    notes: [
      {
        title: '自有基础设施',
        body: '运行在你的本地 Docker 或个人 Vercel 实例，不经过任何共享云端。',
      },
      {
        title: '密钥加密托管',
        body: '管理员凭据、JWT 与 AI 模型密钥均在自有实例内加密隔离保存。',
      },
      {
        title: '个人 / 团队双模式',
        body: '个人模式支持插件端直接读写，团队模式适合对外安全分发精选 Demo。',
      },
    ],
    links: {
      envExample: '.env.example 示例',
      deployGuide: '部署文档',
      sourceCode: 'GitHub 仓库',
    },
  },
  footer: {
    tagline: '开源浏览器脚本、Skill 与 Kiki WebMCP 工作台 · MIT 协议',
    deployGuide: '部署指南',
    aiSkillDoc: 'AI Skill 文档',
    webmcpSkillDoc: 'WebMCP 规范',
    toolsJson: 'Tools JSON',
  },
}
const ZH_TW_COPY: HomeCopyDeck = {
  nav: {
    features: '核心能力',
    extension: '安裝擴充',
    pipeline: '運行架構',
    deploy: '私有部署',
    openWorkspace: '進入工作台',
  },
  hero: {
    eyebrow: '瀏覽器腳本 · Skill · WebMCP 靈體',
    titleLead: '讓每一個網頁，',
    titleAccent: '擁有你的腳本、技能與 Kiki。',
    subtitle: '在 Chrome 中執行主動式 AI Skill、TypeScript 5.9 網頁腳本與即時 WebMCP 頁面工具，配套可自託管雙向同步工作台。',
    primaryCta: '進入工作台',
    extensionCta: '安裝擴充',
    secondaryCta: '私有部署',
    vercelCta: '部署到 Vercel',
    highlights: ['主動式 Skill 與 WebMCP', 'TS 5.9 雙端同源編輯器', 'Docker 本地庫 / Vercel 雲同步'],
    kikiIdleLabel: '待機 · Idle',
    kikiWorkingLabel: '施法 · Working',
    kikiHint: '移動滑鼠 — Kiki 3D 跟隨注視 · 點擊觸發 Q 彈互動',
    chipAsk: '召喚 Kiki',
    chipRuntime: 'TS 5.9 執行階段',
    chipMcp: '即時 WebMCP',
    nanoChat: {
      readyBadge: '本地模型已就緒',
      introText: '嗨，我是 Kiki！正透過你的本地模型運行，點一下或直接問我專案資訊：',
      quickPrompts: ['Magky 是什麼？', '和一般側欄 AI 有何不同？', '如何安裝擴充功能與部署？'],
      placeholder: '已偵測到本地模型，直接和 Kiki 聊聊…',
      sendLabel: '傳送',
      stopLabel: '停止',
      activateCta: '啟用瀏覽器內建本地模型與 Kiki 對話',
      preparingLabel: '正在下載瀏覽器模型',
      coldStartLabel: '首次冷啟動，正在載入瀏覽器模型…',
      thinkingLabel: 'Kiki 正在思考…',
      errorLabel: '本地模型暫時無法回應，請稍後再試。',
    },
  },
  pillarsSection: {
    eyebrow: '核心能力',
    title: '三大終端介面，同一套私有能力庫',
    subtitle: '腳本原始碼、Skill 與模型金鑰完全由你掌控，支援本地 Docker 或 GitHub 雲端同步。',
    cards: [
      {
        title: 'Kiki 頁內浮球與側邊欄智慧體',
        badge: 'WebMCP & Skills',
        summary: '透過懸浮小藥丸或 Chrome 原生側邊欄直接呼叫頁面 WebMCP 工具，並藉由主動探針為新網站產生零 Token 專屬腳本。',
        bullets: ['零衝突 Shadow DOM 懸浮膠囊與原生側欄', 'Skill + 探針主動提醒並適配新網站', '直接執行結構化頁面 WebMCP 工具', '支援瀏覽器本地模型與自有雲端金鑰'],
      },
      {
        title: 'TypeScript 5.9 編輯器',
        badge: 'Web & 擴充同源',
        summary: 'Web 工作台與擴充功能內頁共享同一套 CodeMirror 6 + TS 5.9 語言服務，開箱即享完整型別提示。',
        bullets: ['內建 GM_* 與 GME_* 完整型別補全', '統一管理 .ts、.js 腳本與 .skill.md', '細粒度網域規則與儲存即時編譯', '支援個人讀寫與團隊 Demo 模式'],
      },
      {
        title: 'OTA 下發與遠端 MCP',
        badge: '開源自託管',
        summary: '編譯產物透過增量清單 OTA 同步至瀏覽器，同時支援 Cursor、Claude Code 透過 HTTP MCP 遠端協作。',
        bullets: ['Docker 一鍵啟動（內建本地 SQLite）', 'Vercel 部署 + Turso & GitHub 同步', '新腳本需顯式確認安裝開啟，更安全', '內建驗證 HTTP MCP 與 OpenAPI 介面'],
      },
    ],
  },
  extension: {
    eyebrow: 'Chrome MV3 擴充功能',
    title: '4 步安裝並接入瀏覽器擴充功能',
    subtitle: '下載目前站點的 OTA 擴充套件，載入至任意 Chromium 瀏覽器，即可體驗官方 Demo 或連線私有服務。',
    downloadCta: '下載 Chrome 擴充套件 ZIP',
    storeComingSoon: 'Chrome 線上商店 · 審核上架中',
    copyUrlLabel: '複製',
    copiedUrlLabel: '已複製',
    steps: [
      {
        title: '下載並解壓縮',
        body: '下載右上方擴充套件 ZIP，解壓縮到本地固定資料夾（使用期間請勿移除）。',
      },
      {
        title: '開啟開發人員模式',
        body: '開啟瀏覽器擴充功能管理頁，打開右上角的「開發人員模式」開關。',
      },
      {
        title: '載入未封裝項目',
        body: '點擊「載入未封裝項目」選取資料夾；Chrome 138+ 請在詳細資料開啟「允許使用者指令碼」。',
      },
      {
        title: '離線即用或接入同步服務',
        body: '可直接在擴充功能內離線編寫腳本，也可於「伺服器」一鍵接入官方 Demo 或私有工作台。',
      },
    ],
    tip: '提示：首次載入後，後續所有腳本與 Skill 更新均透過 OTA 自動同步，無需重複安裝。',
  },
  pipeline: {
    eyebrow: '運行架構',
    title: '從原始碼儲存到網頁注入的清晰閉環',
    subtitle: '儲存、編譯、擴充沙箱與頁面執行階段嚴格解耦，輕量且安全。',
    steps: [
      { label: '私有儲存層', detail: '本地 SQLite 或 Turso + GitHub' },
      { label: '編輯器 / MCP', detail: '人工編寫、Kiki 或外部 Agent' },
      { label: '編譯與清單', detail: 'Esbuild 打包 + SHA-256 清單' },
      { label: 'Chrome MV3 擴充', detail: 'URL 規則比對與 GM/GME 橋接' },
      { label: '頁面與 Kiki', detail: '懸浮小藥丸、側邊欄與 WebMCP' },
    ],
  },
  deploy: {
    eyebrow: '100% 開源 · 自主可控',
    title: '本地 Docker 一鍵啟動，或部署至 Vercel',
    subtitle: '無需綁定第三方雲端平台：本地一條指令啟動自帶 SQLite 的容器，也可部署至個人 Vercel 並同步 GitHub。',
    tabDocker: 'Docker + 本地 SQLite',
    tabVercel: 'Vercel + 雲端同步',
    dockerTitle: '零雲端本地容器部署',
    dockerDesc: '所有腳本、Skill 與加密設定預設持久化至本地 SQLite 資料卷（連接埠 7272），無需申請雲端資料庫。',
    dockerBadge: '零外部雲依賴',
    vercelTitle: 'Serverless 全球工作台',
    vercelDesc: '複製至你的個人 Vercel 帳號，搭配 Turso 並在管理後台綁定 GitHub 倉庫即可實現多端版本同步。',
    vercelButton: '部署到 Vercel',
    copyLabel: '複製指令',
    copiedLabel: '已複製',
    notes: [
      {
        title: '自有基礎設施',
        body: '運行在你的本地 Docker 或個人 Vercel 執行個體，不經過任何共享雲端。',
      },
      {
        title: '金鑰加密託管',
        body: '管理員憑證、JWT 與 AI 模型金鑰均在自有執行個體內加密隔離保存。',
      },
      {
        title: '個人 / 團隊雙模式',
        body: '個人模式支援擴充端直接讀寫，團隊模式適合對外安全分發精選 Demo。',
      },
    ],
    links: {
      envExample: '.env.example 範例',
      deployGuide: '部署文件',
      sourceCode: 'GitHub 倉庫',
    },
  },
  footer: {
    tagline: '開源瀏覽器腳本、Skill 與 Kiki WebMCP 工作台 · MIT 授權',
    deployGuide: '部署指南',
    aiSkillDoc: 'AI Skill 文件',
    webmcpSkillDoc: 'WebMCP 規範',
    toolsJson: 'Tools JSON',
  },
}
const JA_COPY: HomeCopyDeck = {
  nav: {
    features: '主な機能',
    extension: '拡張機能',
    pipeline: '構成',
    deploy: 'セルフホスト',
    openWorkspace: 'ワークスペース',
  },
  hero: {
    eyebrow: 'スクリプト · Skill · WebMCP エージェント',
    titleLead: 'すべてのWebページに、',
    titleAccent: 'スクリプト・Skill・Kikiを。',
    subtitle: 'プロアクティブ AI Skill、TypeScript 5.9 スクリプト、ライブ WebMCP ページツールを Chrome で実行。セルフホスト同期スタジオにも対応します。',
    primaryCta: 'ワークスペースを開く',
    extensionCta: '拡張機能を導入',
    secondaryCta: 'セルフホスト',
    vercelCta: 'Vercel にデプロイ',
    highlights: ['プロアクティブ Skill & WebMCP', 'TS 5.9 統合エディター', 'Docker SQLite / Vercel 同期'],
    kikiIdleLabel: '待機 · Idle',
    kikiWorkingLabel: '実行 · Working',
    kikiHint: 'マウス移動で 3D 視線追従 · クリックでぷにっと弾みます',
    chipAsk: 'Kiki に聞く',
    chipRuntime: 'TS 5.9 ランタイム',
    chipMcp: 'ライブ WebMCP',
    nanoChat: {
      readyBadge: 'ローカル AI 準備完了',
      introText: 'こんにちは、Kiki です！ローカルモデルで動作中。Magky について聞いてね：',
      quickPrompts: ['Magky とは？', 'サイドバー AI との違いは？', '導入とセルフホスト方法は？'],
      placeholder: 'ローカルモデルで Kiki とチャット…',
      sendLabel: '送信',
      stopLabel: '停止',
      activateCta: 'ブラウザ内蔵ローカル AI を有効化して話す',
      preparingLabel: 'ブラウザ AI モデルをダウンロード中',
      coldStartLabel: '初回コールドスタート：モデルをメモリに読込中…',
      thinkingLabel: 'Kiki が考え中…',
      errorLabel: 'ローカルモデルが応答できませんでした。',
    },
  },
  pillarsSection: {
    eyebrow: '主な機能',
    title: '3つのインターフェース、1つのプライベート基盤',
    subtitle: 'スクリプト、Skill、API キーをすべて自分の管理下に。ローカル Docker とクラウド同期の両方に対応します。',
    cards: [
      {
        title: 'Kiki ページ内ピル & サイドパネル',
        badge: 'WebMCP & Skills',
        summary: 'フローティングピルやサイドパネルから WebMCP ツールを実行し、プローブで未対応サイトにゼロトークン専用スクリプトを生成します。',
        bullets: [
          'スタイル衝突ゼロの Shadow DOM ピル & サイドパネル',
          'Skill + プローブによる未対応サイトの自動提案',
          'ページの型付き WebMCP ツールを直接実行',
          'ブラウザ内蔵ローカル AI や独自 API キーに対応',
        ],
      },
      {
        title: 'TypeScript 5.9 Studio IDE',
        badge: 'Web & 拡張機能',
        summary: 'Web と拡張機能内エディターで同一の CodeMirror 6 + TS 5.9 言語サービスを共有し、快適に開発できます。',
        bullets: [
          'GM_* / GME_* のランタイム型定義を標準内蔵',
          '.ts / .js スクリプトと .skill.md を一元管理',
          'ドメイン別 URL ルールと即時コンパイル',
          '個人用（読み書き）とチーム Demo モード対応',
        ],
      },
      {
        title: 'OTA 配信 & リモート MCP',
        badge: 'セルフホスト',
        summary: 'ビルド成果物を拡張機能へ OTA 配信。Cursor や Claude Code からは HTTP MCP 経由でリモート編集できます。',
        bullets: [
          'ローカル SQLite 内蔵 Docker を1コマンド起動',
          'Vercel デプロイ + Turso / GitHub 双方向同期',
          '新規スクリプトの明示的な有効化で安全性を確保',
          '認証付き HTTP MCP & OpenAPI REST API',
        ],
      },
    ],
  },
  extension: {
    eyebrow: 'Chrome MV3 拡張機能',
    title: '4ステップで拡張機能をインストール',
    subtitle: 'OTA 拡張機能 ZIP をダウンロードして Chromium ブラウザに読み込み、公式 Demo または自分のサーバーに接続します。',
    downloadCta: '拡張機能 ZIP をダウンロード',
    storeComingSoon: 'Chrome ウェブストア · 公開準備中',
    copyUrlLabel: 'コピー',
    copiedUrlLabel: '完了',
    steps: [
      {
        title: 'ダウンロード・解凍',
        body: '右上のボタンから ZIP を取得し、ローカルの固定フォルダに解凍します。',
      },
      {
        title: 'デベロッパーモード',
        body: 'chrome://extensions を開き、右上の「デベロッパー モード」をオンにします。',
      },
      {
        title: 'フォルダを読み込む',
        body: '「パッケージ化されていない拡張機能を読み込む」を選択。Chrome 138+ は詳細でユーザースクリプトを許可します。',
      },
      {
        title: 'オフライン利用またはサーバー接続',
        body: '拡張機能単体ですぐ開発を始めるか、設定 → サーバーで公式 Demo や自分のサーバーに接続します。',
      },
    ],
    tip: '一度読み込めば、以降のスクリプトや Skill の更新はすべて OTA で自動同期されます。',
  },
  pipeline: {
    eyebrow: 'アーキテクチャ',
    title: 'ソース管理からページ実行までのクリーンな設計',
    subtitle: '開発・OTA 配信・サンドボックス実行を分離し、安全性と軽快さを両立しています。',
    steps: [
      { label: 'プライベート保存', detail: 'ローカル SQLite / Turso + GitHub' },
      { label: 'Studio IDE / MCP', detail: 'エディター、Kiki、外部 AI' },
      { label: 'ビルド & 清単', detail: 'Esbuild + SHA-256 マニフェスト' },
      { label: 'Chrome MV3 Shell', detail: 'URL ルールと GM/GME ブリッジ' },
      { label: 'ページ & Kiki', detail: 'フローティングピル・サイドパネル・WebMCP' },
    ],
  },
  deploy: {
    eyebrow: '100% オープンソース · セルフホスト',
    title: 'ローカル Docker でも、Vercel でもすぐ稼働',
    subtitle: 'クラウド不要の SQLite コンテナを数秒で起動、または Turso・GitHub 連携で Vercel にデプロイできます。',
    tabDocker: 'Docker + ローカル SQLite',
    tabVercel: 'Vercel + クラウド同期',
    dockerTitle: 'クラウド不要のローカルコンテナ',
    dockerDesc: 'スクリプト・Skill・暗号化設定をローカル SQLite ボリューム（ポート 7272）に永続化します。',
    dockerBadge: 'クラウド DB 不要',
    vercelTitle: 'サーバーレス・ワークスペース',
    vercelDesc: '自分の Vercel アカウントへ複製し、Turso と GitHub 連携でバージョン履歴付きの同期を行えます。',
    vercelButton: 'Vercel にデプロイ',
    copyLabel: 'コピー',
    copiedLabel: 'コピー済み',
    notes: [
      {
        title: '自分のインフラで稼働',
        body: '自身の Docker または Vercel 上で動作し、共有クラウドを経由しません。',
      },
      {
        title: '認証情報を暗号化保管',
        body: '管理者トークンや AI API キーは自分のインスタンス内で安全に暗号化されます。',
      },
      {
        title: '個人利用 & チーム Demo',
        body: '読み書き自由な個人モードと、厳選 Skill を配布するチームモードを選べます。',
      },
    ],
    links: {
      envExample: '.env.example',
      deployGuide: 'デプロイガイド',
      sourceCode: 'GitHub リポジトリ',
    },
  },
  footer: {
    tagline: 'オープンソース スクリプト・Skill・Kiki WebMCP ワークスペース · MIT License',
    deployGuide: 'デプロイガイド',
    aiSkillDoc: 'AI Skill 文書',
    webmcpSkillDoc: 'WebMCP 仕様',
    toolsJson: 'Tools JSON',
  },
}
const FR_COPY: HomeCopyDeck = {
  nav: {
    features: 'Fonctions',
    extension: 'Extension',
    pipeline: 'Architecture',
    deploy: 'Auto-héberger',
    openWorkspace: 'Ouvrir l’espace',
  },
  hero: {
    eyebrow: 'Scripts · Skills · Agent WebMCP',
    titleLead: 'Offrez à chaque page web',
    titleAccent: 'vos scripts, Skills et Kiki.',
    subtitle: 'Exécutez des Skills IA proactifs, des userscripts TypeScript et des outils de page WebMCP dans Chrome — avec votre studio de synchronisation auto-hébergé.',
    primaryCta: 'Ouvrir l’espace',
    extensionCta: 'Installer l’extension',
    secondaryCta: 'Auto-héberger',
    vercelCta: 'Déployer sur Vercel',
    highlights: ['Skills proactifs & WebMCP', 'IDE Studio TypeScript 5.9', 'Docker SQLite ou Sync Vercel'],
    kikiIdleLabel: 'Veille',
    kikiWorkingLabel: 'Actif',
    kikiHint: 'Bougez le curseur — Kiki suit en 3D · Cliquez pour rebondir',
    chipAsk: 'Demander à Kiki',
    chipRuntime: 'Runtime TS 5.9',
    chipMcp: 'WebMCP direct',
    nanoChat: {
      readyBadge: 'IA locale prête',
      introText: 'Salut, moi c’est Kiki ! Je tourne en local — posez vos questions sur Magky :',
      quickPrompts: ['C’est quoi Magky ?', 'Différence avec une IA latérale ?', 'Comment installer et héberger ?'],
      placeholder: 'Discutez avec Kiki via votre modèle local…',
      sendLabel: 'Envoyer',
      stopLabel: 'Arrêter',
      activateCta: 'Activer l’IA locale intégrée pour discuter',
      preparingLabel: 'Téléchargement du modèle local',
      coldStartLabel: 'Démarrage à froid : chargement du modèle…',
      thinkingLabel: 'Kiki réfléchit…',
      errorLabel: 'Le modèle local n’a pas pu répondre.',
    },
  },
  pillarsSection: {
    eyebrow: 'Fonctions clés',
    title: 'Trois surfaces, une bibliothèque privée',
    subtitle: 'Gardez le contrôle total sur vos scripts, Skills et clés IA—en local sous Docker ou synchronisés via GitHub et Turso.',
    cards: [
      {
        title: 'Agent Kiki en page & panneau latéral',
        badge: 'WebMCP & Skills',
        summary: 'Exécutez des outils WebMCP depuis la pilule flottante ou le panneau latéral Chrome et générez des adaptateurs de sites à zéro jeton.',
        bullets: [
          'Pastille Shadow DOM isolée & panneau latéral natif',
          'Adaptation proactive des sites via Skill + sonde',
          'Exécution typée des outils WebMCP de la page',
          'IA locale du navigateur ou clés API personnelles',
        ],
      },
      {
        title: 'IDE Studio TypeScript 5.9',
        badge: 'Web & Extension',
        summary: 'Éditez fichiers .ts, .js et .skill.md avec IntelliSense complet—identique sur le Web et dans l’extension.',
        bullets: ['CodeMirror 6 + Web Worker TS 5.9', 'Typages GM_* et GME_* intégrés', 'Règles d’URL et compilation instantanée', 'Mode Personnel ou Démo d’équipe'],
      },
      {
        title: 'Sync OTA & MCP distant',
        badge: 'Auto-hébergé',
        summary: 'Livrez vos modules compilés en OTA à Chrome pendant que Cursor ou Claude Code les éditent via HTTP MCP.',
        bullets: [
          'Docker en 1 commande avec SQLite local',
          'Déploiement Vercel + sync Turso & GitHub',
          'Activation explicite par script sécurisée',
          'API HTTP MCP et REST OpenAPI protégées',
        ],
      },
    ],
  },
  extension: {
    eyebrow: 'Extension Chrome MV3',
    title: 'Installation en 4 étapes rapides',
    subtitle: 'Téléchargez le paquet OTA, chargez-le dans tout navigateur Chromium et connectez la Démo officielle ou votre serveur.',
    downloadCta: 'Télécharger le ZIP',
    storeComingSoon: 'Chrome Web Store · Bientôt',
    copyUrlLabel: 'Copier',
    copiedUrlLabel: 'Copié',
    steps: [
      {
        title: 'Télécharger & Extraire',
        body: 'Téléchargez le ZIP ci-dessus et décompressez-le dans un dossier local permanent.',
      },
      {
        title: 'Mode développeur',
        body: 'Ouvrez chrome://extensions et activez le Mode développeur en haut à droite.',
      },
      {
        title: 'Charger non empaquetée',
        body: 'Sélectionnez le dossier extrait. Sur Chrome 138+, activez Autoriser les scripts utilisateur.',
      },
      {
        title: 'Utiliser hors ligne ou relier un serveur',
        body: 'Créez vos scripts locaux immédiatement ou connectez la Démo officielle et votre serveur dans Serveurs.',
      },
    ],
    tip: 'Conservez le dossier extrait—toutes les mises à jour de scripts et Skills arrivent ensuite en OTA.',
  },
  pipeline: {
    eyebrow: 'Architecture',
    title: 'Du code source à l’exécution en page',
    subtitle: 'Séparation claire entre édition, distribution OTA et exécution isolée.',
    steps: [
      { label: 'Stockage privé', detail: 'SQLite local ou Turso + GitHub' },
      { label: 'Studio IDE / MCP', detail: 'Éditeur, Kiki ou IA externe' },
      { label: 'Build & Manifeste', detail: 'Esbuild + manifeste SHA-256' },
      { label: 'Chrome MV3 Shell', detail: 'Règles URL et pont GM/GME' },
      { label: 'Page & Kiki', detail: 'Pilule flottante, panneau latéral & WebMCP' },
    ],
  },
  deploy: {
    eyebrow: 'Open Source · Auto-hébergé',
    title: 'En local sous Docker ou déployé sur Vercel',
    subtitle: 'Démarrez un conteneur SQLite local sans cloud en quelques secondes ou déployez sur Vercel avec Turso et GitHub.',
    tabDocker: 'Docker + SQLite local',
    tabVercel: 'Vercel + Sync Cloud',
    dockerTitle: 'Conteneur local sans cloud',
    dockerDesc: 'Stocke scripts, Skills et secrets chiffrés dans un volume SQLite local sur le port 7272—sans BDD externe.',
    dockerBadge: 'Zéro BDD cloud',
    vercelTitle: 'Espace serverless global',
    vercelDesc: 'Clone sur votre compte Vercel. Reliez Turso et un dépôt GitHub dans Admin → Git pour versionner vos fichiers.',
    vercelButton: 'Déployer sur Vercel',
    copyLabel: 'Copier',
    copiedLabel: 'Copié',
    notes: [
      {
        title: 'Votre infrastructure',
        body: 'Tourne sur votre Docker ou compte Vercel—jamais sur un cloud partagé.',
      },
      {
        title: 'Secrets chiffrés',
        body: 'Jetons admin et clés API IA restent chiffrés au sein de votre instance.',
      },
      {
        title: 'Personnel ou Équipe',
        body: 'Mode Personnel en lecture-écriture ou mode Équipe pour partager une démo.',
      },
    ],
    links: {
      envExample: '.env.example',
      deployGuide: 'Guide de déploiement',
      sourceCode: 'Dépôt GitHub',
    },
  },
  footer: {
    tagline: 'Espace open-source scripts, Skills & agent WebMCP Kiki · Licence MIT',
    deployGuide: 'Déploiement',
    aiSkillDoc: 'Doc AI Skill',
    webmcpSkillDoc: 'Spéc WebMCP',
    toolsJson: 'Tools JSON',
  },
}
const DE_COPY: HomeCopyDeck = {
  nav: {
    features: 'Funktionen',
    extension: 'Erweiterung',
    pipeline: 'Architektur',
    deploy: 'Self-Hosting',
    openWorkspace: 'Workspace öffnen',
  },
  hero: {
    eyebrow: 'Skripte · Skills · WebMCP-Agent',
    titleLead: 'Gib jeder Webseite',
    titleAccent: 'deine Skripte, Skills & Kiki.',
    subtitle: 'Nutze proaktive KI-Skills, typisierte TypeScript-Skripte und Live-WebMCP-Seitentools in Chrome — ergänzt durch dein eigenes Sync-Studio.',
    primaryCta: 'Workspace öffnen',
    extensionCta: 'Erweiterung laden',
    secondaryCta: 'Self-Hosting',
    vercelCta: 'Auf Vercel deployen',
    highlights: ['Proaktive Skills & WebMCP', 'TypeScript 5.9 Studio-IDE', 'Docker SQLite oder Vercel-Sync'],
    kikiIdleLabel: 'Bereit',
    kikiWorkingLabel: 'Aktiv',
    kikiHint: 'Maus bewegen — Kiki folgt in 3D · Klicken zum Anstupsen',
    chipAsk: 'Kiki fragen',
    chipRuntime: 'TS 5.9 Runtime',
    chipMcp: 'Live-WebMCP',
    nanoChat: {
      readyBadge: 'Lokale KI bereit',
      introText: 'Hi, ich bin Kiki! Ich laufe lokal im Browser – frag mich alles über Magky:',
      quickPrompts: ['Was ist Magky?', 'Unterschied zu Sidebar-KIs?', 'Installation & Self-Hosting?'],
      placeholder: 'Mit Kiki über dein lokales Modell chatten…',
      sendLabel: 'Senden',
      stopLabel: 'Stopp',
      activateCta: 'Integrierte lokale KI für Chat aktivieren',
      preparingLabel: 'Browser-Modell wird heruntergeladen',
      coldStartLabel: 'Kaltstart beim ersten Aufruf: Modell lädt…',
      thinkingLabel: 'Kiki denkt nach…',
      errorLabel: 'Das lokale Modell konnte gerade nicht antworten.',
    },
  },
  pillarsSection: {
    eyebrow: 'Funktionen',
    title: 'Drei Oberflächen, eine private Bibliothek',
    subtitle: 'Volle Kontrolle über Skripte, Skills und KI-Schlüssel—lokal per Docker oder synchronisiert mit GitHub und Turso.',
    cards: [
      {
        title: 'Kiki In-Page- & Sidepanel-Agent',
        badge: 'WebMCP & Skills',
        summary: 'Löse Aufgaben per Floating Pill oder Chrome-Sidepanel mit WebMCP-Tools und erzeuge per Skill-Probe Zero-Token-Seitenadapter.',
        bullets: [
          'Isolierte Shadow-DOM-Pille & natives Sidepanel',
          'Proaktive Website-Adaption per Skill + Probe',
          'Typisierte WebMCP-Seitentools direkt ausführen',
          'Lokale Browser-KI oder eigene Modell-Keys',
        ],
      },
      {
        title: 'TypeScript 5.9 Studio-IDE',
        badge: 'Web & Erweiterung',
        summary: 'Entwickle .ts-, .js- und .skill.md-Module mit vollem IntelliSense—identisch im Web und in der Erweiterung.',
        bullets: ['CodeMirror 6 + TS 5.9 Web Worker', 'Integrierte GM_*- & GME_*-Typen', 'Domain-Regeln & Sofort-Kompilierung', 'Persönlicher Modus oder Team-Demo'],
      },
      {
        title: 'OTA-Sync & Remote-MCP',
        badge: 'Self-Hosted',
        summary: 'Liefere Module per OTA an Chrome, während externe Agenten wie Cursor oder Claude Code über HTTP MCP mitarbeiten.',
        bullets: ['1-Befehl-Docker mit lokalem SQLite', 'Vercel-Deploy + Turso- & GitHub-Sync', 'Explizite Freigabe pro neuem Skript', 'Geschützte HTTP-MCP- & REST-Endpunkte'],
      },
    ],
  },
  extension: {
    eyebrow: 'Chrome MV3-Erweiterung',
    title: 'In 4 kurzen Schritten installieren',
    subtitle: 'Lade das OTA-Paket herunter, füge es in deinen Chromium-Browser ein und verbinde die Demo oder deinen Server.',
    downloadCta: 'Erweiterungs-ZIP laden',
    storeComingSoon: 'Chrome Web Store · Bald verfügbar',
    copyUrlLabel: 'Kopieren',
    copiedUrlLabel: 'Kopiert',
    steps: [
      {
        title: 'Laden & Entpacken',
        body: 'Lade die ZIP-Datei oben herunter und entpacke sie in einen festen lokalen Ordner.',
      },
      {
        title: 'Entwicklermodus',
        body: 'Öffne chrome://extensions und schalte oben rechts den Entwicklermodus ein.',
      },
      {
        title: 'Entpackt laden',
        body: 'Wähle den Ordner über Entpackte Erweiterung laden. Ab Chrome 138+ Nutzerskripte zulassen aktivieren.',
      },
      {
        title: 'Offline starten oder Server koppeln',
        body: 'Schreibe sofort lokal Skripte oder verbinde unter Server die offizielle Demo bzw. deine eigene Instanz.',
      },
    ],
    tip: 'Behalte den entpackten Ordner auf der Festplatte—künftige Skript- und Skill-Updates laufen automatisch per OTA.',
  },
  pipeline: {
    eyebrow: 'Architektur',
    title: 'Vom Quellcode zur Ausführung in der Webseite',
    subtitle: 'Saubere Trennung zwischen Entwicklung, OTA-Verteilung und isolierter Laufzeit.',
    steps: [
      { label: 'Privater Speicher', detail: 'Lokales SQLite oder Turso + GitHub' },
      { label: 'Studio-IDE / MCP', detail: 'Editor, Kiki oder externe KI' },
      { label: 'Esbuild & Manifest', detail: 'Bundling + SHA-256-Manifest' },
      { label: 'Chrome MV3 Shell', detail: 'URL-Regeln & GM/GME-Bridge' },
      { label: 'Live-Seite & Kiki', detail: 'Floating Pill, Sidepanel & WebMCP' },
    ],
  },
  deploy: {
    eyebrow: 'Open Source · Self-Hosted',
    title: 'Lokal mit Docker oder global auf Vercel',
    subtitle: 'Starte sofort einen lokalen SQLite-Container ohne Cloud oder deploye auf Vercel mit Turso und GitHub.',
    tabDocker: 'Docker + Lokales SQLite',
    tabVercel: 'Vercel + Cloud-Sync',
    dockerTitle: 'Lokaler Container ohne Cloud',
    dockerDesc: 'Speichert Skripte, Skills und verschlüsselte Settings in einem lokalen SQLite-Volume auf Port 7272.',
    dockerBadge: 'Ohne Cloud-DB',
    vercelTitle: 'Serverless Global Workspace',
    vercelDesc: 'Klont in dein Vercel-Konto. Verbinde Turso und ein GitHub-Repo unter Admin → Git für Versions-Sync.',
    vercelButton: 'Mit Vercel deployen',
    copyLabel: 'Kopieren',
    copiedLabel: 'Kopiert',
    notes: [
      {
        title: 'Eigene Infrastruktur',
        body: 'Läuft in deinem Docker-Container oder Vercel-Konto—ohne geteilte Cloud.',
      },
      {
        title: 'Verschlüsselte Keys',
        body: 'Admin-Tokens und KI-Schlüssel liegen verschlüsselt auf deiner eigenen Instanz.',
      },
      {
        title: 'Persönlich oder Team',
        body: 'Personal-Modus mit Schreibzugriff oder Team-Modus für kuratierte Demos.',
      },
    ],
    links: {
      envExample: '.env.example',
      deployGuide: 'Deploy-Guide',
      sourceCode: 'GitHub-Repo',
    },
  },
  footer: {
    tagline: 'Open-Source-Workspace für Skripte, Skills & Kiki WebMCP · MIT-Lizenz',
    deployGuide: 'Deploy-Guide',
    aiSkillDoc: 'AI-Skill-Doku',
    webmcpSkillDoc: 'WebMCP-Spec',
    toolsJson: 'Tools JSON',
  },
}
const ES_COPY: HomeCopyDeck = {
  nav: {
    features: 'Funciones',
    extension: 'Extensión',
    pipeline: 'Arquitectura',
    deploy: 'Autoalojar',
    openWorkspace: 'Abrir espacio',
  },
  hero: {
    eyebrow: 'Scripts · Skills · Agente WebMCP',
    titleLead: 'Dale a cada página web',
    titleAccent: 'tus scripts, Skills y Kiki.',
    subtitle: 'Ejecuta Skills de IA proactivos, userscripts TypeScript y herramientas de página WebMCP en Chrome — con tu propio estudio de sincronización.',
    primaryCta: 'Abrir espacio',
    extensionCta: 'Instalar extensión',
    secondaryCta: 'Autoalojar',
    vercelCta: 'Desplegar en Vercel',
    highlights: ['Skills proactivos y WebMCP', 'IDE Studio TypeScript 5.9', 'Docker SQLite o Sync Vercel'],
    kikiIdleLabel: 'Espera',
    kikiWorkingLabel: 'Activo',
    kikiHint: 'Mueve el cursor — Kiki te sigue en 3D · Clic para rebotar',
    chipAsk: 'Preguntar a Kiki',
    chipRuntime: 'Runtime TS 5.9',
    chipMcp: 'WebMCP en vivo',
    nanoChat: {
      readyBadge: 'IA local lista',
      introText: '¡Hola, soy Kiki! Corro en tu modelo local; pregúntame sobre Magky:',
      quickPrompts: ['¿Qué es Magky?', '¿En qué supera al chat lateral?', '¿Cómo instalar y autoalojar?'],
      placeholder: 'Chatea con Kiki usando tu modelo local…',
      sendLabel: 'Enviar',
      stopLabel: 'Detener',
      activateCta: 'Activar IA local integrada para chatear',
      preparingLabel: 'Descargando modelo local',
      coldStartLabel: 'Arranque en frío inicial: cargando modelo…',
      thinkingLabel: 'Kiki está pensando…',
      errorLabel: 'El modelo local no pudo responder ahora.',
    },
  },
  pillarsSection: {
    eyebrow: 'Capacidades',
    title: 'Tres superficies, una biblioteca privada',
    subtitle: 'Control total de tus scripts, Skills y claves de IA—en local con Docker o sincronizados con GitHub y Turso.',
    cards: [
      {
        title: 'Agente Kiki en página y panel lateral',
        badge: 'WebMCP y Skills',
        summary: 'Ejecuta herramientas WebMCP desde la píldora flotante o el panel lateral de Chrome y genera adaptadores de sitios sin coste de tokens.',
        bullets: [
          'Cápsula Shadow DOM aislada y panel lateral nativo',
          'Adaptación proactiva de sitios con Skill + sonda',
          'Ejecución tipada de herramientas WebMCP en vivo',
          'IA local del navegador o tus propias claves API',
        ],
      },
      {
        title: 'IDE Studio TypeScript 5.9',
        badge: 'Web y Extensión',
        summary: 'Edita archivos .ts, .js y .skill.md con IntelliSense completo—idéntico en la web y dentro de la extensión.',
        bullets: ['CodeMirror 6 + Web Worker TS 5.9', 'Tipos GM_* y GME_* integrados', 'Reglas de dominio y compilación al instante', 'Modo Personal o Demo de equipo'],
      },
      {
        title: 'Sync OTA y MCP remoto',
        badge: 'Autoalojado',
        summary: 'Entrega módulos compilados por OTA a Chrome mientras Cursor o Claude Code editan remotamente por HTTP MCP.',
        bullets: ['Docker en 1 comando con SQLite local', 'Deploy en Vercel + sync Turso y GitHub', 'Activación explícita y segura por script', 'API autenticada HTTP MCP y REST'],
      },
    ],
  },
  extension: {
    eyebrow: 'Extensión Chrome MV3',
    title: 'Instala la extensión en 4 pasos',
    subtitle: 'Descarga el paquete OTA, cárgalo en cualquier navegador Chromium y conecta la Demo oficial o tu servidor.',
    downloadCta: 'Descargar ZIP',
    storeComingSoon: 'Chrome Web Store · Próximamente',
    copyUrlLabel: 'Copiar',
    copiedUrlLabel: 'Copiado',
    steps: [
      {
        title: 'Descargar y extraer',
        body: 'Descarga el ZIP arriba y descomprímelo en una carpeta local permanente.',
      },
      {
        title: 'Modo desarrollador',
        body: 'Abre chrome://extensions y activa el Modo de desarrollador arriba a la derecha.',
      },
      {
        title: 'Cargar descomprimida',
        body: 'Selecciona la carpeta extraída. En Chrome 138+, activa Permitir scripts de usuario en detalles.',
      },
      {
        title: 'Usar offline o vincular servidor',
        body: 'Crea scripts locales de inmediato o conecta la Demo oficial y tu propio servidor en Servidores.',
      },
    ],
    tip: 'Conserva la carpeta extraída en disco—las mejoras de scripts y Skills se sincronizan solas por OTA.',
  },
  pipeline: {
    eyebrow: 'Arquitectura',
    title: 'Del código fuente a la ejecución en vivo',
    subtitle: 'Separación limpia entre edición, entrega OTA y ejecución aislada en la página.',
    steps: [
      { label: 'Almacén privado', detail: 'SQLite local o Turso + GitHub' },
      { label: 'Studio IDE / MCP', detail: 'Editor, Kiki o IA externa' },
      { label: 'Esbuild y Manifiesto', detail: 'Empaquetado + OTA SHA-256' },
      { label: 'Chrome MV3 Shell', detail: 'Reglas URL y puente GM/GME' },
      { label: 'Página y Kiki', detail: 'Píldora flotante, panel lateral y WebMCP' },
    ],
  },
  deploy: {
    eyebrow: 'Open Source · Autoalojado',
    title: 'En local con Docker o global en Vercel',
    subtitle: 'Inicia un contenedor SQLite sin nube en segundos o despliega en tu cuenta de Vercel con Turso y GitHub.',
    tabDocker: 'Docker + SQLite local',
    tabVercel: 'Vercel + Sync nube',
    dockerTitle: 'Contenedor local sin nube',
    dockerDesc: 'Guarda scripts, Skills y ajustes cifrados en un volumen SQLite local en el puerto 7272—sin BD externa.',
    dockerBadge: 'Sin BD en nube',
    vercelTitle: 'Espacio serverless global',
    vercelDesc: 'Se clona en tu Vercel. Conecta Turso y vincula un repo GitHub en Admin → Git para historial versionado.',
    vercelButton: 'Desplegar en Vercel',
    copyLabel: 'Copiar',
    copiedLabel: 'Copiado',
    notes: [
      {
        title: 'Tu infraestructura',
        body: 'Corre en tu propio Docker o cuenta de Vercel—nunca en una nube compartida.',
      },
      {
        title: 'Claves cifradas',
        body: 'Tokens de admin y claves de IA se guardan cifrados dentro de tu instancia.',
      },
      {
        title: 'Personal o Equipo',
        body: 'Modo Personal con edición completa o modo Equipo para compartir Demos.',
      },
    ],
    links: {
      envExample: '.env.example',
      deployGuide: 'Guía de deploy',
      sourceCode: 'Repo GitHub',
    },
  },
  footer: {
    tagline: 'Espacio open-source de scripts, Skills y agente WebMCP Kiki · Licencia MIT',
    deployGuide: 'Guía de deploy',
    aiSkillDoc: 'Doc AI Skill',
    webmcpSkillDoc: 'Spec WebMCP',
    toolsJson: 'Tools JSON',
  },
}
const RU_COPY: HomeCopyDeck = {
  nav: {
    features: 'Возможности',
    extension: 'Расширение',
    pipeline: 'Архитектура',
    deploy: 'Self-Host',
    openWorkspace: 'Открыть студию',
  },
  hero: {
    eyebrow: 'Скрипты · Skills · WebMCP-агент',
    titleLead: 'Добавьте на любой сайт',
    titleAccent: 'ваши скрипты, Skills и Kiki.',
    subtitle: 'Запускайте проактивные AI Skills, скрипты на TypeScript 5.9 и страничные инструменты WebMCP в Chrome — со своей студией синхронизации.',
    primaryCta: 'Открыть студию',
    extensionCta: 'Установить расширение',
    secondaryCta: 'Self-Host',
    vercelCta: 'Деплой на Vercel',
    highlights: ['Проактивные Skills и WebMCP', 'Studio IDE TypeScript 5.9', 'Docker SQLite или Vercel Sync'],
    kikiIdleLabel: 'Ожидание',
    kikiWorkingLabel: 'Работа',
    kikiHint: 'Двигайте курсор — Kiki следит в 3D · Кликните для отклика',
    chipAsk: 'Спросить Kiki',
    chipRuntime: 'Рантайм TS 5.9',
    chipMcp: 'Живой WebMCP',
    nanoChat: {
      readyBadge: 'Локальный ИИ готов',
      introText: 'Привет, я Kiki! Работаю на вашей локальной модели — спросите о Magky:',
      quickPrompts: ['Что такое Magky?', 'Чем лучше обычного ИИ в панели?', 'Как установить и развернуть?'],
      placeholder: 'Поговорите с Kiki через локальную модель…',
      sendLabel: 'Отправить',
      stopLabel: 'Стоп',
      activateCta: 'Включить встроенный локальный ИИ для чата',
      preparingLabel: 'Загрузка модели браузера',
      coldStartLabel: 'Холодный старт: загрузка модели в память…',
      thinkingLabel: 'Kiki думает…',
      errorLabel: 'Локальная модель сейчас не смогла ответить.',
    },
  },
  pillarsSection: {
    eyebrow: 'Возможности',
    title: 'Три интерфейса, единая приватная библиотека',
    subtitle: 'Полный контроль над скриптами, Skills и ключами ИИ — локально в Docker или с синхронизацией GitHub и Turso.',
    cards: [
      {
        title: 'Агент Kiki в капсуле и боковой панели',
        badge: 'WebMCP и Skills',
        summary: 'Решайте задачи через плавающую капсулу или боковую панель Chrome и создавайте Zero-Token адаптеры для новых сайтов.',
        bullets: [
          'Изолированная капсула Shadow DOM и боковая панель',
          'Проактивная адаптация сайтов через Skill + зонд',
          'Прямой вызов типизированных WebMCP-инструментов',
          'Локальный ИИ браузера или собственные ключи API',
        ],
      },
      {
        title: 'Studio IDE TypeScript 5.9',
        badge: 'Web и расширение',
        summary: 'Редактируйте .ts, .js и .skill.md с полным IntelliSense — одинаково в веб-студии и внутри расширения.',
        bullets: ['CodeMirror 6 + Web Worker TS 5.9', 'Встроенные типы GM_* и GME_*', 'URL-правила и мгновенная сборка', 'Личный режим или командное Demo'],
      },
      {
        title: 'OTA-доставка и HTTP MCP',
        badge: 'Self-Hosted',
        summary: 'Доставляйте модули по OTA в браузер, пока внешние агенты (Cursor, Claude Code) редактируют код через MCP.',
        bullets: [
          'Docker в 1 команду с локальным SQLite',
          'Деплой на Vercel + синхронизация GitHub',
          'Явное подтверждение включения скриптов',
          'Защищённые HTTP MCP и OpenAPI REST',
        ],
      },
    ],
  },
  extension: {
    eyebrow: 'Расширение Chrome MV3',
    title: 'Установка расширения за 4 шага',
    subtitle: 'Скачайте OTA-пакет, загрузите его в любой Chromium-браузер и подключите официальное Demo или свой сервер.',
    downloadCta: 'Скачать ZIP расширения',
    storeComingSoon: 'Chrome Web Store · Скоро',
    copyUrlLabel: 'Копировать',
    copiedUrlLabel: 'Готово',
    steps: [
      {
        title: 'Скачайте и распакуйте',
        body: 'Скачайте ZIP-архив выше и распакуйте его в постоянную локальную папку.',
      },
      {
        title: 'Режим разработчика',
        body: 'Откройте chrome://extensions и включите Режим разработчика справа вверху.',
      },
      {
        title: 'Загрузите папку',
        body: 'Нажмите Загрузить распакованное. В Chrome 138+ включите Разрешить пользовательские скрипты.',
      },
      {
        title: 'Работайте офлайн или подключите сервер',
        body: 'Пишите скрипты локально сразу после установки или подключите официальное Demo и свой сервер.',
      },
    ],
    tip: 'Не удаляйте распакованную папку — все обновления скриптов и Skills приходят автоматически по OTA.',
  },
  pipeline: {
    eyebrow: 'Архитектура',
    title: 'От исходного кода до запуска на странице',
    subtitle: 'Чёткое разделение разработки, OTA-доставки и изолированного исполнения.',
    steps: [
      { label: 'Хранилище', detail: 'Локальный SQLite или Turso + GitHub' },
      { label: 'Studio IDE / MCP', detail: 'Редактор, Kiki или внешний ИИ' },
      { label: 'Сборка и манифест', detail: 'Esbuild + SHA-256 манифест' },
      { label: 'Chrome MV3 Shell', detail: 'URL-правила и мост GM/GME' },
      { label: 'Страница и Kiki', detail: 'Капсула, боковая панель и WebMCP' },
    ],
  },
  deploy: {
    eyebrow: 'Open Source · Self-Hosted',
    title: 'Локально в Docker или глобально на Vercel',
    subtitle: 'Запустите локальный SQLite-контейнер за секунды или разверните на своём Vercel с Turso и GitHub.',
    tabDocker: 'Docker + локальный SQLite',
    tabVercel: 'Vercel + облако',
    dockerTitle: 'Локальный контейнер без облака',
    dockerDesc: 'Хранит скрипты, Skills и зашифрованные настройки в локальном томе SQLite на порту 7272.',
    dockerBadge: 'Без облачной БД',
    vercelTitle: 'Serverless-студия в облаке',
    vercelDesc: 'Клонируется в ваш Vercel. Подключите Turso и GitHub-репозиторий в Admin → Git для синхронизации версий.',
    vercelButton: 'Развернуть на Vercel',
    copyLabel: 'Копировать',
    copiedLabel: 'Скопировано',
    notes: [
      {
        title: 'Своя инфраструктура',
        body: 'Работает в вашем Docker или аккаунте Vercel — никаких общих облаков.',
      },
      {
        title: 'Шифрование ключей',
        body: 'Токены админа и ключи ИИ зашифрованы внутри вашего собственного инстанса.',
      },
      {
        title: 'Лично или для команды',
        body: 'Личный режим с полным доступом или режим команды для витрины Demo.',
      },
    ],
    links: {
      envExample: '.env.example',
      deployGuide: 'Гайд по деплою',
      sourceCode: 'GitHub репозиторий',
    },
  },
  footer: {
    tagline: 'Open-source среда для скриптов, Skills и агента Kiki WebMCP · MIT License',
    deployGuide: 'Гайд по деплою',
    aiSkillDoc: 'AI Skill док',
    webmcpSkillDoc: 'WebMCP спек',
    toolsJson: 'Tools JSON',
  },
}
const PT_BR_COPY: HomeCopyDeck = {
  nav: {
    features: 'Recursos',
    extension: 'Extensão',
    pipeline: 'Arquitetura',
    deploy: 'Self-Host',
    openWorkspace: 'Abrir workspace',
  },
  hero: {
    eyebrow: 'Scripts · Skills · Agente WebMCP',
    titleLead: 'Dê a cada página web',
    titleAccent: 'seus scripts, Skills e Kiki.',
    subtitle: 'Execute Skills de IA proativos, userscripts TypeScript e ferramentas de página WebMCP no Chrome — com seu próprio estúdio de sincronização.',
    primaryCta: 'Abrir workspace',
    extensionCta: 'Instalar extensão',
    secondaryCta: 'Auto-hospedar',
    vercelCta: 'Deploy na Vercel',
    highlights: ['Skills proativos e WebMCP', 'IDE Studio TypeScript 5.9', 'Docker SQLite ou Sync Vercel'],
    kikiIdleLabel: 'Repouso',
    kikiWorkingLabel: 'Ativo',
    kikiHint: 'Mova o cursor — Kiki segue em 3D · Clique para interagir',
    chipAsk: 'Chamar Kiki',
    chipRuntime: 'Runtime TS 5.9',
    chipMcp: 'WebMCP ao vivo',
    nanoChat: {
      readyBadge: 'IA local pronta',
      introText: 'Oi, sou a Kiki! Rodando no seu modelo local — pergunte sobre o Magky:',
      quickPrompts: ['O que é o Magky?', 'Diferença para IA lateral?', 'Como instalar e auto-hospedar?'],
      placeholder: 'Converse com a Kiki via seu modelo local…',
      sendLabel: 'Enviar',
      stopLabel: 'Parar',
      activateCta: 'Ativar IA local integrada para conversar',
      preparingLabel: 'Baixando modelo local',
      coldStartLabel: 'Partida a frio inicial: carregando modelo…',
      thinkingLabel: 'Kiki está pensando…',
      errorLabel: 'O modelo local não pôde responder agora.',
    },
  },
  pillarsSection: {
    eyebrow: 'Recursos',
    title: 'Três superfícies, uma biblioteca privada',
    subtitle: 'Controle total sobre scripts, Skills e chaves de IA—localmente via Docker ou sincronizado com GitHub e Turso.',
    cards: [
      {
        title: 'Agente Kiki na página e painel lateral',
        badge: 'WebMCP e Skills',
        summary: 'Execute ferramentas WebMCP pela pílula flutuante ou painel lateral do Chrome e gere adaptadores de sites sem custo de tokens.',
        bullets: [
          'Cápsula Shadow DOM isolada e painel lateral nativo',
          'Adaptação proativa de sites com Skill + sonda',
          'Execução tipada de ferramentas WebMCP ao vivo',
          'IA local do navegador ou suas próprias chaves API',
        ],
      },
      {
        title: 'IDE Studio TypeScript 5.9',
        badge: 'Web e Extensão',
        summary: 'Edite arquivos .ts, .js e .skill.md com IntelliSense completo—idêntico na Web e dentro da extensão.',
        bullets: ['CodeMirror 6 + Web Worker TS 5.9', 'Tipagens GM_* e GME_* integradas', 'Regras de domínio e compilação rápida', 'Modo Pessoal ou Demo para equipe'],
      },
      {
        title: 'Sync OTA e MCP remoto',
        badge: 'Auto-hospedado',
        summary: 'Entregue módulos compilados via OTA ao Chrome enquanto Cursor ou Claude Code editam via HTTP MCP.',
        bullets: ['Docker em 1 comando com SQLite local', 'Deploy Vercel + sync Turso e GitHub', 'Ativação explícita e segura por script', 'API autenticada HTTP MCP e REST'],
      },
    ],
  },
  extension: {
    eyebrow: 'Extensão Chrome MV3',
    title: 'Instale a extensão em 4 passos',
    subtitle: 'Baixe o pacote OTA, carregue em qualquer navegador Chromium e conecte à Demo oficial ou ao seu servidor.',
    downloadCta: 'Baixar ZIP da extensão',
    storeComingSoon: 'Chrome Web Store · Em breve',
    copyUrlLabel: 'Copiar',
    copiedUrlLabel: 'Copiado',
    steps: [
      {
        title: 'Baixar e extrair',
        body: 'Baixe o ZIP acima e extraia os arquivos em uma pasta local permanente.',
      },
      {
        title: 'Modo desenvolvedor',
        body: 'Abra chrome://extensions e ative o Modo do desenvolvedor no canto superior direito.',
      },
      {
        title: 'Carregar sem compactação',
        body: 'Selecione a pasta extraída. No Chrome 138+, ative Permitir scripts do usuário nos detalhes.',
      },
      {
        title: 'Usar offline ou conectar servidor',
        body: 'Crie scripts locais na hora ou conecte a Demo oficial e seu próprio servidor em Servidores.',
      },
    ],
    tip: 'Mantenha a pasta extraída no disco—futuras atualizações de scripts e Skills sincronizam via OTA.',
  },
  pipeline: {
    eyebrow: 'Arquitetura',
    title: 'Do código-fonte à execução na página',
    subtitle: 'Separação limpa entre autoria, entrega OTA e execução isolada no navegador.',
    steps: [
      { label: 'Armazenamento', detail: 'SQLite local ou Turso + GitHub' },
      { label: 'Studio IDE / MCP', detail: 'Editor, Kiki ou IA externa' },
      { label: 'Esbuild e Manifesto', detail: 'Build + manifesto OTA SHA-256' },
      { label: 'Chrome MV3 Shell', detail: 'Regras de URL e ponte GM/GME' },
      { label: 'Página e Kiki', detail: 'Pílula flutuante, painel lateral e WebMCP' },
    ],
  },
  deploy: {
    eyebrow: 'Open Source · Auto-hospedado',
    title: 'Localmente com Docker ou global na Vercel',
    subtitle: 'Suba um contêiner SQLite sem nuvem em segundos ou publique na sua Vercel com Turso e GitHub.',
    tabDocker: 'Docker + SQLite local',
    tabVercel: 'Vercel + Sync nuvem',
    dockerTitle: 'Contêiner local sem nuvem',
    dockerDesc: 'Salva scripts, Skills e segredos criptografados em um volume SQLite local na porta 7272—sem banco externo.',
    dockerBadge: 'Zero BD na nuvem',
    vercelTitle: 'Workspace serverless global',
    vercelDesc: 'Clona na sua Vercel. Conecte Turso e vincule um repositório GitHub em Admin → Git para sincronizar versões.',
    vercelButton: 'Implantar na Vercel',
    copyLabel: 'Copiar',
    copiedLabel: 'Copiado',
    notes: [
      {
        title: 'Sua infraestrutura',
        body: 'Roda no seu Docker ou conta Vercel—nunca em uma nuvem compartilhada.',
      },
      {
        title: 'Chaves criptografadas',
        body: 'Tokens de admin e chaves de IA ficam criptografados na sua própria instância.',
      },
      {
        title: 'Pessoal ou Equipe',
        body: 'Modo Pessoal com edição completa ou modo Equipe para compartilhar Demos.',
      },
    ],
    links: {
      envExample: '.env.example',
      deployGuide: 'Guia de deploy',
      sourceCode: 'Repositório GitHub',
    },
  },
  footer: {
    tagline: 'Workspace open-source de scripts, Skills e agente WebMCP Kiki · Licença MIT',
    deployGuide: 'Guia de deploy',
    aiSkillDoc: 'Doc AI Skill',
    webmcpSkillDoc: 'Spec WebMCP',
    toolsJson: 'Tools JSON',
  },
}
const KO_COPY: HomeCopyDeck = {
  nav: {
    features: '핵심 기능',
    extension: '확장 설치',
    pipeline: '아키텍처',
    deploy: '셀프 호스팅',
    openWorkspace: '워크스페이스',
  },
  hero: {
    eyebrow: '스크립트 · Skill · WebMCP 에이전트',
    titleLead: '모든 웹페이지에',
    titleAccent: '나만의 스크립트, Skill, Kiki를.',
    subtitle: '능동형 AI Skill, TypeScript 5.9 스크립트, 실시간 WebMCP 페이지 도구를 Chrome에서 실행하고 셀프 호스팅 스튜디오와 동기화하세요.',
    primaryCta: '워크스페이스 열기',
    extensionCta: '확장 프로그램 설치',
    secondaryCta: '셀프 호스팅',
    vercelCta: 'Vercel 배포',
    highlights: ['능동형 Skill & WebMCP', 'TS 5.9 통합 스튜디오 IDE', 'Docker 로컬 / Vercel 동기화'],
    kikiIdleLabel: '대기 · Idle',
    kikiWorkingLabel: '실행 · Working',
    kikiHint: '마우스 이동 시 3D 시선 추적 · 클릭하면 말랑하게 반응합니다',
    chipAsk: 'Kiki 호출',
    chipRuntime: 'TS 5.9 런타임',
    chipMcp: '라이브 WebMCP',
    nanoChat: {
      readyBadge: '로컬 AI 준비됨',
      introText: '안녕, 나는 Kiki야! 로컬 모델로 실행 중이니 Magky에 대해 물어봐:',
      quickPrompts: ['Magky가 뭐야?', '일반 사이드바 AI와 뭐가 달라?', '확장 설치와 셀프 호스팅 방법은?'],
      placeholder: '로컬 모델로 Kiki와 바로 대화해 보세요…',
      sendLabel: '전송',
      stopLabel: '중지',
      activateCta: '내장 로컬 AI 활성화하여 대화하기',
      preparingLabel: '브라우저 모델 다운로드 중',
      coldStartLabel: '첫 실행 콜드 스타트: 브라우저 모델 로드 중…',
      thinkingLabel: 'Kiki가 생각 중…',
      errorLabel: '로컬 모델이 응답하지 못했습니다.',
    },
  },
  pillarsSection: {
    eyebrow: '핵심 기능',
    title: '세 가지 인터페이스, 하나의 프라이빗 보관함',
    subtitle: '스크립트, Skill, API 키를 직접 소유하세요. 로컬 Docker와 GitHub 클라우드 동기화를 모두 지원합니다.',
    cards: [
      {
        title: 'Kiki 인페이지 필 & 사이드패널 에이전트',
        badge: 'WebMCP & Skills',
        summary: '플로팅 필이나 Chrome 사이드패널에서 WebMCP 도구를 실행하고, 능동형 프로브로 새 사이트 전용 제로 토큰 스크립트를 생성합니다.',
        bullets: [
          '격리된 Shadow DOM 플로팅 필 & 네이티브 사이드패널',
          'Skill + 프로브 기반 능동형 사이트 적응',
          '타입 안전한 페이지 WebMCP 도구 직접 실행',
          '브라우저 내장 로컬 AI 또는 개인 API 키 연결',
        ],
      },
      {
        title: 'TypeScript 5.9 Studio IDE',
        badge: '웹 & 확장 프로그램',
        summary: '웹과 확장 프로그램 내부 에디터가 동일한 CodeMirror 6 + TS 5.9 언어 서비스를 공유합니다.',
        bullets: ['GM_* 및 GME_* 런타임 타입 기본 내장', '.ts, .js 스크립트와 .skill.md 통합 관리', '도메인별 URL 규칙 및 저장 즉시 컴파일', '개인 읽기/쓰기 및 팀 데모 모드 지원'],
      },
      {
        title: 'OTA 동기화 & 원격 MCP',
        badge: '셀프 호스팅',
        summary: '빌드된 모듈을 Chrome에 OTA 배포하고, Cursor·Claude Code에서 HTTP MCP로 원격 편집할 수 있습니다.',
        bullets: [
          '로컬 SQLite 내장 Docker 원커맨드 실행',
          'Vercel 배포 + Turso & GitHub 동기화',
          '새 스크립트 명시적 설치·활성화로 안전 제어',
          '인증된 HTTP MCP 및 OpenAPI REST 제공',
        ],
      },
    ],
  },
  extension: {
    eyebrow: 'Chrome MV3 확장 프로그램',
    title: '4단계로 끝내는 확장 프로그램 설치',
    subtitle: 'OTA 확장 패키지를 내려받아 Chromium 브라우저에 로드하고 공식 Demo 또는 개인 서버에 연결하세요.',
    downloadCta: '확장 프로그램 ZIP 다운로드',
    storeComingSoon: 'Chrome 웹 스토어 · 출시 예정',
    copyUrlLabel: '복사',
    copiedUrlLabel: '완료',
    steps: [
      {
        title: '다운로드 및 압축 해제',
        body: '우측 상단에서 ZIP 파일을 받아 로컬 고정 폴더에 압축을 해제합니다.',
      },
      {
        title: '개발자 모드 켜기',
        body: 'chrome://extensions 페이지를 열고 우측 상단 개발자 모드를 켭니다.',
      },
      {
        title: '압축해제 폴더 로드',
        body: '압축해제된 확장 프로그램 로드를 클릭해 폴더를 선택합니다. Chrome 138+는 사용자 스크립트 허용을 켜주세요.',
      },
      {
        title: '오프라인 실행 또는 서버 연결',
        body: '확장 프로그램만으로 즉시 로컬 스크립트를 작성하거나, 서버 탭에서 공식 Demo 또는 개인 서버를 연결하세요.',
      },
    ],
    tip: '압축 해제한 폴더만 유지하면 이후 모든 스크립트와 Skill 변경 사항이 OTA로 자동 동기화됩니다.',
  },
  pipeline: {
    eyebrow: '아키텍처',
    title: '소스 저장소에서 웹페이지 실행까지의 깔끔한 흐름',
    subtitle: '작성, OTA 배포, 격리된 페이지 실행을 명확히 분리해 안전하고 가볍습니다.',
    steps: [
      { label: '프라이빗 저장소', detail: '로컬 SQLite 또는 Turso + GitHub' },
      { label: 'Studio IDE / MCP', detail: '에디터, Kiki 또는 외부 AI' },
      { label: '번들 & 매니페스트', detail: 'Esbuild + SHA-256 매니페스트' },
      { label: 'Chrome MV3 셸', detail: 'URL 규칙 매칭 및 GM/GME 브리지' },
      { label: '페이지 & Kiki', detail: '플로팅 필, 사이드패널 & WebMCP' },
    ],
  },
  deploy: {
    eyebrow: '100% 오픈소스 · 셀프 호스팅',
    title: '로컬 Docker 실행 또는 Vercel 글로벌 배포',
    subtitle: '클라우드 없이 몇 초 만에 로컬 SQLite 컨테이너를 띄우거나 Turso·GitHub와 함께 Vercel에 배포하세요.',
    tabDocker: 'Docker + 로컬 SQLite',
    tabVercel: 'Vercel + 클라우드 동기화',
    dockerTitle: '클라우드 없는 로컬 컨테이너',
    dockerDesc: '스크립트, Skill, 암호화된 설정을 로컬 SQLite 볼륨(포트 7272)에 영구 저장합니다.',
    dockerBadge: '클라우드 DB 불필요',
    vercelTitle: '서버리스 글로벌 워크스페이스',
    vercelDesc: '개인 Vercel 계정에 복제되며 Turso 및 Admin → Git의 GitHub 연동으로 버전을 동기화합니다.',
    vercelButton: 'Vercel로 배포',
    copyLabel: '복사',
    copiedLabel: '복사됨',
    notes: [
      {
        title: '나만의 인프라',
        body: '공유 클라우드 없이 직접 운영하는 Docker 또는 Vercel 계정에서 실행됩니다.',
      },
      {
        title: '암호화된 자격 증명',
        body: '관리자 토큰과 AI API 키는 본인 인스턴스 내부에 안전하게 암호화됩니다.',
      },
      {
        title: '개인용 / 팀 데모',
        body: '자유롭게 편집하는 개인 모드와 엄선된 데모를 공유하는 팀 모드를 지원합니다.',
      },
    ],
    links: {
      envExample: '.env.example',
      deployGuide: '배포 가이드',
      sourceCode: 'GitHub 저장소',
    },
  },
  footer: {
    tagline: '오픈소스 스크립트 · Skill · Kiki WebMCP 워크스페이스 · MIT License',
    deployGuide: '배포 가이드',
    aiSkillDoc: 'AI Skill 문서',
    webmcpSkillDoc: 'WebMCP 명세',
    toolsJson: 'Tools JSON',
  },
}
/** Exhaustive homepage copy dictionary covering all 10 supported Magky locales. */
export const HOME_COPY_BY_LOCALE: Record<Locale, HomeCopyDeck> = {
  en: EN_COPY,
  zh: ZH_CN_COPY,
  cht: ZH_TW_COPY,
  ja: JA_COPY,
  fr: FR_COPY,
  de: DE_COPY,
  es: ES_COPY,
  ru: RU_COPY,
  'pt-BR': PT_BR_COPY,
  ko: KO_COPY,
}

/**
 * Resolve localized homepage copy deck for the active locale code.
 * @param locale Active locale identifier from `LocaleProvider`
 * @returns Matching `HomeCopyDeck` across all 10 supported locales
 */
export function getHomeCopy(locale: Locale): HomeCopyDeck {
  return HOME_COPY_BY_LOCALE[locale] ?? EN_COPY
}
