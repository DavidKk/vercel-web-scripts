# 需求：统一产物存储（Scripts + Skills）与 `/editor` 工作台重构

> 状态：**已确认（Confirmed — 2026-12-19，已按 Signet + Git + Turso 定稿）**  
> 日期：2026-12-19  
> 关联代码（现状）：
>
> - 存储与索引：`services/scripts/gistScripts.ts`、`services/skills/gistSkills.ts`、`services/runtime/moduleManifest.ts`、`services/scripts/openapiV1.ts`
> - MCP / 鉴权 / AI：`app/api/mcp/skillResources.ts`、`app/api/mcp/server.ts`、`services/auth/integrationAuth.ts`、`services/ai/gemini.ts`、`app/api/ai/actions.ts`
> - 编辑器：`app/editor/page.tsx`、`app/editor/Editor.tsx`、`app/editor/components/EditorContent.tsx`、`app/editor/components/EditorHeader.tsx`、`app/editor/components/AIPanel.tsx`、`components/ScriptEditor/ScriptEditorContent.tsx`、`constants/file.ts`、`shared/managed-script-files.ts`
> - Skill 共享模块：`shared/skills/`

## 1. 背景与目标

MagickMonkey 正从「偏油猴的手写脚本平台」演进为 **Agent 优先的浏览器工作台**（Web Scripts 与 Skills 均为一等资产，主要由 Agent 维护，用户负责审查、调试、发布与回滚）。

当前存在三个核心痛点：

1. **存储层紧耦合 Gist**：Scripts 与 Skills 都直接读写 GitHub Gist，缺乏统一仓库抽象；高频 Agent 修改容易撞 GitHub API 限流，且无统一编译缓存 / 并发写锁 / 多租户隔离。本项目已决定**彻底移除 Gist**，升级为 **Signet（`vercel-2fa`）统一登录 + Git 仓库存源码与完整版本历史 + Turso（`@libsql/client`）存当前热编译产物与业务数据**。
2. **编辑器割裂与功能断点**：
   - `fetchFiles` 已将 `*.skill.md` 拉入 `/editor`，但 [EditorContent.tsx](../../app/editor/components/EditorContent.tsx) 的 `handlePublish` 仅提交 `.ts/.js`，[constants/file.ts](../../constants/file.ts) 的 `EDITOR_SUPPORTED_EXTENSIONS` 也不含 `.md`，导致在编辑器中修改 Skill 会被**静默跳过**。
   - [EditorContent.tsx](../../app/editor/components/EditorContent.tsx) 向 `<AIPanel>` 传入了空回调 `onApplyDiff={() => {}}`，应用 Diff 链路是断的。
   - [AIPanel.tsx](../../app/editor/components/AIPanel.tsx) 与 `services/ai/gemini.ts` 仍写死为 Gemini-only 的代码改写接口，且语言判断只支持 `ts/js`，无法使用已接入的多渠道模型（OpenAPI / CPA / Magpie 等），也无法协助维护 `*.skill.md`。
3. **服务端周边未对齐 Skills**：`/api/mcp/` 未暴露动态 `*.skill.md` 与 `skills_*` 工具、`moduleManifest.ts` 未包含 `skills[]` 与 `contentHash`、`openapiV1.ts` 缺少 `/api/v1/skills` 描述、扩展调用 API 仍依赖 Web Session Cookie 而非 Scoped Token。

### 成功标准

1. **统一存储抽象**：Scripts（`.ts/.js`）、Skills（`*.skill.md`）、Config（规则/索引）、Releases（稳定版快照）通过统一的 `ArtifactRepository` 接口存取；默认支持平滑迁移，不被单一云厂商锁定。
2. **单工作台不拆分**：`/editor` 继续复用同一套 `ScriptEditorContent` 底座（Monaco + Tab + FileList + IndexedDB 草稿），按当前文件类型自适应工具栏、辅助面板与发布行为。
3. **Skill 在 `/editor` 完整闭环**：可在 `/editor` 新建、编辑（含 Frontmatter 表单与 Markdown 预览）、校验、对比 Diff、保存并同步远端 `*.skill.md`，且不污染 JS/TS 编译与 bundle。
4. **AI / Agent 面板可用且统一**：修复 `onApplyDiff`，脱离 Gemini-only 旧接口，接入与扩展/Web 设置一致的多渠道模型能力（OpenAPI / CPA 等），支持审查 Diff 后一键应用到 Script 或 Skill。
5. **版本可追踪与可回滚**：支持查看当前编辑器内容 vs 远端 / 历史版本的 Diff，支持回滚单个 Script 或 Skill。

## 2. 范围

### 2.1 In Scope

- **统一存储与认证架构（Signet + Git + Turso）**：
  - **身份认证**：与自家 Signet（`vercel-2fa` / `signet.davidjones.fun`）联动作为统一三方登录；MagickMonkey 保留轻量 `users` 表（关联 `signet_sub`）。
  - **源码与历史真源（Git）**：Scripts（`.ts/.js`）、Skills（`*.skill.md`）、Config（规则 JSON）源码全部存放在 **GitHub 私有 Repo**，版本历史、Diff、PR、回滚全部交由 Git 托管。
  - **热产物与业务库（Turso / `@libsql/client`）**：仅存储**当前生效的 `alpha` / `stable` 热编译产物**（UPSERT 覆盖，**不堆积历史编译版本**）、元数据索引、Skill 正文热缓存、OTA 指针、`users`、`git_connections`（加密 OAuth/App/PAT）、`user_settings`、`ai_channels`、`api_tokens`（hash）与 `audit_logs`。
  - **彻底移除 Gist 运行时依赖**（删除 `services/gist/`、`services/scripts/gistScripts.ts`、`services/skills/gistSkills.ts` 及 `GIST_ID`/`GIST_TOKEN` 环境变量；迁移期仅提供一次性导入脚本）。
- **统一 `/editor` 工作台**：
  - 打通 `*.skill.md` 的创建、编辑、校验、保存、发布与删除。
  - 左侧文件栏按类型分组（Scripts / Skills / System & Rules）并支持搜索与分类新建。
  - 工具栏与右侧辅助面板按当前激活文件类型切换（Script 模式 / Skill 模式 / System 配置模式）。
  - 修复并升级 `AIPanel`：接通 `onApplyDiff`，统一复用多渠道模型（`shared/agent/openapi-client.ts`），支持 Script 与 Skill。
  - 版本对比（复用 Monaco `DiffEditor`）与回滚入口。
  - 移除 `/editor` 中的原生 `window.confirm` / `window.alert`，替换为统一 Modal / Notification。
- **服务端契约对齐（配合上述两项）**：
  - `services/runtime/moduleManifest.ts` 扩展 `skills[]` 与 `contentHash`。
  - `app/api/mcp/` 暴露 `skills_*` 工具与动态 `*.skill.md` 资源。
  - `services/scripts/openapiV1.ts` 补充 `/api/v1/skills` 定义。
  - `services/auth/integrationAuth.ts` 支持 Scoped API Token（使扩展与 MCP 解耦 Web Session Cookie）。
  - `services/ai/` 替换 Gemini-only 实现，复用 `shared/agent/openapi-client.ts`。

### 2.2 Out of Scope

- 不拆除或破坏现有兼容路由（如 `/tampermonkey/*`、`/api/v1/scripts`、现有 Gist 文件命名约定）。
- 不将 `/editor` 拆分成两套独立路由或双份编辑器状态机。
- 不在本期引入多人实时协同编辑（CRDT / WebSocket）。
- 不在本期改动 Chrome 扩展正式发版 CI 流程（见 `extension-release-ci.requirements.md`）。

## 3. 统一架构设计（Signet + Git 源码 + Turso 热库）

### 3.1 职责分工（不重复存源码，不堆积历史编译产物）

| 内容                                                | Git（GitHub 私有 Repo，真源） | Turso 数据库（热层 / 业务层）                                            |
| :-------------------------------------------------- | :---------------------------: | :----------------------------------------------------------------------- |
| **Script 源码（`.ts` / `.js`）**                    |  ✅ 唯一真源 + 完整版本历史   | ❌ 不存源码（仅存 `git_path`、`commit_sha`、`content_hash`、元数据）     |
| **Skill 文档（`*.skill.md`）**                      |  ✅ 唯一真源 + 完整版本历史   | 存元数据索引（`name`、`triggers`、`content_hash`）+ 当前热缓存           |
| **Config（规则 JSON）**                             |          ✅ 唯一真源          | 存当前元数据与热缓存                                                     |
| **编译后 JS Bundle**                                |        ❌ 不提交进 Git        | ✅ **仅存当前生效 `alpha` / `stable` 最多 2 份（UPSERT 覆盖）**          |
| **OTA 指针 / 锁版本**                               |               —               | ✅ `ota_stage`、`locked_version`、`head_commit_sha`、`stable_commit_sha` |
| **用户 / Git 绑定 / 配置 / AI 渠道 / Token / 审计** |              ❌               | ✅ 唯一真源（敏感字段 AES-GCM 加密；Token 只存 SHA-256 hash）            |

### 3.2 核心表结构（Turso / libSQL，共 8 张）

1. `users`：本地业务用户（`id`、`signet_sub`、`username`、`email`、`avatar_url`、`role`: `'admin' | 'user'`、`status`: `'active' | 'disabled'`、`password_hash`、`last_login_at`、`created_at`）
2. `system_state`：系统级一次性状态（如 `admin_bootstrapped_at`，保证临时初始化 Token 原子作废）
3. `git_connections`：用户绑定的 GitHub Repo / Branch 与加密授权（`access_token_enc`、`refresh_token_enc`、授权类型 `oauth | app | pat`）
4. `artifacts`：Script / Skill / Config 当前索引指针（`user_id`、`type`、`filename`、`git_path`、`head_commit_sha`、`stable_commit_sha`、`content_hash`、`meta_json`、`ota_stage`、`locked_version`、`enabled`、`optimistic_ver`、`deleted_at`）
5. `compiled_artifacts`：热编译产物（主键/唯一键 `(artifact_id, track)`，`track` 仅 `'alpha' | 'stable'`；存储 `commit_sha`、`content_hash`、`compiled_content`、`updated_at` — **UPSERT 覆盖，不随历史版本膨胀**）
6. `user_settings`：跨机同步偏好（`scope`: `'global' | 'device'`）
7. `ai_channels`：跨机模型渠道（`base_url`、`models_endpoint`、`default_model`、`api_key_enc`、`sync_key`、`is_device_local`）
8. `api_tokens`：扩展 / MCP 的 Scoped Token（`token_prefix`、`token_hash`、`scopes_json`、`revoked_at`、`expires_at`）
9. `audit_logs`：Agent / MCP / 用户操作流水（`actor_kind`、`action`、`target_type`、`target_id`、`trace_id`、`meta_json`）

> 体积估算：1,000 个脚本 × 20 KB × 2 轨道 ≈ **40 MB**，仅占 Turso 免费 5 GB 的 **0.8%**；历史版本全在 Git 中，数据库不会随提交次数增长。

### 3.3 并发与回滚语义

1. **写入链路**：编辑器 / Agent 改动提交 Git Repo 拿到新 `commit_sha` → 服务端用 `typescript` 编译一次 → UPSERT 更新 `artifacts`（校验 `optimistic_ver`）与 `compiled_artifacts` 对应 track。
2. **读取链路**：扩展与运行时仅读取 Turso 中的 `compiled_artifacts` 与 `artifacts` 元数据（毫秒级、零重编、不打 GitHub API）。
3. **回滚链路**：从 Git 历史选中目标 `commit_sha` → 按需重新编译一次并 UPSERT 覆盖目标 track（若恰好已是当前另一轨的 `commit_sha`，直接切指针免重编）。

### 3.4 GitHub OAuth 授权（多人统一走 OAuth，UI 不让用户填 PAT）

多人场景下不要求用户手动创建/粘贴 Fine-grained PAT，统一走 **GitHub OAuth / GitHub App Web Flow**：

| 流程            | 说明                                                                                                                                            |
| :-------------- | :---------------------------------------------------------------------------------------------------------------------------------------------- |
| **1. 发起授权** | `GET /api/auth/github/connect` 生成加密随机 `state` Cookie 并跳转 GitHub 授权页（服务端环境变量 `GITHUB_CLIENT_ID`）                            |
| **2. 回调换签** | `GET /api/auth/github/callback` 校验 `state`（`timingSafeEqual`）、换取 Token（`GITHUB_CLIENT_SECRET`），AES-256-GCM 加密写入 `git_connections` |
| **3. 选仓绑定** | `GET /api/admin/git/repos` 拉取用户有权访问的仓库列表，在 `/admin` 使用自定义 `Select` 下拉选仓并自动填入默认分支                               |

**补充约定：**

- **身份认证与 Git 授权分离**：登录统一走 **Signet（`vercel-2fa`）**；Git OAuth 仅用于读写用户自己的源码仓库。
- **权限边界**：GitHub Access Token / Refresh Token / App Private Key 严禁下发到网页客户端或扩展内容脚本。
- **无头迁移脚本例外**：仅一次性离线 CLI 迁移脚本 `scripts/migrate-gist-to-git-turso.ts` 可在未绑定 OAuth 时通过临时环境变量读取目标仓库凭证。

### 3.5 配置分层：Bootstrap Env vs 加密 Turso 配置

| 层级                   | 存放位置              | 包含内容                                                                                                                                                                  |
| :--------------------- | :-------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Bootstrap / 实例级** | 环境变量              | `TURSO_DATABASE_URL`、`TURSO_AUTH_TOKEN`、`JWT_SECRET`、`SETTINGS_ENCRYPTION_KEY`、`SIGNET_SDK_URL`（联动 `vercel-2fa`）、`GITHUB_CLIENT_ID`/`SECRET`（或 App ID / 私钥） |
| **业务 / 运行时级**    | Turso（敏感字段加密） | `git_connections`（Repo/Branch/加密 Token）、`ai_channels`（模型渠道与可选加密 Key）、`api_tokens`（SHA-256 hash）、`user_settings`、热编译产物与审计日志                 |

- **彻底移除 Gist（无兜底）**：使用一次性迁移脚本导出存量 Gist 文件并提交进目标 Git Repo（同时初始化 Turso 索引与热编译产物）后，直接删除 `services/gist/`、`services/scripts/gistScripts.ts`、`services/skills/gistSkills.ts` 与 `GIST_ID` / `GIST_TOKEN` 环境变量。

### 3.6 Server 端 `/setup` 初始化与 `/admin` 管理后台（单人 / 多人通吃）

- **一次性临时 Token 初始化（`/setup`）**：
  - 仅当 `system_state` 无 `admin_bootstrapped_at` 且 `users` 表中不存在 `role = 'admin'` 时开放。
  - 提交时校验环境变量 `ADMIN_BOOTSTRAP_TOKEN`（使用 `crypto.timingSafeEqual` 防时序攻击）。
  - 在同一数据库事务内创建首个 `admin` 用户、写入 `system_state.admin_bootstrapped_at` 并记入 `audit_logs`。
  - **初始化完成后永久废弃**：即使 `ADMIN_BOOTSTRAP_TOKEN` 尚未从 Vercel 环境变量移除，再次访问或调用 `/setup` 也会直接返回 `410 Gone` / 拒绝。
- **管理后台（`/admin`，仅 `role === 'admin'` 可访问）**：
  - **用户管理**：列出用户（角色、状态、Signet `signet_sub` 绑定、最近登录时间）、新增用户、启用/禁用用户、升降级角色、解绑/绑定 `signet_sub`、重置可选本地密码。
  - **安全保护**：禁止管理员禁用自己或降级最后一个 `admin`（防锁死）。
  - **系统概览与审计**：查看 Turso / Signet / Git OAuth / AI 渠道配置状态及全局 `audit_logs`。

### 3.7 跨机器同步与插件运行模式

个人用户同样存在**「一台机配置好，所有机器生效」**的需求，且不应强迫每个用户各自部署一套 Vercel。支持按以下模型分层设计：

| 方案                                              |        用户是否要部署 Vercel        | 跨机同步内容                                              | 优缺点                                                                                       |
| :------------------------------------------------ | :---------------------------------: | :-------------------------------------------------------- | :------------------------------------------------------------------------------------------- |
| **A. 共享中心服务（推荐，单套多租户）**           | **不需要**（平台/维护者只部署一套） | Scripts、Skills、偏好设置、启停状态、（可选加密）渠道配置 | 体验最佳：GitHub OAuth 登录即按 `userId` 隔离同步；同时保留 TS 编译、OTA、MCP 与版本回滚能力 |
| **B. `chrome.storage.sync`（辅助）**              |               不需要                | 仅轻量偏好 / 服务地址 / 小开关                            | 总容量仅 ~100 KB（单项 ~8 KB），**装不下脚本与 Skill 正文**，仅作补充                        |
| **C. GitHub BYOS（Device Flow / PAT，远期可选）** |               不需要                | 用户自己的私有 Repo / Gist 里的 JS 与 `*.skill.md`        | 完全去中心化，不经过第三方服务；但无服务端 TS 编译、OTA 灰度与服务端 MCP                     |

**跨机器同步字段分层（避免踩坑）：**

- **默认跨机同步**：托管 Scripts、Skills、启停开关、通用扩展偏好、非敏感模型渠道信息（名称 / Provider / Base URL / Models URL / 默认模型）。
- **默认本地 / 可选加密同步**：LLM **API Key**（高敏感；如需跨机同步，须服务端加密或客户端口令端到端加密后同步，并提供「仅本机」开关）。
- **设备级例外**：指向本机的 URL（如 `localhost:8317` CPA、`127.0.0.1:11434` Ollama）建议支持按设备覆盖，或显式标记 `device-local`。

> **关键原则**：**只要接入了 MagickMonkey 服务端（无论自部署还是共享多租户），插件就统一走服务端 API（Scoped Token），不直连 GitHub**；无服务场景才考虑 `chrome.storage.sync` 或远期 BYOS。

## 4. `/editor` 统一工作台需求

### 4.1 总体原则

- **单一工作台**：继续基于 `app/editor` + `components/ScriptEditor/ScriptEditorContent`，不另起 `/skills-editor`。
- **Agent 维护优先**：定位从「纯手写油猴 IDE」调整为「**Agent 产物检视、Diff 审查、发布与回滚台**」。

### 4.2 功能需求明细

#### F1. 文件类型识别与分组（左侧栏）

- 在 `constants/file.ts` 与相关工具中补齐 `.md` / `*.skill.md` 支持（与 `shared/skills/filenames.ts` 对齐）。
- 左侧文件栏按 3 个分组展示：
  1. **Scripts**：托管 `.ts` / `.js` 脚本（排除入口与生成索引）。
  2. **Skills**：托管 `*.skill.md` 文件。
  3. **System / Config**：`tampermonkey.rules.json` 等系统配置（默认折叠，生成文件标记只读提示）。
- 支持文件名搜索过滤与分类新建按钮：**新建 Script**（带最小模板）、**新建 Skill**（带标准 Frontmatter 模板）。

#### F2. Skill 编辑、校验与保存发布

- 选中 `*.skill.md` 时：
  - 顶部发布按钮切换为 **保存并同步 Skill**（绕过 `/tampermonkey/compile` 编译与 `isManagedScriptFilename` 校验）。
  - 隐藏不适用于 Skill 的按钮：Editor Dev Mode、Fleet Lock / Unlock、Publish Stable（除非后续开启 Skill 分轨）。
  - 删除 `*.skill.md` 后点击保存，能正确从远端仓库删除并刷新扩展缓存提示。
- 编辑器右侧提供 **Skill 检查器 / 预览面板**（可与代码视图分栏或切换）：
  - Frontmatter 表单编辑/校验：`name`、`description`、`version`、`compactHint`、`triggers.match`、`triggers.keywords`、`triggers.tools`、`triggers.alwaysInclude`。
  - 实时 Markdown 正文预览与解析错误提示（复用 `shared/skills/parser.ts`）。

#### F3. Script 编辑与发布（兼容现有能力）

- 保持原有 Debug (ALPHA) 保存、Stable 发布、Fleet Lock / Unlock、Editor Dev Mode 推送、Local File Map 同步能力不变。
- 发布前仍执行服务端编译校验。
- 与 Skill 共存时，单次发布明确区分「待发布的 Scripts」与「待同步的 Skills」，互不阻塞、互不静默丢弃。

#### F4. `AIPanel` 修复与统一 Agent 化

- **修复断点**：接通 `onApplyDiff`，将确认后的内容写回 `fileState` 对应 Tab 并标记为未保存修改（可在 Monaco 中直接撤销或继续调整）。
- **多渠道模型接入**：去除对 `services/ai/gemini.ts` 的硬编码依赖，改为基于 `shared/agent/openapi-client.ts` 的多渠道配置（支持 OpenAPI / CPA / Magpie / Gemini / 本地 Ollama 等）。
- **多类型感知**：根据当前激活文件类型切换 System Prompt 与输出语言（TS/JS 脚本 vs `*.skill.md` Markdown），提供「审查 Diff → 一键应用 / 放弃」闭环。
- **扩展交互**：若当前已连接扩展，预留唤起/联动说明（不强绑定）。

#### F5. 状态反馈、版本 Diff 与回滚

- Tab 与顶栏清晰展示状态：`本地未保存` / `本地已存` / `远端已发布` 及总未发布文件数。
- 复用内置 Monaco `DiffEditor`，支持：
  - **对比线上版本**（当前本地内容 vs 远端最新版本）。
  - **历史版本列表与对比**（依赖 `ArtifactRepository` 返回快照列表）。
  - **一键回滚**（将选定历史版本写入当前编辑态或直接发布新版本，保留审计记录）。
- 移除 `EditorContent.tsx` 中的 `window.confirm` 与 `EditorHeader.tsx` 中的 `window.alert`，统一使用项目 Modal / Notification 组件。

## 5. 周边服务端契约对齐

1. **Manifest（`services/runtime/moduleManifest.ts`）**：新增 `skills[]`（元数据 + `contentHash`），供扩展零成本对比增量更新本地缓存。
2. **MCP（`app/api/mcp/`）**：
   - 将现有静态 `skillResources.ts` 扩展为同时暴露仓库中的动态 `*.skill.md` 资源。
   - 新增 `skills_list` / `skills_get` / `skills_upsert` / `skills_delete` 工具，与 `scripts_*` 保持一致。
3. **OpenAPI（`services/scripts/openapiV1.ts`）**：补充 `/api/v1/skills` 与 `/api/v1/skills/{filename}` 文档定义。
4. **Scoped API Token（`services/auth/integrationAuth.ts`）**：支持按 scope（`scripts:read/write`、`skills:read/write`）签发令牌，供 Chrome 扩展与外部 MCP 客户端直接调用，不再依赖浏览器 Web Session Cookie。
5. **GitHub OAuth / App 授权路由（如启用 GitHub 后端）**：新增授权发起、回调（`state` 校验）、状态查询、仓库/Gist 列表与解绑路由（与现有第三方 JWT 登录 `services/auth/oauth.ts` 解耦，互不影响）。

## 6. 分期实施建议与验收标准

| 阶段                                                             | 内容                                                                                                                                                                                                                                                                                                              | 验收标准                                                                                                                                                                            |
| :--------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Phase 1：`/editor` P0 修复与 Skill 闭环（已完成 2026-12-19）** | `constants/file.ts` 补齐 `.md`；`EditorContent.tsx` 支持 `*.skill.md` 保存/删除与自适应工具栏；修复 `AIPanel` `onApplyDiff` 并切到多渠道 `openapi-client`；左侧栏 3 分组 + 分类新建；去原生 `alert/confirm`                                                                                                       | 编辑器内新建/编辑/删除 `*.skill.md` 可正常持久化且不触发 TS 编译报错；`AIPanel` 可用 CPA/OpenAPI 生成 Diff 并一键应用到 `.ts` 和 `*.skill.md`（13/13 suites, 308/308 tests passed） |
| **Phase 2：Signet 登录 + Git 源码真源 + Turso 热库 & 移除 Gist** | 建 Turso 生产/开发库与 8 张表；接入 `@libsql/client`；实现 GitHub Repo 源码适配器（OAuth/App + PAT）；编译结果按 `(artifact_id, track)` UPSERT 至 `compiled_artifacts`；联动 `vercel-2fa`（Signet）写入本地 `users`；一次性迁移 Gist→Git 后彻底删除 `services/gist/`、`gistScripts.ts`、`gistSkills.ts`、`GIST_*` | 登录走 Signet 并映射 `users`；源码与历史全在 Git；Turso 仅存当前 `alpha`/`stable` 热产物不膨胀；仓库中无运行时 Gist 依赖                                                            |
| **Phase 3：编辑器体验增强与服务端对齐**                          | Skill Frontmatter 表单 + Markdown 预览；版本历史 Diff / 回滚 UI；去原生 `alert/confirm`；补齐 MCP `skills_*`、`moduleManifest.skills[]`、`openapiV1`、Scoped Token                                                                                                                                                | Skill 表单修改与 Markdown 双向同步无字段丢失；扩展凭 Scoped Token 可拉取 Manifest 与同步 Skill；MCP 客户端可读取/更新动态 `*.skill.md`                                              |

## 7. 非功能需求与风险控制

- **向后兼容**：`/api/v1/scripts`、`/tampermonkey/*` 对外路由保持兼容；**存储层不再保留 Gist 兜底或双写**，通过一次性迁移脚本完成存量数据导入 Git 后直接切至 **Git + Turso**。
- **失败安全**：
  - 远端保存/发布失败时不清除本地 IndexedDB 草稿，明确展示错误与 `traceId`。
  - AI 调用失败或返回空内容时不得清空或覆盖编辑器正文。
  - Skill Frontmatter 校验不通过时阻止发布并指出具体字段错误，避免损坏扩展匹配逻辑。
- **安全边界**：
  - LLM API Key 不下发到网页客户端（Web 端 `/editor` 的 AI 请求经服务端代理执行，密钥由服务端环境变量或受控渠道配置提供）。
  - GitHub OAuth `client_secret`、GitHub App 私钥、Access/Refresh Token 与 PAT 均仅在服务端保存（持久化时需加密存储），OAuth 回调强制校验 `state` 防 CSRF，拒绝宽权限 classic `repo` token 作为推荐方式。
- **测试要求**：
  - 新增/更新 `ArtifactRepository`（并发写、快照读取、回滚）、Skill 编辑发布过滤逻辑、Frontmatter 双向同步、`AIPanel` Diff 应用的单元测试。
  - 变更后通过 `tsc --noEmit`（根与 `extension`）及对应 Jest 测试集。

## 8. 已确认决策（2026-12-19）

| #   | 决策项                 | 已锁定结论                                                                                                                                                     |
| :-- | :--------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **身份认证**           | **Signet（`vercel-2fa`）统一三方登录** + MagickMonkey 本地 `users` 表（`signet_sub` 关联）                                                                     |
| 2   | **源码与版本历史**     | **Git（GitHub 私有 Repo）作为唯一源码真源**（完整 commit / diff / rollback 交由 Git）；彻底移除 Gist                                                           |
| 3   | **运行时数据库**       | **Turso（`@libsql/client`，8 张表）** — `compiled_artifacts` 按 `(artifact_id, track)` **仅存当前 `alpha`/`stable` 热产物**（UPSERT 覆盖，不堆积历史编译版本） |
| 4   | **GitHub 授权**        | **OAuth / GitHub App + PAT 双模式**（仅用于连接用户源码仓库，加密存 `git_connections`）                                                                        |
| 5   | **Skill 分轨**         | **单轨**（保存即生效 + Git 历史回滚）                                                                                                                          |
| 6   | **实施顺序**           | **Phase 1（已完成） → Phase 2（Turso + Git + Signet 联动 & 移除 Gist） → Phase 3（表单预览/Git 历史 Diff/MCP/Scoped Token）**                                  |
| 7   | **配置分层**           | Bootstrap Env（`TURSO_*`、`JWT_SECRET`、`SETTINGS_ENCRYPTION_KEY`、`SIGNET_SDK_URL`、`GITHUB_*`）+ 加密 Turso 配置；彻底移除 `GIST_ID` / `GIST_TOKEN`          |
| 8   | **跨机同步与扩展链路** | 接入服务端时插件统一走服务端 API（Scoped Token），不直连 GitHub；敏感 API Key 默认仅本机/可选加密同步，本机 URL 支持设备级覆盖                                 |

> 进入 Phase 2：使用 Turso MCP 创建独立的 `magick-monkey`（生产）与 `magick-monkey-dev`（开发/Preview）数据库并执行 8 张表的 schema，同时规划与 `/Users/davidjones/Develop/ops/cloud-services/vercel-2fa`（Signet）的联动接口。
