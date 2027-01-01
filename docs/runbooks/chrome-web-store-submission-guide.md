# Magky — Chrome Web Store Submission Kit

> **Extension ID**: `fofhkeiccidabpnbcggpkmkkgonmnfnh`
> **Chrome Web Store URL**: `https://chromewebstore.google.com/detail/magky/fofhkeiccidabpnbcggpkmkkgonmnfnh`
> **Package to upload**: `public/downloads/magickmonkey-chrome-extension-store.zip` (built via `pnpm run pack:extension:store`, audited via `verify-store-bundle.mjs`).
> **Never** upload `magickmonkey-chrome-extension.zip` (Full/OTA build) to Chrome Web Store.

---

## 1. Visual Assets (`extension/store-listing/assets/`)

Generated via `node extension/scripts/generate-store-assets.mjs` (all verified **24-bit RGB PNG without alpha channel**, matching exact Chrome Web Store pixel dimensions):

| Asset                     | File                                             | Dimensions   | Where to upload                                     |
| ------------------------- | ------------------------------------------------ | ------------ | --------------------------------------------------- |
| **Store Icon**            | `extension/dist-store/icons/icon128.png`         | `128 × 128`  | Store listing → Store icon                          |
| **Small Promo Tile**      | `assets/promo-small-440x280.png`                 | `440 × 280`  | Store listing → Graphic assets → Small promo tile   |
| **Marquee Promo Tile**    | `assets/promo-marquee-1400x560.png`              | `1400 × 560` | Store listing → Graphic assets → Marquee promo tile |
| **Screenshot 1 (Global)** | `assets/screenshot-1-overview-1280x800.png`      | `1280 × 800` | Store listing → Screenshots (Global media)          |
| **Screenshot 2 (Global)** | `assets/screenshot-2-capabilities-1280x800.png`  | `1280 × 800` | Store listing → Screenshots (Global media)          |
| **Screenshot 3 (Global)** | `assets/screenshot-3-agent-webmcp-1280x800.png`  | `1280 × 800` | Store listing → Screenshots (Global media)          |
| **Screenshot 4 (Global)** | `assets/screenshot-4-vault-privacy-1280x800.png` | `1280 × 800` | Store listing → Screenshots (Global media)          |

> **Tip**: Upload Screenshots 1–4 under **Global Media** once — Chrome Web Store automatically displays them for all 10 languages without needing 10 separate image sets.

---

## 2. Store Listing Metadata

- **Category**: `Developer Tools` (recommended primary)
- **Official URL / Homepage**: `https://magky.vercel.app`
- **Support URL**: `https://github.com/magky-ai/magky/issues`
- **Mature content**: `No`

---

## 3. Privacy Practices Tab (Copy & Paste Answers)

### Single Purpose Description

```text
Magky is a developer userscript manager and WebMCP browser assistant that runs user-configured scripts (via the official MV3 chrome.userScripts API) and executes user-invoked page workflows across websites matched by the user's rules.
```

### Permission Justifications

- **`userScripts`**
  ```text
  Required to register and execute user-installed userscripts in isolated or main userScript worlds strictly via Chrome's official MV3 chrome.userScripts API when explicitly enabled by the user.
  ```
- **`Host permissions (<all_urls>)`**
  ```text
  Users can configure URL matching rules and invoke the page assistant on any website of their choice; target domains are user-defined and cannot be restricted to a static list at build time.
  ```
- **`scripting`**
  ```text
  Required to inject bundled extension bridge/UI scripts and inspect structured DOM elements on tabs when the user triggers an assistant action.
  ```
- **`tabs`**
  ```text
  Required to read active tab URLs for URL rule matching, update per-tab active script badges, and enforce per-tab or per-domain disable controls.
  ```
- **`webNavigation`**
  ```text
  Required to detect SPA and frame navigation transitions so user-configured URL rules and per-domain disable switches stay accurate across page navigations.
  ```
- **`sidePanel`**
  ```text
  Provides the Chrome Side Panel interface for inspecting WebMCP page tools and running user-invoked Skills alongside the active webpage.
  ```
- **`contextMenus`**
  ```text
  Adds optional browser context-menu shortcuts for opening the Magky side panel or managing rules for the current site.
  ```
- **`storage`**
  ```text
  Stores user preferences, URL matching rules, cached script/skill metadata, and AES-256-GCM encrypted vault records locally in chrome.storage.local.
  ```
- **`unlimitedStorage`**
  ```text
  Allows developers with large userscript/skill workspaces and local execution debug logs to store cached artifacts in chrome.storage.local without hitting the default 10 MB quota.
  ```

### Remote Code Declaration

- **Are you using remote code?**: **`No, I am not using Remote code`**
- **Justification (if prompted)**:
  ```text
  All extension logic, UI components, and runtime helpers are 100% bundled locally inside the extension package. User-managed userscripts are executed exclusively through Chrome's official MV3 chrome.userScripts API when the user enables "Allow User Scripts", never via eval() or remotely hosted extension code.
  ```

### Privacy Policy & Data Usage

- **Privacy Policy URL**: `https://magky.vercel.app/privacy`
- **Data Usage Disclosures**:
  - Magky does **not** run developer analytics trackers or sell user data.
  - All configurations, Vault credentials (encrypted locally with AES-256-GCM via Web Crypto PBKDF2), and logs live in `chrome.storage.local` and only communicate with workspace servers or LLM API endpoints explicitly configured by the user.
  - Check all **3 Certification checkboxes** at the bottom of the Privacy page.

### Reviewer Test Instructions (Distribution / Verification Box)

```text
Reviewer Test Instructions:
1. Click the Magky toolbar icon -> Click "Try Official Demo Workspace" (or open Settings -> Servers -> "Try Official Demo Workspace") for 1-click read-only access to the official sample library (no login required):
   - Server URL: https://magky.vercel.app
   - Script Key: ee29a905e1b9811c5b285a14e35ba38614a27d1e387d2df14d1b1271e24be588
   - Public GitHub source repo: https://github.com/magky-ai/demo-workspace
2. Open "Manage capabilities" (Admin -> Capabilities) to inspect the synced everyday sample Userscripts (smart-table-toolkit.ts, reading-toc-progress.ts, video-speed-pip-helper.ts) and WebMCP Skills (custom-site-booster, table-data-exporter, clean-reader-adapter).
3. By design, shared Demo/Team scripts and skills default to Uninstalled & Disabled (opt-in) for user safety: click any filename or the Eye ("View source code") icon on any row to inspect the full source code directly inside the extension, then click the Install icon on any capability you wish to enable.
4. Users can also author and run custom scripts and skills locally with zero server setup: click "+ Local Script" or "+ Local Skill" in Manage capabilities (or ask the Kiki side-panel assistant to generate one) to save directly into this browser's Local Workspace.
5. Note on MV3 User Scripts: Per Chrome MV3 design, executing installed or local userscripts via chrome.userScripts on matching pages (e.g. developer.mozilla.org or example.com) requires enabling the "Allow User Scripts" toggle on chrome://extensions/?id=<extension-id>.
```

---

## 4. Detailed Descriptions — All 10 Supported Languages

Paste each block into the **Detailed Description** field for the corresponding language in **Store Listing** (the short summary is automatically read from `_locales/<locale>/messages.json`).

---

### 1) English (`en` — Default)

```text
Magky unifies an MV3 userscript manager, a WebMCP AI page assistant (Kiki), and an end-to-end encrypted Credential Vault in one clean developer extension.

KEY CAPABILITIES

• Official MV3 Userscript Runtime (chrome.userScripts)
Organize and run TypeScript/JavaScript userscripts matched by flexible URL wildcard rules, equipped with GM_* and GME_* runtime helpers, per-tab and per-domain master switches, and granular runtime permission controls.

• Kiki AI Assistant, Proactive Skills & Built-in TypeScript 5.9 Editor
Invoke Kiki from the native Chrome Side Panel or optional in-page Floating Pill using Chrome's built-in local AI or your own OpenAI-compatible, Anthropic, or Gemini endpoint. Execute site-native WebMCP tools, author scripts offline in the built-in TypeScript 5.9 editor, and turn recurring workflows into zero-token deterministic site scripts.

• Personal & Shared Team Workspaces
Connect your own Git-backed Personal Magky server to author and sync scripts, skills, and URL rules, while subscribing read-only to shared Team Skill libraries. Writes from shared Team Skills automatically route to your Personal workspace.

• End-to-End Encrypted Credential Vault (AES-256-GCM + TOTP)
Seal logins, API tokens, and 2FA TOTP seeds locally on your device using Web Crypto (PBKDF2-SHA256 + AES-256-GCM) with auto-lock timers and explicit host matching.

• Privacy & Control First
Zero telemetry or ad tracking. Instantly disable injection on the current tab or across allowlisted/denylisted domains with a single click.
```

---

### 2) 简体中文 (`zh_CN`)

```text
Magky 将符合 Chrome MV3 标准的现代用户脚本管理器、WebMCP 网页 AI 助手（Kiki）以及端到端加密凭据保险箱整合在同一个轻量开发者扩展中。

核心特性

• 官方 MV3 用户脚本引擎（chrome.userScripts）
通过灵活的 URL 通配符规则管理并运行 TypeScript / JavaScript 用户脚本，内置丰富的 GM_* 与 GME_* 辅助 API、单标签页/域名级总开关与细粒度运行时权限控制。

• Kiki 网页智能体、主动式 Skill 与内置 TS 5.9 编辑器
通过 Chrome 原生侧边栏或可选的页内悬浮胶囊唤起 Kiki，支持浏览器内置本地模型或自有 OpenAI 兼容、Claude、Gemini 接口。自动发现并调用页面 WebMCP 工具，内置离线 TypeScript 5.9 编辑器，并可将高频操作沉淀为零 Token 开销的确定性站点脚本。

• 个人私有服务 + 团队共享 Skill 双工作区
支持同时连接你自己的 Git 个人工作区与只读团队共享 Skill 服务：直接调用团队精选基础 Skill，生成的定制脚本与规则会自动路由保存到你的个人服务器。

• 端到端加密凭据保险箱（AES-256-GCM + TOTP 二次验证）
基于 Web Crypto（PBKDF2-SHA256 + AES-256-GCM）在本地加密保护账号密码、API 密钥与 2FA 动态口令，支持自动锁定与严格域名匹配。

• 纯净隐私与完全可控
无第三方广告或行为追踪，支持一键对当前标签页或指定域名列表彻底停用注入。
```

---

### 3) 繁體中文 (`zh_TW`)

```text
Magky 將符合 Chrome MV3 標準的現代使用者腳本管理器、WebMCP 網頁 AI 助手（Kiki）與端對端加密憑據保險箱整合於同一個輕量開發者擴充功能中。

核心特色

• 官方 MV3 使用者腳本引擎（chrome.userScripts）
透過靈活的 URL 萬用字元規則管理並執行 TypeScript / JavaScript 使用者腳本，內建豐富的 GM_* 與 GME_* 輔助 API、單一分頁/網域級總開關與細緻的執行期權限控管。

• Kiki 網頁智慧體、主動式 Skill 與內建 TS 5.9 編輯器
透過 Chrome 原生側邊欄或選用的頁內懸浮膠囊喚起 Kiki，支援瀏覽器內建本地模型或自有 OpenAI 相容、Claude、Gemini 介面。自動探索網站 WebMCP 工具，內建離線 TypeScript 5.9 編輯器，並可將重複性任務固化為零 Token 成本的網站專屬腳本。

• 個人工作區 + 團隊共享 Skill 協同
支援同時連接個人 Git 工作區與唯讀團隊共享 Skill 伺服器：引用團隊共享 Skill 時，產生的自訂腳本與規則會自動寫入你的個人伺服器。

• 端對端加密憑據保險箱（AES-256-GCM + TOTP）
基於 Web Crypto（PBKDF2-SHA256 + AES-256-GCM）在裝置本地加密儲存密碼、API 金鑰與 2FA 動態驗證碼，支援自動鎖定與網域精準匹配。

• 隱私優先與完整掌控
無廣告與第三方追蹤，支援一鍵對目前分頁或指定網域清單完全停用注入。
```

---

### 4) 日本語 (`ja`)

```text
Magky は、Chrome MV3 準拠のユーザースクリプトマネージャー、WebMCP 対応 AI ウェブアシスタント（Kiki）、そしてエンドツーエンド暗号化クレデンシャルボールトを一つに統合した開発者向け拡張機能です。

主な機能

• 公式 MV3 ユーザースクリプト実行基盤（chrome.userScripts）
柔軟な URL ワイルドカードルールで TypeScript / JavaScript スクリプトを管理・実行。GM_* / GME_* ランタイム API、タブ単位・ドメイン単位の無効化スイッチ、細かな権限管理を備えています。

• Kiki AI アシスタント・プロアクティブ Skill・内蔵 TS 5.9 エディタ
Chrome ネイティブサイドパネルやページ内フローティングピルから、ブラウザ内蔵ローカル AI またはお持ちの OpenAI 互換・Anthropic・Gemini API を接続可能。WebMCP ツールの実行、内蔵 TypeScript 5.9 エディタでのオフライン編集、ゼロトークン専用スクリプトの生成に対応します。

• 個人ワークスペースと共有チーム Skill の併用
Git 連携の個人サーバーと読み取り専用のチーム共有サーバーに同時接続可能。チーム共有 Skill を使って生成したスクリプトや URL ルールは、自動的に自分の個人サーバーへ保存されます。

• エンドツーエンド暗号化ボールト（AES-256-GCM + TOTP）
Web Crypto（PBKDF2-SHA256 + AES-256-GCM）によりログイン情報、API キー、2FA TOTP コードをローカルで安全に暗号化し、自動ロックとホスト照合で保護します。
```

---

### 5) 한국어 (`ko`)

```text
Magky는 Chrome MV3 표준 유저스크립트 관리자, WebMCP 기반 AI 웹 어시스턴트(Kiki), 그리고 종단간 암호화 자격증명 금고(Vault)를 하나로 통합한 개발자용 확장 프로그램입니다.

주요 기능

• 공식 MV3 유저스크립트 런타임 (chrome.userScripts)
유연한 URL 와일드카드 규칙으로 TypeScript/JavaScript 유저스크립트를 관리하고 실행합니다. GM_* 및 GME_* 헬퍼 API, 탭별/도메인별 즉시 비활성화 스위치, 세밀한 실행 권한 제어를 제공합니다.

• Kiki AI 어시스턴트, 능동형 Skill & 내장 TS 5.9 편집기
Chrome 네이티브 사이드 패널 또는 인페이지 플로팅 필에서 브라우저 내장 로컬 AI나 사용자의 OpenAI 호환, Anthropic, Gemini 엔드포인트를 연결하세요. 페이지 WebMCP 도구 실행, 내장 TypeScript 5.9 편집기 오프라인 코딩, 토큰 비용 없는 사이트 전용 스크립트 생성을 지원합니다.

• 개인 서버 및 읽기 전용 팀 Skill 워크스페이스 연동
Git 기반 개인 Magky 서버와 공유 팀 Skill 서버를 동시에 연결할 수 있으며, 팀 Skill을 통해 생성한 스크립트와 규칙은 자동으로 개인 서버에 저장됩니다.

• 종단간 암호화 자격증명 금고 (AES-256-GCM + TOTP)
Web Crypto(PBKDF2-SHA256 + AES-256-GCM)로 로그인 정보, API 토큰, 2FA TOTP 시드를 기기에서 안전하게 암호화하고 자동 잠금을 지원합니다.
```

---

### 6) Deutsch (`de`)

```text
Magky vereint einen MV3-konformen Userscript-Manager, einen WebMCP-fähigen KI-Webassistenten (Kiki) und einen Ende-zu-Ende-verschlüsselten Zugangsdaten-Tresor in einer schlanken Entwickler-Erweiterung.

HAUPTFUNKTIONEN

• Offizielle MV3-Userscript-Laufzeitumgebung (chrome.userScripts)
Verwalten und starten Sie TypeScript-/JavaScript-Userscripts über flexible URL-Wildcard-Regeln – inklusive GM_*- und GME_*-APIs, Deaktivierung pro Tab oder Domain sowie feingranularer Berechtigungskontrolle.

• Kiki KI-Assistent, Proaktive Skills & integrierter TS-5.9-Editor
Nutzen Sie Kiki über das native Chrome-Sidepanel oder die optionale Floating Pill mit lokaler Browser-KI oder Ihrem eigenen OpenAI-kompatiblen, Anthropic- oder Gemini-Endpunkt – inklusive integriertem TypeScript-5.9-Editor und deterministischen Website-Skripten ohne laufende Token-Kosten.

• Persönliche & geteilte Team-Workspaces
Verbinden Sie Ihren Git-gestützten persönlichen Magky-Server parallel mit schreibgeschützten Team-Skill-Bibliotheken; neu erstellte Skripte und Regeln werden automatisch in Ihrem persönlichen Workspace gespeichert.

• Ende-zu-Ende-verschlüsselter Tresor (AES-256-GCM + TOTP)
Schützen Sie Zugangsdaten, API-Schlüssel und 2FA-TOTP-Codes lokal mittels Web Crypto (PBKDF2-SHA256 + AES-256-GCM) samt Auto-Lock.
```

---

### 7) Español (`es`)

```text
Magky combina un gestor de userscripts MV3, un asistente web con IA compatible con WebMCP (Kiki) y una bóveda de credenciales cifrada de extremo a extremo en una sola extensión para desarrolladores.

CARACTERÍSTICAS PRINCIPALES

• Entorno oficial de Userscripts MV3 (chrome.userScripts)
Ejecuta y organiza scripts en TypeScript/JavaScript mediante reglas comodín de URL, APIs auxiliares GM_* y GME_*, interruptores de desactivación por pestaña o dominio y permisos granulares.

• Asistente IA Kiki, Skills proactivos y editor TS 5.9 integrado
Abre Kiki desde el panel lateral nativo de Chrome o la píldora flotante en página usando la IA local del navegador o tu propio endpoint compatible con OpenAI, Anthropic o Gemini, con editor TypeScript 5.9 offline y generación de scripts deterministas sin coste recurrente de tokens.

• Espacios de trabajo personales y de equipo
Conecta tu servidor personal respaldado por Git junto con bibliotecas compartidas de Skills de equipo en modo solo lectura; los nuevos scripts y reglas se guardan automáticamente en tu servidor personal.

• Bóveda cifrada de extremo a extremo (AES-256-GCM + TOTP)
Protege contraseñas, tokens API y códigos 2FA TOTP localmente con Web Crypto (PBKDF2-SHA256 + AES-256-GCM) y bloqueo automático.
```

---

### 8) Français (`fr`)

```text
Magky réunit un gestionnaire d’userscripts MV3, un assistant web IA compatible WebMCP (Kiki) et un coffre-fort d’identifiants chiffré de bout en bout dans une extension pensée pour les développeurs.

FONCTIONNALITÉS CLÉS

• Moteur officiel d’userscripts MV3 (chrome.userScripts)
Gérez et exécutez vos scripts TypeScript/JavaScript via des règles d’URL flexibles, avec les API GM_* et GME_*, une désactivation instantanée par onglet ou par domaine et un contrôle précis des permissions.

• Assistant IA Kiki, Skills proactifs & éditeur TS 5.9 intégré
Invoquez Kiki depuis le panneau latéral natif de Chrome ou la pilule flottante en page avec l’IA locale intégrée du navigateur ou votre point de terminaison compatible OpenAI, Anthropic ou Gemini, éditez hors ligne en TypeScript 5.9 et générez des scripts dédiés sans consommation continue de jetons.

• Espaces personnels et bibliothèques d’équipe partagées
Connectez simultanément votre serveur personnel synchronisé avec Git et des serveurs d’équipe en lecture seule : les scripts générés à partir des Skills d’équipe sont automatiquement enregistrés sur votre espace personnel.

• Coffre-fort chiffré de bout en bout (AES-256-GCM + TOTP)
Protégez localement vos identifiants, clés API et codes TOTP 2FA grâce à Web Crypto (PBKDF2-SHA256 + AES-256-GCM) avec verrouillage automatique.
```

---

### 9) Português (Brasil) (`pt_BR`)

```text
O Magky reúne um gerenciador de userscripts MV3, um assistente web com IA compatível com WebMCP (Kiki) e um cofre de credenciais com criptografia ponta a ponta em uma única extensão para desenvolvedores.

PRINCIPAIS RECURSOS

• Runtime oficial de Userscripts MV3 (chrome.userScripts)
Organize e execute scripts TypeScript/JavaScript com regras curingas de URL, APIs GM_* e GME_*, desativação rápida por guia ou por domínio e controle detalhado de permissões.

• Assistente de IA Kiki, Skills proativos e editor TS 5.9 integrado
Acione a Kiki pelo painel lateral nativo do Chrome ou pela pílula flutuante na página usando a IA local do navegador ou seu próprio endpoint compatível com OpenAI, Anthropic ou Gemini, com editor TypeScript 5.9 offline e scripts determinísticos sem custo recorrente de tokens.

• Workspaces pessoais e bibliotecas de equipe
Conecte seu servidor pessoal integrado ao Git junto com servidores de Skills de equipe somente leitura; scripts e regras criados são salvos automaticamente no seu servidor pessoal.

• Cofre criptografado ponta a ponta (AES-256-GCM + TOTP)
Proteja logins, chaves de API e códigos 2FA TOTP localmente via Web Crypto (PBKDF2-SHA256 + AES-256-GCM) com bloqueio automático.
```

---

### 10) Русский (`ru`)

```text
Magky объединяет менеджер пользовательских скриптов MV3, ИИ-помощника для веб-страниц с поддержкой WebMCP (Kiki) и хранилище учётных данных со сквозным шифрованием в одном расширении для разработчиков.

КЛЮЧЕВЫЕ ВОЗМОЖНОСТИ

• Официальная среда выполнения MV3 (chrome.userScripts)
Управляйте и запускайте TypeScript/JavaScript-скрипты по гибким URL-правилам с поддержкой API GM_* и GME_*, мгновенным отключением для отдельной вкладки или домена и точным контролем разрешений.

• ИИ-ассистент Kiki, проактивные Skills и встроенный редактор TS 5.9
Открывайте Kiki в нативной боковой панели Chrome или через плавающую капсулу на странице со встроенным локальным ИИ браузера либо собственным API (OpenAI, Anthropic, Gemini), редактируйте код офлайн в TypeScript 5.9 и создавайте детерминированные скрипты без постоянного расхода токенов.

• Личное пространство и общие командные библиотеки Skill
Подключайте личный сервер с синхронизацией Git одновременно с командными серверами только для чтения — создаваемые скрипты и правила автоматически сохраняются на вашем личном сервере.

• Зашифрованное хранилище (AES-256-GCM + TOTP)
Локальное шифрование паролей, API-ключей и кодов 2FA TOTP через Web Crypto (PBKDF2-SHA256 + AES-256-GCM) с автоблокировкой.
```
