# 技术规格：注入页面组件 `<magky-*>` 品牌统一、通用隔离注入与 Tailwind 样式架构

> **状态**：待评审拍板（PROPOSED ARCHITECTURE / READY FOR APPROVAL）  
> **修订时间**：2026-12-24  
> **需求文档**：[`injected-ui-magky-branding-and-tailwind.requirements.md`](./injected-ui-magky-branding-and-tailwind.requirements.md)  
> **关联架构**：[`unified-theme-and-typography.md`](./unified-theme-and-typography.md)、[`in-page-agent-pill.md`](./in-page-agent-pill.md)

---

## 0. 核心技术决议（Decisions）

|   #    | 决策项                                      | 选定方案                                                                                                                                  | 核心理由与约束                                                                                                                                                                                                                                                |
| :----: | :------------------------------------------ | :---------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **D1** | **注入 DOM 命名规范**                       | 全面统一为 **`<magky-*>` / `#magky-*` / `data-magky-*`**                                                                                  | 彻底清除 `<vercel-web-script-*>` 与 `<vws-agent-*>` 历史残留；持久化存储键（`vws_gm_*`、`vws.agent.*`）与用户脚本公开契约（`vws.{scriptKey}.*`、`--vws-*` 变量别名）保持不变，确保零迁移破坏。                                                                |
| **D2** | **小药丸通用注入世界**                      | **插件 Content Script（`ISOLATED` World）主挂载 + `preset-ui.js`（`MAIN` World）仅作无插件 TM 兜底**                                      | Chromium `ISOLATED` 世界拥有独立 V8 Realm 与独立 `CustomElementRegistry`，天然免疫宿主网页 Trusted Types、CSP、`Element.prototype` / Polymer 篡改，且离线/未配服务端亦可即时渲染；挂载根节点统一为 `document.documentElement`。                               |
| **D3** | **Trusted Types 零 Sink**                   | 注入层与共享层严禁裸写 `.innerHTML =`；统一调用 `@shared/dom/safe-html.ts`（`setSafeInnerHtml` / `clearElementChildren`）                 | 三级降级：`<template>`（含 TrustedTypes Policy）→ `DOMParser` → 纯 DOM API 零 Sink 构建器（`createElement` / `createElementNS` / `createTextNode`），即便在 `MAIN` 世界 `trusted-types 'none'` 下也绝不抛错。                                                 |
| **D4** | **四端通用的 Shadow DOM Tailwind 构建管道** | 预编译单文件 **`shared/styles/injected-tailwind.generated.css`**（通过 `.css?raw` 导入 + 单例 `CSSStyleSheet` `adoptedStyleSheets` 共享） | `<magky-agent-pill>` 同时被 **Next.js Webpack**（`InPageAgentPillHost`）、**Vite Preset**、**Vite Extension** 与 **Jest** 四套工具链消费；预编译 + `?raw` 完美兼容四端现有加载器，零 Webpack/Vite/Jest 插件冲突，且在浏览器单页内仅解析一次 `CSSStyleSheet`。 |
| **D5** | **防宿主 `rem` 缩放铁律**                   | 注入专用 `tailwind.injected.config.ts` **全量使用 `px` 绝对单位**（禁用 `rem` 与全局 `preflight`）                                        | Shadow DOM 会继承宿主页面 `<html>` 的 `font-size`（例如部分站点设 `html { font-size: 10px }` 会导致默认基于 `rem` 的 Tailwind 组件缩小至 62.5%）。全 `px` 配置从根源杜绝尺寸变形。                                                                            |
| **D6** | **色彩与排版唯一真相源**                    | 统一复用 `shared/theme/tokens.css` 的 `--mm-*` / `--mm-color-*` 变量                                                                      | 注入层与插件层共用完全相同的 Tailwind 语义类名（`bg-mm-surface`、`text-mm-ink`、`border-mm-border`、`text-mm-ui`、`shadow-mm` 等），自动适配深浅色模式。                                                                                                      |
| **D7** | **确定性守卫防回退**                        | 在 `scripts/check-agent-guards.mjs` 增加静态规则检查                                                                                      | CI 与 `pre-commit` 自动拦截新增 `<vercel-web-script-*>`、`<vws-agent-*>` 及注入 UI 目录下的裸 `.innerHTML =` 赋值。                                                                                                                                           |

---

## 1. 总体架构拓扑

```mermaid
flowchart TB
    subgraph BuildTime["构建期双轨 Tailwind 管道 (Build & Watch)"]
        Tokens["shared/theme/tokens.css (--mm-* 唯一真相源)"]
        InjCfg["tailwind.injected.config.ts (全 px 尺度 / preflight:false)"]
        ExtCfg["extension/tailwind.config.ts (插件独立页配置)"]
        Tokens --> InjBuild["scripts/build-injected-tailwind.mjs"]
        InjCfg --> InjBuild
        InjBuild --> GenCss["shared/styles/injected-tailwind.generated.css (?raw)"]
        Tokens --> ExtBuild["buildShellCss (PostCSS)"]
        ExtCfg --> ExtBuild
        ExtBuild --> ShellCss["extension/dist/shell.css (Popup / Admin / Sidepanel)"]
    end

    subgraph RuntimeTab["宿主网页运行期 (Target Web Page, e.g. YouTube)"]
        DocRoot["document.documentElement"]
        IsolatedHost["content-bridge.js (ISOLATED World)<br/>inpage-agent-host.ts"]
        SharedSheet["单例 CSSStyleSheet (injected-tailwind)"]
        Pill["&lt;magky-agent-pill&gt; (#shadow-root)"]
        Drawer["&lt;magky-agent-drawer&gt; (#shadow-root)"]
        PermModal["&lt;magky-permission-modal&gt; (#shadow-root)"]
        ConfirmModal["&lt;magky-confirm-dialog&gt; (#shadow-root)"]
        PresetUi["preset-ui.js (MAIN World)<br/>&lt;magky-log-viewer&gt; / &lt;magky-notification&gt; / &lt;magky-node-selector&gt; / &lt;magky-node-toolbar&gt;"]

        IsolatedHost -->|挂载 & SPA 自愈| DocRoot
        DocRoot --> Pill
        DocRoot --> Drawer
        DocRoot --> PermModal
        DocRoot --> ConfirmModal
        PresetUi -->|按需挂载工具浮层| DocRoot

        GenCss --> SharedSheet
        SharedSheet -.->|adoptedStyleSheets 零拷贝复用| Pill
        SharedSheet -.->|adoptedStyleSheets 零拷贝复用| Drawer
        SharedSheet -.->|adoptedStyleSheets 零拷贝复用| PermModal
        SharedSheet -.->|adoptedStyleSheets 零拷贝复用| ConfirmModal
        SharedSheet -.->|adoptedStyleSheets 零拷贝复用| PresetUi
    end
```

---

## 2. 模块一：`<magky-*>` 注入元素全量重命名与自过滤设计

### 2.1 标签名、宿主节点与属性改造映射

1. **Agent 核心注入组件（跨 Server / Extension / Preset 共用）**：
   - `preset/src/ui/agent-pill/agent-pill-element.ts`：`'vws-agent-pill'` → **`'magky-agent-pill'`**（类名同步保留 `VwsAgentPillElement` 别名导出以免破坏外部引用，主导出 `MagkyAgentPillElement`）；
   - `preset/src/ui/agent-pill/agent-drawer-element.ts`：`'vws-agent-drawer'` → **`'magky-agent-drawer'`**；
   - `preset/src/ui/agent-pill/index.ts`、`extension/src/bridge/inpage-agent-host.ts`、`components/agent/InPageAgentPillHost.tsx`、`extension/src/pages/admin/admin.ts`：
     - 选择器全部更新为 `'magky-agent-pill'` / `'magky-agent-drawer'`；
     - 归属属性更新为 `data-magky-owner="extension" | "server"`、`data-magky-ext-agent-host="1"`；
   - `preset/src/ui/agent-pill/live-code-runner.ts`：
     - 动态创建节点追踪属性更新为 `data-magky-agent-element="true"`（`undoSandboxModifications` 同时清理新旧属性以平滑过渡）。

2. **Preset UI 注入工具组件**：
   - `preset/src/ui/notification/index.ts`：`TAG = 'magky-notification'`；
   - `preset/src/ui/log-viewer/index.ts`：`TAG = 'magky-log-viewer'`；
   - `preset/src/ui/corner-widget/index.ts`：`TAG_NAME = 'magky-corner-widget'`；
   - `preset/src/ui/node-selector/NodeSelector.ts`：`TAG_NAME = 'magky-node-selector'`；
     - **关键联动修复**：第 91 行与第 107 行的节点拾取忽略前缀由 `startsWith('vercel-web-script-')` 升级为：
       ```ts
       function isMagkyInjectedTag(tagName: string): boolean {
         const lower = tagName.toLowerCase()
         return lower.startsWith('magky-') || lower.startsWith('vercel-web-script-')
       }
       ```
       这同时修复了此前 `NodeSelector` 可能会拾取到小药丸或权限弹窗的潜在隐患！
   - `preset/src/ui/node-selector/MarkerHighlightBox.ts` & `index.css`：`TAG_NAME = 'magky-marker-highlight-box'`；
   - `preset/src/ui/node-selector/MarkerLabel.ts`：`TAG_NAME = 'magky-marker-label'`；
   - `preset/src/ui/node-toolbar/NodeToolbarManager.ts`：原先直接在宿主 Light DOM 创建 `<div class="nt-host">` 并内联 `<style>`，本次升级为自定义元素/宿主 **`<magky-node-toolbar>` + Open ShadowRoot + `adoptedStyleSheets`**，彻底消除对宿主页面全局类名的暴露。

3. **Extension Bridge 弹窗宿主与启动器节点**：
   - `extension/src/bridge/permission-modal.ts`：`#vws-permission-modal-host` → **`#magky-permission-modal-host`**；
   - `shared/ui/confirm-dialog.ts`：`#vws-custom-confirm-host` → **`#magky-confirm-host`**；
   - `extension/src/bridge/constants.ts`：
     - `BOOTSTRAP_DATA_PREFIX = 'magky-bootstrap-data-'`
     - `LAUNCHER_SCRIPT_PREFIX = 'magky-page-launcher-'`

---

## 3. 模块二：Shadow DOM Tailwind 架构设计（防污染 + 高复用）

### 3.1 为什么必须使用固定 `px` 尺度的 `tailwind.injected.config.ts`

Tailwind 默认工具类全部基于 `rem`（如 `p-3 = 0.75rem`、`text-xs = 0.75rem`、`w-72 = 18rem`）。在独立应用（Popup/Admin/Web）中，`<html>` 根字号恒为 `16px`；但在注入第三方网页时，Shadow DOM **会继承宿主页面的 `html { font-size }`**（许多电商站、移动端响应式站将 `html` 设为 `10px`、`12px` 或动态 `vw`）。

因此在根目录新增 **`tailwind.injected.config.ts`**：

- `corePlugins: { preflight: false }`（不使用全局 Reset，避免破坏组件内部表单默认行为，由 `shared/styles/injected-tailwind.input.css` 提供紧凑的 `:host` 级盒模型与继承隔离开头）；
- `darkMode: ['selector', ':host([data-theme="dark"]), [data-theme="dark"]']`；
- `content` 精确扫描所有注入组件模板文件：
  - `preset/src/ui/**/*.{ts,html}`
  - `shared/agent/**/*.{ts,tsx}`
  - `shared/ui/**/*.ts`
  - `extension/src/bridge/permission-modal.ts`
- **全 `px` 主题尺度覆盖**：
  - `spacing`：`0: '0px'`, `0.5: '2px'`, `1: '4px'`, `1.5: '6px'`, `2: '8px'`, `2.5: '10px'`, `3: '12px'`, `3.5: '14px'`, `4: '16px'`, `5: '20px'`, `6: '24px'`, `7: '28px'`, `8: '32px'`, `9: '36px'`, `10: '40px'`, `12: '48px'` … 全部为确定性 `px`；
  - `fontSize`：对齐 `shared/theme/tokens.css` 的 `mm-micro (10px)`、`mm-caption (11px)`、`mm-ui (12px)`、`mm-body (13px)`、`mm-title (14px)`、`mm-page (15px)` 及标准 `xs (12px)` / `sm (13px)` / `base (14px)` / `lg (16px)`；
  - `borderRadius`：`sm: '4px'`, `DEFAULT: '6px'`, `md: '6px'`, `lg: '8px'`, `xl: '12px'`, `2xl: '16px'`, `full: '9999px'`；
  - `colors.mm`：完整复用 `extension/tailwind.config.ts` 中的 `mmPalette`（基于 `--mm-color-*` RGB 变量，支持 `bg-mm-surface/95`、`border-mm-accent/35` 等透明度修饰符！）。

### 3.2 共享样式表注入器 `shared/styles/injected-styles.ts`

```ts
import { appendAdoptedStyles } from '@shared/adopted-page-styles'
import injectedTailwindCss from '@shared/styles/injected-tailwind.generated.css?raw'

/**
 * 将共享的按需 Tailwind 样式表（含 --mm-* 深浅色变量与 :host 隔离重置）与可选组件动画样式表挂载到 ShadowRoot。
 * 底层利用 appendAdoptedStyles 的 CSSStyleSheet 缓存池，同一页面内多个 <magky-*> 组件共享同一个底层 CSSStyleSheet 实例。
 */
export function applyMagkyShadowStyles(shadowRoot: ShadowRoot, componentCss?: string): void {
  appendAdoptedStyles(shadowRoot, injectedTailwindCss)
  if (componentCss) {
    appendAdoptedStyles(shadowRoot, componentCss)
  }
}
```

> **Light DOM 兼容（如 `mm-sidepanel-app` 中复用的 `QuickModelPopoverController`）**：当 `mountRoot` 是插件自身的 `Document` / `HTMLElement`（已加载 `shell.css`）时，直接命中 `shell.css` 中同名的 Tailwind 类，无需任何额外 `<style>` 注入！这意味着 **`QuickModelPopoverController` 的 230 行内联 CSS 可以 100% 删除**！

### 3.3 构建与开发态热更新集成（`scripts/build-injected-tailwind.mjs`）

- 使用项目已安装的 `postcss` + `tailwindcss` Node API 编写轻量编译脚本 `scripts/build-injected-tailwind.mjs`（支持单次构建与 `--watch` 模式）：
  - `pnpm build` / `pnpm run build:preset` / `pnpm run build:extension` 前自动生成最新 `shared/styles/injected-tailwind.generated.css`；
  - `pnpm dev` 中并入 `concurrently` 监听链，修改任意注入组件 TS/HTML 类名时毫秒级增量重编 `injected-tailwind.generated.css`，随即触发 Next.js / Vite Preset / Vite Extension 自动热更新。

---

## 4. 模块三：各组件 CSS 瘦身落地拆解

| 目标模块                                                                                 |  当前 CSS 行数  | 改造方式                                                                                                                                                          | 预期保留 CSS 行数 |
| :--------------------------------------------------------------------------------------- | :-------------: | :---------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------: |
| `shared/agent/quick-model-popover.ts`                                                    | ~230 行（内联） | DOM 节点直接改用 Tailwind `mm-*` utility 类（Shadow DOM 与 Sidepanel Light DOM 天然共用同一套类名）                                                               |     **0 行**      |
| `shared/ui/confirm-dialog.ts`                                                            | ~125 行（内联） | Backdrop / Panel / Title / Message / Button 全部改用 Tailwind utility 类 + `applyMagkyShadowStyles`                                                               |     **0 行**      |
| `extension/src/bridge/permission-modal.ts`                                               | ~105 行（内联） | 弹窗布局、风险高亮框（`border-mm-danger bg-mm-danger-soft`）、按钮组全部改用 Tailwind utility 类                                                                  |     **0 行**      |
| `preset/src/ui/agent-pill/agent-pill.css`                                                |    1,401 行     | 头部、按钮、输入框、Quick Card、命令菜单、代码块操作栏迁入 Tailwind；仅保留 `:host` 变量微调、Pointer 拖拽定位与双残影/弹簧展开 `@keyframes`                      |    **~360 行**    |
| `shared/agent/sidebar-view/sidebar.css`                                                  |     978 行      | 顶栏、空状态、气泡、快捷指令卡、输入框、升级倒计时条迁入 Tailwind；仅保留 Markdown 排版细节（表格/代码高亮块）与 Spinner 动画                                     |    **~240 行**    |
| `preset/src/ui/{notification,log-viewer,corner-widget,node-selector,node-toolbar}/*.css` |    1,501 行     | 面板外壳、工具栏、按钮、表格行、标签徽章迁入 Tailwind + `applyMagkyShadowStyles`；仅保留拖拽手柄、高亮框动态坐标与过渡动画                                        |    **~450 行**    |
| `extension/src/ui/styles/components-*.css`                                               |    5,043 行     | 清理与 Tailwind utility 重复的单次布局规则，统一使用 `@apply` 提炼高频通用原子组件（`.mm-card`、`.mm-btn`、`.mm-badge`、`.mm-input`），消除散落的硬编码像素与颜色 | **压缩 30%~45%**  |

---

## 5. 分步实施清单（Execution Plan）

为保证每一步可独立编译、可单测验证、不引入视觉回归，按以下 **4 个阶段** 顺序推进：

1. **Phase 1 — `<magky-*>` 全量节点重命名与守卫落地**
   - 完成 §2 清单中全部 13 项 `<magky-*>` / `#magky-*` / `data-magky-*` 重命名及 `NodeSelector` 自过滤升级；
   - 将 `NodeToolbarManager` 升级为 `<magky-node-toolbar>` Shadow DOM 宿主；
   - 更新全部关联单测（`agent-pill-element.spec.ts`、`permission-modal-always-confirm.spec.ts` 等）并在 `scripts/check-agent-guards.mjs` 中加上命名与零裸 `innerHTML` 守卫。
2. **Phase 2 — Shadow DOM Tailwind 构建管道与零内联样式组件改造**
   - 新增 `tailwind.injected.config.ts`、`shared/styles/injected-tailwind.input.css`、`scripts/build-injected-tailwind.mjs`、`shared/styles/injected-styles.ts`，接入 `package.json` `dev` / `build` 脚本；
   - 率先完成 `quick-model-popover.ts`、`confirm-dialog.ts`、`permission-modal.ts` 三处零手写 CSS 改造并编写样式挂载单测。
3. **Phase 3 — 注入核心 UI（`<magky-agent-pill>` / `<magky-agent-drawer>` / Preset 工具浮层）Tailwind 化**
   - 重构 `agent-pill`、`sidebar-view` 及 `notification` / `log-viewer` / `corner-widget` / `node-selector` / `node-toolbar` 模板与样式表，将手写 CSS 压缩 65%+，保持 1:1 视觉与动画质感。
4. **Phase 4 — 插件独立页 `components-*.css` Tailwind 去重收敛与全量验收**
   - 收敛 `extension/src/ui/styles/components-*.css` 冗余样式；
   - 执行全量 Jest 单测、`pnpm format && pnpm lint && pnpm typecheck && pnpm run check:all`，并在真实页面（含 YouTube、百度、Magky Server 登录前/后）完成端到端验收。
