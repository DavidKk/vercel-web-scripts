# 技术规格：脚本运行时模型推理原语（`GME_askModel` / `GME_hasSiteAdapter`）、从小到大路由策略与 `/skill-xxx` 三端支持

> **状态**：已实现并实测通过（IMPLEMENTED & VERIFIED）  
> **修订时间**：2026-12-25  
> **关联需求**：[`script-small-model-runtime.requirements.md`](./script-small-model-runtime.requirements.md)  
> **关联规范**：[`model-capability-tiers.md`](./model-capability-tiers.md)、[`in-page-agent-pill.md`](./in-page-agent-pill.md)、[`extension-injection-policy.md`](./extension-injection-policy.md)

---

## 1. 架构总览

### 1.1 自动四段式漏斗 + 手动 `/skill-xxx` 双通道架构

```mermaid
flowchart TB
  subgraph Trigger["Two Entry Channels on Any Site"]
    AutoProbe["Channel A: Global Probe Userscript (*://*/*)"]
    ManualSlash["Channel B: Manual /skill-xxx in Pill / Drawer / Sidepanel"]
  end

  subgraph Bridge["Private Token Bridge & Extension Background"]
    HasAdapter["Stage 1: GME_hasSiteAdapter() (0ms Rule + Script Check)"]
    DomSignal["Stage 2: Deterministic <video> / Media Signal (0 Token)"]
    AskModel["Stage 3: GME_askModel() (Small-to-Large Router + Policy Gate)"]
    Policy{"Has Ready Small Model?"}
    PolicyFallback{"scriptModelPolicy"}
    SmallRun["Run Stateless JSON Check on Small Model"]
    LargeFallbackRun["Fallback: Run Stateless JSON Check on Active Model"]
    SkipToConfirm["Skip Precheck Call (Save 1 LLM Call!) -> CONFIRM_REQUIRED"]
    Wake["Stage 4: GME_requestAgent({ mode: 'materialize' })"]
  end

  subgraph Execution["L2 Agent Materialization (Never Calls Small Model)"]
    ConfirmBanner["<magky-agent-pill> Confirmation Banner (or autoRun: silent)"]
    L2Loop["Active Model Inspects Live DOM -> Writes Site Script + Binds URL Rule"]
  end

  AutoProbe --> HasAdapter
  HasAdapter -- "adapted: false" --> DomSignal
  DomSignal -- "video present" --> AskModel --> Policy
  Policy -- "Yes (and policy != confirm_or_manual)" --> SmallRun
  Policy -- "No (Single Fixed Model)" --> PolicyFallback
  PolicyFallback -- "auto_small_to_large" --> LargeFallbackRun
  PolicyFallback -- "small_auto_large_confirm (Default) / confirm_or_manual" --> SkipToConfirm
  SmallRun -- "exists: true" --> Wake
  LargeFallbackRun -- "exists: true" --> Wake
  SkipToConfirm -- "skippedForConfirm: true" --> Wake
  Wake --> ConfirmBanner --> L2Loop
  ManualSlash -- "Full SKILL.md Injection" --> L2Loop
```

### 1.2 无小模型时两种用户策略的时序对比

```mermaid
sequenceDiagram
  participant Script as Probe Script
  participant BG as Extension Background
  participant Pill as <magky-agent-pill>
  participant LLM as User's Single Fixed Model

  Script->>BG: 1. GME_hasSiteAdapter() -> { adapted: false }
  Note over Script: 2. Deterministic <video> detected
  Script->>BG: 3. GME_askModel({ prompt, input, schema })
  alt Policy = small_auto_large_confirm (Default: Save 1 LLM Call)
    BG-->>Script: { ok: false, skippedForConfirm: true, errorCode: 'CONFIRM_REQUIRED' }
    Script->>BG: 4. GME_requestAgent({ precheckSkipped: true, confirmPrompt: '...' })
    BG-->>Pill: Show Banner: "检测到视频（未配置小模型预检），是否生成专属脚本？"
    Pill->>LLM: User clicks Confirm -> 1 single L2 run checks button & writes site script
  else Policy = auto_small_to_large (Background Auto Fallback)
    BG->>LLM: Stateless single-shot JSON precheck (tools=[], maxTokens=256)
    LLM-->>BG: {"exists":true,"candidateIndex":0,"kind":"like","hint":"..."}
    BG-->>Script: { ok: true, usedTier: 'large', data: { exists: true, ... } }
    Script->>BG: 4. GME_requestAgent({ context: smallModelHint })
    BG-->>Pill: Wake per Skill autoRun ('ask' banner or 'silent' materialize)
  end
```

---

## 2. 公开运行时契约与配置结构

### 2.1 脚本后台模型策略配置（`shared/agent/types.ts` & `web-storage-client.ts`）

```typescript
export const AGENT_SCRIPT_MODEL_POLICY_STORAGE_KEY = 'vws.agent.script-model-policy.v1'

/**
 * Controls how `GME_askModel` / `GME_askSmallModel` behaves in the background,
 * especially when the user only configures a single fixed large model without a small model:
 * - `'small_auto_large_confirm'` (default): Auto-call ready small models in background;
 *   if no small model is ready, skip the precheck LLM call and return `skippedForConfirm: true`
 *   so the probe script can ask the user directly via `GME_requestAgent` banner (saving 1 LLM call).
 * - `'auto_small_to_large'`: Prioritize small models; if none is ready, automatically fall back
 *   to the user's active model for the lightweight stateless JSON check.
 * - `'confirm_or_manual'`: Never invoke any model silently from background scripts; always return
 *   `skippedForConfirm: true` so execution only happens on user banner confirmation or `/skill-xxx`.
 */
export type ScriptModelInvocationPolicy = 'small_auto_large_confirm' | 'auto_small_to_large' | 'confirm_or_manual'
```

### 2.2 用户脚本 API 类型声明（`shared/agent/small-model-judge.ts` & `preset/src/editor-typings.d.ts`）

提供主接口 **`GME_askModel`**（准确表达「从小到大优先级路由」）及完全等价的语义别名 **`GME_askSmallModel`**：

```typescript
export interface GME_SiteAdapterCheckOptions {
  /** Script filenames to exclude from matching (e.g. the calling global probe itself). */
  excludeFiles?: string[]
  /** Optional capability/skill slug used to check in-page `dataset.mmAdapted_<slug>` markers. */
  capabilityKey?: string
}

export interface GME_SiteAdapterCheckResult {
  ok: boolean
  /** True when at least one enabled non-global URL rule + enabled script covers the current tab URL. */
  adapted: boolean
  /** Number of matching enabled site-specific scripts on the current tab URL. */
  matchedCount: number
}

export interface GME_ModelFieldSchema {
  type: 'boolean' | 'string' | 'number' | 'integer'
  nullable?: boolean
  enum?: readonly (string | number | boolean)[]
  description?: string
}

export interface GME_ModelJsonSchema {
  type: 'object'
  properties: Record<string, GME_ModelFieldSchema>
  required?: readonly string[]
}

export interface GME_AskModelRequest {
  /** Single-decision instruction for the model. */
  prompt: string
  /** Compact structured input (e.g. candidate controls near the video). */
  input?: unknown
  /**
   * Optional visual input:
   * - `'viewport'`: extension background captures and downscales the visible tab (`capture-screenshot` permission).
   * - `data:image/...;base64,...`: script-supplied cropped/canvas image (<= 512 KB).
   */
  image?: 'viewport' | string
  /** Expected flat JSON object schema; enforces pure JSON output and strict validation. */
  schema: GME_ModelJsonSchema
  /**
   * Tier preference (default `'small-first'`, i.e. small-to-large priority).
   * `'small-only'` strictly forbids falling back to a non-small model regardless of global policy.
   */
  tierPriority?: 'small-first' | 'small-only'
  /** Optional custom cache key suffix. */
  cacheKey?: string
  /** Cache TTL in milliseconds (default: 300_000 = 5 min; 0 disables cache). */
  cacheTtlMs?: number
  /** Max output tokens (default: 768, clamped to [64, 1536]). */
  maxTokens?: number
}

export interface GME_AskModelResult<T = Record<string, unknown>> {
  ok: boolean
  /** Validated fixed JSON payload when `ok === true`. */
  data?: T
  /** Which model tier actually answered (`'small'` or `'large'` fallback). */
  usedTier?: 'small' | 'large'
  /** Model identifier that answered the request. */
  model?: string
  /** True when served from in-memory path/signature cache. */
  cached?: boolean
  /**
   * True when background model invocation was intentionally skipped per user policy
   * (e.g. no small model configured under `small_auto_large_confirm`, or `confirm_or_manual`).
   * Probe scripts should proceed directly to `GME_requestAgent` user confirmation (saving 1 LLM call).
   */
  skippedForConfirm?: boolean
  /** Machine-readable failure/skip code when `ok === false`. */
  errorCode?:
    'CONFIRM_REQUIRED' | 'NO_SMALL_MODEL' | 'NO_VISION_MODEL' | 'NO_MODEL_CONFIGURED' | 'PERMISSION_DENIED' | 'RATE_LIMITED' | 'INVALID_JSON_SCHEMA' | 'UPSTREAM_ERROR' | 'TIMEOUT'
  /** Human-readable diagnostic message when `ok === false`. */
  error?: string
}

declare function GME_hasSiteAdapter(options?: GME_SiteAdapterCheckOptions): Promise<GME_SiteAdapterCheckResult>
declare function GME_askModel<T = Record<string, unknown>>(request: GME_AskModelRequest): Promise<GME_AskModelResult<T>>
declare function GME_askSmallModel<T = Record<string, unknown>>(request: GME_AskModelRequest): Promise<GME_AskModelResult<T>>
```

同时在 `AgentWakeRequest`（`shared/agent/agent-wake.ts`）中扩展两个轻量可选字段，使无小模型直达确认时的横幅文案更加精准友好：

- `confirmPrompt?: string`：探测脚本提供的用户可读确认语（如 `"检测到当前页面包含视频，是否为该站点生成 15 分钟自动点赞脚本？"`，经脱敏与 160 字符截断后在 `<magky-agent-pill>` 唤醒横幅优先展示）；
- `precheckSkipped?: boolean`：标记本次唤醒是否跳过了小模型预检（当为 `true` 时，即使关联 Skill 配置为 `autoRun: 'silent'`，也强制降级为 `mode: 'ask'` 弹出二次确认框，防止未经过预检就在纯内嵌视频页静默乱生成脚本！）。

---

## 3. 核心模块实现细节

### 3.1 从小到大模型路由器（`extension/src/shell/small-model-executor.ts`）

`resolveScriptJudgeModel(store, policy, request, tabId)` 严格按以下步骤判定**真实可用**模型：

1. **检查策略总闸门**：
   - 若 `policy === 'confirm_or_manual'`：直接返回 `{ decision: 'skip_for_confirm', errorCode: 'CONFIRM_REQUIRED' }`（零网络请求）。
2. **第一优先级：查找已配置且可用的云端/网关/Ollama 小模型**：
   - 优先匹配显式勾选了 `config.isSmallModel === true` 的非端侧渠道（若当前激活模型本身为 `isSmallModel === true` 且满足模态要求则排第一）；
   - 次选未显式设置 `isSmallModel === false` 且模型 ID 命中轻量规则 `isSmallModelConfig(config)`（如 `*-flash`、`*-lite`、`*-mini`、`*-nano`）的已配置渠道；
   - 若请求包含 `image`：过滤出具备多模态视觉能力的渠道（`isVisionCapableModel(config)`）。
3. **第二优先级：查找实际已就绪的浏览器端侧小模型（仅当无 `image` 时）**：
   - **关键防误判校验**：`DEFAULT_MODEL_PROFILES` 中默认带有 `browser-ai`（Gemini Nano）条目，但在未开启/未下载模型的 Chrome 上其实不可用。路由器必须向目标 Tab 探测（并缓存 60s）端侧模型真实就绪态（`browser-ai` 需 `availability === 'available'`；`browser-local` 需 `isLocalModelMarkedReady(modelId) === true`）；
   - 仅当端侧小模型**真实已就绪**时才将其选为可用小模型；否则视为「当前无可用小模型」。
4. **第三优先级：无可用小模型时按 `policy` 决策是否回退至主力大模型**：
   - 若 `request.tierPriority === 'small-only'`：返回 `{ decision: 'abort', errorCode: 'NO_SMALL_MODEL' }`；
   - 若 `policy === 'small_auto_large_confirm'`（默认）：**不调用大模型**，返回 `{ decision: 'skip_for_confirm', errorCode: 'CONFIRM_REQUIRED' }`，让脚本直接弹确认框省掉一次调用；
   - 若 `policy === 'auto_small_to_large'`：选取当前激活的主力云端/本地服务大模型（`activeProfile`，含 `image` 时校验视觉支持），标记 `usedTier: 'large'` 执行单次固定 JSON 推理。

### 3.2 无状态单轮 JSON 推理、脱敏、路径缓存与频控

- **零额外上下文**：无论最终命中 `usedTier: 'small'` 还是 `'large'`，`executeScriptModelJudgment` 均采用 `stream: false`、`temperature: 0`、`tools: undefined`、零 Skill 注入、`max_tokens: clamp(maxTokens ?? 256, 32, 512)`、`AbortSignal.timeout(12_000)`；
- **鲁棒 JSON 解析与 Schema 校验**：自动剥离 `<think>...</think>` 与 ` ```json ` 代码块，按 `request.schema` 校验必填项与字段类型并过滤未知多余属性；
- **出站脱敏**：对 `prompt` 与 `input` 执行 `redactSensitiveValue` / `maskSensitiveTokens`；`image: 'viewport'` 走脚本 `capture-screenshot` 权限检查与 JPEG 压缩；
- **路径模式缓存与限流**：
  - URL 路径归一化（如 `/video/BV1L3UGzPEMa` -> `/video/:id`，与首页 `/` 区分），默认缓存 5 分钟；
  - 单 Tab 滑动窗口限流（10 秒最多 3 次实际模型调用、每分钟最多 10 次）。

### 3.3 `GME_hasSiteAdapter` 与安全桥接隔离

- **`extension/src/shell/site-adapter-check.ts`**：汇总本地规则与已同步远端规则，排除未启用规则、`*://*/*` 等全站通配探测规则、已禁用脚本及 `options.excludeFiles`，对 `sender.tab.url` 做精确匹配，返回 `{ ok: true, adapted, matchedCount }`；
- **宿主页面隔离（`extension/src/page/gm-bridge.ts` & `preset/src/services/global-registry.ts`）**：
  - 底层通信绑定 `installGmApiBridge` 闭包内的一次性随机 `bridgeToken`（宿主网页 `window.postMessage` 伪造帧一律丢弃）；
  - 在脚本沙箱执行包装器中注入受信任引用，并在 `MAIN` 世界回退模式下校验活跃脚本上下文，阻断宿主网页自身普通 JS 的无归属调用。

### 3.4 三端统一的 `/skill-xxx` 手动触发增强

为确保生成的 `*.skill.md`（如 `/video-auto-like`）在小药丸、页内抽屉与原生侧边栏 100% 随时可调：

1. **提取共享 `/skill-xxx` 解析与补全模块（`shared/skills/slash-command.ts`）**：
   - `parseSlashSkillInput(text, skills)`：支持识别形如 `/video-auto-like` 或 `/video-auto-like 改成满 10 分钟点赞` 的直接文本提交，自动匹配已启用的 Skill（按精确 `name`、`id` 或去后缀 stem 匹配）并拆出用户附加指令；
2. **修复 `<magky-agent-pill>` 远端技能拉取超时（`preset/src/ui/agent-pill/agent-pill-element.ts`）**：
   - 将 `ensureSkillsLoaded()` 与 `ext_skills_get` 的桥接超时由 `800ms` 调整为 **`5_000ms`**（且 `ext_skills_list` 支持先返回本地已缓存的远端 Skills 并在后台异步刷新 Gist，保证按 `/` 毫秒级弹出完整列表）；
   - 当用户直接输入 `/video-auto-like` 并回车（未点下拉菜单项）时，通过 `parseSlashSkillInput` 自动识别为 `explicitSkill` 并注入完整 `SKILL.md` 正文；
3. **补齐页内侧栏与原生侧边栏的 `/skill-xxx` 支持（`agent-drawer-element.ts` & `mm-sidepanel-app.ts` & `shared/agent/sidebar-view/`）**：
   - 在侧栏输入框输入 `/` 时展示轻量的可用 Skill 上浮选择列表，并同样支持直接输入 `/<skill-name>` 回车直连该 Skill 执行；
   - 当用户在未适配页面手动执行 `/video-auto-like` 时，给 Prompt 注入当前页面 URL 与明确指令：「若当前站点尚无专属脚本则直接结合当前页面 DOM 生成并绑定该站点 URL 规则；若已有专属脚本则汇报状态或按用户补充要求更新」。

### 3.5 插件管理台策略设置 UI（`extension/src/ui/agent-config/` & `admin.html`）

- 在 `extension/admin.html` 的 `<mm-inpage-agent-config>`（网页 Agent 配置面板）新增一个 `mm-select` 配置项 **「脚本后台模型调用策略」**（含中英双语 i18n 词条）：
  - `small_auto_large_confirm`（默认）：优先小模型自动预检；无小模型时弹确认框（省预检调用）
  - `auto_small_to_large`：优先小模型；无小模型时自动回退当前模型后台预检
  - `confirm_or_manual`：后台不自动调用模型，始终二次确认或手动 `/skill` 触发

---

## 4. Pattern 3 标准全局探测脚本模板（自适应大小模型与省调用确认）

更新 `magky-capability-design-sop` 后，全局探测脚本模板天然兼容「有小模型自动预检」与「无小模型省一次调用直达确认」两种路径：

```typescript
// ==UserScript==
// @name         Cross-Site Video Auto-Like Probe
// @match        *://*/*
// @run-at       document-idle
// ==/UserScript==

;(async function () {
  const PROBE_FILE = 'video-auto-like-probe.ts'
  const SKILL_NAME = 'video-auto-like'

  async function evaluatePage(): Promise<void> {
    // Stage 1: Native extension rule/script check (works even for legacy scripts without dataset markers)
    const adapter = await GME_hasSiteAdapter({ excludeFiles: [PROBE_FILE], capabilityKey: SKILL_NAME })
    if (adapter.adapted) {
      GME_reportProbeStatus('already_adapted', { host: location.hostname }, PROBE_FILE)
      return
    }

    // Stage 2: Deterministic video presence check (no brittle button keyword selectors)
    const video = Array.from(document.querySelectorAll('video')).find((el) => {
      const r = el.getBoundingClientRect()
      return r.width >= 240 && r.height >= 135 && (el.duration > 0 || el.readyState >= 1 || !el.paused)
    })
    if (!video) return

    const candidates = collectNearbyInteractiveControls(video, 24)

    // Stage 3: Small-to-Large single-shot check (or skip-to-confirm when user has no small model)
    const judge = await GME_askModel<{
      exists: boolean
      candidateIndex: number | null
      kind: 'thumb' | 'heart' | 'like' | 'none'
      hint: string
    }>({
      prompt:
        'Determine whether the candidate controls include a positive appreciation action for the main video (Like, Thumbs-up, Red Heart, Love/Recommend). Exclude dislike, share, coin, bookmark, follow, or comment buttons.',
      input: { host: location.hostname, title: document.title.slice(0, 80), candidates },
      schema: {
        type: 'object',
        properties: {
          exists: { type: 'boolean' },
          candidateIndex: { type: 'integer', nullable: true },
          kind: { type: 'string', enum: ['thumb', 'heart', 'like', 'none'] },
          hint: { type: 'string' },
        },
        required: ['exists', 'candidateIndex', 'kind', 'hint'],
      },
    })

    // Path 3b: No small model configured & user prefers confirmation first -> save 1 LLM call and ask user directly
    if (!judge.ok && judge.skippedForConfirm) {
      await GME_requestAgent({
        skill: SKILL_NAME,
        key: `${SKILL_NAME}:${location.hostname}`,
        mode: 'materialize',
        precheckSkipped: true,
        reason: `Detected video on ${location.hostname} (model precheck skipped)`,
        confirmPrompt: `检测到当前页面有视频，是否为 ${location.hostname} 生成「观看满 15 分钟自动点赞」脚本？`,
        context: { host: location.hostname, pathname: location.pathname, candidatesCount: candidates.length },
      })
      return
    }

    if (!judge.ok || !judge.data?.exists) {
      GME_reportProbeStatus('no_engagement_control', { errorCode: judge.errorCode }, PROBE_FILE)
      return
    }

    // Path 3a: Model confirmed engagement button exists -> wake Large Model once to materialize site script
    await GME_requestAgent({
      skill: SKILL_NAME,
      key: `${SKILL_NAME}:${location.hostname}`,
      mode: 'materialize',
      reason: `Detected video + ${judge.data.kind} button on ${location.hostname}`,
      confirmPrompt: `识别到视频与点赞入口，是否为 ${location.hostname} 生成「观看满 15 分钟自动点赞」专属脚本？`,
      context: {
        host: location.hostname,
        pathname: location.pathname,
        judgeHint: judge.data,
        matchedCandidate: judge.data.candidateIndex !== null ? (candidates[judge.data.candidateIndex] ?? null) : null,
      },
    })
  }

  observeSpaNavigation(evaluatePage)
})()
```

---

## 5. 涉及变更文件清单

| 类别                             | 文件路径                                                                                                                                                                                                                                                       | 变更说明                                                                                                                                                                  |
| :------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **契约、JSON 校验与策略类型**    | `shared/agent/small-model-judge.ts`（新增）<br>`shared/agent/types.ts`<br>`shared/agent/agent-wake.ts`<br>`shared/agent/web-storage-client.ts`                                                                                                                 | 定义 `GME_AskModelRequest/Result`、`ScriptModelInvocationPolicy`、JSON Schema 校验器、路径模式归一化，以及 `AgentWakeRequest` 的 `confirmPrompt` / `precheckSkipped` 字段 |
| **后台规则探测与模型执行器**     | `extension/src/shell/site-adapter-check.ts`（新增）<br>`extension/src/shell/small-model-executor.ts`（新增）<br>`extension/src/shell/agent-wake-store.ts`                                                                                                      | 实现 `checkTabSiteAdapter`、从小到大模型路由器（含端侧真实就绪探测与三档无小模型策略）、无状态 JSON 请求、缓存/限流，以及 `precheckSkipped` 强制 `ask` 保护               |
| **安全桥接与 Preset 类型**       | `extension/src/shared/messages.ts`<br>`extension/src/shell/background-message-handlers.ts`<br>`extension/src/bridge/gm-storage-bridge.ts`<br>`extension/src/page/gm-bridge.ts`<br>`preset/src/editor-typings.d.ts`<br>`preset/src/services/global-registry.ts` | 在私有 `bridgeToken` 与脚本上下文保护下暴露 `GME_hasSiteAdapter`、`GME_askModel` 与别名 `GME_askSmallModel`                                                               |
| **三端 `/skill-xxx` 支持与横幅** | `shared/skills/slash-command.ts`（新增）<br>`preset/src/ui/agent-pill/agent-pill-element.ts`<br>`preset/src/ui/agent-pill/agent-drawer-element.ts`<br>`extension/src/ui/sidepanel/mm-sidepanel-app.ts`<br>`shared/agent/sidebar-view/*`                        | 修复小药丸远端技能 800ms 超时漏载；三端统一支持 `/` 技能选择与 `/skill-xxx` 直接回车调用；唤醒横幅优先展示 `confirmPrompt`                                                |
| **后台策略配置 UI 与 i18n**      | `extension/admin.html`<br>`extension/src/ui/agent-config/mm-inpage-agent-config.ts`<br>`shared/i18n/*`                                                                                                                                                         | 新增「脚本后台模型调用策略」三档下拉选择器                                                                                                                                |
| **SOP 与 MCP 文档同步**          | `shared/skills/presets.ts`<br>`public/docs/capability-design-sop-skill.md`<br>`shared/agent/extension-tools.ts`<br>`public/docs/scripts-ai-skill.md`<br>`services/scripts/scriptMcpTools.ts`                                                                   | 同步 `GME_hasSiteAdapter` / `GME_askModel` / `GME_askSmallModel` 与四段式 Pattern 3 规范                                                                                  |
| **测试验证**                     | `__tests__/shared/agent/small-model-judge.spec.ts`（新增）<br>`__tests__/extension/small-model-runtime.spec.ts`（新增）<br>`__tests__/shared/skills/slash-command.spec.ts`（新增）                                                                             | 覆盖三档策略路由、Schema 校验、`GME_hasSiteAdapter`、`/skill-xxx` 解析及宿主页面隔离                                                                                      |

---

## 6. 分阶段实施与验证计划

1. **Phase 1 — 运行时原语与三档策略落地**：完成 `GME_hasSiteAdapter`、`GME_askModel`（含 `GME_askSmallModel` 别名）、后台从小到大路由器、`admin.html#agents/inpage` 策略配置项及唤醒横幅增强；
2. **Phase 2 — 三端 `/skill-xxx` 手动兜底增强与文档同步**：落地 `slash-command.ts`，修复远端 Skill 菜单加载超时，打通小药丸/页内抽屉/原生侧栏 `/skill-xxx` 直连执行，同步 SOP 与 MCP 文档；
3. **Phase 3 — 单测、质量门禁与 Bilibili 真机全场景验证**：
   - 跑通新增单测与 `pnpm format && pnpm lint && pnpm typecheck && node scripts/check-agent-guards.mjs`；
   - 在 Bilibili `https://www.bilibili.com/video/BV1L3UGzPEMa/...` 分别验证：
     1. 已有脚本时的 `GME_hasSiteAdapter` 0ms 短路；
     2. 有小模型时的自动预检 + 唤醒生成；
     3. 无小模型时的「直接弹确认框（省 1 次调用）」与「自动回退当前模型后台预检」两种配置模式；
     4. 手动输入 `/video-auto-like` 直接触发生成。
