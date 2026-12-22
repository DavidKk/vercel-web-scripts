# 本地日志中心（服务 + 插件）技术设计文档

> 状态：Draft（待评审）  
> 关联需求文档：[local-logging.requirements.md](file:///Users/davidjones/Develop/ops/cloud-services/vercel-web-scripts/.ai/specs/local-logging.requirements.md)

## 1. 总体架构

个人版采用 **「双端本地存储 + 统一数据结构与保留策略 + 预留 Team 远端适配器」** 架构，服务与插件明确分域、互不覆盖，并通过 `sessionId` / `runId` / `traceId` 串联排查：

```mermaid
flowchart LR
  subgraph Service["服务域 (domain = service)"]
    Drawer["Kiki 右侧抽屉 (WorkspaceAgentContext)"]
    PillSrv["服务页 Kiki 小药丸 (agent-pill)"]
    WebMcp["WebMCP / API 调用封装"]
    SrvStore["IndexedDB: magky-logs (logs + settings)"]
    SrvUI["/settings/logs + mm_logs_query"]
    Drawer --> SrvStore
    PillSrv --> SrvStore
    WebMcp --> SrvStore
    SrvStore --> SrvUI
  end

  subgraph Extension["插件域 (domain = extension)"]
    Bg["Background / Bridge / 注入调度"]
    Scripts["用户脚本 GM_* / GME_*"]
    Sidepanel["插件侧栏 / 第三方页小药丸"]
    ExtStore["Extension debug-log-store (chrome.storage.local)"]
    ExtUI["admin.html#logs"]
    Bg --> ExtStore
    Scripts --> ExtStore
    Sidepanel --> ExtStore
    ExtStore --> ExtUI
  end

  SrvUI -. "按 traceId 跳查" .- ExtUI
  SrvStore -. "Team 版预留 LogSink (Axiom/Loki)" .-> Remote["(Future Remote Log Service)"]
```

## 2. 统一日志数据模型

新增 `shared/logging/types.ts`（零依赖，供 Next.js、`preset`、`extension` 共享）：

```ts
export type LogDomain = 'service' | 'extension'

export type LogLevel = 'debug' | 'info' | 'ok' | 'warn' | 'error'

export interface UnifiedLogEntry {
  id: string
  /** 明确区分服务日志与插件日志 */
  domain: LogDomain
  level: LogLevel
  /** 模块标识，如 agent-drawer / agent-pill / webmcp / editor / inject / gm-xhr */
  module: string
  /** 简洁可读摘要（不含明文敏感值） */
  message: string
  createdAt: number
  /** 链路关联 ID */
  sessionId?: string
  runId?: string
  traceId?: string
  /** 执行耗时（ms） */
  durationMs?: number
  /** 脱敏且截断后的结构化附加数据 */
  meta?: Record<string, unknown>
}

export interface LogRetentionConfig {
  /** 最大保留时间（毫秒）；0 表示不限时间（仍受 maxEntries 限制） */
  maxAgeMs: number
  /** 最大保留条数（正整数，如 500~20000） */
  maxEntries: number
}

export interface LogQueryParams {
  domain?: LogDomain
  level?: LogLevel[]
  module?: string
  sessionId?: string
  runId?: string
  traceId?: string
  query?: string
  sinceMs?: number
  limit?: number
}
```

### 默认保留策略

| 域                          | 默认 `maxAgeMs`                   | 默认 `maxEntries` | 可选上限范围                                        |
| --------------------------- | --------------------------------- | ----------------- | --------------------------------------------------- |
| **服务（IndexedDB）**       | `7 * 24 * 60 * 60 * 1000`（7 天） | `2000`            | 时间：`0`（不限）或 `1d ~ 90d`；条数：`100 ~ 20000` |
| **插件（extension store）** | `3 * 24 * 60 * 60 * 1000`（3 天） | `1000`            | 时间：`0`（不限）或 `1d ~ 30d`；条数：`100 ~ 10000` |

## 3. 脱敏与大小保护（`shared/logging/redact.ts`）

- 递归遍历 `meta`（最大深度 4、数组最大 20 项）：
  - 匹配键名正则 `/^(api[-_]?key|token|access[-_]?token|refresh[-_]?token|secret|password|cookie|set-cookie|authorization|x-api-key)$/i` 的值统一替换为 `"[REDACTED]"`。
  - 字符串超 512 字符截断并附加 `…[truncated]`。
  - 整条 `JSON.stringify(meta)` 超 `4096` 字节时只保留 `{ truncated: true, preview: ... }`。
- 同样应用于 `message` 中的 Bearer Token / `sk-...` 常见模式替换。

## 4. 服务日志存储（IndexedDB：`shared/logging/localLogStore.ts`）

### 4.1 库与索引设计

- Database：`magky-logs`（version `1`）
- Object Store `logs`（`keyPath: 'id'`）：
  - `by_createdAt`（`createdAt`）— 排序与裁剪
  - `by_sessionId`（`sessionId`）— 按会话反查
  - `by_runId`（`runId`）— 按单次 Job 反查
  - `by_traceId`（`traceId`）— 按跨端 Trace 反查
  - `by_level`（`level`）— 按级别筛选
  - `by_domain`（`domain`）— 按来源筛选
- Object Store `settings`（`keyPath: 'key'`）：
  - 保存 `key = 'retention'` → `LogRetentionConfig`

### 4.2 写入、裁剪与降级策略

- **异步写入**：`recordLocalLog(entry)` 内部走 `enqueue` 缓冲 + 立即返回（fire-and-forget），绝不阻塞 React 渲染或 Agent 流式输出。
- **双重裁剪 `pruneLocalLogs(retention)`**：
  1. 若 `maxAgeMs > 0`：用 `by_createdAt` 游标删除 `createdAt < Date.now() - maxAgeMs` 的全部记录；
  2. 统计剩余条数 `total`，若 `total > maxEntries`：从 `by_createdAt` 升序游标删除最早的 `total - maxEntries` 条。
- **节流触发**：普通写入每累计 20 条或距上次裁剪 ≥ 60 秒自动执行一次；**用户在 UI 修改保留策略保存时立即同步执行并返回 `{ deletedCount, remainingCount }`**。
- **异常降级**：若 `indexedDB` 不可用（SSR、无痕限制、配额超限），自动回退到进程内环形数组（上限 200 条）并在开发模式 `console.warn` 一次，不抛未捕获异常。

### 4.3 写入埋点（服务域）

1. **`components/agent/workspace-agent/WorkspaceAgentContext.tsx`**：
   - `run_start`（`sessionId`, `runId`, `traceId`, `module: 'agent-drawer'`, `meta: { pathname, promptPreview }`）
   - `tool_start` / `tool_end`（`meta: { tool, argsPreview, ok }`, `durationMs`）
   - `run_done`（`durationMs`, `meta: { model, toolCount }`）
   - `error`（`level: 'error'`, `meta: { message, status? }`）
2. **`preset/src/ui/agent-pill/agent-pill-element.ts`**（仅在 `isServerAgentOwned()` 时写服务域；第三方页写插件域）：
   - 替换当前纯 `console.debug('[Kiki][...]')` 为统一写入器（保留开发模式 console 输出）。
3. **关键编辑器/API 动作（可选第二阶段）**：
   - `EditorContent.tsx` 保存产物、发布稳定版、锁/解锁版本等已携带 `traceId` 的动作同步记入 `module: 'editor'`。

## 5. 插件日志扩展（`extension/src/shell/debug-log-store.ts`）

- 保持现有存储与过滤能力兼容，最小增量扩展：
  1. 条目类型补齐可选字段：`domain: 'extension'`、`sessionId?`、`runId?`、`traceId?`、`durationMs?`。
  2. 新增 `LogRetentionConfig` 读写（键名 `vws_debug_log_retention`，默认 `3 天 / 1000 条`），存入 `chrome.storage.local`。
  3. 写入与定时清理时同时按 `maxAgeMs` 与 `maxEntries` 双重淘汰（复用 `shared/logging/redact.ts` 规则或保持零外部依赖对齐）。
  4. `admin.html#logs`（[mm-logs-app.ts](file:///Users/davidjones/Develop/ops/cloud-services/vercel-web-scripts/extension/src/ui/logs/mm-logs-app.ts)）工具栏增加：
     - 「插件日志」徽章标识；
     - 保留策略设置弹窗/Popover（最大时间 + 最大日志条数 + 当前用量 + 保存即裁剪）；
     - `sessionId` / `runId` / `traceId` 检索支持；
     - 跳转已配置服务 `/settings/logs` 的快捷按钮（有 `traceId` 时自动拼 `?traceId=...`）。

## 6. 服务日志页面与 WebMCP

### 6.1 路由与组件

- 新增 `app/settings/logs/page.tsx` + `app/settings/logs/LogsSettingsPanel.tsx`：
  - 使用现有 `AdminPageFrame` + `CardList` / 筛选条 / `NoData` / 自定义 `ConfirmDialog`。
  - 支持读取 URL 查询参数：`?sessionId=`、`?runId=`、`?traceId=`、`?level=`、`?domain=`、`?q=`。
  - 顶部提供「保留策略」按钮（弹出自定义设置面板：最大时间下拉、最大条数输入/下拉、保存并立即裁剪、当前条数与最早时间展示）。
  - 顶部提供「清空全部」按钮（经自定义 `ConfirmDialog` 确认）。
  - 列表项点击展开 JSON 详情，并支持一键复制单条日志或复制 `sessionId / runId / traceId`。
- 导航：在 `app/admin/_components/AdminShell.tsx` / `app/settings/` 侧栏配置中添加「日志」项，并补充 `shared/i18n/messages/{en,zh}.ts` 对应文案。

### 6.2 `KikiRunInfoPopover` 反查跳转

- 更新 [KikiRunInfoPopover.tsx](file:///Users/davidjones/Develop/ops/cloud-services/vercel-web-scripts/components/agent/workspace-agent/KikiRunInfoPopover.tsx)：
  - 每个 ID 行右侧在「复制」图标旁增加「查看日志」链接图标（`LuScrollText` / `LuExternalLink`），直达 `/settings/logs?sessionId=...` / `?runId=...` / `?traceId=...`。

### 6.3 WebMCP 工具 `mm_logs_query`

- 在 `/settings/logs`（及可选全局）通过 `usePageWebMcp` 注册：
  - `name`: `mm_logs_query`（`annotations: { readOnlyHint: true }`）
  - `inputSchema`: `{ sessionId?, runId?, traceId?, level?, module?, query?, limit? }`
  - `execute`: 直接调用 `queryLocalLogs(params)` 返回脱敏后的日志摘要列表，供 Kiki 自查 Job 状态。

## 7. Team 版本远端日志扩展口（预留）

- 定义轻量接口 `LogSink`（`write(entries)` / `query(params)` / `clear()`）：
  - Personal 默认实现：`IndexedDbLogSink`（服务）+ `ExtensionLocalLogSink`（插件）。
  - Team 后续仅需新增 `AxiomLogSink`（纯 HTTP Ingest/Query，Edge 兼容），通过工作区模式开关切换，无需改动 `/settings/logs` UI 与埋点代码。

## 8. 实施阶段与验证计划

1. **Phase 1 — 共享层**：`shared/logging/{types,redact,localLogStore}.ts` + 单测（脱敏、双重裁剪 `maxAgeMs` + `maxEntries`、索引查询、降级）。
2. **Phase 2 — 服务埋点与页面**：`WorkspaceAgentContext` + `agent-pill-element` 埋点、`/settings/logs` 页面、保留策略弹窗、`KikiRunInfoPopover` 跳转、`mm_logs_query` WebMCP、中英文 i18n。
3. **Phase 3 — 插件对齐**：扩展 `debug-log-store.ts` 保留策略（最大时间 + 最大条数）与链路字段、`admin.html#logs` 标识/筛选/设置 UI/跳转服务按钮。
4. **验收命令**：`pnpm exec tsc --noEmit`、`pnpm run typecheck:preset`、`pnpm run typecheck:extension`、`pnpm run build:preset`、`pnpm run build:extension`、相关 Jest 单测与 ESLint `--max-warnings 0`。
