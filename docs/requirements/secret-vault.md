# 需求：端到端加密凭据保险箱（Secret Vault）— 多设备零知识共享、首次解密认证与脚本安全注入

> **状态**：已落地并验证通过（IMPLEMENTED & VERIFIED — Phase 1–5 含 WebAuthn 设备密钥解锁与 TOTP 2FA）  
> **修订时间**：2026-12-26  
> **分支**：`main`  
> **关联模块**：
>
> - [`extension/src/shared/credential-vault.ts`](../../extension/src/shared/credential-vault.ts)（插件端 Web Crypto AES-256-GCM 基础底座）
> - [`shared/script-permission.ts`](../../shared/script-permission.ts) / [`extension/src/shell/permission-manager.ts`](../../extension/src/shell/permission-manager.ts)（脚本运行时权限门禁）
> - [`shared/security/secret-rules.ts`](../../shared/security/secret-rules.ts)（硬编码密钥拦截与日志脱敏规则）
> - [`sql/schema.sql`](../../sql/schema.sql)（Turso 云端密文同步存储）

---

## 1. 背景与核心痛点

在编写自动登录测试后台、内部系统自动化操作、私有 API 调用等脚本时，脚本往往需要使用**账号密码、私有 Token、API Secret** 等高敏感隐私信息。当前缺少专门的隐私凭据能力，存在以下痛点：

1. **不能写进脚本源码**：脚本会同步至 GitHub 私有仓库与 Turso，硬编码密码不仅存在云端泄露风险，也会被 [`secret-rules.ts`](../../shared/security/secret-rules.ts) 安全扫描直接拦截。
2. **不能放入普通 `GM_setValue`**：普通脚本存储在 `chrome.storage.local` 中为明文，没有域名白名单隔离、没有本地解锁认证，也无法安全地跨多台电脑共享。
3. **跨设备共享与防拖库硬破兼顾难**：多台电脑办公需要同步凭据，但若由服务端持有密钥托管加密，一旦服务器或数据库沦陷将导致密码泄露；若仅用简单口令加密，拖库后又存在离线 GPU 字典硬破风险。
4. **Agent 协作不能接触明文**：让 Kiki（大模型）编写/维护自动化脚本时，Agent 只需知道“传哪个凭据 Key”，绝不能在上下文、工具返回值或日志中看到真实密码。

---

## 2. 威胁模型与安全设计原则

| 威胁场景                                    | 防御目标与核心机制                                                                                                                                                                                                   |
| :------------------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **云端拖库 + 离线显卡暴力硬破**             | **256-bit 随机 Vault Key + 用户口令双因子派生（2SKD）**：随机 Vault Key 永不上传服务器，云端密文具备完整 $2^{256}$ 随机熵，数学上免疫离线字典与算力硬破。                                                            |
| **服务端被黑后篡改域名白名单“投毒骗密”**    | **`allowedHosts` 焊入 AES-256-GCM AAD**：将 `userId + key + allowedHosts + type` 作为附加认证数据参与 GCM 签名；服务端任意篡改都会导致本地解密签名校验失败并直接拒绝。                                               |
| **服务端接口高频探测 / 时序侧信道**         | **服务端请求强制随机延迟返回**：所有 Vault 服务端接口统一施加 **随机几秒抖动等待（默认 `1.5s ~ 4.0s`）** 后才返回，抹平时序差异并天然阻断高频枚举与拉取。                                                            |
| **本机浏览器冷启动 / 离开工位被静默读取**   | **本地首次解密强制认证（First-Unlock Session Gate）**：本地磁盘不落裸解密密钥；每次浏览器会话首次解密（无论管理页查看还是脚本调用）**必须先通过用户保险箱口令认证**，会话密钥仅驻留内存级 `chrome.storage.session`。 |
| **网页 XSS / 第三方恶意 JS / 跨站脚本偷取** | **域名白名单强校验 + 脚本级授权框 + 零明文“盲填/盲发”**：支持 DOM 隔离代填与 Background XHR 占位符替换（替换前强制校验请求目标域名命中 `allowedHosts`），让明文不进页面 JS。                                         |
| **AI 大模型上下文与调试日志外泄**           | **元数据与密文彻底分离 + 动态脱敏**：Agent 工具仅暴露凭据别名与允许域名，零密文/零明文读取接口；已解密敏感值在会话日志流中自动打码为 `[MASKED_VAULT_SECRET]`。                                                       |

> **物理边界诚实声明**：与 1Password / Bitwarden 等所有浏览器扩展一致，若用户本机操作系统已植入高权限木马（可直接读取 Chrome 进程内存）或在已解锁状态下未锁屏被他人物理操作，超出纯浏览器扩展防护边界；本方案通过**会话内存密钥、空闲自动上锁、按脚本授权与零明文盲注**将本机暴露窗口缩至最小。

---

## 3. 核心业务需求

### R1. 凭据数据模型（支持登录账号对与单值密钥）

每条凭据包含两部分：**可检视元数据**（不含敏感值，但敏感约束受 AAD 签名保护）与**端到端加密密文载荷**。

1. **凭据标识 `key`**：唯一标识符（仅允许 `[a-zA-Z0-9_.-]`，如 `shopline_test_admin`、`gitlab_pat`），脚本与 Agent 通过该 `key` 引用。
2. **显示名称 `label`** 与可选备注 `note`（备注放入加密载荷内保护）。
3. **凭据类型 `type`**：
   - `login`：包含 `username`（账号）、`value`（密码）及可选扩展字段；
   - `secret`：单值隐私串 `value`（密码、API Key、Bearer Token、Webhook Key 等）。
4. **允许域名白名单 `allowedHosts`（必填）**：
   - 如 `["*.myshopline.com", "admin.shoplineapp.com"]`；
   - **禁止空数组或全网通配符 `*`**（必须显式指定至少一个具体主域名或子域通配，防止凭据被全网任意站点套取）。
5. **同步范围 `syncEnabled`**：
   - `true`（默认可选）：经本地端到端加密后通过服务端在同账号多设备间同步；
   - `false`（仅限本机）：密文仅保存在当前浏览器本地存储，绝不上传服务端。

---

### R2. 端到端零知识加密（E2EE）与多设备共享

1. **首次初始化保险箱（Vault Setup）**：
   - 用户在第一台设备的插件 `Admin -> 凭据保险箱` 初始化时：
     1. 插件本地通过 `crypto.getRandomValues` 生成高强度 **256-bit 随机恢复密钥（Vault Key，格式化为易备份的分组字符串，如 `MKV1-XXXX-XXXX-...`）**，强制提示用户一键复制/下载保存；
     2. 用户设置 **保险箱解锁口令（Master Passphrase）**；
     3. 本地使用 `HKDF(PBKDF2-SHA256(口令, salt, 600_000), Vault Key)` 派生出密钥包装密钥（KEK），用于加密保护随机生成的 **256-bit 数据加密主密钥（DEK）**。
   - **本机持久化形态**：本机磁盘（`chrome.storage.local`）仅保存**被口令+Vault Key 加密封装后的 Encrypted DEK**（以及本地封存的 Vault Key 密文分片，使同一台已绑定设备后续解锁只需输入口令，无需每次重贴长串 Vault Key），**磁盘上绝不保存裸 DEK**。
2. **多设备绑定（New Device Pairing）**：
   - 在第二台新设备上登录同一 Magky 服务后，首次进入保险箱或触发同步凭据时，只需**粘贴一次 Vault Key + 输入保险箱解锁口令**，即可在本地还原校验能力并拉取云端密文包；绑定完成后，该设备日常会话首次解锁同样只需输入口令。
3. **防篡改密文封装（AAD 绑定）**：
   - 每条凭据加密时生成全新 12 字节随机 IV，使用 `AES-256-GCM` 加密载荷 JSON；
   - 强制将规范化后的 `v1|<userId>|<key>|<type>|<sortedAllowedHosts>` 作为 **GCM `additionalData` (AAD)** 绑定校验——服务端任何字段被篡改，客户端解密立即报错阻断。

---

### R3. 服务端零知识存储与强制随机延迟返回（Random Jitter）

1. **服务端零明文 / 零密钥**：
   - 服务端数据库仅存储加密后的信封（`key`、受 AAD 保护的 `type` / `allowedHosts`、`iv`、`ciphertext`、`version`、`updatedAt`、`deletedAt`）以及用户的加密 DEK 元数据包（不含 Vault Key，不含口令）；
   - 服务端不使用 `SETTINGS_ENCRYPTION_KEY` 解密用户凭据，即使服务器环境变量与数据库同时泄露，攻击者也无法解密。
2. **服务端请求强制随机等待几秒后返回（Mandatory Random Delay）**：
   - 服务端所有 Vault 相关接口（拉取密文列表、上传/更新密文、删除凭据、读取保险箱绑定头信息）：
     - 在响应返回前**强制执行密码学随机延迟等待**（默认随机区间 **`2,000ms ~ 5,000ms`**，使用 `crypto.randomInt(2000, 5001)`）；
     - **全路径一致延迟**：无论请求成功、无数据、参数不合法还是 `401/403` 鉴权失败，均经过同等随机等待区间后再返回，彻底消除时序探测侧信道，并对自动化爆破/高频抓取形成天然慢速泥潭（Tarpit）。
3. **后台同步与脚本热路径解耦（保证脚本执行零卡顿）**：
   - 服务端随机等待几秒**仅发生在插件 Background 异步同步或管理页保存/刷新云端数据时**；
   - 网页脚本运行时读取凭据**100% 走插件本地已缓存的密文 + 本地内存会话解密**，毫秒级完成，不被服务端几秒延迟阻塞。

---

### R4. 本地首次解密强制认证（First-Time Local Unlock）

1. **会话内存级解锁态（`chrome.storage.session`）**：
   - 解密后的会话密钥仅存放在浏览器扩展的内存级会话存储（`chrome.storage.session` / Service Worker 内存）中；
   - **浏览器一旦完全退出/重启，解锁态自动销毁**。
2. **第一次解密必认证**：
   - 当保险箱处于未解锁（Locked）状态时：
     - **场景 A（脚本触发）**：页面脚本调用 `GME_getSecret`、`GME_fillSecret` 或带 `{{vault:key}}` 的 `GM_xmlhttpRequest` 时，插件自动在当前页面弹出隔离的 Shadow DOM **「解锁 Magky 凭据保险箱」认证弹窗**（显示触发脚本名与请求的凭据 `key`），用户输入保险箱口令验证通过后，立即完成本次会话解锁并继续执行脚本；若用户取消，则脚本收到明确拒绝错误。
     - **场景 B（管理页触发）**：用户打开 `Admin -> 凭据保险箱` 查看、复制、新增或编辑凭据时，必须先输入保险箱口令完成首次认证解锁。
3. **自动上锁、手动上锁与防爆破冷却**：
   - **空闲自动上锁**：支持配置空闲超时自动清除会话密钥（默认 **30 分钟**无凭据访问自动重新上锁，也可设为“浏览器关闭前保持解锁”或“每次读取都要求认证”）；
   - **一键立即上锁**：在插件 Popup 与 `Admin -> 凭据保险箱` 顶部提供「立即锁定」按钮；
   - **本地口令防爆破**：口令连续验证失败达到阈值（如 5 次）后触发本地指数退避冷却等待（如 30s -> 2m -> 10m），防止本机恶意脚本或他人暴力盲猜口令。

---

### R5. 脚本运行时调用方式（“直接传 Key” + “零明文盲传”）

脚本源码中**永远只传入凭据 `key`**，提供三种从高安全“盲传”到通用“直取”的原语：

1. **方式 1（推荐·零明文）：DOM 表单直接代填 `GME_fillSecret(target, key, options?)`**
   - 用法示例：
     ```ts
     // 自动填入账号与密码框，密码明文不回到页面 Main World
     await GME_fillSecret({ username: '#email', password: '#password' }, 'shopline_test_admin')
     // 或单独填密码框
     await GME_fillSecret('#api-token-input', 'internal_api_token')
     ```
   - 由隔离环境 Content Bridge 定位输入元素、通过原生 value setter 写入并派发 `input` / `change` 事件，返回值仅为 `{ ok: true }`，页面 JS 环境全程不接触密码字符串。
2. **方式 2（推荐·零明文）：网络请求占位符盲传 `GM_xmlhttpRequest` (`{{vault:key}}`)**
   - 用法示例：
     ```ts
     GM_xmlhttpRequest({
       method: 'GET',
       url: 'https://api.internal.example.com/v1/orders',
       headers: {
         Authorization: 'Bearer {{vault:internal_api_token}}',
       },
     })
     ```
   - 支持 `{{vault:key}}`（默认取 `value`）、`{{vault:key.username}}`、`{{vault:key.value}}`；
   - 由 **Background Service Worker** 在真正发起请求前解析替换，且**强制校验目标请求 URL 的域名必须匹配该凭据的 `allowedHosts`**（并禁止跨域重定向携带该敏感 Header），严防恶意脚本借请求把凭据外带至第三方域名。
3. **方式 3（通用直取）：脚本按键名异步读取 `GME_getSecret(key)`**
   - 用法示例：
     ```ts
     const cred = await GME_getSecret('shopline_test_admin')
     // cred => { key: 'shopline_test_admin', type: 'login', username: 'admin@...', value: '...' }
     ```
   - 适用于必须在脚本逻辑中拼接自定义协议、计算签名（如 HMAC）等无法仅靠代填完成的场景；若 `key` 不存在则直接抛错 `VAULT_KEY_NOT_FOUND`（不弹录入框，方便脚本执行降级逻辑或强制要求后台预配）。
4. **方式 4（按需引导录入）：缺失时在浏览器原生侧栏安全填写 `GME_ensureSecret(key, options?)`**
   - 用法示例：
     ```ts
     const cred = await GME_ensureSecret('erp.login', { type: 'login', label: 'ERP 登录账号' })
     ```
   - 若凭据已存在则与 `GME_getSecret` 一致校验白名单后返回；若不存在（或传 `forceUpdate: true`），**绝不在网页内渲染密码输入框**，而是引导或直接在 **Chrome 原生侧栏（`sidepanel.html`）** 弹出安全录入卡片（域名白名单强制锁定当前页面 `hostname`），用户填写保存后当场加密入库并返回给脚本继续执行。
5. **统一的脚本级权限校验（`permission-manager` 集成）**：
   - 所有上述三种调用均需通过两道校验：
     1. **Host 白名单校验**：当前 Tab URL（或 XHR 目标 URL）必须匹配凭据的 `allowedHosts`；
     2. **脚本授权校验**：复用现有 `permission-manager` 新增 `vault` 权限能力（`scriptFile` -> `capability: 'vault'` -> `resource: <secretKey>`），支持「允许一次 / 本次会话允许 / 总是允许（带二次风险确认）」，并可在 `Admin -> 权限` 中统一查看和吊销。
6. **Web `/editor` 类型补全支持**：
   - 在 `preset/src/editor-typings.d.ts` 中完整声明 `GME_getSecret`、`GME_fillSecret` 及相关返回类型与 JSDoc，在 CodeMirror 6 编辑器中获得实时自动补全、参数签名提示与零误报类型检查。

---

### R6. 管理界面定位（收口在插件端 `Admin -> 凭据保险箱`）

1. **为什么收口在插件端管理**：
   - 密码录入、Vault Key 生成、口令解锁与明文检视**全部发生在插件专属隔离页面 `admin.html#vault`**，Web Server 页面不加载也不经手任何明文或解锁密钥，最大限度缩小受攻击面。
2. **核心交互能力**：
   - 未初始化态：一键创建保险箱（生成 256-bit Vault Key + 设置解锁口令）或「从已有设备恢复（粘贴 Vault Key + 口令）」；
   - 已锁定态：展示口令解锁卡片（列表可仅展示脱敏的 `key` 与域名或完全遮罩，解锁后才可查看/新增/编辑/复制）；
   - 已解锁态：
     - 新增 / 编辑 / 删除凭据（类型切换：`登录账号密码` / `单值密钥`，配置 `key`、`allowedHosts`、`跨设备同步` 开关）；
     - 密码字段默认掩码显示，支持按需显隐与复制；
     - 顶部展示同步状态（最近同步时间 / 手动立即同步按钮）与「立即上锁」按钮；
     - 完整支持现有 10 种界面语言（i18n）。

---

### R7. Agent（Kiki）零明文协同与日志脱敏

1. **只读元数据工具 `ext_vault_list`**：
   - Kiki 可调用 `ext_vault_list` 查询当前用户已配置的凭据目录，**仅返回 `[{ key, label, type, allowedHosts, syncEnabled }]`**，绝对不返回 `value`、`username` 或密文；
   - 当用户让 Kiki 写自动登录或接口调用脚本时，Kiki 自动检索匹配的 `key` 并优先生成 `GME_fillSecret` 或 `{{vault:key}}` 代码；若未找到对应域名的凭据，Kiki 自动提示并可调用 `ext_open_admin({ page: 'admin.html#vault' })` 引导用户去填入凭据。
2. **运行时动态日志脱敏**：
   - 每当 Background 解密某条凭据供脚本使用时，将该敏感值的精确脱敏替换器注入当前会话日志过滤层（仅内存驻留，随上锁清空），即便脚本意外将返回值打入 `GME_debug` / Debug Log，日志查看器与 Agent Trace 中也只会显示 `[MASKED_VAULT_SECRET]`。

---

### R8. WebAuthn 设备密钥免口令解锁与 TOTP 2FA 双重验证（对标 `vercel-2fa`）

参考 `vercel-2fa`（Signet）的 **WebAuthn 平台认证器 / 硬件安全密钥 + TOTP 动态口令** 交互模型，在保持 **100% 服务端零知识（零明文、零主密钥）** 的前提下，为保险箱补齐便捷生物识别解锁与二次验证防线：

1. **WebAuthn 设备密钥免输主口令一键解锁（Touch ID / Face ID / Windows Hello / YubiKey）**：
   - **设备注册**：在 `admin.html#vault/settings`（需保险箱处于已解锁态）支持注册一个或多个本机 WebAuthn 设备密钥（自定义备注名，如 `MacBook Touch ID`、`YubiKey 5C`），并展示已注册设备列表（支持查看创建时间、最近使用时间及单独移除）。
   - **一键解锁体验**：当本机已绑定至少一个 WebAuthn 设备密钥时，保险箱在 **`admin.html#vault` 锁定页**、**`admin.html#vault/settings` 会话状态行** 以及 **网页触发的 Chrome 原生侧栏 `sidepanel.html` 解锁卡片** 中，优先展示醒目的 **「使用设备密钥 (WebAuthn) 解锁」** 按钮；点击后唤起系统指纹/面容/硬件认证，通过后立即恢复当前会话解锁态，无需手动输入主口令；同时下方始终保留「主口令解锁」作为兜底。
   - **本机零知识边界**：设备密钥包裹的会话 `DEK` 密文仅保存在当前浏览器的 `chrome.storage.local`，绝不上传服务端；修改主口令不影响已注册的本机设备密钥（因底层 `DEK` 不变），执行「清空并重置保险箱」时彻底清除所有设备密钥绑定。
2. **保险箱 TOTP 2FA 扫码绑定与恢复码**：
   - **纯本地离线二维码绑定**：在 `admin.html#vault/settings` 点击「启用 2FA 动态口令 (TOTP)」，本地离线生成 Base32 密钥与 `otpauth://totp/...` SVG 二维码（绝不请求外部二维码服务），支持 Google Authenticator / 1Password / Apple 密码扫码，输入 6 位动态码验证通过后正式激活，并一次性生成 **8 个离线恢复码（`XXXX-XXXX`）** 供备份。
   - **与 WebAuthn 的平行解锁交互（与 `vercel-2fa` 一致，二选一即可）**：
     - **配置自由组合**：用户可仅开启 **WebAuthn 设备密钥**、或仅开启 **TOTP 2FA**，也可同时开启互为备用，不强制要求两者同时绑定；
     - **本机日常解锁任选其一直接秒开**：
       1. **WebAuthn 设备密钥解锁**：按一下指纹 / Windows Hello / YubiKey 直接解锁；
       2. **TOTP 6 位动态码本机快捷解锁**：在已完成配对的本机上，直接输入 6 位动态码即可单独解封本机不可导出 IndexedDB `CryptoKey` 保护的快捷会话槽（**连续输错 5 次动态码立即自动销毁本机快捷解锁槽，强制退回要求输入完整主口令**，彻底防穷举）；
       3. **主口令兜底解锁**：随时可切回使用主口令解锁（若未开启 TOTP 或快捷槽被销毁，通过主口令验证即可恢复）。
   - **云端高危操作 2FA 门禁（防 Session Token 泄露被拉库或恶意删库）**：
     - 当已连接登录 Magky Web Server 时，启用/关闭 TOTP 同步登记至服务端 `user_vault_configs`（服务端仅加密保存 TOTP 校验因子与恢复码哈希，依然零 `Vault Key`、零主口令、零凭据明文）；
     - **新设备跨端配对拉库保护**：已配对老设备日常后台静默同步凭 `Vault Key` 零知识持有证明（HMAC Proof-of-Possession）无缝放行；**任何未持有配对证明的新设备首次拉取云端加密库**，若账号开启了 TOTP 2FA，必须携带有效 6 位 TOTP（或恢复码）方可通过服务端校验；
     - **云端清空重置保护**：开启云端 TOTP 2FA 后，调用 `DELETE /api/v1/vault` 清空云端保险箱时，服务端强制要求校验 6 位 TOTP（或恢复码），防止会话泄露后云端密文库被恶意抹除（同时保留离线「仅清理本机缓存」兜底能力）。

---

## 4. 待你确认的 4 个默认策略细节

评审时可重点确认以下默认值是否符合你的预期：

1. **服务端随机等待时长区间**：默认设为 **`2 ~ 5 秒` 随机等待**（`2000ms ~ 5000ms`），既能有效拖慢异常探测、又不会触发 Serverless 网关超时——这个秒数区间合适吗？
2. **本地解锁有效期**：默认设为 **「浏览器会话首次解密必输口令认证 + 闲置 30 分钟自动重新上锁（关浏览器必上锁）」**，同时允许对超高敏单条凭据勾选「每次脚本读取都需再次确认」——这样可以吗？
3. **跨设备配对方式**：采用 **「首次生成一串随机恢复码（Vault Key）+ 你自己设的解锁口令」**（同一台设备绑好后平时只输解锁口令；换新电脑时贴一次恢复码 + 输口令），兼顾防硬破与日常好记——是否没问题？
4. **管理页入口**：和刚才“能力”页相反，**凭据明文管理只放在插件后台 `admin.html#vault`（服务端只做密文盲存转发，不提供 Web 明文编辑页）**，从而彻底保证服务端零知识——是否认可？

---

## 5. 验收标准（Acceptance Criteria）

1. **零知识与防篡改校验**：抓包与查看 Turso 数据库可见服务端仅存密文信封（无明文、无 Vault Key）；手工篡改数据库中的 `allowedHosts` 后，客户端同步解密必须触发 GCM AAD 校验失败并阻断使用。
2. **服务端随机延迟生效**：调用 `/api/v1/vault/*` 任意读写或未授权请求，响应耗时稳定落在设定的随机秒数区间（如 `2s ~ 5s`），且网页脚本调用本地已缓存凭据时不受该延迟影响（毫秒级响应）。
3. **本地首次解密必认证**：重启浏览器（或点击「立即上锁」）后，脚本首次调用 `GME_getSecret` / `GME_fillSecret` / `{{vault:key}}` 或打开 `admin.html#vault` 时，100% 拦截并弹出保险箱口令认证框；未认证前任何路径均无法解出明文。
4. **跨站与越权阻断**：配置 `allowedHosts: ["*.example.com"]` 的凭据，在 `other.com` 调用 `GME_getSecret` 或通过 `GM_xmlhttpRequest` 发往 `https://evil.com` 时被 Background 直接拒绝。
5. **多设备端到端同步闭环**：在设备 A 创建同步凭据，在全新设备 B 输入 Vault Key + 解锁口令后可完整拉取并在脚本中正常代填/读取；仅本机凭据（`syncEnabled: false`）不会出现在服务端与设备 B 中。
6. **Agent 与日志零泄露**：Kiki 调用 `ext_vault_list` 仅能看到 `key` 与 `allowedHosts` 并正确编写调用脚本；脚本故意输出密码值时，插件日志面板自动脱敏为 `[MASKED_VAULT_SECRET]`。
7. **WebAuthn 设备密钥一键解锁**：在 `#vault/settings` 注册设备密钥后，锁定保险箱并分别从 `#vault`、`#vault/settings` 与 `sidepanel.html` 点击「使用设备密钥解锁」，唤起系统指纹/硬件验证后直接解锁（即使同时开启了 TOTP 2FA 也无需再输 6 位码），且 `chrome.storage.local` 中绝无明文 `DEK`。
8. **TOTP 2FA 双层拦截闭环**：开启 TOTP 2FA 后：① 使用主口令解锁或改口令时未填/错填 6 位码必被拦截；② 未携带配对证明的新设备首次拉取 `/api/v1/vault` 或调用 `DELETE /api/v1/vault` 清空云端库时，未附带有效 6 位 TOTP（或恢复码）必返回 `403`（且响应耗时仍符合 `2s ~ 5s` 随机延迟）。
