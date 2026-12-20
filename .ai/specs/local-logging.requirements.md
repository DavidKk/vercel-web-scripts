# 本地日志中心（服务 + 插件）需求文档

> 状态：Draft（待评审）  
> 适用版本：Magky Personal（预留 Team 外接扩展位）  
> 关联技术文档：[local-logging.md](file:///Users/davidjones/Develop/ops/cloud-services/vercel-web-scripts/.ai/specs/local-logging.md)

## 1. 背景与目标

Magky 已有统一的 `sessionId` / `runId` / `traceId` 链路标识，但当前只能复制 ID，缺少可反查的本地日志视图：

- Kiki 小药丸精简过程状态后（仅显示「正在查看… / 正在编写… / 正在思考…」），用户需要能通过 `Session ID / Run ID / Trace ID` 反查某次 Job 具体调用了什么、哪里出错、耗时多久。
- Magky Personal 部署在 Serverless/Edge + Turso 上，高频 Agent/工具/脚本运行日志**不应写入 Turso**，也**不引入自建日志服务或强制第三方 SaaS**。
- **服务（Web / Server）与插件（Chrome Extension）两端都必须有日志，且必须明确区分来源，避免混淆。**

## 2. 范围与职责边界

### 2.1 两端日志清晰区分

| 维度         | 服务日志（`domain: 'service'`）                                                                                                                                                                                     | 插件日志（`domain: 'extension'`）                                                                                                                       |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **定位**     | Web 工作台与服务端交互链路日志                                                                                                                                                                                      | 浏览器扩展、内容脚本与注入脚本运行时日志                                                                                                                |
| **覆盖内容** | Kiki 右侧抽屉 / 服务页小药丸的 `run_start`、`tool_start`、`tool_end`、`run_done`、`error`；WebMCP 工具调用与耗时；`/api/ai/chat` 及编辑器保存/发布的请求摘要与报错（含 `x-session-id` / `x-run-id` / `x-trace-id`） | 插件后台（background）、桥接（content-bridge）、脚本注入与启用/跳过决策、用户脚本 `GM_*` / `GME_*` 调用、权限弹窗决策、插件侧 Agent / WebMCP 调用与报错 |
| **存储方式** | 前端浏览器 **IndexedDB**（`magky-logs`），异步不阻塞 UI                                                                                                                                                             | 插件现有本地日志存储（`debug-log-store.ts`，与服务 IndexedDB 独立）                                                                                     |
| **查看入口** | Magky Web `/settings/logs`（主视图展示「服务日志」，提供插件日志状态/跳转）                                                                                                                                         | 插件 `admin.html#logs`（独立页面，明确标识「插件日志」，提供跳转服务日志链接）                                                                          |

### 2.2 明确不做（个人版 Non-Goals）

- 不自建独立后端日志微服务。
- 不将高频 Agent / 工具 / 脚本运行日志写入 Turso（Turso `audit_logs` 仍仅保留低频关键安全审计）。
- 个人版不强制接入 Axiom / Better Stack / Grafana Cloud Loki 等外部日志平台（仅在接口设计上为 **Team 版本**预留远端 Sink/Query 扩展口）。
- 不记录无浏览器参与的纯外部后台请求（如外部脚本直调 HTTP MCP）；该类场景属于未来 Team 版服务端日志接入范围。

## 3. 核心功能需求

### 3.1 链路关联（Session / Run / Trace）

- 所有与 Agent 或关键操作相关的日志必须携带可用的链路标识：`sessionId`、`runId`、`traceId`（按场景允许部分为空）。
- 在 **Kiki 右侧抽屉**的 [KikiRunInfoPopover.tsx](file:///Users/davidjones/Develop/ops/cloud-services/vercel-web-scripts/components/agent/workspace-agent/KikiRunInfoPopover.tsx) 中，每个 ID 旁提供**「查看日志」**快捷按钮：
  - 点击 `Session ID` → 跳转 `/settings/logs?sessionId=...`
  - 点击 `Run ID` → 跳转 `/settings/logs?runId=...`
  - 点击 `Trace ID` → 跳转 `/settings/logs?traceId=...`
- 插件 `admin.html#logs` 同样支持按 `sessionId` / `runId` / `traceId` 过滤，并支持点击 `traceId` 一键跳转已绑定服务的 `/settings/logs?traceId=...`。

### 3.2 保留策略配置（最大时间 + 最大日志条数）

用户要求**两端日志都必须支持设置「最大时间」与「最大日志条数」**：

1. **最大保留时间（`maxAge`）**
   - 预设选项：`1 天` / `3 天` / `7 天`（服务默认） / `14 天` / `30 天` / `不限时间`（同时仍受最大条数保护）。
   - 支持用户随时调整并持久化（服务存在 IndexedDB 配置项；插件存在 `chrome.storage.local`）。
2. **最大日志条数（`maxEntries`）**
   - 预设选项：`500` / `1000`（插件默认） / `2000`（服务默认） / `5000` / `10000`（也允许自定义正整数并做合理上下限校验）。
3. **自动淘汰与手动管理**
   - 满足**任一上限**（超过最大时间 **或** 超过最大条数）即自动淘汰最旧日志（FIFO）。
   - 保存新的更小上限时，**立即触发一次裁剪**并提示清理了多少条。
   - 展示当前用量（如：`当前 342 / 2000 条 · 最早记录 2 天前`）。
   - 提供**「清空全部」**按钮（必须使用项目自定义确认弹窗 `ConfirmDialog` / `showCustomConfirm`，禁止原生 `window.confirm`）。

### 3.3 服务日志页面（`/settings/logs`）

- 侧栏增加「日志」入口（归属 `/settings` 导航，与 Rules / Skills / Models 风格一致）。
- **明确标识来源**：页面顶部/行内徽章清晰区分 **`服务`**（`service`）与（可选导入/桥接展示的）**`插件`**（`extension`）。
- **筛选与搜索**：
  - 关键词搜索（匹配消息、模块、脱敏详情、ID）
  - 来源筛选：`全部` / `服务` / `插件`（若未来从插件桥接读取摘要时可用）
  - 级别筛选：`debug` / `info` / `ok` / `warn` / `error`
  - 链路精确筛选输入框 / URL 参数回显：`sessionId`、`runId`、`traceId`
  - 一键清除筛选按钮
- **列表与详情**：
  - 紧凑列表展示：时间、来源徽章、级别徽章、模块、摘要、耗时（`durationMs`）、短 ID（点击可复制）。
  - 点击行可展开脱敏后的 JSON 详情（入参摘要、返回值摘要、报错信息）。
  - 空态使用统一 `NoData` 组件，初始化使用骨架屏，完整支持中英文（i18n）及浅/深色主题。

### 3.4 插件日志页面（`admin.html#logs`）

- 在现有 [mm-logs-app.ts](file:///Users/davidjones/Develop/ops/cloud-services/vercel-web-scripts/extension/src/ui/logs/mm-logs-app.ts) 基础上补齐：
  - 明确标识为 **`插件日志`**（与服务日志区分）；
  - 新增 **保留策略设置（最大时间 + 最大日志条数）**，并与插件实际环形缓冲/存储清理联动；
  - 支持按 `sessionId` / `runId` / `traceId` 过滤；
  - 当检测到已配置服务地址时，提供跳转至服务端 `/settings/logs` 的快捷按钮（存在 `traceId` 时自动带上）。

### 3.5 Agent 自查能力（WebMCP）

- 在 `/settings/logs` 及全局/服务上下文暴露 **`mm_logs_query`** 只读 WebMCP 工具：
  - 参数：`sessionId?`、`runId?`、`traceId?`、`level?`、`module?`、`query?`、`limit?`。
  - 效果：Kiki 可直接反查本机 IndexedDB 日志，辅助诊断「刚才那个 Job 为什么失败」。

## 4. 安全、隐私与性能要求

- **脱敏**：写入前必须递归脱敏包含 `apiKey`、`token`、`secret`、`password`、`cookie`、`authorization` 等敏感键的值；禁止记录明文密钥。
- **单条上限**：单条 `meta` 序列化后截断保护（默认 ≤ 4 KB），避免大响应体塞满 IndexedDB。
- **非阻塞**：日志写入为异步 fire-and-forget，任何存储异常（如浏览器配额不足、无痕模式禁用 IndexedDB）必须静默降级到内存/console，**绝不影响业务流程和 Agent 对话**。
- **主题与多语言**：服务与插件两套日志 UI 均需完整支持浅/深色模式与中英文切换。

## 5. 验收标准

1. 在 Kiki 抽屉或服务页小药丸执行一次带工具调用的对话后，能在 `/settings/logs` 通过其 `sessionId`、`runId` 或 `traceId` 精确反查到完整事件（`run_start` → `tool_start/end` → `run_done` / `error`）。
2. 在插件执行脚本注入或插件侧 Agent 操作后，能在 `admin.html#logs` 看到标记为插件侧的日志，并支持按 `traceId` 过滤及跳转服务日志。
3. 在服务与插件两侧分别修改「最大时间」与「最大日志条数」后，刷新页面配置仍保留，且超出阈值的旧日志会被立即裁剪。
4. 日志详情中不出现任何明文 API Key / Token / Cookie / Password。
5. 清空日志使用自定义确认弹窗，无浏览器原生 `confirm`。
