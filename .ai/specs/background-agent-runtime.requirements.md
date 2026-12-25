# 需求：插件端 Background 单一 Agent 运行核心、多视图实时状态对齐与交互降噪

> **状态**：已实现并验证（IMPLEMENTED & VERIFIED）  
> **修订时间**：2026-12-25  
> **分支**：`main`  
> **关联规格**：
>
> - [`background-agent-runtime.md`](./background-agent-runtime.md)（技术规格文档）
> - [`in-page-agent-pill.md`](./in-page-agent-pill.md)（页面浮动小药丸与侧栏交互规范）
> - [`script-small-model-runtime.md`](./script-small-model-runtime.md)（四段式探测与 `GME_requestAgent` 唤醒架构）

---

## 1. 背景与现状问题

在真机跨站点生成脚本（如 AcFun / Bilibili 唤醒 Kiki 物化专属脚本，并在运行中途切换小药丸与侧栏）时，暴露出当前插件端 Agent 运行架构的四个核心痛点：

1. **Agent 运行核心分裂在各 UI 实例内存中，关闭任一视图直接导致任务中断**：
   - 当前 `<magky-agent-pill>`（网页 Content Script）、`mm-sidepanel-app`（Chrome 原生侧栏 `sidepanel.html`）与 `<magky-agent-drawer>`（页内调试抽屉）各自独立运行一套 Agent Loop；
   - Chrome 原生侧栏每次关闭都会直接销毁 `sidepanel.html` 文档上下文，若任务从侧栏发起，关闭侧栏会立即触发中断导致生成半途而废；同理，若任务在小药丸内运行，页面刷新或跳页也会直接杀死正在执行的 Agent。
2. **小药丸与侧栏运行态不同步（中途打开侧栏一片空白或缺少进行态）**：
   - 小药丸在运行期间仅在自身组件内存中维护流式输出与工具状态，直到整轮多步推理**全部结束（`done`）**才一次性写入 `vws_agent_chat_sessions`；
   - 用户在小药丸已经在思考/查看 DOM 时点开侧栏，小药丸按互斥规则隐藏了，但侧栏拿不到正在进行的 Thinking 步骤、工具调用和半截流式回答，出现「小药丸明明在处理，打开侧栏却没反应/没进展」的割裂感。
3. **每次打开侧栏都会弹出冗余的 `WebMCP: xx tools ready` 绿色 Toast**：
   - 侧栏每次关闭重建后组件内的 `lastWebMcpToolsReady` 重置为 `false`，导致每次点开侧栏（以及 SPA 路由切换）都在聊天区顶部弹出大块 `WebMCP: 23 tools ready (...)` Toast 遮挡消息内容。
4. **探针唤醒时的内部长篇工程指令直接裸露在用户聊天气泡中**：
   - 点击唤醒横幅「生成」后，长达数十行的内部英文系统规范（`[Probe Wake — Pattern 3 Materialize Standalone Site Adapter] ... Mandatory Materialization Steps ...`）被直接当作蓝色用户消息气泡展示并存入历史会话，视觉嘈杂且污染会话标题。

---

## 2. 核心设计目标

确立 **「`Background`（Service Worker）为唯一运行核心与唯一状态源，小药丸 / 原生侧栏 / 页内抽屉均为纯展示与输入视图」** 的架构原则：

1. **G1 — 单一后台运行引擎（UI 关闭零中断）**：
   - 插件环境下，所有 Agent 对话、`/skill-xxx` 执行与探针唤醒物化统一由 `background`（Service Worker）驱动；
   - **关闭侧栏绝不中断正在运行的任务**（仅用户显式点击「停止」按钮才终止任务）；侧栏关闭后，页面 `<magky-agent-pill>` 自动恢复显示并立即无缝接管当前运行态（Kiki 工作动画 + 实时进度/流式卡片）。
2. **G2 — 多视图 1:1 实时状态对齐（中途打开侧栏秒级接续）**：
   - 无论任务从小药丸、原生侧栏还是唤醒横幅发起，用户消息在启动瞬间即写入共享会话状态；
   - 运行过程中的每一次状态演进（正在连接/思考/调用工具步骤、流式 `delta` 增量文本、敏感操作审批请求、最终完成/报错）均由 `background` 统一维护快照并实时广播；
   - **小药丸处理中途点开侧栏**：侧栏打开即刻渲染出当前用户消息、实时 Thinking 卡片（含已执行步骤）与已流式输出的文本，并继续无缝滚动输出后续内容。
3. **G3 — 移除侧栏启动时的 `WebMCP tools ready` Toast 噪音**：
   - 打开侧栏或页面注册 WebMCP 工具时保持静默就绪，不再弹出 `WebMCP: xx tools ready` 成功 Toast。
4. **G4 — 分离「用户可见气泡文案」与「后台内部执行指令」**：
   - 探针唤醒物化与手动 `/skill-xxx` 调用时，聊天气泡与历史记录仅展示简洁自然的用户可见摘要（例如：`⚡ 为 www.acfun.cn 生成「video-auto-like」专属脚本`），长篇 `[Probe Wake — Pattern 3 ...]` 物化约束仅在 `background` 组装 LLM 请求时注入上下文，不再刷屏聊天气泡。

---

## 3. 非目标与兼容性边界

1. **Magky Server 登录态自有页面保持现有服务端架构**：在已登录的 Magky Server 工作台页面（`data-magky-server-agent="1"`），仍由服务端自有的 Workspace Agent 与 `/api/ai/chat` 驱动，不与插件后台混淆；
2. **无插件纯 Tampermonkey 脚本降级兼容**：当未安装 Chrome 插件、仅通过油猴加载 `preset-ui.js` 时，小药丸保留本地兜底能力；在插件环境下则 100% 路由至 `background` 核心引擎；
3. **存量聊天历史完全兼容**：继续复用 `vws_agent_chat_sessions` 存储结构，用户已有历史会话无缝保留。

---

## 4. 验收标准（Acceptance Criteria）

- **AC1（小药丸发起 -> 中途开侧栏无缝对齐）**：在第三方网页（如 AcFun / Bilibili / 百度）通过小药丸发送多步任务或点击唤醒「生成」，在小药丸显示「正在查看… / 正在思考…」中途点击打开右侧侧栏：小药丸隐藏，侧栏立即展示当前提问气泡、实时 Thinking 进度卡片与流式文本，直至任务完成。
- **AC2（侧栏发起 -> 中途关侧栏不中断并回切小药丸）**：在右侧侧栏发起多步任务（如分析页面或生成脚本），在运行中途直接点击右上角 `×` 关闭侧栏：`background` 中的 Agent 任务继续执行直至落盘完成，页面底部小药丸立即浮现并展示工作态动画与实时进度，重新打开侧栏可见完整执行结果。
- **AC3（显式停止正常生效）**：在小药丸或侧栏任意一端点击「停止（Stop）」按钮，`background` 立即中止当前 LLM 请求与工具循环，两端状态同步归位为已停止。
- **AC4（侧栏零冗余启动 Toast & 唤醒气泡整洁）**：反复开关侧栏、切换标签页或刷新网页，不再弹出 `WebMCP: xx tools ready` 绿色 Toast；触发探针唤醒生成时，用户消息气泡仅显示一行简洁中文/英文任务标题，不再出现大段英文 `[Probe Wake — Pattern 3 ...]` 内部指令。
- **AC5（工程质量门禁）**：`pnpm format`、`pnpm lint`、全仓 `typecheck`、`check:guards` 及新增/既有单测 100% 通过。
