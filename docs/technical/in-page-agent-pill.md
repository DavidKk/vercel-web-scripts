# 技术规格：页面浮动 AGENT 小药丸与后台模型接入（In-Page Agent Pill & Model Channel Hub）

> **状态**：**已锁定决议 / 技术设计评审**（P0；2026-11-23）  
> **需求文档**：[`in-page-agent-pill.requirements.md`](./in-page-agent-pill.requirements.md)  
> **活跃任务流**：[`../tasks/active/current.md`](../tasks/active/current.md)  
> **参考对标**：`/Users/davidjones/Develop/ops/apps/yggdrasil`
>
> - 交互原型：`components/git/agent/GitAgentBar.tsx`、`GitAgentQuickCard.tsx`
> - 模型后台：`app/(workspace)/settings/models/`、`lib/agent/openapi-client.ts`、`lib/agent/model-profiles.ts`  
>   **分支**：`feature/agent-command-palette`

---

## 0. 已锁定技术决议（2026-11-23 拍板项）

|   #    | 决策项             | 锁定方案                                                    | 实施落地要求                                                                                                                    |
| :----: | :----------------- | :---------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------ |
| **D1** | **小药丸默认形态** | **默认页面底部居中常驻呈现**                                | 页面加载后自动在底部居中呈现 `132x40px` 胶囊，全屏自由拖拽吸附，localStorage 记忆坐标，双击手柄复位。                           |
| **D2** | **模型配置存储**   | **`chrome.storage.local` 作为唯一真相源**                   | 免登录即用；Web 端后台通过 `web-install-bridge.ts` 握手向扩展写入；所有第三方页面通过 `content-bridge` 跨域读取。               |
| **D3** | **全局激活快捷键** | **`⌘J / Ctrl+J`**                                           | 仅控制小药丸的展开与折叠，与双击 `` ` `` / `Cmd+Shift+P` 的 Command Palette 完全物理隔离、互不抢占。                            |
| **D4** | **接入通信铁律**   | **严格 Zero-SDK（纯原生 fetch OpenAPI）**                   | 严禁引入任何厂商 AI SDK（如 `@google/genai`、`openai`、`@anthropic-ai/sdk`）；统一采用 OpenAI-compatible REST + 原生 SSE。      |
| **D5** | **Agent 专属权限** | **单次运行 Allow All + 全量审计日志**                       | 仅限当前 Prompt 触发的 Tool Loop 有效，完成后即刻自动复位；与常规 `ScriptPermissionRegistry` 严格物理隔离；全量记录放行操作。   |
| **D6** | **敏感数据防护**   | **入参机器过滤 + 执行沙箱 Proxy 遮蔽 + 密码表单“只填不读”** | 入参层剔除 Cookie/Token；执行沙箱通过 Proxy 屏蔽 `document.cookie`；密码/信用卡输入框数值绝对禁止读取，仅允许调用 `fill` 写入。 |

---

## 1. 总体架构拓扑

```mermaid
flowchart TB
    subgraph StorageLayer["权威存储与管理后台 (Storage & Admin)"]
        ExtStorage[("chrome.storage.local (权威主源)")]
        WebAdmin["Web 后台 (/settings/models)"] <-->|web-install-bridge 握手| ExtStorage
        ExtAdmin["扩展后台 (admin.html#models)"] <-->|chrome.storage 直接读写| ExtStorage
    end

    subgraph BrowserTab["目标浏览器页面 (Active Tab)"]
        ContentBridge["content-bridge.ts (隔离环境)"] <-->|chrome.runtime 消息| ExtBackground["background.ts (Service Worker)"]
        InPagePill["<vws-agent-pill> (Shadow DOM)"] <-->|window.postMessage| ContentBridge
        PageSandbox["Page Execution Sandbox (live-code-runner)"] <--> InPagePill
    end

    subgraph ModelRuntime["纯 OpenAPI 运行时 (shared/agent/openapi-client.ts)"]
        ExtBackground -->|fetch POST /chat/completions| RemoteLLM["模型服务提供商 (OpenAI / DeepSeek / Claude / Ollama)"]
        RemoteLLM -->|text/event-stream SSE| ExtBackground
    end

    ExtStorage <-->|初始化注入 / 变更推送| ContentBridge
```

---

## 2. 核心数据结构与契约定义

### 2.1 模型渠道配置与预设 (`shared/agent/model-profiles.ts`)

```typescript
export type AgentProviderType = 'deepseek' | 'openai' | 'claude' | 'gemini' | 'ollama' | 'custom'

export interface ModelFilterOptions {
  whitelist?: string[]
  blacklist?: string[]
}

export interface EphemeralAgentConfig {
  provider: AgentProviderType
  model: string
  baseUrl?: string
  apiKey?: string
  stream?: boolean
  temperature?: number
  maxTokens?: number
}

export interface AgentModelProfile {
  id: string
  name: string
  config: EphemeralAgentConfig
  filter?: ModelFilterOptions
  isDefault?: boolean
}

export interface ModelChannelStore {
  activeProfileId: string
  profiles: AgentModelProfile[]
}

/** 扩展存储与本地缓存的持久化键 */
export const MODEL_CHANNELS_STORAGE_KEY = 'vws.agent.model-profiles.v1'
```

### 2.2 预设渠道配置清单 (`shared/agent/presets.ts`)

```typescript
export interface ModelPresetDefinition {
  name: string
  provider: AgentProviderType
  baseUrl: string
  defaultModel: string
  models: Array<{ id: string; name: string }>
  requiresKey: boolean
  description: string
}

export const AGENT_PRESETS: Record<AgentProviderType, ModelPresetDefinition> = {
  deepseek: {
    name: 'DeepSeek (OpenAPI)',
    provider: 'deepseek',
    baseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
    models: [
      { id: 'deepseek-chat', name: 'DeepSeek-V3 (通用高性价比旗舰)' },
      { id: 'deepseek-reasoner', name: 'DeepSeek-R1 (深度推理与代码思维链)' },
    ],
    requiresKey: true,
    description: 'DeepSeek 官方 OpenAPI 接口，超强性价比与中文编程能力。',
  },
  openai: {
    name: 'OpenAI (OpenAPI)',
    provider: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    models: [
      { id: 'gpt-4o-mini', name: 'GPT-4o mini (快速轻量)' },
      { id: 'gpt-4o', name: 'GPT-4o (全能多模态)' },
      { id: 'o3-mini', name: 'o3-mini (深度推理代码模型)' },
    ],
    requiresKey: true,
    description: 'OpenAI 官方 OpenAPI 标准接口。',
  },
  claude: {
    name: 'Anthropic Claude (OpenAPI)',
    provider: 'claude',
    baseUrl: 'https://api.anthropic.com/v1',
    defaultModel: 'claude-3-5-sonnet-20241022',
    models: [
      { id: 'claude-3-5-sonnet-20241022', name: 'Claude 3.5 Sonnet (编程与逻辑标杆)' },
      { id: 'claude-3-5-haiku-20241022', name: 'Claude 3.5 Haiku (极致低延迟)' },
    ],
    requiresKey: true,
    description: 'Anthropic 官方 REST Messages API。',
  },
  gemini: {
    name: 'Google Gemini (OpenAPI)',
    provider: 'gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    defaultModel: 'gemini-2.5-flash',
    models: [
      { id: 'gemini-2.5-flash', name: 'Gemini 2.5 Flash (极速海量上下文)' },
      { id: 'gemini-2.5-pro', name: 'Gemini 2.5 Pro (顶尖推理与分析)' },
    ],
    requiresKey: true,
    description: 'Google Gemini 原生 REST 接口。',
  },
  ollama: {
    name: 'Ollama (Local OpenAPI)',
    provider: 'ollama',
    baseUrl: 'http://localhost:11434/v1',
    defaultModel: 'qwen2.5-coder',
    models: [
      { id: 'qwen2.5-coder', name: 'Qwen 2.5 Coder (本地代码大师)' },
      { id: 'deepseek-r1:14b', name: 'DeepSeek R1 14B (本地量化推理)' },
    ],
    requiresKey: false,
    description: '本地自托管 Ollama 服务（OpenAI 兼容接口）。',
  },
  custom: {
    name: 'Custom OpenAPI / AI Gateway',
    provider: 'custom',
    baseUrl: '',
    defaultModel: '',
    models: [],
    requiresKey: true,
    description: '任何遵循 OpenAI Chat Completions 规范的第三方转发网关或自建服务。',
  },
}
```

### 2.3 消息与工具调用协议 (`shared/agent/agent-types.ts`)

```typescript
export interface AgentToolDefinition {
  type: 'function'
  function: {
    name: string
    description: string
    parameters: Record<string, unknown>
  }
}

export interface AgentToolCall {
  id: string
  type: 'function'
  function: {
    name: string
    arguments: string
  }
}

export interface AgentChatMessage {
  role: 'user' | 'assistant' | 'system' | 'tool'
  content: string | null
  name?: string
  tool_call_id?: string
  tool_calls?: AgentToolCall[]
}

export interface AgentAuditRecord {
  id: string
  timestamp: number
  actionType: 'rewrite_script' | 'run_script' | 'manage_script' | 'manage_config' | 'live_execute'
  target: string
  paramsSummary: string
  status: 'allowed' | 'prompted' | 'rejected' | 'failed'
}
```

---

## 3. 纯 OpenAPI 客户端实现架构（Zero-SDK 铁律）

所有网络交互均在 `shared/agent/openapi-client.ts` 封装，绝对不依赖 npm 第三方 SDK。

### 3.1 连通性测试（Ping & 测速）

```typescript
export async function testAgentConnection(config: EphemeralAgentConfig): Promise<{
  ok: boolean
  latencyMs: number
  error?: string
}> {
  const start = performance.now()
  try {
    const endpoint = resolveChatCompletionsEndpoint(config)
    const headers = buildAuthHeaders(config)

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...headers,
      },
      body: JSON.stringify({
        model: config.model,
        messages: [{ role: 'user', content: 'hi' }],
        max_tokens: 1,
        stream: false,
      }),
    })

    const latencyMs = Math.round(performance.now() - start)
    if (!res.ok) {
      const errBody = await res.json().catch(() => null)
      const message = errBody?.error?.message || errBody?.message || `HTTP ${res.status}: ${res.statusText}`
      return { ok: false, latencyMs, error: message }
    }
    return { ok: true, latencyMs }
  } catch (err) {
    const latencyMs = Math.round(performance.now() - start)
    return { ok: false, latencyMs, error: err instanceof Error ? err.message : 'Connection failed' }
  }
}
```

### 3.2 原生 SSE 流式解析器

```typescript
export async function streamOpenApiChat(
  config: EphemeralAgentConfig,
  messages: AgentChatMessage[],
  tools: AgentToolDefinition[] | undefined,
  onDelta: (text: string) => void,
  signal?: AbortSignal
): Promise<{ text: string; toolCalls?: AgentToolCall[] }> {
  const endpoint = resolveChatCompletionsEndpoint(config)
  const headers = buildAuthHeaders(config)

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify({
      model: config.model,
      messages,
      temperature: config.temperature ?? 0.2,
      stream: true,
      ...(tools && tools.length > 0 ? { tools, tool_choice: 'auto' } : {}),
    }),
    signal,
  })

  if (!response.ok) {
    const errorData = await response.json().catch(() => null)
    throw new Error(errorData?.error?.message || `OpenAPI Error: HTTP ${response.status}`)
  }

  const reader = response.body?.getReader()
  if (!reader) throw new Error('Response body is not readable')

  const decoder = new TextDecoder('utf-8')
  let buffer = ''
  let fullText = ''
  const toolCallAcc = new Map<number, { id: string; name: string; args: string }>()

  while (true) {
    const { done, value } = await reader.read()
    if (done) break

    buffer += decoder.decode(value, { stream: true })
    const lines = buffer.split('\n')
    buffer = lines.pop() ?? ''

    for (const line of lines) {
      const trimmed = line.trim()
      if (!trimmed.startsWith('data:')) continue
      const dataStr = trimmed.slice(5).trim()
      if (dataStr === '[DONE]') break

      try {
        const json = JSON.parse(dataStr)
        const delta = json.choices?.[0]?.delta
        if (delta?.content) {
          fullText += delta.content
          onDelta(delta.content)
        }
        if (Array.isArray(delta?.tool_calls)) {
          for (const tc of delta.tool_calls) {
            const index = tc.index ?? 0
            if (!toolCallAcc.has(index)) {
              toolCallAcc.set(index, { id: tc.id ?? '', name: tc.function?.name ?? '', args: '' })
            }
            const current = toolCallAcc.get(index)!
            if (tc.id) current.id = tc.id
            if (tc.function?.name) current.name = tc.function.name
            if (tc.function?.arguments) current.args += tc.function.arguments
          }
        }
      } catch {
        // 忽略畸变 chunk
      }
    }
  }

  const toolCalls: AgentToolCall[] = Array.from(toolCallAcc.values()).map((tc) => ({
    id: tc.id || crypto.randomUUID(),
    type: 'function',
    function: { name: tc.name, arguments: tc.args },
  }))

  return { text: fullText, toolCalls: toolCalls.length > 0 ? toolCalls : undefined }
}
```

---

## 4. In-Page UI 组件设计与交互状态机

### 4.1 Shadow DOM 结构 (`<vws-agent-pill>`)

```html
<vws-agent-pill>
  #shadow-root (open)
  <div class="agent-pill-container" data-state="collapsed|expanded|quick-card">
    <!-- Quick Answer Card (挂载在输入框正上方) -->
    <div class="agent-quick-card" role="dialog" aria-hidden="true|false">
      <div class="agent-card-header">
        <div class="agent-card-title">
          <span class="icon-sparkles">✨</span>
          <span>Agent 快速解答</span>
          <span class="thinking-spinner"></span>
        </div>
        <div class="agent-card-actions">
          <button class="btn-audit" title="查看本次已放行审计">⚡ 2</button>
          <button class="btn-dock-right" title="推进到侧边栏">⇲</button>
          <button class="btn-minimize" title="收起为药丸">−</button>
          <button class="btn-close" title="关闭">✕</button>
        </div>
      </div>
      <div class="agent-card-body">
        <!-- Thinking 过程追踪 -->
        <div class="thinking-block"></div>
        <!-- 流式 Markdown -->
        <div class="markdown-stream-output"></div>
        <!-- Live Code 卡片 -->
        <div class="live-code-card">
          <div class="code-header"><span>JavaScript (当前页执行)</span></div>
          <pre><code class="code-preview"></code></pre>
          <div class="code-actions">
            <button class="btn-run-code">▶ 在本页运行</button>
            <button class="btn-undo-code">↩ 撤销修改</button>
            <button class="btn-export-gist">💾 保存为脚本</button>
          </div>
        </div>
      </div>
    </div>

    <!-- 底部 Bar / Mini Pill -->
    <div class="agent-pill-bar">
      <!-- 机器人手柄 (折叠时为拖拽把手, 展开时为收起按钮) -->
      <button class="agent-handle-icon" aria-label="Agent Handle">
        <span class="unread-pulse-badge"></span>
      </button>
      <!-- 打字机文本 (折叠态) -->
      <span class="agent-typewriter-text"></span>
      <!-- 展开态表单 -->
      <form class="agent-input-form">
        <input type="text" class="agent-prompt-input" placeholder="向 Agent 发出指令，或编写本页逻辑..." />
        <!-- 单次运行放行勾选 -->
        <label class="agent-allow-all-toggle" title="仅允许本次运行自动放行">
          <input type="checkbox" class="cb-allow-all" />
          <span class="label-text">⚡ 允许本次</span>
        </label>
        <!-- 模型快捷切换 -->
        <div class="agent-model-selector-popover"></div>
        <!-- 发送按钮 -->
        <button type="submit" class="btn-send-prompt">↑</button>
      </form>
    </div>
  </div>
</vws-agent-pill>
```

### 4.2 PointerCapture 自由拖拽与吸附算法 (`agent-pill-drag.ts`)

```typescript
export interface PillPosition {
  x: number
  y: number
}

const PILL_WIDTH = 132
const PILL_HEIGHT = 40
const VIEWPORT_MARGIN = 12
const SNAP_THRESHOLD_DISTANCE = 72

export function computeSafePosition(clientX: number, clientY: number, startOffset: { x: number; y: number }): PillPosition {
  const rawX = clientX - startOffset.x
  const rawY = clientY - startOffset.y

  const minX = VIEWPORT_MARGIN
  const maxX = window.innerWidth - PILL_WIDTH - VIEWPORT_MARGIN
  const minY = VIEWPORT_MARGIN
  const maxY = window.innerHeight - PILL_HEIGHT - VIEWPORT_MARGIN

  return {
    x: Math.max(minX, Math.min(maxX, rawX)),
    y: Math.max(minY, Math.min(maxY, rawY)),
  }
}

export function shouldSnapToBottomCenter(pos: PillPosition): boolean {
  const defaultX = (window.innerWidth - PILL_WIDTH) / 2
  const defaultY = window.innerHeight - PILL_HEIGHT - 20
  const distance = Math.hypot(pos.x - defaultX, pos.y - defaultY)
  return distance < SNAP_THRESHOLD_DISTANCE
}
```

---

## 5. 敏感数据机器过滤与执行沙箱安全

```mermaid
sequenceDiagram
    participant WebPage as 目标网页
    participant Sandbox as live-code-runner (Proxy 隔离)
    participant Filter as sensitive-filter.ts
    participant AgentLoop as Agent 调度引擎

    Note over Sandbox: 动态执行 JS 代码
    Sandbox->>Sandbox: Proxy 遮蔽: document.cookie -> ""
    Sandbox->>WebPage: 执行 DOM 变换 / 数据计算
    WebPage-->>Sandbox: 产生 console.log 与 return value
    Sandbox->>Filter: 拦截原始输出
    Note over Filter: 过滤 Token / Password / JWT
    Filter-->>AgentLoop: 送回绝对脱敏后的 Observation
```

### 5.1 机器级入参过滤规则 (`sensitive-filter.ts`)

```typescript
const SENSITIVE_KEY_REGEX = /token|auth|jwt|secret|bearer|passwd|password|api[_-]?key/i
const CREDIT_CARD_REGEX = /\b(?:\d{4}[ -]?){3}\d{4}\b/g
const PASSWORD_FIELD_SELECTOR = 'input[type="password"], [autocomplete*="password"]'

export function sanitizePageObservation<T>(data: T): T {
  if (typeof data === 'string') {
    return sanitizeString(data) as unknown as T
  }
  if (Array.isArray(data)) {
    return data.map((item) => sanitizePageObservation(item)) as unknown as T
  }
  if (data !== null && typeof data === 'object') {
    const result: Record<string, unknown> = {}
    for (const [key, value] of Object.entries(data)) {
      if (SENSITIVE_KEY_REGEX.test(key)) {
        result[key] = '[REDACTED_CREDENTIAL]'
      } else {
        result[key] = sanitizePageObservation(value)
      }
    }
    return result as T
  }
  return data
}

export function sanitizeString(text: string): string {
  let cleaned = text.replace(CREDIT_CARD_REGEX, '[PROTECTED_CARD_NUMBER]')
  cleaned = cleaned.replace(/document\.cookie/g, '""')
  return cleaned
}
```

### 5.2 账号密码表单“只填不读”实现

在 `page-controller-adapter.ts` 快照中：

- 检索到匹配 `PASSWORD_FIELD_SELECTOR` 的节点时：
  - 属性 `value` 强制置为 `""` 或不输出；
  - 占位符标明为 `[PROTECTED_PASSWORD_INPUT] (index: N)`；
  - 保留元素 `index`，以供 Agent 调用 `vws.page.fill(index, newPassword)` 写入；
  - 严禁任何 DOM 读取操作将密码值回显至 Tool Result 中。

### 5.3 执行沙箱 Proxy 遮蔽 (`live-code-runner.ts`)

```typescript
export async function executeInPageSandbox(code: string): Promise<{ ok: boolean; result?: unknown; logs: string[]; error?: string }> {
  const logs: string[] = []
  const customConsole = {
    log: (...args: unknown[]) => logs.push(args.map(String).join(' ')),
    warn: (...args: unknown[]) => logs.push('[WARN] ' + args.map(String).join(' ')),
    error: (...args: unknown[]) => logs.push('[ERROR] ' + args.map(String).join(' ')),
  }

  try {
    // 构造局部作用域 Proxy 遮蔽
    const sandboxFn = new Function(
      'console',
      'document',
      `
      return (async function() {
        ${code}
      })();
    `
    )

    const proxiedDocument = new Proxy(document, {
      get(target, prop, receiver) {
        if (prop === 'cookie') return '' // 彻底屏蔽 Cookie 读取
        const val = Reflect.get(target, prop, receiver)
        return typeof val === 'function' ? val.bind(target) : val
      },
    })

    const rawResult = await sandboxFn(customConsole, proxiedDocument)
    const sanitizedResult = sanitizePageObservation(rawResult)
    const sanitizedLogs = logs.map(sanitizeString)

    return { ok: true, result: sanitizedResult, logs: sanitizedLogs }
  } catch (err) {
    return { ok: false, logs, error: err instanceof Error ? err.message : String(err) }
  }
}
```

---

## 6. 扩展能力调度与专属授权体系

### 6.1 扩展工具集映射清单

Agent 内置调度工具集包含以下 4 大类：

```typescript
export const AGENT_EXTENSION_TOOLS: AgentToolDefinition[] = [
  // 1. 脚本管理
  {
    type: 'function',
    function: {
      name: 'ext_scripts_list',
      description: '列出所有用户脚本及其启用状态、版本号和匹配规则。',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'ext_scripts_toggle',
      description: '启用或禁用指定的用户脚本。',
      parameters: {
        type: 'object',
        required: ['scriptKey', 'file', 'enabled'],
        properties: { scriptKey: { type: 'string' }, file: { type: 'string' }, enabled: { type: 'boolean' } },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'ext_scripts_upsert',
      description: '创建或改写用户脚本代码内容，更新元数据并发布。高危操作。',
      parameters: {
        type: 'object',
        required: ['scriptKey', 'file', 'content'],
        properties: { scriptKey: { type: 'string' }, file: { type: 'string' }, content: { type: 'string' } },
      },
    },
  },
  // 2. 页面代码执行与自愈
  {
    type: 'function',
    function: {
      name: 'page_execute_script',
      description: '在当前页面执行一段即时生成的 JavaScript 代码以完成自动化、抓取或样式调整。',
      parameters: { type: 'object', required: ['code'], properties: { code: { type: 'string', description: '待执行的 JavaScript 源码' } } },
    },
  },
  // 3. 配置管理
  {
    type: 'function',
    function: {
      name: 'ext_config_update',
      description: '修改扩展设置（服务激活、日志级别、网络策略等）。高危操作。',
      parameters: { type: 'object', required: ['key', 'value'], properties: { key: { type: 'string' }, value: { type: 'string' } } },
    },
  },
]
```

### 6.2 异步挂起授权与超时熔断时序

```mermaid
sequenceDiagram
    participant Agent as Agent Loop
    participant Gate as Agent Permission Gate
    participant Modal as In-Page PermissionModal
    participant Audit as Audit Logger

    Agent->>Gate: 调用 ext_scripts_upsert(code)
    alt Allow All 已开启
        Gate->>Audit: 记录放行: ext_scripts_upsert
        Gate-->>Agent: 立即执行工具
    else Allow All 关闭 (默认)
        Gate->>Modal: 挂起执行，弹出授权确认窗
        alt 60s 内用户点击「允许」
            Modal-->>Gate: 授权通过
            Gate->>Audit: 记录人工允许
            Gate-->>Agent: 继续执行工具
        else 用户点击「拒绝」或 60s 超时
            Modal-->>Gate: 授权驳回 / 超时熔断
            Gate->>Audit: 记录驳回
            Gate-->>Agent: 抛出 PermissionDeniedException
            Note over Agent: 收到拒绝后，向用户说明并停止该操作
        end
    end
```

---

## 7. 页面修改副作用追踪与一键撤销（Rollback）

1. **DOM 注入标记约定**：
   - 当 `page_execute_script` 执行时，若脚本创建了新元素（如 `<style>`, `<div>`, `<script>`），自动添加属性：
     `data-vws-agent-element="true"` 与 `data-vws-run-id="{runBatchId}"`。
2. **样式重置快照**：
   - 记录执行前被改动元素的 `style.cssText`。
3. **Quick Card 撤销触发**：
   - 用户点击卡片上的「↩ 撤销修改」按钮；
   - 执行清理逻辑：
     ```typescript
     document.querySelectorAll('[data-vws-agent-element="true"]').forEach((el) => el.remove())
     ```
   - 恢复页面原有 DOM 结构与样式，无需刷新网页。

---

## 8. 模块目录树与构建拆分

```text
shared/
└── agent/
    ├── types.ts                  # OpenAPI、模型渠道与消息数据定义
    ├── presets.ts                # 预设模型提供商列表 (DeepSeek, OpenAI, Claude...)
    ├── openapi-client.ts         # 原生 fetch OpenAPI 客户端与 SSE 流式解析器
    ├── model-profiles.ts         # 渠道配置序列化、存储与读取
    ├── model-filter.ts           # 黑白名单匹配与冲突校验
    ├── agent-permission.ts       # 单次运行 Allow All 与审计日志收集器
    ├── sensitive-filter.ts       # 机器级敏感信息拦截与脱敏引擎
    └── agent-loop.ts             # 多轮循环、状态流转与 Tool 调度器

app/ (Web 后台)
└── settings/
    └── models/
        ├── page.tsx              # 模型接入渠道列表 (对标 Yggdrasil ModelChannelSection)
        ├── new/page.tsx          # 新增渠道表单
        └── [id]/page.tsx         # 编辑渠道表单 (对标 Yggdrasil ModelChannelEditor)

extension/
├── src/
│   ├── ui/
│   │   └── admin/
│   │       ├── mm-admin-tabs.ts      # 导航栏接入 Models (#models)
│   │       └── mm-admin-models.ts    # 扩展 Admin 内部的模型管理视图
│   └── bridge/
│       └── agent-bridge.ts           # 扩展与 In-Page UI 的双向安全消息传递

preset/
└── src/
    └── ui/
        └── agent-pill/
            ├── index.ts              # 模块注册入口
            ├── agent-pill-element.ts # Web Component <vws-agent-pill> 根节点
            ├── agent-pill-view.ts    # 胶囊与展开输入条视图
            ├── agent-quick-card.ts   # 浮动答复卡与流式渲染
            ├── agent-pill-drag.ts    # PointerCapture 拖拽与弹性吸附算法
            ├── live-code-runner.ts   # 隔离沙箱与撤销恢复执行器
            └── agent-pill.css        # 隔离样式与关键帧动画
```

---

## 9. 自动化验证矩阵（Verification Matrix）

| 模块               | 验证项                       | 预期行为                                    | 测试类型 |
| :----------------- | :--------------------------- | :------------------------------------------ | :------- |
| **OpenAPI 客户端** | 流式 chunk 解析与粘包拼接    | 完整无损还原 assistant 回复与 tool_calls    | 单元测试 |
| **OpenAPI 客户端** | Connection Ping 探针         | 测算正确延迟 ms，失败正确回显状态码         | 单元测试 |
| **模型黑白名单**   | 过滤命中规则                 | 黑名单剔除，白名单保留，冲突时黑名单优先    | 单元测试 |
| **敏感脱敏引擎**   | 拦截 Cookie / Token / 卡号   | `document.cookie` 剥离，password 输入框掩码 | 单元测试 |
| **执行沙箱**       | Proxy 屏蔽 `document.cookie` | 沙箱内读取 `document.cookie` 恒等于 `""`    | 单元测试 |
| **权限控制**       | Allow All 单次生效           | 轮次结束后状态自动复原为 `false`            | 单元测试 |
| **权限挂起**       | 60 秒超时熔断                | 超时未操作自动按拒绝处理，防止死锁          | 单元测试 |
| **拖拽算法**       | 边界约束与吸附复位           | 拖出屏幕受限，拖近中点磁吸复位              | 单元测试 |
| **DOM 撤销**       | 标记清理                     | 撤销时一键移除所有 `data-vws-agent-element` | 单元测试 |
