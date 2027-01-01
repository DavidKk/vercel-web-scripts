# 文档中心（docs）

本目录集中维护 `Magky` 的架构规范、需求 PRD、技术方案、任务拆解、运行手册与多语言 README，不再分散在 `.ai/` 或子包 `docs/` 目录。

## 快速入口

- **开发者手册（必读）**：[`architecture/developer-handbook.md`](./architecture/developer-handbook.md) — 全仓模块地图、架构边界、按任务路由、硬性工程约束
- **工程与代码结构规范**：[`architecture/engineering-standards.md`](./architecture/engineering-standards.md) — 单文件体积、Tailwind 预检隔离、零原生表单控件
- **UI 与交互一致性规范**：[`architecture/ui-interaction-standards.md`](./architecture/ui-interaction-standards.md) — 控件等高、开关布局、禁用态悬浮提示
- **Chrome 扩展壳模块地图**：[`architecture/extension-shell.yaml`](./architecture/extension-shell.yaml)
- **Preset OTA 运行时模块注册表**：[`architecture/modules-registry.yaml`](./architecture/modules-registry.yaml)
- **Chrome 商店上架与审核操作手册**：[`runbooks/chrome-web-store-submission-guide.md`](./runbooks/chrome-web-store-submission-guide.md)

## 目录职责

- `architecture/`：核心架构、模块注册表与全局规范 — [开发者手册](./architecture/developer-handbook.md)、[工程规范](./architecture/engineering-standards.md)、[UI 交互规范](./architecture/ui-interaction-standards.md)、[术语表](./architecture/glossary.md)、[`extension-shell.yaml`](./architecture/extension-shell.yaml)、[`modules-registry.yaml`](./architecture/modules-registry.yaml)
- `requirements/`：需求文档（PRD）— 新主题使用 `<主题>.md`；状态与交付冻结规则见[需求目录](./requirements/README.md)
- `technical/`：技术设计与实现说明 — 新主题使用 `<主题>.md`；元数据规范与职责划分见[技术目录](./technical/README.md)
- `tasks/`：任务拆解与实施清单 — 新主题使用 `<主题>-implementation.md`；见[任务目录](./tasks/README.md)
- `runbooks/`：开发流程、发布与验收 SOP — [需求审计流程](./runbooks/requirements-audit.md)、[模块开发流程](./runbooks/module-development.md)、[运行时验收清单](./runbooks/runtime-verification-checklist.md)、[Chrome Web Store 提审指南](./runbooks/chrome-web-store-submission-guide.md)
- `examples/`：TypeScript 脚本与 WebMCP 示例（如 [`gme-webmcp-toggle-danmaku.ts`](./examples/gme-webmcp-toggle-danmaku.ts)）
- `readme/`：10 种语言的多语言 README 与功能演示 GIF（`demos/`）

> 注：`public/docs/*.md` 为运行时对外静态公开的 HTTP / MCP Skill 资源（对应 `/docs/*.md` 与 `skill://magickmonkey/*`），随线上服务分发，不迁出 `public/docs/`。

## 维护约定

- 文档命名统一使用小写连字符（kebab-case），版本日期统一 `YYYY-MM-DD`。
- 新文档统一放入 `docs/` 对应子目录，不在仓库根目录或 `.ai/` 新建散落文档。
- 新主题按 **`requirements -> technical -> tasks`** 三层同名主干组织（任务加 `-implementation` 后缀）；存量历史文档保留原名，不做无必要的批量重命名。
- **冷藏规则**：已结项或已归档的 `docs/requirements|technical|tasks` 默认不预读、不回写；日常开发仅读取 `architecture/developer-handbook.md` 及**当前改动直接相关的主题文档**。
- **架构级变更**须同步更新 [`architecture/developer-handbook.md`](./architecture/developer-handbook.md)。
