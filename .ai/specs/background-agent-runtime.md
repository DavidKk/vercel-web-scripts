# 技术规格：插件端 Background 单一 Agent 运行引擎与多视图实时状态同步架构

> **状态**：已实现并验证（IMPLEMENTED & VERIFIED）  
> **修订时间**：2026-12-25  
> **关联需求**：[`background-agent-runtime.requirements.md`](./background-agent-runtime.requirements.md)  
> **关联规范**：[`in-page-agent-pill.md`](./in-page-agent-pill.md)、[`script-small-model-runtime.md`](./script-small-model-runtime.md)

---

## 1. 架构重构对比与数据流

### 1.1 重构前后对比

- **重构前（UI 分裂执行）**：`<magky-agent-pill>`、`mm-sidepanel-app`、`<magky-agent-drawer>` 各自持有独立的 `AbortController`、独立的 `runUnifiedAgentLoop` / `runAgentLoop` 与各自内存中的流式缓冲；任何视图销毁都会中断其持有的循环，且运行中途各视图间无实时状态同步。
- **重构后（Background 单一引擎 + 多视图投影）**：`extension/src/shell/agent-runtime-engine.ts` 作为**唯一运行核心**驻留在 Service Worker 中；小药丸、原生侧栏、页内抽屉全部退化为**无状态订阅视图（View Projections）**，只发送用户意图指令（`start` / `stop` / `approve` / `switch_session` / `new_session`）并渲染 `background` 推送的统一状态快照与增量流。

```mermaid
flowchart TB
  subgraph Views["Pure UI View Projections (Stateless Subscribers)"]
    Pill["In-Page <magky-agent-pill> (Quick Card + Bar)"]
    Sidepanel["Chrome Native Side Panel (mm-sidepanel-app)"]
    Drawer["In-Page Debug Drawer (<magky-agent-drawer>)"]
  end

  subgraph Bridge["Content Script Relay (content-bridge.js)"]
    CSRelay["Runtime Sync Relay (postMessage <-> chrome.runtime.Port)"]
    SandboxExec["In-Page Sandbox & On-Device Nano Bridge"]
  end

  subgraph Background["Extension Service Worker (Single Source of Truth)"]
    Engine["AgentRuntimeEngine (agent-runtime-engine.ts)"]
    State["ActiveRunSnapshot + Persisted SessionStore (vws_agent_chat_sessions)"]
    Tools["Unified Tool Dispatcher (ext_* local + WebMCP tab proxy + Sandbox)"]
    LLM["Unified Model Streamer (OpenAPI / Claude / Gemini / Ollama + On-Device delegate)"]
  end

  Sidepanel <== "Port: mm-agent-runtime-sync" ==> Engine
  Pill <--> CSRelay
  Drawer <--> CSRelay
  CSRelay <== "Port: mm-agent-runtime-sync" ==> Engine
  Engine <--> State
  Engine --> Tools
  Engine --> LLM
  Tools -. "page_execute_script / WebMCP" .-> SandboxExec
  LLM -. "browser-ai / browser-local turn" .-> SandboxExec
```

### 1.2 视图无缝切换时序（小药丸发起 -> 打开侧栏 -> 关闭侧栏）

```mermaid
sequenceDiagram
  participant Pill as <magky-agent-pill>
  participant BG as Background AgentRuntimeEngine
  participant SP as Native Side Panel

  Pill->>BG: AGENT_RUNTIME_START { displayText, executionPrompt, tabId }
  BG->>BG: Persist user message immediately + enter status="running"
  BG-->>Pill: event: snapshot + delta + thinking_step ("正在查看…")
  Note over Pill,SP: User clicks "Open Sidebar" mid-run
  SP->>BG: Connect Port "mm-agent-runtime-sync"
  BG-->>SP: Immediate initial event: snapshot (full active Thinking steps + partial streamed text)
  Note over Pill: Pill hides while Side Panel is open
  BG-->>SP: Live delta + tool card ("ext_scripts_upsert")
  Note over SP: User closes Side Panel (X) BEFORE run finishes
  Note over BG: Port disconnects, NO abort triggered! Keepalive holds SW active
  Note over Pill: Side Panel closed -> Pill un-hides & renders current snapshot ("正在编写…")
  BG-->>Pill: event: done (final assistant reply persisted to vws_agent_chat_sessions)
```

---

## 2. 核心状态契约（`shared/agent/runtime-sync.ts`）

定义跨 `background`、原生侧栏与 Content Script（小药丸 / 页内抽屉）共享的唯一实时协议：

```typescript
export const AGENT_RUNTIME_SYNC_PORT = 'mm-agent-runtime-sync'

export interface AgentThinkingStepSnapshot {
  id: string
  label: string
  detail?: string
  ts: number
}

export interface AgentPendingApprovalSnapshot {
  approvalId: string
  runId: string
  tool: string
  params: Record<string, unknown>
  createdAt: number
}

/**
 * Complete real-time snapshot of an in-flight (or just-finished) Agent run in Background.
 * Any newly opened view (Side Panel, Pill, or Drawer) can hydrate mid-run in 0ms from this object.
 */
export interface ActiveAgentRunSnapshot {
  runId: string
  traceId: string
  sessionId: string
  tabId: number | null
  tabUrl: string
  status: 'running' | 'waiting_approval'
  startedAt: number
  /** Clean user-visible message shown in chat bubbles (never raw internal SOP blocks). */
  userDisplayText: string
  /** Current short status label (e.g. "正在思考…" / "正在查看…"). */
  phaseLabel: string
  /** Accumulated Thinking steps for the Codex-style Thinking card. */
  thinkingSteps: AgentThinkingStepSnapshot[]
  /** Live partial markdown text streamed so far in the current assistant turn. */
  streamingAssistantText: string
  /** Pending tool permission approval if status === 'waiting_approval'. */
  pendingApproval: AgentPendingApprovalSnapshot | null
}

/** Commands sent from any UI view (Pill / Sidepanel / Drawer) to Background. */
export type AgentRuntimeClientCommand =
  | {
      type: 'start_run'
      /** Clean text displayed in the user's chat bubble & session title. */
      displayText: string
      /** Optional expanded internal instructions sent to the LLM (e.g. Pattern 3 wake SOP). */
      executionPrompt?: string
      /** Optional explicit skill ID (`/` or wake skill) for full `SKILL.md` injection. */
      explicitSkillId?: string
      /** Single-run Allow All flag from the pill/popover toggle. */
      allowAll?: boolean
      /** Target tab ID (auto-filled by content-script sender when omitted). */
      tabId?: number
      tabUrl?: string
      /** Optional existing sessionId to append to (defaults to active session or creates one). */
      sessionId?: string | null
    }
  | { type: 'stop_run'; runId?: string }
  | { type: 'resolve_approval'; approvalId: string; approved: boolean }
  | { type: 'switch_session'; sessionId: string | null }
  | { type: 'new_session' }
  | { type: 'delete_session'; sessionId: string }
  | { type: 'get_state' }

/** Real-time events broadcast from Background to all connected UI views. */
export type AgentRuntimeServerEvent =
  | {
      type: 'state_sync'
      activeRun: ActiveAgentRunSnapshot | null
      activeSessionId: string | null
      sessions: AgentChatSessionSummary[]
      activeMessages: AgentUiMessage[]
    }
  | { type: 'run_updated'; activeRun: ActiveAgentRunSnapshot }
  | {
      type: 'run_finished'
      runId: string
      sessionId: string
      outcome: 'done' | 'stopped' | 'error'
      assistantText: string
      error?: string
    }
```

---

## 3. 核心模块实现设计

### 3.1 `AgentRuntimeEngine`（`extension/src/shell/agent-runtime-engine.ts`）

将原先分散在 `extension/src/ui/sidepanel/agent-loop.ts` 与 `preset/src/ui/agent-pill/agent-pill-element.ts` 中的执行循环合并收敛至 Service Worker：

1. **单飞与生命周期管理**：
   - 维护当前活跃运行实例（`currentRun: { snapshot, abortController, approvalResolver }`）；
   - **关键规则**：当某个 `mm-agent-runtime-sync` Port 断开（`port.onDisconnect`，例如用户关掉侧栏或某个后台标签页卸载）时，**仅将该 `port` 从订阅集合 `subscribers` 中移除，绝不调用 `abortController.abort()`**！只有收到显式 `{ type: 'stop_run' }` 命令时才调用 `abortController.abort()`。
   - **MV3 Service Worker 运行期保活**：在 `currentRun !== null` 期间，启动一个 `20s` 间隔的轻量 `chrome.runtime.getPlatformInfo()` 保活定时器（任务结束立即 `clearInterval`），确保即使所有 UI 面板暂时关闭，Service Worker 也会稳定跑完当前工具调用并把最终回复落盘到 `vws_agent_chat_sessions`。
2. **启动即落盘（Immediate User Turn Persistence）与展示/执行双轨文案**：
   - 收到 `start_run` 时，立刻创建或获取活跃 `AgentChatSession`，将 `{ id, kind: 'user', text: cmd.displayText, createdAt }` 写入 `vws_agent_chat_sessions`（会话 `title` 取 `cmd.displayText.slice(0, 60)`），并广播 `state_sync`；
   - 发往大模型的当轮 `messages` 最后一条 user content 则使用 `cmd.executionPrompt || cmd.displayText`（并注入 `explicitSkillId` 对应的完整 `SKILL.md`）。
   - **效果**：唤醒生成时，聊天气泡只展示清爽的一句 `⚡ 为 www.acfun.cn 生成「video-auto-like」专属脚本`，内部 30 行英文物化步骤只发给模型、绝不污染 UI！
3. **统一工具与模型调度**：
   - **扩展工具（`ext_*`）**：在 Service Worker 内直接调用 `handleAgentScripts*` / `handleAgentRules*` / `handleAgentSkills*` / `getProbeDiagnostics`（省去多余的消息往返）；
   - **页面 WebMCP 工具（`vws.*`）**：直接调用后台已有的 WebMCP Tab Proxy（`executeWebMcpToolOnTab(targetTabId, ...)`）；
   - **页内沙箱工具（`page_execute_script`）**：通过 `chrome.tabs.sendMessage(targetTabId, { type: 'MAGICKMONKEY_RUN_PAGE_SANDBOX', code })` 由目标标签页 Content Script 执行并返回脱敏结果；
   - **模型推理**：
     - 云端/网关/Ollama 模型直接在 Service Worker 内调用 `streamOpenApiChat` / `generateAgentLlmResponse`，每收到 `delta` 更新 `snapshot.streamingAssistantText` 并按 `~40ms` 节流广播给所有在线视图；
     - 端侧 `browser-ai` / `browser-local` 模型通过 `chrome.tabs.sendMessage(targetTabId, ...)` 委托目标标签页单轮生成并回传流式增量；
   - **工具落盘与审计日志**：每完成一次工具调用，实时将 `{ kind: 'tool', ... }` 追加到当前会话 `messages` 并持久化；整轮结束时写入 `appendExtensionAgentTrace`。
4. **跨视图审批同步（`waiting_approval`）**：
   - 当遇到需二次确认的写操作工具（且未开启 `allowAll`）时，设置 `snapshot.status = 'waiting_approval'` 与 `snapshot.pendingApproval` 并广播；
   - 若此时侧栏处于打开状态，侧栏渲染审批确认按钮；若侧栏未打开，小药丸快捷卡片渲染审批确认按钮；任一端发送 `resolve_approval` 后即刻解除挂起并清除另一端的审批态。

### 3.2 Content Script 桥接转发层（`extension/src/bridge/agent-runtime-bridge.ts`）

由于 `<magky-agent-pill>` 与 `<magky-agent-drawer>` 挂载在页面侧（Content Script / 页面桥接），新增轻量转发器：

- 按需建立并复用通往 `background` 的 `chrome.runtime.connect({ name: AGENT_RUNTIME_SYNC_PORT })`（当有活跃运行或用户展开小药丸/抽屉时保持连接）；
- 将 `background` 推送的 `AgentRuntimeServerEvent` 转发给同页小药丸与页内抽屉，并将小药丸/抽屉发出的 `AgentRuntimeClientCommand`（自动附带当前 Tab 上下文）转发至 `background`。

### 3.3 三端纯视图改造

1. **Chrome 原生侧栏（`extension/src/ui/sidepanel/mm-sidepanel-app.ts`）**：
   - **删除启动噪音 Toast**：删除 `setWebMcpToolsStatus()` 中的 `showMmNotification(text, 'success')`，打开侧栏安静清爽；
   - **接入 `AGENT_RUNTIME_SYNC_PORT`**：
     - 打开侧栏即刻收到 `state_sync`：若 `activeRun !== null`，立即恢复渲染 `activeMessages` + 活跃 Thinking 卡片（回填全部已完成 `thinkingSteps` 与当前 `phaseLabel`）+ 正在流式增长的助手回复气泡 + 停止按钮态；
     - 发送消息、点唤醒横幅「生成」、点「停止」、切换/新建会话全部改为向 Port 发送 `AgentRuntimeClientCommand`；
     - `disconnectedCallback`（关闭侧栏）仅 `port.disconnect()`，**绝不 abort 后台任务**。
2. **页面浮动小药丸（`preset/src/ui/agent-pill/agent-pill-element.ts`）**：
   - 在插件环境下（非 Magky Server 自有页），发送消息、`/skill-xxx` 与唤醒执行全部改为发送 `start_run`（其中 `executeAgentWake` 传入简洁 `displayText: "⚡ 为 ${host} 生成「${skill}」专属脚本"` + 后台 `executionPrompt`）；
   - 订阅 `AgentRuntimeServerEvent`：
     - 当 `activeRun` 属于当前 Tab（或全局活跃）时，同步更新 Kiki 工作精灵动画（`is-working`）、小药丸快捷卡片顶部的进度条/阶段文案与流式 Markdown 内容；
     - 当侧栏从打开变为关闭（`MAGICKMONKEY_SIDEPANEL_STATE: { open: false }`）且 `activeRun !== null` 时，小药丸立即恢复可见并自动展示当前正在工作的状态与快捷卡片，让用户直观看到「关了侧栏任务仍在继续跑」！
3. **页内调试抽屉（`preset/src/ui/agent-pill/agent-drawer-element.ts`）**：
   - 插件环境下同样复用同一套 `AgentRuntimeClientCommand` / `AgentRuntimeServerEvent` 订阅流，与原生侧栏保持 100% 行为一致。

---

## 4. 涉及变更文件清单

| 类别                         | 文件路径                                                                                                                                             | 变更说明                                                                                                                                                                          |
| :--------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **共享同步协议**             | `shared/agent/runtime-sync.ts`（新增）<br>`shared/agent/agent-wake.ts`                                                                               | 定义 `ActiveAgentRunSnapshot`、`AgentRuntimeClientCommand`、`AgentRuntimeServerEvent`，以及唤醒任务的简洁 `buildAgentWakeDisplayTitle()` 与后台 `buildAgentWakeExecutionPrompt()` |
| **Background 唯一运行引擎**  | `extension/src/shell/agent-runtime-engine.ts`（新增）<br>`extension/src/shell/background.ts`<br>`extension/src/shell/background-message-handlers.ts` | 在 Service Worker 中统一托管 Agent Loop、实时快照广播、20s 运行期保活、会话实时落盘与工具/审批调度                                                                                |
| **Content Script 转发桥**    | `extension/src/bridge/agent-runtime-bridge.ts`（新增）<br>`extension/src/bridge/content.ts`                                                          | 桥接页面视图（小药丸 / 页内抽屉）与 `background` 的 `mm-agent-runtime-sync` 长连接及 `page_execute_script` 执行                                                                   |
| **原生侧栏视图化与去 Toast** | `extension/src/ui/sidepanel/mm-sidepanel-app.ts`                                                                                                     | 移除 `WebMCP tools ready` 弹窗 Toast；改为订阅 `background` 引擎渲染历史与进行中任务，关闭侧栏不再中断任务                                                                        |
| **小药丸与页内抽屉视图化**   | `preset/src/ui/agent-pill/agent-pill-element.ts`<br>`preset/src/ui/agent-pill/agent-drawer-element.ts`                                               | 插件环境下改为订阅 `background` 引擎状态；支持侧栏打开/关闭时运行态无缝接力与简洁唤醒标题展示                                                                                     |
| **单元测试**                 | `__tests__/extension/agent-runtime-engine.spec.ts`（新增）                                                                                           | 验证多视图订阅同步、视图断开不中断任务、显式 `stop_run` 中止、以及 `displayText` vs `executionPrompt` 分离落盘                                                                    |

---

## 5. 分阶段实施与验证计划

1. **Phase 1 — Background 引擎与同步协议实现**：落地 `runtime-sync.ts`、`agent-runtime-engine.ts` 及 `background.ts` 端口挂载与运行期保活；
2. **Phase 2 — 侧栏、小药丸、页内抽屉三端视图切换与去噪音改造**：
   - 移除侧栏 `WebMCP tools ready` Toast；
   - 改造 `mm-sidepanel-app.ts`、`agent-pill-element.ts`、`agent-drawer-element.ts` 为纯视图订阅模式，并实现唤醒消息简洁气泡展示；
3. **Phase 3 — 单测、质量门禁与真机开合接力实测**：
   - 跑通 `agent-runtime-engine.spec.ts` 及全量 `pnpm format && pnpm lint && pnpm typecheck && pnpm run check:all`；
   - 真机实测「小药丸点生成 -> 中途点开侧栏实时接续 -> 中途关掉侧栏后台继续跑完落盘 + 小药丸接管状态」与「反复开侧栏零冗余 Toast」。
