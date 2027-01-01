---
name: magky-docs
description: 维护 Magky 的需求、技术方案、架构或任务文档（docs/）时使用；普通代码修改且无需更新文档时不使用。
---

# 文档维护规范（`docs/`）

- 所有项目文档统一维护在 `docs/` 下（`architecture/`、`requirements/`、`technical/`、`tasks/`、`runbooks/`、`readme/`、`examples/`），**禁止**重新创建 `.ai/` 或在子目录散落独立 `docs/`。
- 开发中优先用当前代码、类型检查与单测验证进度，不随每次小改动反复同步文档；仅在用户明确要求、架构边界变更或阶段交付前按需更新当前主题文档。
- 新主题按 `docs/requirements/<主题>.md` → `docs/technical/<主题>.md` → `docs/tasks/<主题>-implementation.md` 组织。
- **冷藏原则**：已结项 / 已归档的 `docs/requirements|technical|tasks` 默认不预读、不修改；后续新增能力或变更契约时新建文档并关联旧文档。
- 架构级变更须同步更新 `docs/architecture/developer-handbook.md`。
- `public/docs/*.md` 属于线上运行时 HTTP / MCP 公开的静态 Skill 资源，修改对外 REST / MCP / WebMCP 协议时才同步更新。
