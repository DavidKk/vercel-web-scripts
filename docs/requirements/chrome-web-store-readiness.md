# Chrome Web Store 上架合规与改造需求文档

- **状态**：Phase 1–3 代码与提审文本材料已就绪（见 [`chrome-web-store-submission.md`](./chrome-web-store-submission.md)；仅余商店视觉截图/演示视频与后台提单）
- **目标**：让 **Magky** Chrome 扩展（MV3）符合 Google Chrome Web Store 审核政策，降低人工审核拒审风险，同时简化本地开发与生产发布的一致性。
- **范围**：仅覆盖 Chrome 扩展端（`extension/`）、被打包进扩展的 `preset/` 运行时加载链路与打包脚本；不改变 Web 端 `/editor` 功能。

---

## 1. 背景与现状盘点

当前 `extension/dist/` 已通过本地构建（总大小约 **61 MB**），但按 Chrome Web Store MV3 政策逐项审查存在多处高风险拒审点：

| 级别   | 问题                                                           | 涉及位置                                                                                                       | 风险说明                                                                                 |
| :----- | :------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------- |
| **P0** | 远程拉取并执行扩展自身代码（`preset.js` / `preset-ui.js`）     | `extension/src/runtime/module-loader.ts`、`extension/src/page/config.ts`                                       | MV3 最核心红线：禁止远程托管代码（Remotely Hosted Code）                                 |
| **P0** | 存在 `new Function(...)` 与依赖中的 `eval` 告警                | `shared/csp-script-executor.ts`、`preset/src/ui/agent-pill/live-code-runner.ts`、`@page-agent/page-controller` | 静态扫描与人工审核高危命中项                                                             |
| **P0** | 动态剥离目标站点 CSP 响应头                                    | `extension/src/shell/csp-dnr-rules.ts`                                                                         | 使用 `declarativeNetRequest` 移除 `content-security-policy` 极易被判定为降低浏览器安全性 |
| **P0** | 生产包包含 5 个 Debug 浮球与 `localhost` 默认地址              | `extension/src/pages/admin/admin.ts`、`extension/src/ui/sidepanel/sidepanel.ts`、`extension/src/types.ts`      | 审核员可见调试入口与失效本地地址                                                         |
| **P0** | 权限与 `host_permissions` 过于宽泛（`<all_urls>` + 10 项权限） | `extension/manifest.json`                                                                                      | 触发严格人工审核，且需满足「单一用途原则」                                               |
| **P1** | 打包产物含 `~15.8 MB` `.js.map` 与 `27 MB` 单体 WASM           | `extension/dist/`、`extension/scripts/pack-extension-zip.mjs`                                                  | 上传与安装体积过大，且 `.map` 暴露源码结构                                               |
| **P1** | 缺少 `_locales/`、Privacy Policy 与逐项权限 Justification      | `extension/manifest.json`、Developer Dashboard                                                                 | 提交审核必填项                                                                           |
| **P2** | 缺少审核员复现说明与无 Key/离线可体验路径                      | Developer Dashboard                                                                                            | 审核员卡在登录或 LLM 配置页导致拒审                                                      |

---

## 2. P0 · 核心合规改造需求

### 2.1 移除扩展自身代码的远程 OTA 预加载（已初步对齐方向）

- **现状**：`extension/vite.config.ts` 已经将 `preset.js` 与 `preset-ui.js` 直接打进 `extension/dist/`，但 `module-loader.ts` 仍优先从远端拉取、404 才回退本地包；原本是为了本地开发期快速热更新。
- **目标**：
  - 生产（上架）环境 **100% 仅从本地扩展包加载**（`chrome.runtime.getURL('preset.js')` / `chrome.runtime.getURL('preset-ui.js')`），**彻底去掉扩展自身运行时的远程拉取与缓存预加载**；
  - 扩展自身能力升级完全依赖 Chrome 扩展商店自动更新机制；
  - 与服务器通信仅保留**纯数据**（规则 JSON、Vault 零知识密文、Agent API）及**用户主动安装/授权的用户脚本**。
- **收益**：
  - 直接消除最大 MV3 RCE 拒审风险；
  - 彻底根治「本地服务未启动或缓存过期导致跑旧版 `preset.js`」问题；
  - 减少首屏冷启动网络请求。

### 2.2 动态代码执行清理（`new Function` / `eval`）

- 排查并处理以下三处：
  1. `shared/csp-script-executor.ts`（第 451 / 491 行）：评估移除 `new Function` 回退路径，用户脚本统一走 Chrome 官方 `chrome.userScripts.execute`（`MAIN` / `ISOLATED` world）；
  2. `preset/src/ui/agent-pill/live-code-runner.ts`（第 71 行）：评估移除页内 `new Function` 沙箱执行，或仅允许通过 `userScripts` 在用户显式确认后执行；
  3. `@page-agent/page-controller`：核查打包后的 `extension/dist/page-tools-main.js` 中是否实际保留 `eval(`；如存在，考虑升级/打补丁或替换调用方式。

### 2.3 移除动态剥离站点 CSP 逻辑 & 精简 `declarativeNetRequest`（✅ 已拍板）

- **移除** `extension/src/shell/csp-dnr-rules.ts` 与 `extension/src/shell/csp-tab-reload.ts` 中移除 `content-security-policy` / `content-security-policy-report-only` 响应头并自动刷新标签页的逻辑。
- **生产构建移除** `declarativeNetRequest` 与 `declarativeNetRequestWithHostAccess` 权限；开发构建（`VITE_EXT_ENV=dev`）可按需保留本地 Ollama `Origin` 改写（生产包不带 `localhost` 白名单，改由提示用户配置 `OLLAMA_ORIGINS`）。

### 2.4 环境区分打包：生产构建彻底剔除 Debug 浮球与 `localhost` 白名单（✅ 已拍板）

- **方案**：通过构建环境变量（如 `VITE_EXT_ENV=dev|prod` / Vite `define: { __EXT_DEV__: ... }`）区分**开发包**与**生产/上架包**，在生产构建期通过条件编译 + Tree-shaking **物理剥离**所有仅开发用代码（不只隐藏 CSS，而是不进入产物体积）：
  - **Debug 浮球与调试状态模块**（生产包 0 字节）：
    - `mm-scripts-debug-panel`
    - `mm-logs-debug-panel`
    - `mm-permissions-debug-panel`
    - `mm-models-debug-panel`
    - `mm-sidepanel-debug-panel`
  - **`localhost` / `127.0.0.1` / `[::1]` 默认值与白名单**（生产包 0 残留）：
    - 移除默认 `baseUrl: 'http://localhost:7272'`（`extension/src/types.ts`），未配置服务时置空并引导用户填写生产域名；
    - 剔除针对 `localhost` / `127.0.0.1` 的专用放行白名单与默认提示（如开发期本地 Ollama/CPA 环回放行规则、`agent-llm-ollama-origin-bypass.ts` 默认白名单、开发期错误文案里的 `localhost` 硬编码）；
    - 开发期（`pnpm dev` / `VITE_EXT_ENV=dev`）完整保留本地调试浮球、热更新与 `localhost:7272` 连接能力。
  - **构建校验门禁**：在 `pack:extension`（生产模式）后增加产物静态检查，若产物中命中 `mm-.*-debug-panel`、`http://localhost:7272`、`*.js.map` 或非预期 `eval(` 则直接失败。

### 2.5 权限、`GM_*` / `GME_*` 与 WebMCP 实际依赖审计（已核查代码）

- **Manifest 权限逐项真实调用盘点**（基于全仓 `chrome.*` 统计）：

| 权限                                  | 调用次数 | 实际调用位置（含 WebMCP）                                                                                      | 结论                                                         |
| :------------------------------------ | :------: | :------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------- |
| `storage`                             |   289    | 全量配置、Vault、脚本缓存、WebMCP 状态                                                                         | **必留**                                                     |
| `tabs`                                |   106    | Popup、跨 Tab 消息、WebMCP `page-tools`、Agent 控制、`GM_openInTab`                                            | **必留**                                                     |
| `sidePanel`                           |    7     | 原生侧栏、Vault 录入、WebMCP 侧栏命令                                                                          | **必留**                                                     |
| `userScripts`                         |    8     | 用户脚本执行、`page-tools-main.js`（**WebMCP 核心**）                                                          | **必留**                                                     |
| `contextMenus`                        |    5     | `background.ts` 右键「打开 Agent 小药丸」                                                                      | **低敏可留**（不需要右键菜单可删）                           |
| `webNavigation`                       |    6     | `badge-navigation.ts`、`mm-sidepanel-app.ts`（监听 SPA `onHistoryStateUpdated`）                               | **可评估**（保留用于 SPA 准确刷新，或改用 `tabs.onUpdated`） |
| `scripting`                           |    4     | 仅 `background.ts`（重载后补注 `content-bridge.js`）与 `permission-manager.ts`（补注权限弹窗）                 | **可评估**（移除补注逻辑即可砍掉）                           |
| `unlimitedStorage`                    |    0     | 无专属 API，仅放宽 `chrome.storage.local` 10MB 上限                                                            | **建议精简**（若不上架本地大模型/超大缓存）                  |
| `declarativeNetRequest`               |    16    | **仅 2 处**：`csp-dnr-rules.ts`（剥离 CSP，3 处）+ `agent-llm-ollama-origin-bypass.ts`（仅本地 Ollama，13 处） | **强烈建议移除**（**WebMCP 完全不需要**）                    |
| `declarativeNetRequestWithHostAccess` |    —     | 仅配合上一项移除响应头                                                                                         | **强烈建议移除**                                             |

- **`GM_*` / `GME_*` 与 WebMCP 对照核查**：
  - 扩展 `EXTENSION_GRANTS`（`extension/src/page/config.ts`）**未申请** `cookies`、`webRequest`、`downloads`、`clipboardRead`、`clipboardWrite` 等额外高敏 Chrome 权限；`GM_webRequest`、`GM_cookie` 实际未在扩展中实现（仅文档/MCP 清单有残留，可清理）。
  - `GME_registerWebMcpTool` 与页面 WebMCP 能力只依赖 `userScripts`、`tabs`、`storage`、`sidePanel`，**不依赖** `declarativeNetRequest*` 或 `unlimitedStorage`。
  - `GM_registerMenuCommand` / `GM_unregisterMenuCommand` 对应浮球已移除，保留静默兼容空实现即可，不占用额外权限。
- **`web_accessible_resources`**：仅暴露确实需要被网页直接访问的资源，去除多余项。
- **产品定位收束（单一用途原则）**：
  - 统一对外定位为：**「面向网页的 AI 自动化助手与用户脚本管理器（含本地加密凭据辅助填表）」**，避免被视为拼盘工具。

### 2.6 WebMCP 最小化注入策略（✅ 已拍板：面向插件，尽量不注入页面）

- **核心原则**：内置网页操控工具主要服务于 **Magky 插件自身（小药丸 `<magky-agent-pill>` 与原生侧栏 `sidepanel.html`）**，不再向网页 `MAIN` world 注入注册 `vws.page.*`，实现平时浏览零 `MAIN` world 注入、零全局污染。
- **目标架构**：
  1. **内置 DOM 工具（`vws.page.*`：snapshot / click / fill / scroll / outline / page_meta 等）全部运行在 `ISOLATED` world（`content-bridge`）**：
     - 小药丸与原生侧栏共用同一套扩展内部工具调用通道（`content-bridge` 直接执行 + `chrome.tabs.sendMessage` 转发），**无需**向网页 `MAIN` world 注入 `page-tools-main.js`；
     - 不再依赖在网页上挂载 `navigator.modelContext` 来给插件自己调用；
     - 同步核查并剔除 `@page-agent/page-controller` 产物中未使用的 `executeJavascript` / `eval(`（必要时用轻量纯 DOM 实现替换）。
  2. **网页原生 `navigator.modelContext` 探测（可选按需）**：
     - 平时浏览 **零注入**；仅当用户主动唤起 Agent 且明确需要发现站点自身注册的原生 WebMCP 工具时，才按需执行一次只读探测（若无强需求可在上架首版默认关闭）。
  3. **用户脚本 `GME_registerWebMcpTool`**：
     - 仅在用户显式启用并匹配到当前站点的用户脚本时才生效，仍通过插件内部通道暴露给小药丸与侧栏。
- **额外收益**：
  - 彻底摆脱页面 CSP、Trusted Types 与宿主框架对 `MAIN` world 注入的干扰；
  - 显著缩小 `extension/dist/page-tools-main.js` 甚至在无需原生 WebMCP 时完全移除该入口，降低 Chrome Web Store 静态审核风险。

---

## 3. P1 · 打包产物与体积优化

1. **移除生产包 Source Map**：
   - 在商店打包脚本（如 `pack:extension:store`）中关闭 `sourcemap`，并在 `extension/scripts/pack-extension-zip.mjs` 中显式排除 `*.map`（可立减 **~15.8 MB**）。
2. **评估 `27 MB` ONNX WASM（`ort-wasm-simd-threaded.asyncify-*.wasm`）**：
   - 核查 Chrome Web Store 大小与解压后性能影响；
   - 决定策略：保留打包在扩展内 / 拆分为独立可选能力（注意：MV3 不能远程下载执行 WASM 脚本，若保留则需在审核备注说明 `'wasm-unsafe-eval'` 仅用于本地 `onnxruntime-web` 推理）。
3. **检查无用日志与报错**：
   - 上架包确保打开任意网页、Popup、Admin、Side Panel 时无异常报错或无效 `console.warn` 刷屏。
   - 日志级别与非用户向技术日志统一保持英文（已对齐完成）。

---

## 4. P1/P2 · 商店提审材料与国际化

1. **Manifest 国际化（`_locales/`）**：
   - 新增 `extension/_locales/{en,zh_CN}/messages.json`，`manifest.json` 中 `name`、`description`、`commands.*.description` 改为 `__MSG_*__`。
2. **Privacy Policy 页面（公网 HTTPS）**：
   - 明确披露：本地存储的数据、可能发送到用户自配 LLM/服务端的数据（网页上下文、截图）、Secret Vault 零知识端到端加密（不上传明文）、绝不出售或用于广告追踪。
3. **逐项权限英文 Justification**：
   - 为 `manifest.json` 中最终保留的每一项 `permissions`、`host_permissions` 与 `'wasm-unsafe-eval'` 准备清晰的英文审核说明。
4. **审核员演示指引**：
   - 准备商店截图（1280×800）、演示视频，以及给审核员的操作步骤（说明无需强制登录即可使用部分本地能力，并提供可选测试环境）。

---

## 5. 建议实施阶段与验收标准

| 阶段                              | 内容                                                                                                                                                | 验收标准                                                                                                    |
| :-------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------- |
| **Phase 1 · 止血与打包瘦身**      | 生产构建剔除 5 个 Debug 浮球、去除 `localhost` 默认值、排除 `*.map`、静态扫描 `eval(` / `new Function`                                              | 打包 zip 中零 `debug-panel`、零 `*.map`、无 `http://localhost:7272` 硬编码默认值                            |
| **Phase 2 · 移除 RCE 与安全红线** | `preset.js` / `preset-ui.js` 100% 本地包加载（移除远程 OTA 预加载）、移除/收敛 `new Function`、移除动态剥离 CSP 规则并精简 `declarativeNetRequest*` | 断网/无后端下扩展自身 `preset.js` / `preset-ui.js` / 小药丸 / 日志查看器均正常工作；全仓无剥离 CSP 动态规则 |
| **Phase 3 · 权限与提审材料**      | 精简 `manifest.json` 权限与 `web_accessible_resources`、补齐 `_locales/`、Privacy Policy 与权限 Justification 文案                                  | `pnpm format && pnpm lint && pnpm typecheck && pnpm run check:all` 全绿；全量单测与 `pack:extension` 通过   |

---

## 6. 待对齐决策清单（确认后再开工）

- **✅ 已确认（三态构建架构）**：
  - **1. 本地开发版（`pnpm dev` / `--watch`）**：唯一保留 5 个 Debug 浮球、sourcemap、SSE 自动重载与 `http://localhost:7272` 默认地址；具备完整能力 + 内核 OTA（`preset.js` / `preset-ui.js`）。
  - **2. 自装完整 / OTA 版（`pnpm run pack:extension` → `public/downloads/magickmonkey-chrome-extension.zip`）**：物理剔除 Debug 浮球、`http://localhost:7272` 默认值与 `*.map`（压缩产物）；完整保留远程内核 OTA（`preset-core` + `preset-ui` 自动同步最新代码）、Popup「更新运行时 / (New version)」、本地 ONNX WASM、Ollama DNR 与 `page_execute_script`。
  - **3. 商店合规版（`pnpm run pack:extension:store` / `VITE_EXT_ENV=prod` → `extension/dist-store/` → `public/downloads/magickmonkey-chrome-extension-store.zip`）**：仅通过 Chrome Web Store 发版更新，**0 字节远程内核 OTA**（`preset.js` / `preset-ui.js` 100% 本地随包加载），且物理剔除所有高风险代码（`eval(`、`new Function`、`page_execute_script`、`MAGICKMONKEY_RUN_PAGE_SANDBOX`、`declarativeNetRequest*`、ONNX WASM / `wasm-unsafe-eval`、Debug 浮球、`localhost:7272`、`*.map`），由 `extension/scripts/verify-store-bundle.mjs` 强校验兜底。
  - **双包 CI 发布（`.github/workflows/extension-release.yml`）**：每次 Release 同时构建并上传 `magickmonkey-chrome-extension.zip`（自装完整 OTA 版，兼容编辑器下载与自装自动检查更新）与 `magickmonkey-chrome-extension-store.zip`（直接上传 Chrome Web Store）。
- **⏳ 待确认**：
  1. **`preset.js` / `preset-ui.js` 远程预加载去留**：
     - **选项 A（推荐）**：开发和生产**彻底统一**只读本地扩展包（完全删除远程拉取 `preset.js` / `preset-ui.js` 代码，最干净、零缓存问题）。
     - **选项 B**：仅在 `dev` 构建允许远程拉取，生产构建彻底剔除。
  2. **本地 `27 MB` ONNX WASM 与 `'wasm-unsafe-eval'`**：
     - **选项 A**：继续保留打包在扩展内，审核备注说明用于本地推理。
     - **选项 B**：生产/上架包先剔除本地 ONNX/WASM 与 `'wasm-unsafe-eval'`（包体骤降，过审更快）。
  3. **`live-code-runner.ts`（Agent 生成代码页内执行）与 `new Function`**：
     - **选项 A**：移除 `new Function` 沙箱，统一改走 `chrome.userScripts.execute`（仅用户显式确认后运行）。
     - **选项 B**：上架版先禁用页内即席执行 JS 按钮，仅保留「保存为脚本」。
  4. **顺带确认（可本轮一起收口）**：
     - **Popup 菜单精简（12 行 → 6 行）**：是否一并落地？（顶栏是否保留「主题 / 语言」？卡片 3 是否多留 1 行「日志」？）
     - **`host_permissions` 策略**：保留 `<all_urls>` 写详尽 Justification，还是改 `optional_host_permissions` 按站授权？
     - **日志模块文案**：保持多语言（仅日志级别和打印内容英文），还是整个日志模块固定英文？
