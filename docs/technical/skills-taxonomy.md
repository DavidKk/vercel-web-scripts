# 规范：两类 Skills 体系区分（Platform Skills vs Page/Script Skills）

> 状态：**已生效（Active — 2026-12-19）**  
> 日期：2026-12-19  
> 关联模块：
>
> - 配置页管理：`/settings/skills`（`app/settings/skills/`、`services/skills/platformSkills.ts`、`app/api/settings/skills/route.ts`）
> - 编辑器管理：`/editor`（`*.skill.md` 文件，随 Git 源码仓库版本管理）
> - 内置预设文档源：`public/docs/scripts-ai-skill.md`、`public/docs/scripts-ui-skill.md`、`public/docs/gme-webmcp-skill.md`、`public/docs/editor-lib-skill.md`

---

## 1. 为什么要严格区分两类 Skills

在 MagickMonkey 中，Agent 既要**管理平台与扩展本身（编写脚本、调配置、控插件）**，也要**在具体业务网页上配合用户脚本执行任务**。将两者混在同一个文件列表里会导致：

1. 内置平台手册污染用户自己的 Git 脚本仓库；
2. Agent 在业务页面执行任务时误载入与当前站点无关的平台开发规范（浪费上下文）；
3. 无法区分「只读系统能力说明」与「项目级可提交的业务 Skill」。

因此，MagickMonkey 正式将 Skills 划分为以下两类，**存储位置、入口、职责与生命周期完全隔离**：

---

## 2. 两类 Skills 对比

| 维度               | **平台与插件 Skills（Platform / Control Skills）**                                                                                                                                                                                                                        | **页面与脚本 Skills（Page / Script Skills）**                                                    |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| **管理入口**       | **`/settings/skills`**（配置页）                                                                                                                                                                                                                                          | **`/editor`**（工作台左侧 `SKILLS` 分组）                                                        |
| **核心职责**       | 控制**插件与服务端**；教 Agent **如何编写 Script / Skill**、平台有哪些 **UI 能力、插件 API、WebMCP / HTTP MCP 能力**                                                                                                                                                      | 与**具体网页 + 用户脚本**配合；指导 Agent 在目标站点上理解业务流程并调用脚本注册的工具           |
| **典型内容**       | - 编写 Skill 规范（本体系指南）<br>- 编写 Script 规范（`scripts-ai-skill.md`）<br>- UI 视觉与组件能力（`scripts-ui-skill.md`）<br>- 插件 / 页面 WebMCP 能力（`gme-webmcp-skill.md`）<br>- 共享编辑器 OTA 能力（`editor-lib-skill.md`）<br>- 自定义服务/插件运维控制 Skill | - `shopline-debug.skill.md`<br>- `gitlab-pipeline.skill.md`<br>- 某内部后台的巡检/表单自动化指南 |
| **来源与可编辑性** | **内置预设（只读，支持一键复制定制）** + **用户新增/编辑/启停/删除**                                                                                                                                                                                                      | 完全由用户 / Agent 在工作区编写与维护                                                            |
| **存储位置**       | 预设源自仓库 `public/docs/*.md`（随版本发布）；自定义项存入 Turso `user_settings`（`key = 'platform_skills'`）                                                                                                                                                            | 随工作区 **Git 私有仓库**（`skills/*.skill.md`）提交与回滚                                       |
| **MCP / 消费方**   | 平台级 Agent、Cursor/IDE、扩展管理侧边栏、`/api/mcp` 平台资源                                                                                                                                                                                                             | 业务标签页内的 Agent Pill / 扩展侧边栏（按当前 URL / 脚本匹配加载）                              |

---

## 3. 内置预设 Platform Skills 清单

| ID                         | 分类        | 标题                                  | 文档来源                                            |
| -------------------------- | ----------- | ------------------------------------- | --------------------------------------------------- |
| `preset-skill-authoring`   | `authoring` | How to Author Skills                  | 内置规范摘要（区分两类 Skill 与 `*.skill.md` 格式） |
| `preset-scripts-authoring` | `scripts`   | Scripts Authoring & Runtime APIs      | `public/docs/scripts-ai-skill.md`                   |
| `preset-scripts-ui`        | `ui`        | UI Capabilities & Design Tokens       | `public/docs/scripts-ui-skill.md`                   |
| `preset-extension-webmcp`  | `extension` | Extension & Page WebMCP Capabilities  | `public/docs/gme-webmcp-skill.md`                   |
| `preset-editor-lib`        | `extension` | Shared Code Editor OTA (`editor-lib`) | `public/docs/editor-lib-skill.md`                   |

> **修改原则**：内置预设在 UI 上标为 `Built-in` 且**只读不可删除**；如需修改内容，点击「复制并定制（Duplicate to Custom）」生成一份 `Custom` 副本进行编辑，避免升级时覆盖自定义改动。

---

## 4. 新增 Skill 时该如何归类？

判断只需问一个问题：

- **“这条 Skill 是教 Agent 怎么写脚本/写 Skill、怎么用插件 API / UI 组件 / MCP 控制服务的吗？”**  
  → 放 **`/settings/skills`**（Platform Skill）。
- **“这条 Skill 是绑定某个网站或某个 `.ts/.js` 脚本、用来帮用户在页面里干活的吗？”**  
  → 放 **`/editor`** 的 `SKILLS` 分组（`*.skill.md`）。

---

## 5. 未来演进预留

- `/api/mcp` 可直接将 `/settings/skills` 中启用状态的自定义 Platform Skills 暴露为 `skill://magickmonkey/custom/<id>.md` 资源；
- `/settings/skills` 也可后续接入与 `/settings/rules` 一致的页面 WebMCP 控制工具。
