# 技术规格：端到端加密凭据保险箱（E2EE Secret Vault）

> **状态**：已落地并验证通过（IMPLEMENTED & VERIFIED — Phase 1–5 含 WebAuthn 设备密钥解锁与 TOTP 2FA）  
> **修订时间**：2026-12-26  
> **分支**：`main`  
> **对应需求**：[`secret-vault.requirements.md`](./secret-vault.requirements.md)  
> **关联规格**：
>
> - [`extension-shell.yaml`](./extension-shell.yaml)（插件后台导航、桥接与后台消息架构）
> - [`../tasks/done/script-permissions.md`](../tasks/done/script-permissions.md)（脚本运行时权限门禁）

---

## 1. 整体架构与安全数据流

```mermaid
flowchart TB
  subgraph Page["网页环境（Main World / Userscript Sandbox）"]
    US["Userscript (with(global) 沙箱)\nGME_fillSecret / GME_getSecret / GM_xmlhttpRequest {{vault:key}}"]
  end

  subgraph Isolated["隔离内容脚本 & 原生侧栏（零网页密码输入）"]
    Bridge["content.ts / vault-dom-filler.ts\n原生 input setter 盲填（零明文回传页面）"]
    UnlockUI["vault-unlock-modal.ts + sidepanel.html\n网页仅展示无输入框唤起条，主口令解锁与 GME_ensureSecret 录入全在 Chrome 原生侧栏完成"]
    PermUI["permission-modal.ts\n脚本级 vault 权限授权框"]
  end

  subgraph BG["Extension Background（Service Worker — 唯一解密核心）"]
    VM["vault-manager.ts\n2SKD 派生 / AAD 校验解密 / 空闲自动上锁 / 输错退避"]
    Sess[("chrome.storage.session\n会话解锁 DEK（关浏览器即焚）")]
    Local[("chrome.storage.local + IndexedDB\nEncrypted DEK + 本机封存 VaultKey + 密文缓存")]
    PM["permission-manager.ts\ncapability='vault' & allowedHosts 校验"]
    XHR["background-bridge.ts\nGM_XHR {{vault:key}} 出站前替换 + 目标域名强校验"]
    Mask["runtime-secret-mask.ts\n动态敏感值内存打码 -> [MASKED_VAULT_SECRET]"]
  end

  subgraph Server["Magky Web Server（零知识盲存 + 随机延迟 Tarpit）"]
    Jitter["withVaultRandomDelay()\ncrypto.randomInt(2000, 5001) ms 全路径等待"]
    API["/api/v1/vault & /api/v1/vault/items/[key]"]
    Turso[("Turso\nuser_vault_configs / user_vault_items\n(仅存密文信封，零密钥)")]
    API --> Jitter --> Turso
  end

  US -->|"桥接请求"| Bridge
  Bridge -->|"chrome.runtime.sendMessage"| VM
  VM <--> PM
  PM -.->|"首次授权"| PermUI
  VM -.->|"会话首次解密必认证"| UnlockUI
  VM <--> Sess
  VM <--> Local
  VM --> Mask
  VM -->|"仅隔离世界代填"| Bridge
  XHR -->|"校验目标 URL 域名"| VM
  VM <-->|"后台异步同步（不阻塞脚本）"| API
```

---

## 2. 密码学设计与防篡改协议（`shared/vault/vault-crypto.ts`）

使用浏览器与 Service Worker 原生标准 `crypto.subtle`（Web Crypto API，零第三方加密库依赖，跨 Extension / Node 20+ Jest 完全一致）。

### 2.1 双因子根密钥体系（2SKD：256-bit 随机 Vault Key + 用户口令）

1. **随机恢复密钥 `Vault Key`（防云端拖库离线硬破）**：
   - 初始化时由 `crypto.getRandomValues(new Uint8Array(32))` 生成 **256-bit 纯随机字节**；
   - 编码为易读易备份的大写 Base32 分组串：`MKV1-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX`（去歧义字符集，校验前缀 `MKV1`）；
   - **永不发送至服务端**。
   - **本机配对封存**：在已完成初始化或配对的设备上，通过现有 [`credential-vault.ts`](../../extension/src/shared/credential-vault.ts) 的不可导出 IndexedDB `CryptoKey` 调用 `sealExtensionSecret(vaultKeyRaw, 'vault-paired-key:v1')` 封存进本机 `chrome.storage.local`。
     - 效果：已配对设备每次冷启动解锁**只需输入用户口令**；攻击者即使拷走 `chrome.storage.local` JSON 或拖走云端数据库，既无本机不可导出 IndexedDB 硬件密钥、也无用户口令与 Vault Key，无法离线硬破。

2. **密钥包装密钥 `KEK` 与主数据密钥 `DEK`**：
   - `passKey` = `PBKDF2-HMAC-SHA256(passphraseUtf8, kdfSalt_16B, iterations = 600_000, 256 bits)`；
   - `kekMaterial` = `HMAC-SHA256(key = vaultKeyBytes_32B, data = passKey_32B)`（融合 256-bit 随机熵与用户口令）；
   - `KEK` = `crypto.subtle.importKey('raw', kekMaterial, 'AES-GCM', false, ['encrypt', 'decrypt'])`；
   - `DEK` = 初始化时随机生成的 32 字节（256-bit）主数据密钥，用 `KEK` + 12 字节随机 IV + AAD `magky:vault-dek:v1|<vaultId>` 加密为 `WrappedVaultDek`：

```ts
export interface WrappedVaultDek {
  v: 1
  /** 随机生成的保险箱全局 UUID（跨同步设备一致） */
  vaultId: string
  /** Base64url 编码的 16 字节 PBKDF2 盐值 */
  kdfSalt: string
  /** PBKDF2 迭代次数（默认 600_000） */
  kdfIterations: number
  /** Base64url 编码的 12 字节 AES-GCM IV */
  iv: string
  /** Base64url 编码的加密 DEK + 128-bit Auth Tag */
  ct: string
  updatedAt: number
}
```

> **优势**：后续支持「修改保险箱解锁口令」时，只需重新包装 32 字节的 `DEK`，无需重加密所有历史凭据。

### 2.2 单条凭据加密：域名盐密钥槽（Domain-Salted Key Slots）+ `allowedHosts` AAD 双重锁

- **域名做盐派生包裹子密钥（Cryptographic Origin Binding）**：
  - 每条凭据生成独立的 256-bit 随机 `ItemKey` 加密明文载荷；
  - 遍历规范化后的 `allowedHosts`，对每个允许域名模式计算 `SlotKEK = HMAC-SHA256(key = DEK, data = "magky:vault-domain-salt:v2|" + vaultId + "|" + key + "|" + hostPattern)`，用 `AES-256-GCM` 包裹 `ItemKey` 生成 `hostSlots`；
  - **运行时解密硬约束**：网页脚本触发解密时，`openVaultItem(..., { runtimeUrl })` **不读取信封中的 `allowedHosts` 去计算密钥**，而是直接从 Chrome 可信 `sender.tab.url`（或 XHR 目标 URL）反推候选域名盐（精确域名及合法父级 `*.domain.tld`）尝试开槽——非授权域名在密码学层面根本无法派生出解开 `ItemKey` 的子密钥。

```ts
export type VaultSecretType = 'login' | 'secret'

/** 解密后的明文载荷（仅存在于 Background 会话内存或隔离代填瞬间） */
export interface VaultSecretPayload {
  label: string
  username?: string
  value: string
  note?: string
}

/** 落盘与云端同步的零知识密文信封 */
export interface VaultItemEnvelope {
  /** 唯一标识键：[a-zA-Z0-9_.-]{1,64} */
  key: string
  /** 非敏感显示别名（备注 note 仅在密文内） */
  labelHint: string
  type: VaultSecretType
  /** 规范化并升序排列后的域名白名单（禁止空数组与裸 `*`） */
  allowedHosts: string[]
  /** 是否参与跨设备端到端同步（false 则仅留本机） */
  syncEnabled: boolean
  /** 高敏开关：勾选后每次脚本读取均需弹窗确认（不允许静默会话复用） */
  requireConfirmEachUse?: boolean
  /** 12 字节随机 IV (base64url) */
  iv: string
  /** AES-256-GCM 密文 + 16 字节 Auth Tag (base64url) */
  ct: string
  /** 单调递增乐观版本号 */
  version: number
  updatedAt: number
  deletedAt?: number | null
}
```

- **规范化 AAD 构造（核心防篡改机制）**：
  ```ts
  const canonicalHosts = normalizeAndSortAllowedHosts(allowedHosts).join(',')
  const aad = `magky:vault-item:v1|${vaultId}|${key}|${type}|${canonicalHosts}|${requireConfirmEachUse ? '1' : '0'}`
  ```
- **安全保证**：若服务端数据库被入侵，攻击者将某条凭据的 `allowedHosts` 改为 `["*.attacker.com"]` 或把 `requireConfirmEachUse` 改为 `false`，客户端拉取后用 `DEK` 解密时 **AES-GCM Auth Tag 校验直接抛出异常并拒绝解密**。

---

## 3. 域名白名单校验规范（`shared/vault/host-matcher.ts`）

1. **合法 `allowedHosts` 语法**：
   - 精确主机名：`gitlab.inshopline.com`、`accounts.google.com`；
   - 子域名通配：`*.myshopline.com`（匹配 `foo.myshopline.com` 及根域 `myshopline.com`，不匹配 `evilmyshopline.com`）；
   - 显式带端口开发地址：`localhost:7272`、`127.0.0.1:8080`（端口必须显式匹配）。
2. **严禁宽泛通配**：
   - 拒绝空数组 `[]`、`*`、`*.*`、`*.com` / `*.cn` / `*.io` 等顶级公共后缀单段通配（至少包含两段有效域名标签，或显式 `localhost[:port]`）。
3. **URL 匹配规则 `doesUrlMatchVaultAllowedHosts(rawUrl, allowedHosts)`**：
   - 仅允许 `https:`（以及目标为 `localhost` / `127.0.0.1` 时的 `http:`，或白名单显式声明 `http://host:port` 的内网测试环境）；
   - 拒绝 `file:`、`data:`、`blob:`、`javascript:`、`about:`。

---

## 4. 本地首次解密强制认证与会话状态机（`extension/src/shell/vault-manager.ts`）

### 4.1 存储分层

| 存储位置                 | Key                        | 内容与生命周期                                                                                                                                              |
| :----------------------- | :------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `chrome.storage.local`   | `vws_vault_local_store_v1` | `{ wrappedDek, pairedVaultKeySealed, items: Record<string, VaultItemEnvelope>, settings: { autoLockMinutes: number }, lastSyncAt }`（**零裸密钥、零明文**） |
| `chrome.storage.local`   | `vws_vault_lockout_v1`     | `{ failedAttempts: number, lockedUntil: number }`（防口令爆破退避计数）                                                                                     |
| `chrome.storage.session` | `vws_vault_session_v1`     | `{ dekBase64Url: string, vaultId: string, unlockedAt: number, lastAccessedAt: number }`（**纯内存级，浏览器关闭即清空**）                                   |
| Background 内存          | `runtimeSecretMaskSet`     | 已解密过的敏感值集合，用于日志实时打码；`lockVault()` 时立即 `clear()`                                                                                      |

### 4.2 首次认证、空闲上锁与防爆破规则

1. **状态判定**：
   - `uninitialized`：本地无 `wrappedDek`（且服务端也未拉取到待配对保险箱）；
   - `needs_pairing`：已从服务端发现该账号存在云端 `wrappedDek`，但本机尚无 `pairedVaultKeySealed`（新设备首次接入，需输入 `Vault Key + 口令`）；
   - `locked`：本机已配对，但 `chrome.storage.session` 无有效 `DEK`，或 `Date.now() - lastAccessedAt > autoLockMinutes * 60_000`（默认 `30` 分钟）；
   - `unlocked`：会话 `DEK` 有效，每次合法访问刷新 `lastAccessedAt`。
2. **页面内按需首次解锁弹窗（`extension/src/bridge/vault-unlock-modal.ts`）**：
   - 当脚本在网页首次请求凭据且状态为 `locked` 时，Background 向该 Tab 的 Isolated Content Script 发送 `VWS_VAULT_UNLOCK_MODAL_SHOW`（同一时间多个并发请求复用同一个 `inFlightUnlockPromise`，绝不连弹多个框）；
   - 隔离脚本渲染 `<magky-vault-unlock-host>`（开放 Shadow DOM + `applyMagkyShadowStyles`，所有 DOM 构建走 `safe-html.ts` 兼容 Trusted Types CSP）；
   - 用户输入口令直接通过 `chrome.runtime.sendMessage({ type: 'VAULT_UNLOCK', details: { passphrase } })` 发往 Background 验证，页面 Main World 无法监听该消息或读取 Shadow DOM 输入值。
3. **连续输错指数退避**：
   - 连续失败 `< 5` 次：立即可重试；
   - 第 `5` 次失败：锁定 `30s`；第 `6` 次：`120s`；第 `7` 次：`300s`；第 `8+` 次：`600s`；
   - 验证成功后 `failedAttempts` 归零。

---

## 5. 服务端零知识同步接口与强制随机延迟（`2s ~ 5s`）

### 5.1 Turso 数据库表结构（`sql/schema.sql` & `services/turso/vaultStore.ts`）

同步更新 `sql/schema.sql` 并在 `services/turso/vaultStore.ts` 内置幂等 `CREATE TABLE IF NOT EXISTS` 自动迁移：

```sql
CREATE TABLE IF NOT EXISTS user_vault_configs (
  user_id TEXT PRIMARY KEY,
  vault_id TEXT NOT NULL,
  wrapped_dek_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS user_vault_items (
  user_id TEXT NOT NULL,
  secret_key TEXT NOT NULL,
  item_type TEXT NOT NULL CHECK (item_type IN ('login', 'secret')),
  allowed_hosts_json TEXT NOT NULL,
  label_hint TEXT NOT NULL DEFAULT '',
  require_confirm INTEGER NOT NULL DEFAULT 0,
  iv TEXT NOT NULL,
  ciphertext TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER,
  PRIMARY KEY (user_id, secret_key),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_user_vault_items_user_updated
  ON user_vault_items(user_id, updated_at);
```

### 5.2 强制随机延迟包装器（`services/vault/randomDelay.ts`）

```ts
import { randomInt } from 'crypto'

export const VAULT_MIN_DELAY_MS = 2_000
export const VAULT_MAX_DELAY_MS = 5_000

/**
 * Enforce a uniform cryptographic random response window [2000ms, 5000ms]
 * across all Vault API outcomes (200, 400, 401, 403, 404, 500) to eliminate
 * timing side-channels and throttle automated probing.
 */
export async function withVaultRandomDelay<T>(work: () => Promise<T>, range?: { minMs?: number; maxMs?: number }): Promise<T> {
  const minMs = range?.minMs ?? VAULT_MIN_DELAY_MS
  const maxMs = range?.maxMs ?? VAULT_MAX_DELAY_MS
  const targetTotalMs = randomInt(minMs, maxMs + 1)
  const startedAt = Date.now()
  try {
    return await work()
  } finally {
    const elapsed = Date.now() - startedAt
    const remaining = targetTotalMs - elapsed
    if (remaining > 0) {
      await new Promise((resolve) => setTimeout(resolve, remaining))
    }
  }
}
```

### 5.3 REST v1 接口定义（`app/api/v1/vault/`）

认证统一复用 `resolveIntegrationContext(req)`（支持插件 OAuth Session / Bearer Token；若新增 Token Scope 则兼容登录态 Cookie 与 `settings:read` / `settings:write`）：

1. **`GET /api/v1/vault`**（包裹 `withVaultRandomDelay`）：
   - 支持 `?since=<epochMs>` 增量拉取；
   - 返回 `{ vaultConfig: WrappedVaultDek | null, items: VaultItemEnvelope[], serverTime: number }`。
2. **`PUT /api/v1/vault`**（包裹 `withVaultRandomDelay`）：
   - 上传/更新 `vaultConfig`（初始化或改口令重包装 DEK）及批量同步 `syncEnabled: true` 的 `items`（按 `version` / `updatedAt` 乐观合并，拒绝任何疑似未加密明文字段）。
3. **`DELETE /api/v1/vault/items/[key]`**（包裹 `withVaultRandomDelay`）：
   - 软删除指定 `secret_key`（写 `deleted_at` 并递增 `version`，使其他设备增量同步时同步移除本地副本）。

---

## 6. 脚本运行时 API 与三重门禁链路

### 6.1 权限系统扩展（`shared/script-permission.ts`）

- `ScriptPermissionCapability` 新增 `'vault'`（**不加入** `TRUST_TIER1_PERMISSION_SEEDS`，确保凭据读取默认必经显式授权）；
- `resource` 为规范化后的凭据 `key`（例如 `shopline_test_admin`）；
- 若该凭据设置了 `requireConfirmEachUse: true`，则在 `permission-manager` 调用时强制 `disallowPersistent: true` 且跳过会话静默缓存，每次均弹窗确认。

### 6.2 三大脚本消费原语

通过 [`gm-bridge.ts`](../../extension/src/page/gm-bridge.ts) -> [`preset/src/helpers/agent-wake.ts`](../../preset/src/helpers/agent-wake.ts) 的 `PrivilegedScriptRuntimeApis` 一次性移交机制注入 `with(global)` 脚本执行沙箱（**绝不挂载到页面 `window` 全局对象**）：

1. **`GME_fillSecret(target, key, options?)`（零明文 DOM 代填）**：
   - 支持选择器或元素引用：
     - 若脚本传入 `HTMLElement`，preset 侧生成一次性随机属性 `data-magky-vault-target="<uuid>"` 标记元素，通过桥接通知 Isolated Content Script；
     - Content Script 校验当前页面并发起 `VAULT_CONSUME_FOR_FILL` 到 Background；
     - Background 依次执行：① `doesUrlMatchVaultAllowedHosts(sender.tab.url, item.allowedHosts)` -> ② `ensureScriptPermissionForTab(tabId, { capability: 'vault', resource: key })` -> ③ `ensureVaultUnlockedForTab(tabId)` -> ④ AES-GCM AAD 解密并登记日志脱敏；
     - Background 将明文**仅返回给 Isolated Content Script**，Content Script 移除临时属性、调用原生 `HTMLInputElement.prototype.value` / `HTMLTextAreaElement.prototype.value` setter 写入值并触发 `input`、`change` 事件，最后向页面脚本仅返回 `{ ok: true, filled: ('username' | 'password' | 'value')[] }`。
2. **`GM_xmlhttpRequest` 模板占位符 `{{vault:key}}`（零明文出站代填）**：
   - 在 [`background-bridge.ts`](../../extension/src/shell/background-bridge.ts) 的 `handleBridgeXhr` 中检测 `headers` 与字符串 `data` 是否包含 `{{vault:<key>}}` / `{{vault:<key>.username}}` / `{{vault:<key>.value}}`；
   - 对每个引用的 `<key>`：
     1. **双端域名校验**：不仅校验 `tabUrl`（若有），还**强制校验本次 XHR 的目标 `currentUrl` 必须匹配 `<key>` 的 `allowedHosts`**（防止脚本把 `{{vault:token}}` 发往攻击者服务器）；
     2. 校验脚本 `'vault'` 权限与保险箱解锁态，解密替换占位符；
     3. **重定向防泄漏**：在 `handleBridgeXhr` 的 `3xx` 手动重定向循环中，一旦下一跳 `nextUrl` 不再匹配该凭据的 `allowedHosts`，立即剥离所有含凭据替换的请求头或中止请求。
3. **`GME_getSecret(key)`（显式传 Key 读取）**：
   - 经同样三重门禁（`sender.tab.url` 域名白名单 + 脚本 `'vault'` 授权 + 会话首次口令解锁 + GCM AAD 校验）后，返回：
     ```ts
     export interface GME_VaultSecretResult {
       key: string
       type: 'login' | 'secret'
       username?: string
       value: string
     }
     ```
4. **编辑器类型声明（`preset/src/editor-typings.d.ts`）**：
   - 完整补充 `GME_getSecret`、`GME_fillSecret`、`GME_VaultSecretResult`、`GME_FillSecretTarget` 的 TS 类型与 JSDoc 注释，使 Web `/editor` 的 CodeMirror 6 自动提示与诊断开箱即用。

---

## 7. 插件管理界面、Agent 工具与多语言

1. **插件后台一级 Tab `Admin -> 凭据`（`admin.html#vault`）**：
   - 导航栏顺序：`服务 (#servers)` | `能力 (#scripts)` | **`凭据 (#vault)`** | `智能体 (#agents)` | `日志 (#logs)`；
   - 组件 `extension/src/ui/vault/mm-vault-app.ts` + `extension/src/html/partials/views/vault-panel.ejs`：
     - **未初始化视图**：创建新保险箱（自动生成 256-bit `Vault Key` + 一键复制备份确认 + 设置口令）或配对已有云端保险箱（输入 `Vault Key` + 口令）；
     - **已锁定视图**：口令解锁表单（展示剩余退避冷却秒数，若触发防爆破）；
     - **已解锁视图**：凭据表格/卡片（新增、编辑、删除、按需显隐/复制密码、`allowedHosts` 标签输入、`跨设备同步` 开关、`每次使用需确认` 开关、顶部「立即同步」与「立即上锁」按钮、空闲自动上锁时长设置）；
   - Popup 快捷状态：当保险箱处于已解锁状态时，Popup 顶部/底部展示快捷「锁定保险箱」图标按钮。
2. **Agent 只读目录工具 `ext_vault_list`**：
   - 在 `shared/agent/extension-tools.ts` 与系统提示词中注册 `ext_vault_list`；
   - 仅返回 `{ initialized, locked, items: [{ key, labelHint, type, allowedHosts, syncEnabled }] }`，引导 Kiki 优先生成 `GME_fillSecret` 或 `{{vault:key}}` 脚本代码，缺失凭据时引导用户打开 `admin.html#vault`。
3. **10 语言 i18n 全覆盖**：
   - 在 `shared/i18n/messages/{en,zh,cht,ja,fr,de,es,ru,pt-BR,ko}.ts` 同步新增 `nav.vault`、`vault.*`、`permissions.capVault` 词条，确保 `pnpm run check:i18n` 100% 通过。

---

## 8. 分阶段落地与验证计划

1. **Phase 1 — 密码学内核与域名校验层（纯函数 + 单测）**：
   - 实现 `shared/vault/vault-crypto.ts`、`shared/vault/host-matcher.ts`、`shared/security/runtime-secret-mask.ts`；
   - 单测覆盖：2SKD 派生、DEK 包装/改密重包装、AAD 篡改（改 `allowedHosts` / `type` / `key`）必败、域名白名单匹配与非法通配拦截。
2. **Phase 2 — 服务端零知识存储与随机延迟 API**：
   - 更新 `sql/schema.sql`，实现 `services/turso/vaultStore.ts`、`services/vault/randomDelay.ts`、`app/api/v1/vault/**`；
   - 单测覆盖：成功/失败/未鉴权全路径随机延迟落在 `[2000, 5000]ms`、增量同步合并与软删除。
3. **Phase 3 — 插件 Background Vault 核心、首次解锁弹窗与三大脚本 API**：
   - 实现 `extension/src/shell/vault-manager.ts`、`extension/src/bridge/vault-unlock-modal.ts`、`extension/src/bridge/vault-dom-filler.ts`；
   - 接入 `permission-manager.ts` (`capability: 'vault'`)、`background-bridge.ts` (`{{vault:key}}`)、`gm-bridge.ts` & `preset/src/editor-typings.d.ts` (`GME_getSecret` / `GME_fillSecret`)、`ext_vault_list` 与日志动态脱敏。
4. **Phase 4 — 插件 `admin.html#vault` 管理界面、Popup 一键上锁与 10 语言 i18n**：
   - 完成 `mm-vault-app.ts`、Admin 路由与 10 语种词条，执行 `pnpm format && pnpm lint && pnpm typecheck && pnpm run check:all && jest && pnpm run build:extension` 全量验收。
5. **Phase 5 — WebAuthn 设备密钥免口令解锁与 TOTP 2FA 双重验证（对标 `vercel-2fa`）**：
   - 实现 `shared/vault/vault-totp.ts`（纯 Web Crypto RFC 6238 TOTP + Base32 + 离线 QR SVG 矩阵 + 恢复码哈希）与 `extension/src/ui/vault/vault-webauthn-client.ts` + `extension/src/shell/vault-webauthn-verifier.ts`（WebAuthn `prf` 硬件派生优先 + 原生 COSE/SPKI 挑战验签本机封装回退）；
   - 升级 `vaultStore.ts` 与 `/api/v1/vault`（新增 TOTP 服务端绑定/验证接口、`X-Magky-Vault-Key-Proof` 老设备静默同步持有证明、`X-Magky-Vault-Totp` 新设备拉库与云端重置强制门禁）；
   - 升级 `mm-vault-settings-app.ts`、`mm-vault-app.ts` 与 `vault-prompt-card.ts`（设备密钥管理与一键解锁 UI + TOTP 扫码绑定弹窗 + 主口令解锁/重置 2FA 输入框）及 10 语言词条与单测。

---

## 9. Phase 5 详细设计：WebAuthn 设备密钥与 TOTP 2FA（参考 `vercel-2fa`）

### 9.1 WebAuthn 设备密钥双模零知识封装（`prf` 优先 + 挑战验签本机双层封装回退）

由于 Chrome MV3 Service Worker (`background.ts`) 无 DOM 与 `navigator.credentials`，WebAuthn 调用在具有窗口焦点的扩展页面（`admin.html` / `sidepanel.html`）点击手势中触发，密码学校验与 `DEK` 解封统一收口在 Background `vault-manager.ts`：

1. **Extension Origin 兼容配置**：
   - 在 `chrome-extension://<ext-id>/...` 下调用 `navigator.credentials.create` / `get` 时不硬编码外部域名 `rp.id`，使用浏览器原生扩展源绑定，`userVerification: 'required'`，同时支持平台认证器（Touch ID / Windows Hello / iCloud Passkey）与跨平台硬件密钥（YubiKey）。
2. **双模 `DEK` 保护机制（兼顾芯片级派生与 100% 设备兼容性）**：
   - **模式 A（`mode: 'prf'` — 硬件安全芯片伪随机派生）**：
     - 注册时携带 `extensions: { prf: { eval: { first: prfSalt_32B } } }`；
     - 当认证器支持 `prf` 并产出 32 字节硬件派生值 `prfOutput` 时，通过 `HKDF-SHA256(prfOutput, salt = credentialId, info = "magky:vault-prf-kek:v1")` 派生 256-bit `PasskeyKEK`，以 `AES-256-GCM`（AAD = `magky:vault-passkey:v1|<vaultId>|<credentialId>`）直接加密 `DEK` 存入本机 `VaultPasskeyRecord.wrappedDek`；
     - 解锁时调用 `navigator.credentials.get`（传入同一 `prfSalt`），由安全芯片现场重算 `prfOutput` 解出 `DEK`，磁盘上不存任何可还原密钥。
   - **模式 B（`mode: 'local-assertion'` — 标准挑战验签 + IndexedDB 不可导出密钥封存回退）**：
     - 当旧硬件认证器未实现 `prf` 扩展时，读取 `AuthenticatorAttestationResponse.getPublicKey()`（SPKI）与 `getPublicKeyAlgorithm()`（`-7` ES256 / `-257` RS256）登记至 Background；
     - Background 生成随机 256-bit `deviceWrapKey` 包裹 `DEK`，并将 `deviceWrapKey` 通过 `credential-vault.ts` 的不可导出 IndexedDB `CryptoKey` 二次封存（AAD 绑定 `vaultId + credentialId + publicKeyHash`）；
     - 解锁时 Background 签发一次性 32 字节随机 `challenge`（60 秒过期，单次消费即销毁）；前端完成 `navigator.credentials.get` 后提交 `authenticatorData + clientDataJSON + signature`，Background 使用 `crypto.subtle.verify` 强校验 `challenge`、`origin === chrome.runtime.getURL('').slice(0, -1)`、`UP=1 & UV=1` 标志位与公钥签名，全部通过后才解封 `DEK` 写入 `chrome.storage.session`。
3. **存储结构（仅存本机 `chrome.storage.local`，不参与云同步）**：
   ```ts
   export interface VaultPasskeyRecord {
     id: string // Base64url credentialId
     label: string // 如 "MacBook Touch ID"
     mode: 'prf' | 'local-assertion'
     prfSalt?: string // Base64url 32B (mode === 'prf')
     spkiPublicKey?: string // Base64url SPKI (mode === 'local-assertion')
     coseAlg?: number // -7 (ES256) | -257 (RS256)
     sealedWrapKey?: SealedExtensionSecret | string // mode === 'local-assertion'
     wrappedDekIv: string
     wrappedDekCt: string
     transports?: AuthenticatorTransport[]
     createdAt: number
     lastUsedAt: number | null
   }
   ```

### 9.2 TOTP 2FA 离线扫码绑定与本地/云端双层门禁

1. **纯 Web Crypto RFC 6238 TOTP 与零外链 QR SVG（`shared/vault/vault-totp.ts`）**：
   - 使用标准 `HMAC-SHA1`、6 位数字、30 秒步长、验证容差 `window = 1`（兼容 `±30s` 时钟漂移），与 Google Authenticator / 1Password / `vercel-2fa` (`otplib`) 100% 互通；
   - 内置轻量纯 TypeScript QR Code 矩阵转 `<svg>` 生成器，在浏览器本地直接渲染 `otpauth://totp/Magky%20Vault:<account>?secret=<BASE32>&issuer=Magky%20Vault` 二维码，**绝不向任何外部二维码 API 发送 TOTP 种子**；
   - 激活成功后生成 **8 个一次性恢复码**（格式 `XXXX-XXXX`，仅存储 `SHA-256("magky:vault-totp-recovery:v1|" + vaultId + "|" + normalizedCode)` 哈希值，用掉一个即核销一个）。
2. **本机 TOTP 快捷解锁外锁与管理校验门禁**：
   - 本机 `VaultLocalStoreData` 保存 `totpConfig: { enabled: boolean, sealedSecret: SealedExtensionSecret | string, quickUnlockSealedDek: SealedExtensionSecret | string | null, quickUnlockFailedAttempts: number, recoveryCodeHashes: string[], enabledAt: number } | null`（`sealedSecret` 与 `quickUnlockSealedDek` 均由本机不可导出 IndexedDB `CryptoKey` 加密封存，绝不上传服务端）；
   - **平行多外锁解锁规则（与 `vercel-2fa` 一致，任选一把外锁即可解出 `DEK`）**：
     - **外锁 1（主口令）**：`VAULT_UNLOCK` 用 `主口令 + 本机 MKV1` 解出 `DEK`（若本机开启了 TOTP 且快捷槽因连续输错被销毁，主口令解锁成功后自动重新封存恢复本机快捷槽）；
     - **外锁 2（WebAuthn 设备密钥）**：`VAULT_WEBAUTHN_UNLOCK` 校验硬件 PRF 或挑战签名（`UV=1`）后**直接解出 `DEK`**；
     - **外锁 3（TOTP 6 位动态码本机快捷解锁）**：`VAULT_TOTP_UNLOCK` 校验 6 位动态码（或恢复码）通过后，直接由本机不可导出 `CryptoKey` 解封 `quickUnlockSealedDek` 恢复会话；**若连续输错达到 5 次，立即从本机存储抹除 `quickUnlockSealedDek` 并触发冷却，强制退回外锁 1 输入完整主口令**（5 次盲猜命中率仅 `0.0005%`）；
     - **管理修改保护**：停用 TOTP 2FA（`VAULT_TOTP_DISABLE`）必须验证当前有效的 6 位 TOTP 动态码（或一次性恢复码）。
3. **服务端云同步 TOTP 门禁与老设备无感持有证明（`services/turso/vaultStore.ts` & `/api/v1/vault`）**：
   - `user_vault_configs` 幂等扩展列：
     - `vault_key_proof_hash TEXT`：`SHA-256(HMAC-SHA256(VaultKey, "magky:vault-pop:v1|" + vaultId))`；
     - `totp_enabled INTEGER NOT NULL DEFAULT 0`；
     - `totp_secret_enc TEXT`：由服务端 `encryptSecret()` (`SETTINGS_ENCRYPTION_KEY`) 加密保存的 TOTP Base32 密钥（仅用于校验请求头中的 6 位动态码，服务端依然无 `VaultKey` / `Passphrase` / `DEK`）；
     - `totp_recovery_hashes_json TEXT NOT NULL DEFAULT '[]'`。
   - **请求鉴权矩阵（全路径均包裹 `withVaultRandomDelay` 2s~5s 随机延迟）**：
     - **已配对设备日常同步 (`GET / PUT / DELETE items`)**：请求头自动附带 `X-Magky-Vault-Key-Proof: <base64url(HMAC(VaultKey, "magky:vault-pop:v1|" + vaultId))>`，服务端比对 SHA-256 摘要一致即确认请求来自持有 256-bit `MKV1` 密钥的已配对设备，**后台静默同步零打扰**；
     - **新设备首次拉取全量密文 (`GET /api/v1/vault` 无有效 `X-Magky-Vault-Key-Proof`)**：若 `totp_enabled = 1`，未携带有效 `X-Magky-Vault-Totp` 时仅返回 `{ vaultConfig: null, items: [], totpRequired: true, hasCloudVault: true }` 或在显式配对拉取时返回 `403 VAULT_TOTP_REQUIRED`；新设备在 `#vault/settings` 配对页输入 `MKV1 恢复密钥 + 主口令 + 6 位 TOTP 动态码` 即可一次通过验证并完成本机绑定；
     - **清空并重置云端保险箱 (`DELETE /api/v1/vault`)**：若 `totp_enabled = 1`，**无论是否已配对设备，均强制校验 `X-Magky-Vault-Totp`（6 位动态码或恢复码）**，验证通过后才允许抹除云端密文库；
     - **TOTP 云端同步端点 (`POST /api/v1/vault/totp`)**：支持启用/停用云端 2FA 门禁（停用云端 2FA 同样强制校验当前有效 TOTP 动态码或恢复码）。
