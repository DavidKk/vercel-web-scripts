# SSRF 防护安全策略 — 技术设计文档

- **关联需求**：[ssrf-protection.requirements.md](./ssrf-protection.requirements.md)
- **状态**：实施中

## 1. 模块边界与目录

- **服务端核心模块**：`services/security/ssrfGuard.ts`（仅 Node 运行时调用，依赖 `node:dns/promises`、`node:net`）。
  - **严禁**在 `shared/*` 浏览器通用模块中引入 `node:dns` / `node:net`。
  - `shared/agent/openapi-client.ts` 通过可选 `fetchImpl?: typeof fetch` 参数解耦，服务端调用方统一注入受控的 `safeFetch`。
- **导出 API**：
  - `SsrfBlockedError`：统一错误类型（带 `code: 'SSRF_BLOCKED' | 'TOO_MANY_REDIRECTS' | 'RESPONSE_TOO_LARGE'` 与 `reason`）。
  - `assertSafeOutboundUrl(rawUrl, policy)`：执行协议、userinfo、hostname、字面量 IP（含十进制/八进制/十六进制 IP 与 IPv4-mapped IPv6）以及 DNS 全量 A/AAAA 记录校验。
  - `assertStaticSafeModelUrl(rawUrl, policy)`：保存模型渠道时使用的轻量静态校验（不发起 DNS，避免离线配置保存阻塞）。
  - `safeFetch(input, init, policy)`：
    - 强制 `redirect: 'manual'`，逐跳校验 `Location`（最多 `maxRedirects = 3` 跳）。
    - 强制 `AbortSignal` 超时（默认 `15_000ms`）。
    - 可选 `maxResponseBytes`（`/api/curl` 默认 `5 * 1024 * 1024` = `5MB`），通过流式读取字节计数超限即中止并返回 `413`。
    - 拦截时输出脱敏警告日志（route/reason/host，**严禁**打印 API Key 或请求体）。
  - `readSafeResponseBuffer(response, maxBytes)`：流式读取响应并强制执行字节上限。
  - `resolveModelOutboundPolicy(workspaceType)`：按工作区类型与环境变量计算模型渠道策略。
  - `sanitizeInternalRedirectPath(raw, fallback)`：仅允许单斜杠开头的站内相对路径，防止 Open Redirect。

## 2. IP 与地址判定规则

1. **协议白名单**：默认仅允许 `http:` / `https:`；禁止 `file:` / `gopher:` / `ftp:` / `data:` / `javascript:`。
2. **禁止 userinfo**：`parsed.username || parsed.password` 直接拒绝。
3. **非标准 IPv4 归一化**：支持拦截 `2130706433`（纯整数）、`0x7f000001`（十六进制）、`0177.0.0.1`（八进制）等形式。
4. **IPv4-mapped IPv6**：剥离 `::ffff:`（含十六进制形态 `::ffff:7f00:1`、`::ffff:a9fe:a9fe`）后按 IPv4 规则二次判定。
5. **永久禁止（无视白名单与环境变量）**：
   - 元数据主机名：`metadata.google.internal`、`metadata.goog`、`metadata.azure.internal`、`metadata.tencentyun.com`
   - IPv4：`0.0.0.0/8`、`169.254.0.0/16`、`224.0.0.0/4`、`240.0.0.0/4`
   - IPv6：`::/128`、`fd00:ec2::254`、`ff00::/8`
6. **默认禁止（可由策略或白名单显式放行）**：
   - 回环：`127.0.0.0/8`、`::1`、`localhost`、`*.localhost`
   - 内网私网：`10.0.0.0/8`、`172.16.0.0/12`、`192.168.0.0/16`、`100.64.0.0/10`、`fc00::/7`、`fe80::/10`
7. **白名单 `SSRF_ALLOWED_HOSTS`**：支持逗号分隔的 `hostname` 或 `hostname:port`（忽略大小写）；命中时可放行私网/回环，但**绝不放行永久禁止的云元数据与保留网段**。

## 3. 各路由接入策略

| 路由 / 模块                             | 鉴权                                                | SSRF 策略                                                          | 附加约束                                    |
| :-------------------------------------- | :-------------------------------------------------- | :----------------------------------------------------------------- | :------------------------------------------ |
| `POST /api/curl`                        | **新增**：`getCurrentSessionUser()`（未登录 `401`） | 严格公网（`allowLoopback: false`, `allowPrivate: false`）          | `15s` 超时、`5MB` 响应上限、最多 3 跳重定向 |
| `POST /api/admin/models` / `PATCH [id]` | `requireAdminUser()`                                | `assertStaticSafeModelUrl` + `resolveModelOutboundPolicy`          | 保存阶段即拒绝云元数据与非法协议            |
| `POST /api/admin/models/fetch-models`   | `requireAdminUser()`                                | `safeFetch` + `resolveModelOutboundPolicy`                         | `15s` 超时、最多 3 跳重定向                 |
| `POST /api/admin/models/test`           | `requireAdminUser()`                                | `safeFetch` + `resolveModelOutboundPolicy`                         | `15s` 超时、最多 3 跳重定向                 |
| `POST /api/ai/chat`                     | `getCurrentSessionUser()`                           | `safeFetch` + `resolveModelOutboundPolicy`                         | `30s` 超时、最多 3 跳重定向                 |
| `services/ai/artifactRewrite.ts`        | 内部调用                                            | `safeFetch` + `resolveModelOutboundPolicy`                         | `30s` 超时、最多 3 跳重定向                 |
| `GET /tampermonkey/compile`             | 开发态限制                                          | 移除对 `req.url` 自调用 `fetch`，直接调用 `getRemoteScriptContent` | 消除自调用攻击面                            |
| `app/login/page.tsx`                    | 公开                                                | `sanitizeInternalRedirectPath(url, '/editor')`                     | 防止站外 Open Redirect                      |

## 4. 环境变量

```env
# Comma-separated host or host:port allowlist for self-hosted internal endpoints (never bypasses cloud metadata blocks)
# SSRF_ALLOWED_HOSTS="192.168.1.10:11434,llm.internal:8000"

# Set to "true" to allow RFC1918 private IPs for AI model channels in self-hosted Docker/LAN deployments
# ALLOW_PRIVATE_MODEL_ENDPOINTS="false"
```

## 5. 测试矩阵

`__tests__/services/security/ssrfGuard.spec.ts` 覆盖：

- 协议阻断（`file:` / `gopher:` / `ftp:` / `data:`）
- userinfo 绕过（`http://127.0.0.1@example.com`）
- 整数/八进制/十六进制 IP 与 IPv4-mapped IPv6
- 云元数据硬拦截（即使在 `SSRF_ALLOWED_HOSTS` 或 `allowPrivate: true` 下仍阻断）
- 回环/私网按策略放行或拦截（`personal` 本地开发 vs 严格公网）
- DNS 混合记录拦截
- 302 跳转至内网/元数据拦截与超跳数限制
- 响应体超字节上限中止（`RESPONSE_TOO_LARGE`）
- `sanitizeInternalRedirectPath` 拦截 `https://evil.com`、`//evil.com`、`\evil.com`

## 6. 浏览器插件端 `GM_XHR` 防护（`shared/security/url-risk.ts`）

浏览器扩展无法调用 `node:dns`，因此对扩展提供的代理请求 API（`GM_XHR`）采用无 Node 依赖的共享纯函数分类器 [`shared/security/url-risk.ts`](../../shared/security/url-risk.ts) + 逐跳重定向校验：

- **硬拦截（`always-blocked`，不弹窗）**：非 `http:`/`https:` 协议、含 `user:pass@` userinfo、云元数据域名（`metadata.google.internal` 等）、`169.254.0.0/16`、`0.0.0.0/8`、`fd00:ec2::254` 等保留地址。
- **非常规 IP 归一化**：支持十进制整数（`2130706433`）、十六进制（`0x7f000001`）、八进制（`0177.0.0.1`）、简写（`127.1`）以及 IPv4-mapped IPv6（`::ffff:127.0.0.1`）。
- **逐跳重定向校验（`redirect: 'manual'`，最多 3 跳）**：在 [`extension/src/shell/background-bridge.ts`](../../extension/src/shell/background-bridge.ts) 中逐跳解析 `Location` 并重新分类；跨源自动剥离 `Authorization` / `Cookie` / `Proxy-Authorization`；任何重定向落入回环/内网地址升级为 `redirect-local`（高危 SSRF）。
- **分级二次确认与禁默认授权**：
  - `loopback` / `private` / `redirect-local`：**绕过 `trust` 模式与通配符 `*`**（精确绑定 `host[:port]`）；弹窗标红并默认选中「拒绝」；所有权限弹窗均提供「始终允许」快捷入口，但任何「始终允许」操作均强制弹出二次风险确认框说明严重性后才可持久化授权（仅本地开发监听构建 `__EXTENSION_IS_DEV_BUILD__ === true` 且开启 `developMode` 时，指向 `:7272` 及对应开发服务的直连请求走开发白名单免弹窗；生产构建一律正常弹窗）。
  - `same-origin`（与当前标签页 `sender.tab.url` 同 host[:port]）：绕过 `trust` 自动放行，弹窗以琥珀色提示本域风险。
- **单测**：[`__tests__/shared/url-risk.spec.ts`](../../__tests__/shared/url-risk.spec.ts)。
