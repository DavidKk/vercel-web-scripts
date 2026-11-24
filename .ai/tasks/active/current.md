# Active tasks

Status: **COMPLETED**（2026-11-23 — 页面浮动 AGENT 小药丸与后台模型接入）

## Execution list

- [x] **In-page Agent Pill & Model Channel Hub**
  - Requirements: `../../specs/in-page-agent-pill.requirements.md`
  - Scope:
    1. **纯 OpenAI 客户端 (Zero-SDK)**：基于原生 `fetch` 实现多平台模型 Chat Completions、SSE 流式解析与连通性测速，严禁引入第三方 AI SDK。已落地于 `shared/agent/` 并通过完整单测。
    2. **后台模型接入管理页面优化**：对标 Yggdrasil 与扩展后台统一规范（`admin.html#models`），左侧提供渠道卡片列表与状态，右侧提供渠道配置表单、API Key 明暗切换、连接测试与快捷激活；整合页面常驻药丸全局控制卡片。
    3. **入参敏感信息机器过滤**：在 Observation 入参层剥离 Cookie、Token，账号密码表单强制执行“只填不读”。已落地于 `shared/agent/sensitive-filter.ts` 与 `page-controller-adapter.ts`。
    4. **扩展全量控制与专属授权**：改写脚本、运行脚本、管理脚本与配置；支持在模型快捷弹窗中一键开启“允许全部操作（跳过敏感工具权限确认）”并持久化；与常规 `ScriptPermissionRegistry` 彻底物理隔离并保留全量审计记录。
    5. **In-page Agent Pill UI**：1:1 对标 Yggdrasil 实现 Mini Pill 胶囊、展开输入条、Quick Card 浮层（向下压瘪回流动效）、双残影异地展开/收起蜕变动画、以及模型快捷切换弹窗（支持多渠道选择、模型切换、允许全部操作开关），已去掉输入条上的“允许本次”。已落地于 `preset/src/ui/agent-pill/`。
    6. **全项目国际化与油猴说明剔除**：完成全插件页面（Popup、Admin 7个标签页、Sidepanel、In-page Agent Pill & Quick Card、右键菜单）多语言架构，以英文为保底，支持实时切换；彻底移除所有油猴/Tampermonkey 脚本支持的相关说明与冗余安装引导。
    7. **全局自定义滚动条规范（scroll-overflow skill）**：对标 `scroll-overflow` 规范，所有滚动容器隐藏系统原生滚动条，采用 2px 无交互 (`pointer-events: none`) 指示器；边界弹性压缩与立即脱钩回弹；800ms 空闲渐隐与悬停高亮；全量覆盖 Extension Admin（Servers, Scripts, Permissions, Rules, Logs, Models）、Sidepanel、Preset In-Page Agent Pill & Quick Card、Command Palette 以及 Next.js Web App（`<ScrollArea>`）。已通过全量 132 个测试套件、5 项 TS 类型校验及生产打包构建。
    8. **GPT OpenAPI 提供商与输入+建议下拉整合（Input + Suggestion）**：
       - 支持 `gpt` OpenAPI 提供商（OpenAI GPT OpenAPI），加入预设及选择列表。
       - 调整模型配置页布局结构：Base URL 与模型列表接口（Models List Endpoint，默认 `/models`）、API 密钥（提前至模型选择前）、默认模型（Default Model）。
       - 默认模型整合为 Input + Suggestion Combobox：支持自由手动输入任意自定义模型 ID，同时支持下拉快速选择预设或拉取到的在线模型，附带实时过滤、外部点击收起与展开状态管理。
       - 支持「拉取模型（Fetch Models）」操作：一键从服务端接口拉取在线可用模型清单并动态合并到建议列表，提供加载转圈与操作状态反馈。
       - 后台导航多语言切换按钮右侧展开 Chevron 图标已彻底移除，保持极简球形图标+文字布局。
         10: 9. **自定义滚动条 1px 仅展示位置与语言下拉不换行**：
         - 强制自定义滚动条为仅展示位置的纯指示器（非拖动，`pointer-events: none`），指示槽与滑块视觉宽度统一设为 1px（横向高度 1px）。
         - 多语言下拉菜单项文字强制不换行（`whitespace-nowrap`），拉宽下拉容器（`w-max min-w-[220px]`），完美适配“Follow System (English)”等超长选项。
    9. **全插件暗黑模式（Dark Mode 全面落地）**：
       - 建立统一主题系统（`shared/theme/index.ts`），支持跟随系统（Auto）、浅色（Light）、深色（Dark）三种模式。
       - 支持系统偏好实时响应（`matchMedia('(prefers-color-scheme: dark)')`）及多窗口多标签页跨进程同步（`chrome.storage.local` + `storage.onChanged`）。
       - 全局 CSS 变量调色盘深度适配 Tailwind：将 `colors.mm.*` 映射为 CSS 变量并支持透明度后缀语法；覆盖 Admin 后台、Popup 弹窗和 Sidepanel 侧边栏所有视图。
       - 在 Admin 顶部导航与 Popup、Sidepanel 快捷操作栏中集成主题切换控制器，提供 Sun / Moon / Monitor 极简图标与状态指示。
       - 满足 Chrome MV3 CSP 规范，零内联脚本安全约束。全量 133 个测试套件通过（1011 测试用例），TS 类型校验及扩展打包构建全绿。
    10. **小药丸设置图标直通后台配置**：
        - 在页面浮动小药丸（In-Page Agent Pill）输入条右侧添加设置齿轮图标按钮（`.btn-model-settings`）。
        - 点击设置齿轮图标即可直接唤起并聚焦到 Chrome 扩展后台配置页面（`admin.html#agents/inpage`）。
        - 后台采用 `focusOrOpenExtensionPage`，若已打开后台标签页则直接聚焦并切换至对应路由，避免重复打开新标签页。
        - 全量 135 个测试套件（1026 个测试用例）全部通过，打包与类型检查零报错。

## 参考

| 主题                 | 文档                                                                            |
| -------------------- | ------------------------------------------------------------------------------- |
| 本需求规格           | `../specs/in-page-agent-pill.requirements.md`                                   |
| 本技术规格           | `../specs/in-page-agent-pill.md`                                                |
| 参考对标工程         | `/Users/davidjones/Develop/ops/apps/yggdrasil/components/git/agent/`            |
| 模型接入对标         | `/Users/davidjones/Develop/ops/apps/yggdrasil/app/(workspace)/settings/models/` |
| 已有 Sidepanel Agent | `../specs/extension-webmcp-agent.md`                                            |
| WebMCP 原生工具      | `../specs/extension-page-webmcp.md`                                             |
| 稳定架构事实         | `../context/summary.md`                                                         |
