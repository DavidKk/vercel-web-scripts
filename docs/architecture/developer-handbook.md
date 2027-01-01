# Magky 开发者手册（Developer Handbook）

本文档是仓库架构、模块边界与按需文档路由的唯一总入口。日常开发切勿全量预读 `docs/` 下的历史归档文档，按下方任务路由最小化读取即可。

## 1. 系统拓扑与四大核心模块

| 模块目录             | 职责边界                                                                                                                         | 构建与校验                                          |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| `extension/`         | **Chrome MV3 扩展（核心终端）**：Background 单一 Agent 运行时、页内 Shadow DOM 小药丸宿主、原生侧栏、内置 TS 5.9 IDE、Vault      | `pnpm pack:extension` · `pnpm pack:extension:store` |
| `preset/`            | **页面运行时与共享 UI 组件**：`GM_*` / `GME_*` 桥接、`GME_registerWebMcpTool`、`GME_requestAgent`、`<magky-agent-pill>`          | `pnpm build:preset` · `pnpm typecheck:preset`       |
| `app/` & `services/` | **自托管 Web 工作台服务**：Next.js Studio IDE（`/editor`）、本地 SQLite / Turso 存储、GitHub OAuth 双向同步、HTTP MCP `/api/mcp` | `pnpm build` · `docker compose up -d --build`       |
| `shared/`            | **跨端同构纯逻辑层**：10 语言 i18n、模型通道配置、主动唤醒协议、能力套件血缘解析、AES-256-GCM Vault 算法、WebMCP 命名规范        | `pnpm typecheck` · `pnpm check:all`                 |

## 2. 按任务按需路由（Do X -> Read Y）

- **Chrome 扩展壳 / 注入门禁 / 管理后台 / 调试日志**
  - 必读：[`extension-shell.yaml`](./extension-shell.yaml)、[`../technical/extension-injection-policy.md`](../technical/extension-injection-policy.md)
  - 关键不变量：仅顶层 `text/html` 文档允许注入；Chrome Web Store 包（`__EXTENSION_IS_STORE_BUILD__`）物理剥离远程动态代码执行分支。
- **页内 Kiki 悬浮小药丸 / 原生侧边栏 / Background Agent 运行时**
  - 必读：[`../technical/in-page-agent-pill.md`](../technical/in-page-agent-pill.md)、[`../technical/background-agent-runtime.md`](../technical/background-agent-runtime.md)
  - 模型分层与本地模型进度：[`../technical/model-capability-tiers.md`](../technical/model-capability-tiers.md)、`shared/agent/local-startup-progress.ts`
- **主动式 Skill + 探针脚本四阶段漏斗 / 能力套件分组**
  - 必读：[`../technical/script-small-model-runtime.md`](../technical/script-small-model-runtime.md)、[`../technical/capability-suite-grouping.md`](../technical/capability-suite-grouping.md)、[`../technical/skills-taxonomy.md`](../technical/skills-taxonomy.md)
- **WebMCP 页面工具（`GME_registerWebMcpTool` 与 `vws.page.*`）**
  - 必读：[`../technical/preset-gme-webmcp.md`](../technical/preset-gme-webmcp.md)、[`../technical/extension-page-webmcp.md`](../technical/extension-page-webmcp.md)、[`../../public/docs/gme-webmcp-skill.md`](../../public/docs/gme-webmcp-skill.md)
- **CodeMirror 6 + TypeScript 5.9 双端同源编辑器**
  - 必读：[`../technical/codemirror-ts-editor.md`](../technical/codemirror-ts-editor.md)
- **本地 E2EE 凭据与 2FA TOTP 保险箱（Vault）**
  - 必读：[`../technical/secret-vault.md`](../technical/secret-vault.md)
- **工作区隔离（Personal / Team Demo）、自托管与双向同步**
  - 必读：[`../technical/workspace-isolation-and-personal-sync.md`](../technical/workspace-isolation-and-personal-sync.md)、[`../technical/ota-publish-policy.md`](../technical/ota-publish-policy.md)
- **扩展发布流水线与 Chrome 商店上架**
  - 必读：[`../technical/extension-release-ci.md`](../technical/extension-release-ci.md)、[`../runbooks/chrome-web-store-submission-guide.md`](../runbooks/chrome-web-store-submission-guide.md)
- **重大新特性或重构流程**
  - 必读：[`../runbooks/requirements-audit.md`](../runbooks/requirements-audit.md) → [`../runbooks/module-development.md`](../runbooks/module-development.md)

## 3. 硬性工程护栏（由 `pnpm check:guards` 自动强制校验）

1. **工程与代码结构**：见 [`engineering-standards.md`](./engineering-standards.md)
   - 严禁使用浏览器原生表单弹窗或原生 `<select>`（统一使用自定义组件与 `showCustomConfirm`）；
   - 在关闭 Tailwind Preflight 的扩展与 Shadow DOM 样式中，单边边框（如 `border-b border-solid`）必须显式附带 `border-0`；
   - 新增或修改代码后必须执行 `pnpm format && pnpm lint && pnpm typecheck`（详见 `.agents/skills/code-quality-check/SKILL.md`）。
2. **UI 与多语言规范**：见 [`ui-interaction-standards.md`](./ui-interaction-standards.md)
   - 所有界面词条必须覆盖全部 10 种语言（`pnpm check:i18n`），新增服务端下发脚本默认不自动静默安装或启用。
3. **Agent 安全底线**：见 [`../technical/browser-agent-baseline-test-cases.md`](../technical/browser-agent-baseline-test-cases.md) 与 [`../technical/ssrf-protection.md`](../technical/ssrf-protection.md)。
