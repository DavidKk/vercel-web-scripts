# 需求：注入页面组件 `<magky-*>` 品牌统一、通用隔离注入与 Tailwind 样式收敛

> **状态**：待评审确认（READY FOR REVIEW）  
> **修订时间**：2026-12-24  
> **分支**：`main`  
> **关联规格**：
>
> - [`injected-ui-magky-branding-and-tailwind.md`](./injected-ui-magky-branding-and-tailwind.md)（技术规格文档）
> - [`unified-theme-and-typography.md`](./unified-theme-and-typography.md)（统一主题与排版 Token 规范）
> - [`in-page-agent-pill.requirements.md`](./in-page-agent-pill.requirements.md)（页面浮动小药丸需求基线）
> - [`extension-injection-policy.md`](./extension-injection-policy.md)（顶层 HTML 注入边界策略）

---

## 1. 背景与现状痛点

### 1.1 历史标签命名残留（品牌语义割裂）

平台与插件已统一升级为 **Magky**（吉祥物 **Kiki**），但注入到第三方网页 DOM 中的自定义元素（Custom Elements）和宿主容器仍混用两代历史前缀：

- 第一代全称前缀 `<vercel-web-script-*>`（共 6 个组件：`notification`、`log-viewer`、`corner-widget`、`node-selector`、`marker-highlight-box`、`marker-label`）；
- 第二代缩写前缀 `<vws-*>` / `#vws-*`（共 5 类宿主节点：`vws-agent-pill`、`vws-agent-drawer`、`#vws-permission-modal-host`、`#vws-custom-confirm-host`、`#vws-page-launcher-*` / `#vws-bootstrap-data-*`）。

用户在浏览器 DevTools 检查元素、或自动化测试定位节点时仍看到 `<vercel-web-script-...>` 与 `<vws-...>`，与当前产品品牌不一致。

### 1.2 严格安全策略站点（YouTube / Google / 企业站点）注入受阻

此前页面浮动小药丸仅在页面 `MAIN` 世界由 `preset-ui.js` 挂载，存在三类稳定性短板：

1. **宿主站点 Trusted Types / CSP 拦截**：YouTube、Google Workspace 等开启 `Content-Security-Policy: require-trusted-types-for 'script'` 及受限 `trusted-types` 策略白名单的站点会拦截 `MAIN` 世界中的 HTML Sink 与内联样式；
2. **宿主前端框架侵入**：部分大型站点（如 Polymer / 微前端沙箱）对 `MAIN` 世界的 `CustomElementRegistry` 或 `document.body` 进行重写，易导致组件挂载丢失；
3. **强依赖远端服务与 `preset-ui.js` 拉取**：在未配置 Magky Server、离线或开启仅端侧模型（Browser AI / Web Local）的场景下，用户打开网页无法立即看到 Kiki 小药丸。

### 1.3 样式体系割裂与手写 CSS 膨胀

盘点当前仓库样式体积（合计约 **9,380 行 CSS**，不含 TS 内联样式）：

| 区域                                                                                                           | 当前状态                                                                                 | 主要痛点                                                                                                                 |
| :------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------- |
| **注入网页的 Shadow DOM 组件**（`preset/src/ui/**`、`shared/agent/**`、`shared/ui/**`、`permission-modal.ts`） | 约 **4,050 行独立 `.css`** + **约 450 行 TS 内联 `<style>` 字符串**，完全未接入 Tailwind | 每个组件各自重复手写 flex 布局、间距、字号、圆角、边框、颜色、按钮、下拉框与深浅色覆盖规则；维护成本高且易产生视觉偏差。 |
| **插件独立页面**（Popup / Admin / Sidepanel，`extension/src/ui/**`）                                           | 已配置 `extension/tailwind.config.ts`，但仍保留约 **5,040 行手写 `components-*.css`**    | HTML/TS 模板未充分利用已有的 Tailwind `mm-*` 语义工具类，存在大量只用一次的自定义布局与修饰类名。                        |

---

## 2. 核心目标与非目标（兼容性边界）

### 2.1 核心目标

1. **G1 — 注入 DOM 节点全面统一为 `<magky-*>` / `#magky-*`**：
   - 所有注入宿主页面的自定义元素标签名、弹窗宿主 `id`、挂载容器 `data-magky-*` 属性统一为 `magky-` 前缀；
   - 更新选点器（NodeSelector）与沙箱清理逻辑的自过滤前缀为 `magky-`，确保选点与高亮绝不误触任何 Magky 自身注入组件。
2. **G2 — 通用高可靠注入机制**：
   - 插件环境下，Kiki 小药丸与页内抽屉统一由 **Content Script（Chromium `ISOLATED` 世界）** 直接挂载至顶层 `document.documentElement`，免疫宿主网页 Trusted Types、CSP 与框架原型污染，支持 SPA 路由切换自愈，并与已登录的 Magky Server 自有 Kiki 严格互斥；
   - 独立 Tampermonkey 脚本模式（无插件）保留 `preset-ui.js` `MAIN` 世界兜底挂载，且全链路零 `TrustedHTML` Sink 报错。
3. **G3 — 注入组件与插件样式统一基于 Tailwind 收敛精简**：
   - 为注入网页的 Shadow DOM 组件建立统一的 **按需编译、固定 `px` 尺度（防宿主根字号 `rem` 污染）的共享 Tailwind 样式表**，通过 `adoptedStyleSheets` 单例复用；
   - 彻底消除 TS 文件中的裸内联大段 CSS 字符串（`quick-model-popover.ts`、`permission-modal.ts`、`confirm-dialog.ts`）；
   - 将注入层与插件层重复的布局、间距、字号、配色、按钮、卡片、列表样式收敛至 Tailwind 工具类与 `shared/theme/tokens.css`，**手写 CSS 总行数精简 55%~70%**，同时保持现有 UI 视觉与交互 **1:1 零退化**（含与 YGGIT 对齐的小药丸、模型切换弹层与侧栏）。

### 2.2 非目标与向后兼容红线（严禁破坏存量数据）

为保证用户升级无感、无需清空配置、已发布脚本免改运行，以下内部协议键名**明确不在本次重命名范围内**：

1. **持久化存储键名保持不变**：`chrome.storage.local` / `localStorage` 中的存量键（如 `vws_gm_*`、`vws.agent.*`、`vws_agent_chat_sessions`）保持原名，零数据丢失；
2. **跨世界内部通信协议常量保持兼容**：`postMessage` `source` 与内部桥接事件名保持兼容；
3. **已发布用户脚本公开契约保持兼容**：
   - `GM_*` / `GME_*` 全局函数名保持不变；
   - Page WebMCP 注册工具名前缀 `vws.{scriptKey}.{localName}` 保持不变；
   - `preset/src/ui/shared/vws-ui-tokens.css` 中的 `--vws-*` CSS 变量保留（映射到 `--mm-*` 语义变量），确保引用了 `--vws-*` 的存量用户脚本浮层样式不破损。

---

## 3. 全量注入节点改名清单

| 序号 | 模块                       | 旧标签 / 宿主标识                                                       | 新标签 / 宿主标识                                                                 | 所在源码位置                                                           |
| :--: | :------------------------- | :---------------------------------------------------------------------- | :-------------------------------------------------------------------------------- | :--------------------------------------------------------------------- |
|  1   | Kiki 浮动小药丸            | `<vws-agent-pill>`                                                      | **`<magky-agent-pill>`**                                                          | `preset/src/ui/agent-pill/agent-pill-element.ts`                       |
|  2   | Kiki 页内侧栏抽屉          | `<vws-agent-drawer>`                                                    | **`<magky-agent-drawer>`**                                                        | `preset/src/ui/agent-pill/agent-drawer-element.ts`                     |
|  3   | 页面通知吐司               | `<vercel-web-script-notification>`                                      | **`<magky-notification>`**                                                        | `preset/src/ui/notification/index.ts`                                  |
|  4   | 页内日志查看器             | `<vercel-web-script-log-viewer>`                                        | **`<magky-log-viewer>`**                                                          | `preset/src/ui/log-viewer/index.ts`                                    |
|  5   | 角落悬浮挂件               | `<vercel-web-script-corner-widget>`                                     | **`<magky-corner-widget>`**                                                       | `preset/src/ui/corner-widget/index.ts`                                 |
|  6   | 页面节点选择器             | `<vercel-web-script-node-selector>`                                     | **`<magky-node-selector>`**                                                       | `preset/src/ui/node-selector/NodeSelector.ts`                          |
|  7   | 节点高亮框                 | `<vercel-web-script-marker-highlight-box>`                              | **`<magky-marker-highlight-box>`**                                                | `preset/src/ui/node-selector/MarkerHighlightBox.ts`                    |
|  8   | 节点高亮标签               | `<vercel-web-script-marker-label>`                                      | **`<magky-marker-label>`**                                                        | `preset/src/ui/node-selector/MarkerLabel.ts`                           |
|  9   | 节点悬浮工具条宿主         | `<div class="nt-host">`                                                 | **`<magky-node-toolbar>`**（Shadow DOM 隔离）                                     | `preset/src/ui/node-toolbar/NodeToolbarManager.ts`                     |
|  10  | 脚本权限授权弹窗宿主       | `#vws-permission-modal-host`                                            | **`#magky-permission-modal-host`**（或 `<magky-permission-modal>`）               | `extension/src/bridge/permission-modal.ts`                             |
|  11  | 统一二次确认弹窗宿主       | `#vws-custom-confirm-host`                                              | **`#magky-confirm-host`**（或 `<magky-confirm-dialog>`）                          | `shared/ui/confirm-dialog.ts`                                          |
|  12  | 页面启动器与引导模板 ID    | `#vws-bootstrap-data-*` / `#vws-page-launcher-*`                        | **`#magky-bootstrap-data-*` / `#magky-page-launcher-*`**                          | `extension/src/bridge/constants.ts`                                    |
|  13  | 动态沙箱标记与宿主归属属性 | `data-vws-agent-element` / `data-vws-owner` / `data-vws-ext-agent-host` | **`data-magky-agent-element` / `data-magky-owner` / `data-magky-ext-agent-host`** | `live-code-runner.ts` / `agent-pill/index.ts` / `inpage-agent-host.ts` |

---

## 4. Tailwind 样式统一与精简要求

### 4.1 注入网页组件（Shadow DOM）样式要求

1. **严禁污染宿主网页 & 严禁被宿主网页污染**：
   - 所有注入组件运行在各自的 `ShadowRoot` 内（包括原先挂在普通 `div.nt-host` 上的 `NodeToolbarManager` 一并迁入 Shadow DOM），绝不向宿主页面 `document.head` 注入全局 Tailwind CSS；
   - **防 `rem` 缩放变形**：注入层 Tailwind 配置必须全部采用固定 **`px` 单位**（间距、字号、圆角、宽高），防止淘宝、YouTube 等修改了 `html { font-size }` 的站点导致注入组件放大或缩小。
2. **高复用与低体积**：
   - 所有注入组件共享同一份按需裁剪后的 `injected-tailwind.generated.css`（预估产物体积 `<= 22 KB` 未压缩 / `<= 5 KB` gzip），在单页内通过单个构造 `CSSStyleSheet` 实例供所有 `<magky-*>` ShadowRoot 共享；
   - 组件私有 CSS 文件仅保留 Tailwind 无法直接表达的 `:host` 隔离边界、小药丸弹簧与双残影 `@keyframes`、以及拖拽动态位移过渡态。
3. **深浅色主题自动同步**：
   - 统一消费 `shared/theme/tokens.css` 的 `--mm-*` 语义色板，在 `light` / `dark` / `auto`（跟随系统 `prefers-color-scheme`）三种模式下均保持清晰对比度。

### 4.2 插件独立页面（Popup / Admin / Sidepanel）样式要求

1. 继续使用 `extension/tailwind.config.ts` 编译 `shell.css`；
2. 梳理 `extension/src/ui/styles/components-*.css`（约 5,040 行），将重复的弹性布局、网格、间距、文本字号颜色、通用卡片与分割线合并为 Tailwind utility 或精简 `@apply` 基础原语，显著降低手写 CSS 维护面；
3. 严禁改变 Popup、Admin 各面板及 Sidepanel 的现有布局尺寸、交互动画与视觉观感。

---

## 5. 分阶段交付与验收标准（Acceptance Criteria）

- **AC1（品牌一致性）**：在任意注入网页（如百度、YouTube）与 Magky Server 页面的 DOM 树中，所有注入自定义元素与弹窗宿主均以 `magky-` 开头；仓库源码（除历史归档文档外）不再存在 `<vercel-web-script-*>` 或 `<vws-agent-*>` 标签定义，并由 `pnpm run check:guards` 强制守卫。
- **AC2（跨站点通用性）**：在 YouTube（`https://www.youtube.com/watch?v=...`）、Google、GitHub、百度及 Magky Server（登录前/登录后）页面，`<magky-agent-pill>` 均无报错正常展示、拖拽、展开、`⌘J` 唤起、切换「模型与平台」弹层、打开侧栏；在 Magky Server 登录后页面仅渲染一份 Server 自有 `<magky-agent-pill>`，不出现双药丸或双侧栏。
- **AC3（防宿主样式干扰）**：在人为设置 `html { font-size: 10px !important; color: red !important; }` 的宿主测试页上，`<magky-agent-pill>`、`<magky-agent-drawer>`、权限授权弹窗与确认框的字号、间距、配色均不受宿主影响。
- **AC4（样式精简度与构建联通性）**：
  - `quick-model-popover.ts`、`permission-modal.ts`、`confirm-dialog.ts` 零大段内联手写 CSS；
  - 注入层手写 `.css` 总行数由 ~4,050 行降至 **<= 1,400 行**（缩减 >= 65%）；插件层手写 `components-*.css` 同步去重瘦身；
  - Next.js Web（`pnpm build` / `pnpm dev`）、Preset（`preset.js` / `preset-ui.js`）、Extension（`content-bridge.js` / `admin.js` / `popup.js` / `sidepanel.js`）与 Jest 单测四端构建与 `pnpm run check:all` 100% 通过。
