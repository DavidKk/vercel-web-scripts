# .ai quick index

Purpose: task -> file routing. Do not read the full `.ai/**` tree by default.

## Suggested load order

1. `INDEX.md` (this file)
2. `rules/global.md`
3. `context/summary.md` (stable facts) or `context/current.md` (active focus)
4. Task-specific spec/workflow below

## By task

- **Extension shell** (popup, admin, content bridge, logs, inject policy)
  - Read: `specs/extension-shell.yaml`, `specs/extension-injection-policy.md`
  - Code: `extension/README.md`, `extension/TODO.md`
- **Script permissions** (gate, modal, admin Permissions tab)
  - Read: `tasks/done/script-permissions.md`
  - Code: `shared/script-permission.ts`, `extension/src/shell/permission-manager.ts`
- **Editor lib（共享代码编辑器 OTA）**
  - Read: `tasks/done/editor-lib.md`, `public/docs/editor-lib-skill.md`, `.cursor/skills/editor-lib/SKILL.md`
  - Prerequisite: `tasks/done/preset-cm-ui-removal.md`
- **In-page Agent Pill（页面浮动 AGENT 小药丸与后台模型接入）**
  - Read: `specs/in-page-agent-pill.requirements.md`, `specs/in-page-agent-pill.md`, `tasks/active/current.md`
  - Reference: `/Users/davidjones/Develop/ops/apps/yggdrasil/components/git/agent/`
- **Model Capability Tiers（大小模型能力分层与浏览器端侧底线目标）**
  - Read: `specs/model-capability-tiers.md`, `specs/browser-agent-baseline-test-cases.md`
  - Code: `shared/agent/system-prompt.ts`, `shared/agent/browser-ai-client.ts`, `shared/agent/browser-local-client.ts`, `shared/agent/capability-retrieval.ts`
- **Script Runtime Model Primitive（脚本运行时从小到大模型原语 `GME_askModel` / `GME_hasSiteAdapter`、触发策略与 `/skill-xxx` 兜底）**
  - Read: `specs/script-small-model-runtime.requirements.md`, `specs/script-small-model-runtime.md`
  - Related: `specs/model-capability-tiers.md`, `specs/in-page-agent-pill.md`, `extension/src/page/gm-bridge.ts`, `shared/skills/presets.ts`
- **Background Agent Runtime（插件端 Background 单一 Agent 运行核心、小药丸/侧栏实时状态对齐与视图解耦）**
  - Read: `specs/background-agent-runtime.requirements.md`, `specs/background-agent-runtime.md`
  - Related: `specs/in-page-agent-pill.md`, `extension/src/shell/background.ts`, `extension/src/ui/sidepanel/mm-sidepanel-app.ts`, `preset/src/ui/agent-pill/agent-pill-element.ts`
- **Capability Suite Grouping & Provenance（能力套件 `Skill + 监听探针 + 动态派生脚本` 双层血缘标识、归类视图与一键整套端走）**
  - Read: `specs/capability-suite-grouping.requirements.md`, `specs/capability-suite-grouping.md`
  - Related: `specs/script-small-model-runtime.md`, `components/ScriptEditor/components/FileListPanel/`, `extension/src/ui/scripts/`
- **CodeMirror 6 + TS Language Service & Agent Self-Heal（Web `/editor` 迁移 CM6 + 本地 TS 5.9 Worker + 内联 Diff + Agent 诊断自愈闭环）**
  - Read: `specs/codemirror-ts-editor.md`
  - Related: `components/ScriptEditor/components/Editor/`, `preset/src/editor-typings.d.ts`, `services/scripts/tsDiagnostics.server.ts`, `app/editor/webmcp/`
- **E2EE Secret Vault（端到端加密凭据保险箱：多设备零知识共享、服务端随机延迟、本地首次解密强制认证与脚本盲填/直取注入）**
  - Read: `specs/secret-vault.requirements.md`, `specs/secret-vault.md`
  - Related: `extension/src/shared/credential-vault.ts`, `extension/src/shell/permission-manager.ts`, `shared/security/secret-rules.ts`
- **Agent chat panel** (script management Agent — backlog)
  - Read: `tasks/backlog/agent-chat-panel.md`
  - Related: `.cursor/skills/scripts-api-mcp/SKILL.md`, `public/docs/scripts-ai-skill.md`
- **Extension WebMCP Agent** (side panel — page control via WebMCP + scripts — backlog)
  - Read: `tasks/backlog/extension-webmcp-agent.md`, **`specs/extension-webmcp-agent.md`**
  - Related: `extension/README.md`, [Chrome WebMCP docs](https://developer.chrome.com/docs/ai/webmcp)
- **Preset GME WebMCP** (`GME_registerWebMcpTool` — script registers page tools — **P0 implemented**)
  - Read: `tasks/backlog/preset-gme-webmcp.md`, `specs/preset-gme-webmcp.md`
  - Author: `public/docs/gme-webmcp-skill.md` (MCP: `skill://magickmonkey/gme-webmcp-skill.md`)
  - Code: `shared/webmcp/`, `preset/src/helpers/webmcp.ts`
  - Related: `tasks/backlog/extension-webmcp-agent.md` (downstream consumer — backlog)
- **Editor WebMCP** (Chrome browser-native tools on `/editor` — backlog)
  - Read: `tasks/backlog/editor-webmcp.md`
  - Related: `app/api/mcp/` (HTTP MCP), `app/editor/`, [Chrome WebMCP docs](https://developer.chrome.com/docs/ai/webmcp)
- **UI cross-module dedup** (Phase A done; B/C/D defer until UI work)
  - Read: `specs/ui-cross-module-review.md`, `tasks/backlog/ui-cross-module-dedup.md`
- **Large file split** (same-folder modules — done baseline)
  - Read: `rules/engineering-standards.md` §1, `tasks/done/large-file-split.md`
- **CSS logical properties review** (padding/margin/logical CSS — done baseline)
  - Read: `rules/engineering-standards.md` §2, `tasks/done/css-logical-properties-review.md`
- **Gist script history & rollback** (editor version browse/restore — backlog)
  - Read: `tasks/backlog/gist-script-rollback.md`
- **Skills taxonomy（两类 Skills 区分：Platform Skills vs Page/Script Skills）**
  - Read: `specs/skills-taxonomy.md`
  - Related: `app/settings/skills/`, `services/skills/platformSkills.ts`, `public/docs/`
- **Unified Theme & Typography（Web + Extension + Preset 统一深浅主题色与字号）**
  - Read: `specs/unified-theme-and-typography.md`
  - Related: `app/globals.css`, `extension/src/ui/styles/base-preflight.css`, `preset/src/ui/shared/vws-ui-tokens.css`
- **Injected UI `<magky-*>` Branding & Shadow Tailwind（注入组件 `<magky-*>` 品牌统一、通用隔离注入与 Tailwind 样式收敛）**
  - Read: `specs/injected-ui-magky-branding-and-tailwind.requirements.md`, `specs/injected-ui-magky-branding-and-tailwind.md`
  - Related: `extension/src/bridge/inpage-agent-host.ts`, `shared/dom/safe-html.ts`, `preset/src/ui/`, `shared/agent/`
- **SSRF Protection（服务端出站请求与跳转安全策略 — 实施中）**
  - Read: `specs/ssrf-protection.requirements.md`, `specs/ssrf-protection.md`
  - Related: `services/security/ssrfGuard.ts`, `app/api/curl/route.ts`, `app/api/admin/models/`, `app/api/ai/chat/route.ts`, `app/tampermonkey/compile/route.ts`
- **Workspace isolation & personal sync（独立实例个人/团队隔离与个人配置同步）**
  - Read: `specs/workspace-isolation-and-personal-sync.requirements.md`, `specs/workspace-isolation-and-personal-sync.md`
  - Related: `specs/unified-artifact-storage-and-editor.requirements.md`, `sql/schema.sql`
- **OTA publish policy** (SERVER per-script autoUpgrade / alpha / version lock)
  - Read: `specs/ota-publish-policy.md`, `tasks/done/ota-publish-policy.md`
- **Extension CI release** (正式壳 semver / ZIP 由 GitHub Actions；与 Vercel 解耦 — **已评审可开工**)
  - Read: `specs/extension-release-ci.requirements.md`, `specs/extension-release-ci.md`
  - Task: `tasks/backlog/extension-release-ci.md`
- **Runtime modularization** (Phase A–C done; Phase D backlog)
  - Read: `tasks/done/runtime-modularization-phase-a-b-c.md`, `tasks/backlog/runtime-phase-d.md`
- **Extension native loader** (OTA 编排去 TM 化 — backlog)
  - Read: `tasks/backlog/extension-native-loader.md`, `extension/TODO.md` E25–E27
- **Multi-service / scriptKey / Connect**
  - Read: `extension/docs/multi-service-tasks.md` (repo path, not under `.ai/`)
- New platform capability or major behavior change
  - Read: `workflow/requirements-audit.md` → `workflow/module-development.md`
  - Execute: `tasks/active/current.md`
- Split/refactor **preset OTA** modules (launcher/core/ui/scripts)
  - Read: `specs/modules-registry.yaml`, `specs/runtime-modularization.md`
- Align architecture docs with implementation
  - Read: `context/summary.md`, `specs/modules-registry.yaml`, `specs/extension-shell.yaml`
- Code style / lint / tests (Cursor)
  - Read: `.cursor/skills/` (typescript-jsdoc, test-naming, code-quality-check)

## By topic

| Topic                          | File                                                                         |
| ------------------------------ | ---------------------------------------------------------------------------- |
| Preset runtime modules         | `specs/modules-registry.yaml`                                                |
| Extension shell modules        | `specs/extension-shell.yaml`                                                 |
| HTML-only injection            | `specs/extension-injection-policy.md`                                        |
| Runtime split baseline         | `specs/runtime-modularization.md`                                            |
| Compatibility policy           | `specs/runtime-compatibility.md`                                             |
| OTA publish policy             | `specs/ota-publish-policy.md`                                                |
| Verification checklist         | `specs/runtime-verification-checklist.md`                                    |
| Terminology                    | `knowledge/glossary.md`                                                      |
| Engineering standards          | `rules/engineering-standards.md`                                             |
| Requirements process           | `workflow/requirements-audit.md`                                             |
| Execution phases               | `workflow/module-development.md`                                             |
| Active TODO                    | `tasks/active/current.md`                                                    |
| Runtime Phase A–C              | `tasks/done/runtime-modularization-phase-a-b-c.md`                           |
| Script permissions             | `tasks/done/script-permissions.md`                                           |
| OTA publish policy             | `tasks/done/ota-publish-policy.md`                                           |
| Extension native loader        | `tasks/backlog/extension-native-loader.md`                                   |
| Runtime Phase D                | `tasks/backlog/runtime-phase-d.md`                                           |
| Extension ZIP 自更新（已取消） | `tasks/done/extension-fs-update.md` — 改走 Chrome Web Store                  |
| UI folder restructure          | `tasks/done/ui-folder-restructure.md`                                        |
| UI cross-module review         | `specs/ui-cross-module-review.md`                                            |
| Editor lib                     | `tasks/done/editor-lib.md`                                                   |
| Agent chat panel               | `tasks/backlog/agent-chat-panel.md`                                          |
| Extension WebMCP Agent         | `tasks/backlog/extension-webmcp-agent.md`, `specs/extension-webmcp-agent.md` |
| Preset GME WebMCP              | `tasks/backlog/preset-gme-webmcp.md`, `specs/preset-gme-webmcp.md`           |
| Editor WebMCP                  | `tasks/backlog/editor-webmcp.md`                                             |
| UI cross-module dedup          | `tasks/backlog/ui-cross-module-dedup.md` (Phase A done)                      |
| Large file split               | `tasks/done/large-file-split.md`                                             |
| CSS logical properties         | `tasks/done/css-logical-properties-review.md`                                |
| Gist script rollback           | `tasks/backlog/gist-script-rollback.md`                                      |
| Project overview               | `context/summary.md`                                                         |
| Model capability tiers         | `specs/model-capability-tiers.md`                                            |
