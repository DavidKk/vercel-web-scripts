# 技术设计：独立实例隔离（个人 / 团队）与个人配置同步

> 状态：**待评审（Ready for Review — 2026-12-19）**  
> 对应需求：[workspace-isolation-and-personal-sync.requirements.md](./workspace-isolation-and-personal-sync.requirements.md)  
> 本期范围：**Phase 1 — 个人版（`personal`）实例标识 + 个人配置跨设备同步**（`team` 交互与防误写锁仅预留字段，不在本期实现）

---

## 1. 整体架构与数据流

```mermaid
flowchart LR
  subgraph Ext["Chrome Extension（每台浏览器）"]
    Local["chrome.storage.local\n(device: 服务连接/Token、localhost 模型、总开关、日志、vws_gm_*)"]
    Session["chrome.storage.session\n(tab 禁用、CF 临时禁用、临时权限、日志缓冲)"]
    SyncClient["extension-sync-client\n(防抖 1.5s + 回环锁 + 离线降级)"]
    Local <--> SyncClient
  end

  subgraph Personal["Personal 实例（本期实现）"]
    MetaAPI["GET /api/workspace/meta"]
    SyncAPI["GET / PUT /api/settings/extension"]
    RulesAPI["GET / PUT /api/settings/rules"]
    Auth["resolveIntegrationContext\n(Session Cookie / Bearer mm_...)"]
    DB[("Turso\nsystem_state / user_settings / ai_channels / api_tokens")]
    MetaAPI --> DB
    SyncAPI --> Auth --> DB
    RulesAPI --> Auth
  end

  subgraph Team["Team 实例（Phase 2 预留）"]
    TeamMeta["workspace_type = 'team'\n默认 readOnly = true\n禁止设为 syncRole = 'primary'"]
  end

  SyncClient -->|"启动探测"| MetaAPI
  SyncClient <-->|"仅当 syncRole='primary'\n且 workspaceType='personal'"| SyncAPI
  Ext -.->|"Phase 2 只读订阅"| Team
```

### 设计原则

1. **零破坏性 Schema 变更**：完全复用现有 [sql/schema.sql](../../sql/schema.sql) 的 `system_state`、`user_settings`、`ai_channels`、`api_tokens`，无需迁移建表。
2. **代码级白名单强制过滤**：可同步键名与禁止上传特征（`localhost` / `127.0.0.1` / `[::1]`、`vws_gm_*`）在 `shared/sync/extension-settings.ts` 集中定义，客户端与服务端双端校验。
3. **本机配置绝不被云端冲掉**：尤其是 `vws.agent.model-profiles.v1`，同步时采用 **“云端远程渠道 + 本地 `localhost` 渠道”分区合并**，拉取远端更新绝不会删除用户本地 CPA / Magpie / Ollama 渠道。
4. **复用现有单一真源**：`url_rules` 与 Web `/settings/rules` 共用 `user_settings.key = 'url_rules'`，确保 Web 与插件读写同一行数据。

---

## 2. 模块设计与改动清单

### 2.1 共享纯函数层（Web + Extension + Jest 共用）

#### 新增 `shared/sync/extension-settings.ts`

```ts
export type WorkspaceType = 'personal' | 'team'

export type ExtensionSyncKey = 'url_rules' | 'agent_prefs' | 'agent_pill' | 'ui_prefs' | 'artifact_states'

export const EXTENSION_SYNC_KEYS: readonly ExtensionSyncKey[] = ['url_rules', 'agent_prefs', 'agent_pill', 'ui_prefs', 'artifact_states'] as const

export interface ExtensionSyncEntry<T = unknown> {
  value: T
  updatedAt: number
}

export type ExtensionSyncSnapshot = Partial<Record<ExtensionSyncKey, ExtensionSyncEntry>>

export interface ModelChannelSyncItem {
  id: string
  name: string
  provider: string
  baseUrl: string
  modelsEndpoint?: string | null
  defaultModel: string
  enabled: boolean
  syncKey: boolean
  hasApiKey: boolean
  /** 仅当服务端显式允许且处于 personal 实例 + 用户主动 syncKey 时，由独立接口处理，不放入普通 settings 快照 */
  updatedAt: number
}

/**
 * 判断模型渠道 baseUrl 是否指向本机地址（默认排除出跨设备同步）。
 */
export function isLocalModelBaseUrl(baseUrl: string): boolean

/**
 * 校验键名是否在允许同步白名单内（拒绝 vws_gm_*、services、token 等）。
 */
export function isExtensionSyncKey(key: string): key is ExtensionSyncKey

/**
 * 合并本地模型渠道列表与远端非本机渠道列表：
 * - 保留全部本地 localhost 渠道（永不被远端覆盖或删除）
 * - 非本机渠道按 updatedAt / id 合并
 */
export function mergeModelProfilesWithRemote(localProfiles: AgentModelProfile[], remoteChannels: ModelChannelSyncItem[], deletedIds?: string[]): AgentModelProfile[]
```

> 说明：复用现有 [extension/src/shared/extension-services.ts](../../extension/src/shared/extension-services.ts#L18-L25) 中 `isLocalMagickMonkeyBase` 的 hostname 判断规则（`localhost`、`127.0.0.1`、`[::1]`），避免重复实现；`shared/sync/extension-settings.ts` 中可补充对无协议头或 IPv4 回环的校验。

---

### 2.2 服务端（Next.js + Turso）

#### 1) 新增 `services/turso/workspace.ts`

读写 `system_state` 中的实例类型：

```ts
export const WORKSPACE_TYPE_STATE_KEY = 'workspace_type'

export async function getWorkspaceType(db?: Client): Promise<WorkspaceType>
export async function setWorkspaceType(type: WorkspaceType, actorUserId: string, db?: Client): Promise<void>
```

- `getWorkspaceType()`：查询 `system_state WHERE key = 'workspace_type'`；**行不存在或值非法时返回 `'personal'`**（向后兼容存量已初始化数据库）。
- `setWorkspaceType()`：在事务内 `UPSERT system_state` 并写 `audit_logs`（`action = 'workspace.type_changed'`, `meta_json = { workspaceType: type }`）。

#### 2) 更新 `services/turso/users.ts`

- `BootstrapAdminInput` 增加可选字段 `workspaceType?: WorkspaceType`（缺省 `'personal'`）。
- `bootstrapInitialAdmin()`（[users.ts](../../services/turso/users.ts#L161-L245)）：在同一写事务内插入 `system_state(key='workspace_type', value_json=JSON.stringify(workspaceType))`，并在 `audit_logs` 的 `admin.bootstrap` meta 中附带 `workspaceType`。
- `getAdminBootstrapStatus()`：返回 `{ bootstrapped, tokenConfigured, workspaceType }`。

#### 3) 更新 `services/turso/apiTokens.ts`

- 扩展作用域类型（[apiTokens.ts](../../services/turso/apiTokens.ts#L12-L14)）：

```ts
export type ApiTokenScope = 'scripts:read' | 'scripts:write' | 'skills:read' | 'skills:write' | 'settings:read' | 'settings:write'

export const ALL_API_TOKEN_SCOPES: ApiTokenScope[] = ['scripts:read', 'scripts:write', 'skills:read', 'skills:write', 'settings:read', 'settings:write']
```

- 同步检查 `/admin/tokens` 表单与 i18n 文案（已使用 `<TagSelect>` 读取 `ALL_API_TOKEN_SCOPES`，仅需补齐新增 scope 的说明文案，不改变存量 Token 的默认勾选）。

#### 4) 更新 `services/turso/userSettings.ts`

保留现有 `getGlobalUserSetting` / `setGlobalUserSetting`（兼容 `app/actions/tampermonkey.ts`），新增按 `userId` 的带时间戳快照读写与乐观锁更新：

```ts
export async function getUserSettingsSnapshot(userId: string, keys: readonly ExtensionSyncKey[], db?: Client): Promise<ExtensionSyncSnapshot>

export interface UpsertSettingResult {
  status: 'updated' | 'conflict'
  entry: ExtensionSyncEntry
}

export async function upsertUserSettingWithTimestamp(
  userId: string,
  key: ExtensionSyncKey,
  value: unknown,
  expectedUpdatedAt?: number | null,
  db?: Client
): Promise<UpsertSettingResult>
```

**乐观锁 SQL 语义**（原子执行，防并发覆盖）：

- 若 `expectedUpdatedAt === undefined`（强制覆盖/首次写入）：直接 `INSERT ... ON CONFLICT DO UPDATE`。
- 若 `expectedUpdatedAt === null`（客户端认为服务端尚无记录）：仅在不存在时插入；若已存在则返回 `{ status: 'conflict', entry: currentRow }`。
- 若 `typeof expectedUpdatedAt === 'number'`：在写事务内先读取当前 `updated_at`；若存在且 `current.updated_at !== expectedUpdatedAt`，回滚并返回 `{ status: 'conflict', entry: currentRow }`；否则更新为 `now = Math.max(Date.now(), expectedUpdatedAt + 1)`（**单调递增**，防止同毫秒连续两次更新导致版本号不变化）。

#### 5) Git 仓库列表/Owner 排序优先 + 双向跨类型绑定二次确认（复用现有 `confirmPublic` 模式）

改动范围（零额外 GitHub API 调用）：

- **`services/git/githubRepo.ts`**：
  - `testGitHubRepoAccess()`（[githubRepo.ts](../../services/git/githubRepo.ts#L394-L419)）从同一份 `GET /repos/:owner/:repo` 响应解析 `owner?: { type?: string }`，返回新增字段 `ownerType?: 'User' | 'Organization'`。
  - `listGitHubRepos()` 同步透出 `ownerType`（供下拉框徽标与排序使用）；新增纯函数 `sortByWorkspaceType(items, workspaceType)`：
    - `personal` → `User` 优先于 `Organization`；
    - `team` → `Organization` 优先于 `User`；
    - 次级顺序保持固定仓库名优先、其余按名称字母序（`localeCompare`）。
- **`app/api/admin/git/repos/route.ts`** & **`app/api/admin/git/owners/route.ts`**：
  - 返回前读取 `workspaceType = await getWorkspaceType(db)`，调用 `sortByWorkspaceType()` 排好序，并附带 `workspaceType` 字段供前端渲染徽标与默认选中。
- **`app/api/admin/git/route.ts`**：
  - `POST` 请求体增加 `confirmOrg?: boolean` 与 `confirmPersonal?: boolean`；
  - 读取 `workspaceType = await getWorkspaceType(db)`；
  - 计算三项确认标记：
    - `requiresConfirmPublic = check.isPrivate === false && !confirmPublic`
    - `requiresConfirmOrg = workspaceType === 'personal' && check.ownerType === 'Organization' && !confirmOrg`
    - `requiresConfirmPersonal = workspaceType === 'team' && check.ownerType === 'User' && !confirmPersonal`
  - 任一为 `true` 时返回 `409 Conflict`（结构化 `data`）：
    - `reason`：按优先级取 `'ORG_REPO_CONFIRM_REQUIRED'` / `'PERSONAL_REPO_CONFIRM_REQUIRED'` / `'PUBLIC_REPO_CONFIRM_REQUIRED'`（同时兼容现有前端逻辑）；
    - `fullName`、`ownerType`、`isPrivate`、`workspaceType`、`requiresConfirmPublic`、`requiresConfirmOrg`、`requiresConfirmPersonal`。
  - 审计日志 `meta_json` 记录 `workspaceType`、`ownerType`、`confirmPublic`、`confirmOrg`、`confirmPersonal`。
- **`app/admin/git/GitPanel.tsx`** & **`app/admin/git/CreateRepoDialog.tsx`**：
  - 下拉框展示 `Private`/`Public` 与 `User`/`Org` 徽标，并按服务端返回的 `workspaceType` 顺序呈现（匹配类型排在前面）；
  - 点击「Bind Repository」命中任一 `requiresConfirm*` 标记时，弹出统一确认 Modal 一次性列出全部命中的风险说明，用户确认后补齐对应的 `confirmPublic` / `confirmOrg` / `confirmPersonal` 重新提交；
  - `CreateRepoDialog.tsx` 默认选中排在第一位的匹配 Owner（`personal` 默认个人、`team` 默认首个组织），当选中与当前实例类型不匹配的 Owner 时展示警告提示条。

#### 6) 复用 `services/turso/aiChannels.ts`（最小检查）

- 本期个人实例中，`/api/settings/extension` 的 `GET` 可选附带 `modelChannels` 摘要（仅非本机、`enabled = true` 的元数据，**不含 `apiKey` 明文**）；
- 若个人实例在 Web `/admin/models` 新增/修改渠道，插件端拉取后可更新对应非本机 profile 元数据；API Key 仍由服务端 `SETTINGS_ENCRYPTION_KEY` 加密保存（或用户在插件侧手动填写）。
- 后续如需插件端通过 Scoped Token 增删个人实例的远程渠道，再单开 `GET/POST /api/models`（本期不阻塞个人配置同步）。

---

### 2.3 API 路由

#### 1) 新增 `app/api/workspace/meta/route.ts`

- `GET /api/workspace/meta`（公开，无鉴权，无任何敏感数据）
- 响应 `200`：

```json
{
  "code": 0,
  "message": "ok",
  "data": {
    "workspaceType": "personal",
    "bootstrapped": true,
    "syncKeys": ["url_rules", "agent_prefs", "agent_pill", "ui_prefs", "artifact_states"],
    "apiVersion": 1
  }
}
```

> 说明：`dynamic = 'force-dynamic'`；若 Turso 未配置则返回 `503`（`code: 503`）。

#### 2) 更新 `app/api/setup/bootstrap/route.ts` & `app/setup/SetupForm.tsx`

- `POST /api/setup/bootstrap`：接收可选 `workspaceType`（仅允许 `'personal' | 'team'`，非法返回 `400`，缺省 `'personal'`）。
- `SetupForm.tsx`：新增实例类型选择控件（使用自定义 `components/ui/` 组件，默认选中 `personal`；`team` 选项标注「后续支持多人共享与防误写锁」）。
- `/admin/about`：展示当前实例类型徽标（`Personal Workspace` / `Team Workspace`）。

#### 3) 新增 `app/api/settings/extension/route.ts`

统一复用 [integrationAuth.ts](../../services/auth/integrationAuth.ts#L67) 的 `resolveIntegrationContext(req, requiredScope)`，并**显式校验**：

- `ctx === null` → `401 Unauthorized`
- `!ctx.userId`（例如旧 `x-api-key` `legacy_header` 路径没有绑定用户）→ `403 Forbidden`（拒绝匿名跨用户读写）
- 当 `workspaceType === 'team'` 时，**本期返回 `403`**（`code: 403, message: 'Personal extension sync is disabled on team instances.'`）——从服务端直接焊死防误写底线！

**`GET /api/settings/extension`**（需要 `settings:read` 或 Session Cookie）

响应 `200`：

```json
{
  "code": 0,
  "message": "ok",
  "data": {
    "workspaceType": "personal",
    "settings": {
      "url_rules": { "value": [], "updatedAt": 1797685000000 },
      "agent_prefs": { "value": { "global": {}, "byHost": {} }, "updatedAt": 1797685000000 },
      "agent_pill": { "value": { "enabled": true, "position": "bottom-right", "theme": "auto", "whitelist": "", "blacklist": "" }, "updatedAt": 1797685000000 },
      "ui_prefs": { "value": { "locale": "auto", "themePref": "auto" }, "updatedAt": 1797685000000 },
      "artifact_states": { "value": { "scripts": {}, "skills": {} }, "updatedAt": 1797685000000 }
    },
    "serverTime": 1797685001234
  }
}
```

**`PUT /api/settings/extension`**（需要 `settings:write` 或 Session Cookie）

请求体（支持单键或批量）：

```json
{
  "items": [
    {
      "key": "agent_pill",
      "value": { "enabled": true, "position": "bottom-right", "theme": "auto", "whitelist": "", "blacklist": "" },
      "expectedUpdatedAt": 1797685000000
    }
  ]
}
```

校验规则：

- `items` 必须是非空数组（上限 20 项，单条 JSON 序列化后不超过 `256 KB`，防恶意大包）。
- 每个 `item.key` 必须通过 `isExtensionSyncKey(key)`；出现任意白名单外键直接返回 `400`。
- 若 `key === 'url_rules'`，复用 `isRuleConfig` 过滤并规范化数组。
- **全部成功** → `200` 返回更新后的 `{ updated: Record<ExtensionSyncKey, ExtensionSyncEntry> }`。
- **存在冲突项** → `409 Conflict` 返回 `{ code: 409, message: 'Setting conflict detected.', data: { updated, conflicts } }`（未冲突项允许已更新，冲突项返回远端最新 `{ value, updatedAt }` 供客户端处理）。
- 写入成功后异步/轻量记录 `audit_logs`（`action: 'settings.extension_sync'`, `meta_json: { keys, source }`，不记录配置正文）。

#### 4) 与现有 `/api/settings/rules` 的一致性

- [app/api/settings/rules/route.ts](../../app/api/settings/rules/route.ts) 保持向后兼容，内部继续读写 `user_settings.key = 'url_rules'`。
- 插件同步 `url_rules` 后，同时刷新当前主同步服务的本地分桶 `vws_scriptkey_rules:{scriptKey}`。

---

### 2.4 Chrome 插件端

#### 1) 扩展 `ServiceProfile` 类型（[extension/src/types.ts](../../extension/src/types.ts#L28-L38)）

```ts
export interface ServiceProfile {
  id: string
  label: string
  baseUrl: string
  scriptKey: string
  enabled: boolean
  developMode?: boolean
  /** Probed from GET /api/workspace/meta */
  workspaceType?: 'personal' | 'team'
  /** Default true for team instances (Phase 2) */
  readOnly?: boolean
  /** At most one enabled 'personal' service may be marked as 'primary' */
  syncRole?: 'primary' | null
  createdAt: number
  updatedAt: number
}
```

- 在 `extension/src/shared/extension-services.ts` 的 `normalizeExtensionServicesState()` 中增加不变量守护：
  1. 若多个服务被标为 `syncRole === 'primary'`，仅保留列表中第一个，其余重置为 `null`；
  2. 若某个服务的 `workspaceType === 'team'`，强制 `syncRole = null` 且默认 `readOnly = true`。
- 在 `chrome.storage.local` 增加独立的同步元状态 key：`vws_extension_sync_meta`（**仅本机**，永不上传）：

```ts
export interface ExtensionSyncMeta {
  serviceId: string | null
  /** 上次与服务端对齐的各 key updatedAt */
  revisions: Partial<Record<ExtensionSyncKey, number>>
  /** 本地有改动但尚未成功推送到服务端的键 */
  dirtyKeys: ExtensionSyncKey[]
  lastSyncedAt: number | null
  lastError: string | null
}
```

#### 2) 插件本地 Key ↔ 云端 `ExtensionSyncKey` 映射

| 云端 `ExtensionSyncKey` | 插件本地 Storage Key                                                                                  | 说明                                         |
| ----------------------- | ----------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| `url_rules`             | `vws_scriptkey_rules:{primaryScriptKey}`                                                              | 仅映射主同步服务对应桶，避免污染其他服务规则 |
| `agent_prefs`           | `vws_agent_prefs`                                                                                     | 直接读写对象 `{ global, byHost }`            |
| `agent_pill`            | `vws.agent.pill.{enabled,position,theme,whitelist,blacklist}`                                         | 拉取/推送时打包与解包 5 个键                 |
| `ui_prefs`              | locale & theme preference keys（通过 `@shared/i18n` 与 `@shared/theme` getter/setter）                | 首屏免等待，拉取到较新值后触发订阅刷新       |
| `artifact_states`       | `vws_script_enabled:{primaryScriptKey}:*`、`vws_accept_alpha:{primaryScriptKey}:*`、`skills` 启用映射 | 可选开关控制，按 `primaryScriptKey` 隔离     |

> **严格黑名单（永不读取进同步包）**：`vws_extension_services`、`vws_extension_sync_meta`、`vws_gm_*`、`vws_extension_shell_master_enabled`、`vws_extension_shell_network_enabled`、`vws_extension_shell_log_*`、`vws_agent_chat_sessions`、本地 Skill 草稿、`script_list_cache`、`tab_match_cache`、以及全部 `chrome.storage.session` 键。

#### 3) 新增 `extension/src/shared/sync/extension-sync-client.ts`

核心职责：

- `probeWorkspaceMeta(baseUrl)`：调用 `GET /api/workspace/meta`，更新对应 `ServiceProfile.workspaceType`。
- `pullAndMergeExtensionSettings(options?)`：
  1. 定位唯一的 `primary` + `enabled` + `workspaceType === 'personal'` 服务，无则返回 `skipped`；
  2. 调用 `GET /api/settings/extension`（携带 `Authorization: Bearer {token}` 或依赖浏览器同源 Cookie）；
  3. 对每个 `key`：
     - 若 `key` 在 `dirtyKeys` 中且远端 `updatedAt > localRev` → 标记冲突，不静默覆盖；
     - 否则若远端 `updatedAt > localRev` → **持有 `isApplyingRemote = true` 锁**写入对应本地 key，并更新 `revisions[key] = remote.updatedAt`；
  4. 若存在 `dirtyKeys`（且无冲突），随后执行 `pushDirtyExtensionSettings()`。
- `schedulePushKey(key)`：由 `chrome.storage.onChanged` 触发（**当 `isApplyingRemote === true` 时直接忽略，防死循环**），标记 `dirtyKeys`，防抖 `1500ms` 后批量 `PUT /api/settings/extension`。
- `pushDirtyExtensionSettings()`：附带每个 key 的 `expectedUpdatedAt = meta.revisions[key] ?? null`；
  - `200`：更新 `revisions`、移出 `dirtyKeys`、更新 `lastSyncedAt`；
  - `409`：保留 `dirtyKeys` 并广播冲突事件，由 UI 展示 Toast/操作（使用远端 / 覆盖远端）；
  - 网络错误 / `401` / `503`：写入 `lastError`，保持本地状态不变，等待下次事件或手动重试。

#### 4) 插件 UI 调整（最小侵入）

- `extension/src/ui/admin/` Servers Tab：
  - 每个服务行显示探测到的实例类型徽标（`Personal` / `Team`）；
  - 提供「设为配置同步主服务」开关/按钮（仅 `workspaceType === 'personal'` 可启用；`team` 或未探测服务 disabled + hover Tooltip 说明原因）；
  - 展示同步状态（最近同步时间 / 离线 / 冲突提示）+ 「立即同步」图标按钮 + Toast 反馈。
- Auth Token 获取说明：复用现有 `/admin/tokens` 创建带 `settings:read` + `settings:write` scope 的 Scoped Token（在插件内随服务连接安全保存在本地 `chrome.storage.local`，不回传）。

---

## 3. 同步时序与防回环

```mermaid
sequenceDiagram
  participant User as 用户 / 插件 UI
  participant Store as chrome.storage.local
  participant Sync as extension-sync-client
  participant API as /api/settings/extension
  participant DB as Turso (user_settings)

  Note over Sync,API: 1. 启动拉取
  Sync->>API: GET /api/workspace/meta
  API-->>Sync: { workspaceType: "personal" }
  Sync->>API: GET /api/settings/extension
  API->>DB: SELECT user_settings (user_id, scope='global')
  DB-->>API: snapshot + updatedAt
  API-->>Sync: 200 snapshot
  Sync->>Store: isApplyingRemote=true 写入较新项
  Store-->>Sync: onChanged (忽略，因 isApplyingRemote=true)
  Sync->>Sync: isApplyingRemote=false，更新 revisions

  Note over User,DB: 2. 本地修改防抖推送
  User->>Store: 修改 agent_pill / agent_prefs
  Store-->>Sync: onChanged (加入 dirtyKeys，重置 1.5s 定时器)
  Sync->>API: PUT /api/settings/extension (expectedUpdatedAt)
  API->>DB: 事务校验 updated_at 并单调递增写入
  alt 版本一致
    DB-->>API: updated entry
    API-->>Sync: 200 { updated }
    Sync->>Sync: 更新 revisions，清空 dirtyKeys
  else 并发冲突
    DB-->>API: mismatch
    API-->>Sync: 409 { conflicts }
    Sync->>User: 提示冲突（保留本地 / 拉取远端）
  end
```

---

## 4. 边界情况与安全检查

| 场景                                                                 | 处理方式                                                                                                                             |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| 老数据库无 `system_state.workspace_type`                             | `getWorkspaceType()` 默认返回 `'personal'`，无需手工补库                                                                             |
| 某人将 `team` 服务强行作为同步目标调用 `PUT /api/settings/extension` | 服务端检测到 `workspace_type === 'team'` 直接返回 `403`                                                                              |
| 调用方使用无 `userId` 的旧 `x-api-key`                               | `resolveIntegrationContext` 返回 `source === 'legacy_header'` 时返回 `403`                                                           |
| Token 只有 `scripts:read` 没有 `settings:read/write`                 | `verifyApiToken` 返回 `null` → 接口返回 `401/403`                                                                                    |
| 同毫秒连续两次 `PUT`                                                 | `now = Math.max(Date.now(), expectedUpdatedAt + 1)` 保证 `updated_at` 严格单调递增                                                   |
| 本地跑 `localhost:8317` (CPA) 或 `127.0.0.1:11434` (Ollama)          | `isLocalModelBaseUrl()` 返回 `true`，永远留在本机，不被同步上传也不被远端拉取覆盖                                                    |
| Web `/settings/rules` 与插件同时改 URL 规则                          | 共用 `user_settings.key = 'url_rules'`；一方更新后另一方下次拉取即通过 `updatedAt` 感知并对齐（冲突时 `409` 提示）                   |
| 服务端挂掉 / 断网                                                    | 捕获异常写 `lastError`，本地缓存与脚本注入完全不受影响                                                                               |
| 恶意或异常超大 payload                                               | 单条 `JSON.stringify(value).length > 262144`（256 KB）直接 `400` 拒绝                                                                |
| `personal` 实例绑定组织仓 / `team` 实例绑定个人仓                    | 服务端分别校验 `requiresConfirmOrg` / `requiresConfirmPersonal`，返回 `409` 并列出全部命中风险；前端一次性二次确认后携带对应标记提交 |
| 仓库与 Owner 顺序不匹配实例类型                                      | `sortByWorkspaceType()` 在服务端保证 `personal` 个人优先、`team` 组织优先，`CreateRepoDialog` 默认选中匹配类型的首个 Owner           |
| 敏感字段防泄露                                                       | `PUT` 请求体不允许夹带 `apiKey` / `token` / `gm_*` 键（白名单硬拒绝）；`audit_logs` 仅记录键名与操作来源                             |

---

## 5. 测试与验证计划

### 5.1 单元测试（Jest）

1. `__tests__/shared/sync/extension-settings.spec.ts`
   - `isLocalModelBaseUrl`：`localhost`、`127.0.0.1`、`[::1]`、`http://127.0.0.1:8317/v1` 返回 `true`；公网域名返回 `false`；非法 URL 返回 `false`。
   - `isExtensionSyncKey`：白名单通过；`vws_gm_foo`、`vws_extension_services`、`__proto__` 返回 `false`。
   - `mergeModelProfilesWithRemote`：保留全部本地 `localhost` profile；远端增删改仅作用于非本机 profile。
2. `__tests__/services/turso/workspace.spec.ts`
   - 空库缺省返回 `'personal'`；`setWorkspaceType('team')` 后读回 `'team'` 并生成 `audit_logs`。
3. `__tests__/services/turso/userSettingsSync.spec.ts`
   - 快照读取仅返回指定 `userId` 数据（跨用户隔离）；
   - `upsertUserSettingWithTimestamp`：`expectedUpdatedAt` 匹配更新成功且 `updatedAt` 单调递增；不匹配返回 `conflict` 且不覆盖旧值；`expectedUpdatedAt = null` 在已存在时返回 `conflict`。
4. `__tests__/app/api/settings/extension.route.spec.ts`
   - 未登录 → `401`；缺 scope Token → `401/403`；`legacy_header` 无 `userId` → `403`；
   - `workspace_type = 'team'` → `403`；
   - 白名单外 key / 超大 payload → `400`；
   - 正常 `PUT` → `200`；陈旧 `expectedUpdatedAt` → `409` 并附带最新远端快照。
5. `__tests__/services/git/githubRepo.spec.ts` & Git 绑定路由单测
   - `testGitHubRepoAccess` 正确解析 `owner.type`（`User` / `Organization`）；
   - `sortByWorkspaceType`：`personal` 下 `User` 在前，`team` 下 `Organization` 在前，次级排序稳定；
   - `personal` 绑定组织仓未传 `confirmOrg: true` → `409 ORG_REPO_CONFIRM_REQUIRED`；`team` 绑定个人仓未传 `confirmPersonal: true` → `409 PERSONAL_REPO_CONFIRM_REQUIRED`；
   - 同时命中公开 + 跨类型 → 返回全部 `requiresConfirm*` 标记，全部确认后允许绑定。
6. `extension` 同步单测
   - `isApplyingRemote` 防回环（远端写入不触发 `PUT`）；
   - `normalizeExtensionServicesState` 保证最多 1 个 `primary` 且 `team` 不能设为 `primary`。

### 5.2 构建与联调检查

- 根目录与插件 `tsc --noEmit` 通过；`eslint` 0 错误；相关 Jest 用例全绿。
- 浏览器联调验证：
  - `GET /api/workspace/meta` 返回 `workspaceType: 'personal'`；
  - Web `/settings/rules` 修改规则 → 插件点击「立即同步」后读取到最新规则；
  - 模拟 `offline` 状态时插件弹出轻提示但不报错崩溃。

---

## 6. Phase 2（Team 模式）扩展锚点

本期落地的以下字段与契约直接支持后续无缝开启 `team` 模式，无需重构：

- `system_state.workspace_type = 'team'`（已支持存储与返回）
- `GET /api/workspace/meta`（插件零改动即可识别新部署的 Team 实例）
- `ServiceProfile.workspaceType` + `readOnly` + `syncRole`（仅需在 Phase 2 补充 Team UI 徽标、显式「发布到团队」弹窗与敏感特征扫描）
- `PUT /api/settings/extension` 的 `team` 拦截（已作为硬底线保留）
