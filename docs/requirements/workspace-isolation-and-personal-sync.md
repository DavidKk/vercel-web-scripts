# 需求：独立实例隔离（个人 / 团队）与个人配置同步

> 状态：**已确认方向 — 本期优先个人版（Personal First, Team Deferred — 2026-12-19）**  
> 日期：2026-12-19  
> 替代关系：替代原草稿 `team-shared-and-personal-e2ee.requirements.md`（取消“单服务内混存 `shared`/`personal` + 强制客户端 E2EE Vault”方案，改为物理隔离的独立部署实例）。
>
> 关联文档与代码：
>
> - 基线架构：[unified-artifact-storage-and-editor.requirements.md](./unified-artifact-storage-and-editor.requirements.md)
> - UI 与交互规范：[docs/architecture/ui-interaction-standards.md](../rules/ui-interaction-standards.md)
> - 数据库表结构：[sql/schema.sql](../../sql/schema.sql)
> - Setup 初始化：[app/setup/SetupForm.tsx](../../app/setup/SetupForm.tsx)、[app/api/setup/bootstrap/route.ts](../../app/api/setup/bootstrap/route.ts)
> - Turso 服务：[services/turso/userSettings.ts](../../services/turso/userSettings.ts)、[services/turso/aiChannels.ts](../../services/turso/aiChannels.ts)、[services/turso/users.ts](../../services/turso/users.ts)
> - 插件多服务与存储：[extension/src/types.ts](../../extension/src/types.ts)、[extension/src/shared/extension-storage/constants.ts](../../extension/src/shared/extension-storage/constants.ts)、[extension/src/ui/sidepanel/agent-storage.ts](../../extension/src/ui/sidepanel/agent-storage.ts)、[extension/src/ui/agent-config/mm-inpage-agent-config.ts](../../extension/src/ui/agent-config/mm-inpage-agent-config.ts)、[shared/agent/model-profiles.ts](../../shared/agent/model-profiles.ts)

---

## 1. 背景与核心决策

### 1.1 为什么改成「一个实例 = 一个工作区」

1. **彻底物理隔离，零泄露风险**：个人部署一套独立的 `MagickMonkey` 实例（独立 Vercel / Turso / GitHub 私有仓），团队另部署一套；个人脚本、Skills、规则与模型渠道在物理上不与团队混存，不依赖容易写漏的 `WHERE visibility = ...` 逻辑过滤。
2. **复用现有多服务底座，复杂度砍半**：Chrome 插件本身已支持多服务连接（`ServiceProfile[]`），无需在数据库里拆分 `shared_settings`、`visibility`、`user_vaults`，也无需维护复杂的同步口令/恢复码 E2EE Vault。
3. **解决 `/admin/models` 定位尴尬**：个人实例里 `/admin/models` 就是你自己的远程模型渠道，团队实例里它就是团队共享模型渠道；每台机器上的 `localhost` 订阅网关（CPA / Magpie / Ollama）仍归插件本地管理。

### 1.2 分期策略

- **本期（Phase 1 — 个人版闭环）**：实例类型标识（`workspace_type = 'personal'` 默认）、个人配置跨设备同步（基于现有 `user_settings` + `ai_channels`）、插件端「个人同步主服务」绑定与本地/线上分层同步。
- **后续（Phase 2 — 团队版与防误写锁，暂不实现）**：`team` 实例交互、插件同时连接 `personal` + `team` 时的 5 道防误写锁、只读保护与敏感信息扫描拦截。

---

## 2. 实例类型定义（`workspace_type`）

在 `/setup` 初始化时直接确定实例类型（`personal` / `team`），写入 Turso `system_state`（key：`workspace_type`）：

| 属性                 | `personal`（本期实现）                                           | `team`（后续实现）                            |
| -------------------- | ---------------------------------------------------------------- | --------------------------------------------- |
| **定位**             | 个人专属、物理隔离（单用户，隐藏 `/admin/users` 并禁止新增用户） | 多人共享、团队公共资源（开启 `/admin/users`） |
| **密钥加密**         | 服务端 `SETTINGS_ENCRYPTION_KEY`（免口令）                       | 同左（服务端管理团队 Key，永不下发客户端）    |
| **插件同步目标**     | ✅ 允许绑定为「个人配置同步主服务」                              | ❌ 禁止绑定为个人配置同步目标                 |
| **插件默认权限**     | 可写（需有效 Token / Session）                                   | 默认只读保护锁（`readOnly = true`）           |
| **已初始化存量实例** | 若 `system_state.workspace_type` 缺失，默认按 `personal` 兼容    | —                                             |

> 注：若未来需要变更实例类型，仅允许 `admin` 在后台经过危险二次确认修改，并写入 `audit_logs`（`action = 'workspace.type_changed'`）。

---

## 3. 本期范围（Phase 1：个人版）

### 3.1 In Scope

1. **实例身份与元信息**：
   - 在 Turso `system_state` 中记录 `workspace_type`（`'personal' | 'team'`），在 `GET /api/setup/bootstrap` 与新建的公开/鉴权元信息接口（如 `GET /api/workspace/meta`）中返回给 Web 与插件。
   - 更新 `/setup`（[SetupForm.tsx](../../app/setup/SetupForm.tsx)）与 `bootstrapInitialAdmin` 支持选择实例类型（当前环境已初始化，老实例兼容默认 `personal`；可在 `/admin/about` 展示当前实例类型徽标）。
2. **个人配置分层（存服务端 vs 存本地）**：
   - 明确哪些配置同步到个人实例的 Turso `user_settings`（按 `user_id` + `scope='global'`），哪些严格留在本地 `chrome.storage.local` / `chrome.storage.session`。
3. **个人配置同步 API**：
   - 新增带鉴权的同步接口（支持 Web Session 与 Scoped API Token），复用现有 `user_settings` 表，支持 `updated_at` / 修订号校验。
   - 支持远程非本机模型渠道元数据与（用户显式勾选 `sync_key` 时的）加密 Key 同步，复用现有 `ai_channels` 表。
4. **插件端同步与绑定**：
   - 在插件 `ServiceProfile` 中记录探测到的 `workspaceType` 与 `syncRole`（指定最多 1 个 `personal` 服务作为「个人配置同步主服务」）。
   - 启动时拉取合并，本地变更防抖（约 `1.5s`）推送；离线或请求失败时静默降级使用本地最后一份缓存，不阻断插件工作。

5. **Git 仓库绑定与创建顺序 + 双向二次确认（个人 ↔ 组织对称防呆）**：
   - **排序优先匹配当前实例类型**（仓库列表与创建弹框的 Owner 列表统一适用）：
     - `personal` 实例：**个人（`User`）优先**，组织（`Organization`）排在后面；创建弹框默认选中个人账号。
     - `team` 实例：**组织（`Organization`）优先**，个人（`User`）排在后面；创建弹框默认选中第一个组织（无组织时再回退个人账号）。
   - **跨类型绑定必须二次确认**（与现有公开仓库确认机制并列/叠加）：
     - `personal` 实例绑定 **组织（`Organization`）仓库** → 弹出二次确认（提示组织成员可能访问到个人脚本/配置）。
     - `team` 实例绑定 **个人（`User`）仓库** → 弹出二次确认（提示个人名下仓库可能影响团队成员权限与后续维护）。
     - 若同时命中「公开仓库」，一次性展示全部命中风险并显式确认后才允许绑定。
   - **创建弹框风险提示**：在 `personal` 实例选中组织 Owner、或在 `team` 实例选中个人 Owner 时，展示醒目警告提示条。

### 3.2 Out of Scope（本期不做）

- 不实现客户端 E2EE `user_vaults` / 同步口令 / 恢复码（个人实例已物理隔离，沿用 `SETTINGS_ENCRYPTION_KEY`）。
- 不新增 `shared_settings`、`artifacts.visibility`、`ai_channels.visibility` 等单服务双层字段。
- 暂不实现 `team` 实例的发布审批、跨服迁移与 5 道防误写交互细节（见 §6 预留）。
- 不改动 `vercel-2fa`（Signet）项目。
- 不同步 `vws_gm_*`、聊天会话记录（`vws_agent_chat_sessions`）、日志与服务连接凭证。

---

## 4. 个人版数据分层清单

| 配置项                                                | 现有 Key / 表                                                    | 存储位置                   | 同步策略                                                                            |
| ----------------------------------------------------- | ---------------------------------------------------------------- | -------------------------- | ----------------------------------------------------------------------------------- |
| **URL 规则**                                          | `user_settings.url_rules` / `vws_scriptkey_rules:*`              | **个人服务端**             | 双向同步（服务端已有唯一真源，插件同步覆盖本地分桶）                                |
| **Agent 偏好（`global` / `byHost`）**                 | `vws_agent_prefs`                                                | **个人服务端**             | 双向同步                                                                            |
| **页内浮球（Pill）配置**                              | `vws.agent.pill.{enabled,position,theme,whitelist,blacklist}`    | **个人服务端**             | 双向同步                                                                            |
| **UI 语言与深浅色主题**                               | `locale`、`magickmonkey.themePref`                               | **个人服务端**             | 双向同步                                                                            |
| **脚本 / Skill 启用状态与 alpha 订阅**                | `vws_script_enabled:*`、`vws_accept_alpha:*`、Skill 开关         | **个人服务端**（可选开关） | 默认开启同步；单机临时停用走总开关/标签禁用                                         |
| **远程模型渠道（非 `localhost`）**                    | `ai_channels` / `vws.agent.model-profiles.v1`                    | **个人服务端**             | 同步渠道元数据；API Key 仅在勾选 `sync_key` 时经 `SETTINGS_ENCRYPTION_KEY` 加密存库 |
| **本机模型网关（`localhost` / `127.0.0.1` / `::1`）** | `vws.agent.model-profiles.v1`                                    | **仅本地**                 | 默认不同步（避免跨机端口/本地订阅服务不一致）                                       |
| **服务连接与 API Token**                              | `vws_extension_services`                                         | **仅本地**                 | 入口凭证，永不上传                                                                  |
| **扩展总开关 / 网络 / 日志开关**                      | `vws_extension_shell_master_enabled` 等                          | **仅本地**                 | 仅影响当前浏览器实例                                                                |
| **脚本运行时数据**                                    | `vws_gm_*`                                                       | **仅本地**                 | 可能含第三方站点敏感数据，永不上传                                                  |
| **聊天会话与本地 Skill 草稿**                         | `vws_agent_chat_sessions`、本地草稿                              | **仅本地**                 | 本期不同步                                                                          |
| **缓存与会话态**                                      | `script_list_cache`、`tab_match_cache`、`chrome.storage.session` | **仅本地 / 会话**          | 绝不入库                                                                            |

---

## 5. 接口与存储契约（最小改动）

### 5.1 数据库（无需破坏性改表）

- 直接复用现有 [sql/schema.sql](../../sql/schema.sql)：
  - `system_state`：写入 `key = 'workspace_type'`、`value_json = '"personal"'`（或 `'"team"'`）。
  - `user_settings`：按 `(user_id, key, scope='global', device_id='')` 存储各个人配置项（`url_rules`、`agent_prefs`、`agent_pill`、`ui_prefs`、`artifact_states` 等）。
  - `ai_channels`：沿用现有 `sync_key`、`is_device_local`、`api_key_enc` 字段。
- 无需新建表（仅 `services/turso/` 增加读写 `system_state.workspace_type` 的辅助函数）。

### 5.2 API 端点

| 方法与路径                    | 鉴权                              | 说明                                                                                      |
| ----------------------------- | --------------------------------- | ----------------------------------------------------------------------------------------- |
| `GET /api/workspace/meta`     | 公开或登录用户                    | 返回 `{ workspaceType: 'personal'                                                         | 'team', version, bootstrapped }`（不含任何敏感信息），供插件连接时探测实例类型 |
| `GET /api/settings/extension` | 登录用户 / Token `settings:read`  | 返回当前用户的同步配置快照及各 key 的 `updatedAt`                                         |
| `PUT /api/settings/extension` | 登录用户 / Token `settings:write` | 批量或按 key 更新配置；支持可选 `expectedUpdatedAt` 冲突检查（不一致返回 `409 Conflict`） |

> Token scope 扩展：在 `api_tokens` 作用域选项中补充 `settings:read`、`settings:write`（遵循最小权限原则）。

### 5.3 同步与降级策略

1. **只同步到指定的个人主服务**：未指定主服务或当前服务不是 `personal` 时，跳过云端同步，仅使用本地配置。
2. **合并策略**：启动拉取时对比每个 key 的 `updatedAt`（若远端更新则覆盖本地并通知页面刷新；本地离线改动在重连时推送）。
3. **冲突处理**：遇到 `409 Conflict` 时不静默丢弃数据，以 Toast 提示用户「远端配置已更新」，支持保留远端或强制以本地为准。
4. **失败降级**：网络异常 / 401 / 503 时保留本地缓存继续运行，不阻断脚本注入或 Agent 使用。

---

## 6. 后续预留（Phase 2：Team 实例与 5 道防误写锁，暂不实现）

记录已对齐的设计原则，待个人版稳定后按此推进：

1. **服务端自报身份**：`workspace_type = 'team'`，插件拉取 `/api/workspace/meta` 自动识别。
2. **个人配置同步硬限制**：配置同步目标槽位只能选择 `personal` 服务；选择 `team` 服务时置灰并配 hover Tooltip 说明原因；未连接 `personal` 时个人配置仅留本地。
3. **团队服务默认只读保护锁**：插件端对 `team` 服务默认设置 `readOnly = true`，即使你是团队 `admin`，也不能在常规「保存」操作中直接写入团队库。
4. **Token 最小权限**：连接 `team` 服务时默认推荐仅含 `scripts:read` / `skills:read` 的只读 Token。
5. **视觉防呆与敏感扫描**：
   - 个人/团队使用明确区分的徽标色，提交按钮写明具体目标实例名（如「保存到：个人库」vs「发布到：团队库」）；
   - 往 `team` 写入时必须显式点击「发布到团队」并二次确认，同时扫描 `localhost`、`127.0.0.1`、常见内网网段及疑似 API Key（`sk-*`、`ghp_*` 等）并警告/拦截。

---

## 7. 验收标准（Phase 1：个人版）

- [ ] `system_state.workspace_type` 可读写；未写入的老库默认返回 `'personal'`；`/setup` 初始化表单包含实例类型选择。
- [ ] `GET /api/workspace/meta` 正确返回实例类型，且不包含任何敏感字段。
- [ ] `GET/PUT /api/settings/extension` 支持 Session 与 Scoped Token（`settings:read` / `settings:write`），未授权返回 `401/403`，并发版本冲突返回 `409`。
- [ ] 插件可绑定最多 1 个 `personal` 服务作为同步主服务；两台浏览器连接同一实例后，URL 规则、Agent 偏好、浮球配置、语言/主题、可选脚本/Skill 状态与远程模型渠道可自动同步。
- [ ] `localhost` / `127.0.0.1` 模型渠道、`vws_gm_*`、总开关、日志开关、服务连接 Token、会话记录**不会**被写入服务端。
- [ ] 断网或服务端不可用时，插件仍能正常加载缓存、注入脚本和使用本机模型。
- [ ] 仓库下拉框与创建弹框 Owner 列表按当前实例类型优先排序（`personal` 实例个人优先；`team` 实例组织优先），并默认选中匹配类型的 Owner。
- [ ] `personal` 实例绑定组织仓需 `confirmOrg: true`、`team` 实例绑定个人仓需 `confirmPersonal: true`；同时命中公开仓时一次性提示全部风险并要求确认。
- [ ] 单元测试覆盖 `workspace_type` 读写、同步接口鉴权/冲突、同步白名单过滤（排除 `localhost` 与 `vws_gm_*`）、双向仓库类型排序与跨类型绑定二次确认拦截。
