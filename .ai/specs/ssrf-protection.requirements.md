# SSRF 防护安全策略 — 需求文档

- **状态**：待评审确认（尚未编码）
- **范围**：Magky 服务端（Next.js Route Handlers / Server Actions / `services/*`）全部出站请求与 URL 跳转入口
- **目标**：在不破坏个人本地模型渠道（如 CPA `127.0.0.1:3425`、Ollama `127.0.0.1:11434`）正常使用的前提下，全面防范 SSRF、DNS Rebinding、协议走私与重定向绕过。

---

## 1. 威胁模型

重点防范以下攻击面：

1. **云元数据与内网探测**：`169.254.169.254`（AWS/GCP/Azure/阿里云 IMDS）、`metadata.google.internal`、`fd00:ec2::254`、`10.0.0.0/8`、`172.16.0.0/12`、`192.168.0.0/16`、`127.0.0.0/8`、`0.0.0.0/8`、`100.64.0.0/10`、`::1`、`fc00::/7`、`fe80::/10` 等。
2. **协议走私与畸形 URL**：`file://`、`gopher://`、`ftp://`、`data:`、`javascript:`，以及 `http://127.0.0.1@example.com`、十进制/八进制/十六进制 IP（`2130706433`、`0x7f000001`、`0177.0.0.1`）、IPv4-mapped IPv6（`::ffff:127.0.0.1`）。
3. **DNS Rebinding**：校验时解析为公网 IP、实际发起请求时切换解析为内网 IP。
4. **HTTP 重定向绕过**：首跳 URL 为公网地址，返回 `301/302/307/308` 跳转至内网或云元数据地址。
5. **响应放大与慢连接耗尽**：无超时限制或无响应体大小上限导致的资源耗尽。

---

## 2. 服务端出站请求全量盘点

基于当前仓库代码（`app/api/**`、`app/tampermonkey/**`、`services/**`）梳理如下：

| 风险等级                    | 入口 / 文件                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | 触发来源与目标 URL                                                                                                                                                 | 现有防护                                                       | 主要风险说明                                                            |
| :-------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------- | :---------------------------------------------------------------------- |
| **P0 严重**                 | [route.ts](file:///Users/davidjones/Develop/ops/cloud-services/vercel-web-scripts/app/api/curl/route.ts) → [services/curl/index.ts](file:///Users/davidjones/Develop/ops/cloud-services/vercel-web-scripts/services/curl/index.ts)                                                                                                                                                                                                                                                                                                                                                                                                            | 外部 `POST /api/curl` 传入任意 `curl` 命令（被 [http.ts](file:///Users/davidjones/Develop/ops/cloud-services/vercel-web-scripts/preset/src/helpers/http.ts) 调用） | 无鉴权、无 IP/域名校验、直接 `fetch(url)` 返回 `arrayBuffer()` | **任意 SSRF 代理**，可直接读取内网/云元数据响应体                       |
| **P1 高**                   | [app/api/admin/models/route.ts](file:///Users/davidjones/Develop/ops/cloud-services/vercel-web-scripts/app/api/admin/models/route.ts)、`[id]/route.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | 管理员创建/编辑模型渠道时保存 `baseUrl`、`modelsEndpoint`                                                                                                          | `requireAdminUser()` 鉴权；无 URL 安全校验                     | 可持久化恶意内网地址，后续被聊天/测试/拉取模型接口触发                  |
| **P1 高**                   | [fetch-models/route.ts](file:///Users/davidjones/Develop/ops/cloud-services/vercel-web-scripts/app/api/admin/models/fetch-models/route.ts) → `fetchRemoteModels`                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | `POST` 传入 `baseUrl`、`modelsEndpoint` 发起出站请求                                                                                                               | `requireAdminUser()` 鉴权；无 URL/重定向校验                   | 可探测内网端口与响应；需兼顾个人本地模型网关                            |
| **P1 高**                   | [test/route.ts](file:///Users/davidjones/Develop/ops/cloud-services/vercel-web-scripts/app/api/admin/models/test/route.ts) → `sendOpenApiChatCompletion`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | `POST` 传入 `baseUrl`、`modelsEndpoint` 探测模型连通性                                                                                                             | `requireAdminUser()` + 15s 超时；无 URL/重定向校验             | 同上                                                                    |
| **P1 高**                   | [chat/route.ts](file:///Users/davidjones/Develop/ops/cloud-services/vercel-web-scripts/app/api/ai/chat/route.ts)、[artifactRewrite.ts](file:///Users/davidjones/Develop/ops/cloud-services/vercel-web-scripts/services/ai/artifactRewrite.ts)                                                                                                                                                                                                                                                                                                                                                                                                 | 读取已保存的 `ai_channels.baseUrl` 发起聊天/改写                                                                                                                   | 登录鉴权；依赖保存端校验                                       | 若历史数据含非法 URL 或重定向，仍存在出站风险                           |
| **P2 中**                   | [compile/route.ts](file:///Users/davidjones/Develop/ops/cloud-services/vercel-web-scripts/app/tampermonkey/compile/route.ts)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | `GET`（仅开发环境）对 `req.url` 自调用 `fetch`                                                                                                                     | `NODE_ENV !== 'development'` 拦截                              | 无需走 HTTP 自调用，可直接复用 `getRemoteScriptContent()`               |
| **P2 中**                   | [services/fetch/index.ts](file:///Users/davidjones/Develop/ops/cloud-services/vercel-web-scripts/services/fetch/index.ts)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | 通用 fetch 封装（带重试）                                                                                                                                          | 无 SSRF 校验                                                   | 若后续被服务端路由复用可能引入风险，需明确默认接入校验                  |
| **P3 低（固定域名）**       | [githubRepo.ts](file:///Users/davidjones/Develop/ops/cloud-services/vercel-web-scripts/services/git/githubRepo.ts)、[getExtensionReleaseInfo.ts](file:///Users/davidjones/Develop/ops/cloud-services/vercel-web-scripts/services/extension/getExtensionReleaseInfo.ts)、[callback/route.ts](file:///Users/davidjones/Develop/ops/cloud-services/vercel-web-scripts/app/api/auth/github/callback/route.ts)、[gemini.ts](file:///Users/davidjones/Develop/ops/cloud-services/vercel-web-scripts/services/ai/gemini.ts)、[services/gist/index.ts](file:///Users/davidjones/Develop/ops/cloud-services/vercel-web-scripts/services/gist/index.ts) | 硬编码官方域名 `api.github.com` / `github.com` / `generativelanguage.googleapis.com`                                                                               | 域名固定，路径参数已 `encodeURIComponent`                      | 低风险；仍建议统一禁用异常跳转并保留 `https:`；`services/gist` 计划移除 |
| **安全（无出站请求）**      | `app/api/tampermonkey/[key]/tab-match/route.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | 仅在内存中匹配 URL 规则                                                                                                                                            | —                                                              | 无 SSRF 风险                                                            |
| **关联项（Open Redirect）** | `app/api/auth/github/connect/route.ts`、`callback/route.ts`、`/login?redirectUrl=...`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | 重定向目标参数                                                                                                                                                     | 基本使用 `url.origin`                                          | 需顺手校验 `redirectUrl` 仅为站内相对路径（以 `/` 开头且非 `//`）       |

---

## 3. 安全策略设计（纵深防御）

建议新增统一服务端模块 `services/security/ssrfGuard.ts`（提供 `assertSafeOutboundUrl` 与 `safeFetch`）：

### 3.1 协议与语法校验

- 仅允许 `http:`、`https:`（严格模式或固定服务可限定仅 `https:`）。
- 拒绝包含 userinfo（`url.username` 或 `url.password`）的 URL。
- 拒绝空 host、含控制字符或异常编码的 URL。

### 3.2 IP 规范化与禁访网段

解析前与解析后均进行检测，覆盖：

- **永远禁止（任何模式、任何白名单均不可放开）**：
  - 云元数据：`169.254.0.0/16`（链路本地 / IMDS）、`metadata.google.internal`、`metadata.goog`、`fd00:ec2::254`
  - 保留/未指定：`0.0.0.0/8`、`224.0.0.0/4`（多播）、`240.0.0.0/4`
- **默认禁止（仅在明确策略允许时放行）**：
  - 回环：`127.0.0.0/8`、`::1`、`localhost`、`*.localhost`
  - 内网私网：`10.0.0.0/8`、`172.16.0.0/12`、`192.168.0.0/16`、`100.64.0.0/10`、`fc00::/7`、`fe80::/10`
  - IPv4-mapped IPv6（如 `::ffff:127.0.0.1`、`::ffff:169.254.169.254`）统一剥离前缀后按 IPv4 规则校验。

### 3.3 DNS 解析与防 Rebinding

- 调用 `node:dns/promises` `lookup(hostname, { all: true, verbatim: true })` 获取全部 A/AAAA 记录；**任意一条**命中禁访网段即拒绝。
- 发起请求时优先通过受控 Agent / 固定解析 IP 连接（或至少在每次跳转前重新解析校验）。

### 3.4 重定向、超时与响应上限

- `safeFetch` 强制使用 `redirect: 'manual'`；收到 `301/302/303/307/308` 时解析 `Location`，对每一跳重新执行完整 SSRF 校验，最多允许 **3 跳**。
- 强制超时（如默认 `15s`，可通过调用方覆盖上限）。
- 对 `/api/curl` 等代理类响应强制限制最大响应体大小（如 `5MB`），超限立即中止流并返回 `413`。

### 3.5 环境与工作区策略矩阵

| 场景                                    | 公网域名/IP        | 回环 `127.0.0.1` / `localhost`            | 内网 RFC1918                                                        | 云元数据 `169.254.169.254` |
| :-------------------------------------- | :----------------- | :---------------------------------------- | :------------------------------------------------------------------ | :------------------------- |
| `POST /api/curl`                        | 允许（默认禁内网） | **禁止**                                  | **禁止**                                                            | **永远禁止**               |
| 模型渠道（云端 / `team` / 生产 Vercel） | 允许               | **禁止**（除非命中 `SSRF_ALLOWED_HOSTS`） | **禁止**（除非命中 `SSRF_ALLOWED_HOSTS`）                           | **永远禁止**               |
| 模型渠道（`personal` / 本地开发）       | 允许               | **允许**（支持 CPA/Ollama 本地网关）      | 需 `ALLOW_PRIVATE_MODEL_ENDPOINTS=true` 或命中 `SSRF_ALLOWED_HOSTS` | **永远禁止**               |

建议新增环境变量（写入 `.env.example`）：

- `SSRF_ALLOWED_HOSTS`：逗号分隔的显式放行 host 或 `host:port`（例如局域网自建网关），**仍无法绕过云元数据禁令**。
- `ALLOW_PRIVATE_MODEL_ENDPOINTS`：可选 `true`，用于自托管内网 Docker 部署的模型服务（默认 `false`）。

---

## 4. 待确认的产品与实现决策

编码前请确认以下 4 个关键决策：

1. **`POST /api/curl` 的去留与策略**（`preset/src/helpers/http.ts` 仍在调用）：
   - A.（推荐）保留接口，但**强制要求鉴权** + 严格公网 `safeFetch`（禁止回环/内网/元数据）+ 超时 `15s` + 响应上限 `5MB` + 禁止 `3xx` 跳内网。
   - B. 直接下线 `/api/curl`，前端/脚本统一改用扩展 `GM_xmlhttpRequest`。
   - C. 保留接口并增加 `CURL_ALLOWED_HOSTS` 域名白名单。
2. **个人版 / 本地开发环境的模型渠道策略**：
   - 是否确认在 `personal` 或 `NODE_ENV=development` 下默认允许模型渠道访问回环地址（`127.0.0.1` / `localhost`，保证 CPA `:3425` 与 Ollama `:11434` 可用），同时**永远封禁云元数据**且生产 `team` 默认禁止内网？
3. **保存时校验 vs 运行时校验**：
   - 推荐**双重校验**：模型渠道创建/更新时先做静态校验（协议/userinfo/元数据/明显非法 IP），实际出站（`fetch-models`、`test`、`chat`、`artifactRewrite`）再经 `safeFetch` 做 DNS + 重定向逐跳校验。
4. **可观测性与关联加固**：
   - 拦截 SSRF 请求时记录服务端警告日志（含路由、拦截原因、脱敏目标 host，**不打印 API Key 或请求体**），并顺手加固 `/login` 的 `redirectUrl` 防止站外跳转。

---

## 5. 验收与测试计划

实施后需覆盖以下单元测试与回归验证（`__tests__/services/security/ssrfGuard.spec.ts`）：

- 放行正常公网 `https://` 与 `http://`（及策略允许时的本地 `127.0.0.1:3425`）。
- 拦截 `file://`、`gopher://`、`ftp://`、`data:`。
- 拦截 `http://127.0.0.1@example.com`、十进制/八进制/十六进制 IP（`2130706433`、`0x7f000001`、`0177.0.0.1`）。
- 拦截 `169.254.169.254`、`metadata.google.internal`、`::ffff:169.254.169.254`、`::1`、`fc00::1`、`10.0.0.1`、`172.16.0.1`、`192.168.1.1`（即使配置了 `SSRF_ALLOWED_HOSTS`，云元数据仍被拦截）。
- Mock DNS 返回公网+内网混合记录时拦截。
- Mock `302` 跳转至 `169.254.169.254` / `127.0.0.1` 时拦截，且超过 3 跳时中止。
- `POST /api/curl` 未登录返回 `401`、请求内网返回 `400/403`、超限响应返回 `413`。
- `GET /tampermonkey/compile` 改为直接调用 `getRemoteScriptContent`，不再对 `req.url` 发起自调用 `fetch`。
