# 技术规格：能力套件血缘元数据、文件命名规范、归类视图与整套级联清理架构

> **状态**：已实现并验证（IMPLEMENTED & VERIFIED）  
> **修订时间**：2026-12-25  
> **关联需求**：[`capability-suite-grouping.requirements.md`](./capability-suite-grouping.requirements.md)  
> **关联规范**：[`script-small-model-runtime.md`](./script-small-model-runtime.md)、[`background-agent-runtime.md`](./background-agent-runtime.md)

---

## 1. 统一血缘元数据契约（`shared/capabilities/capability-metadata.ts`）

在不改变底层 Git 仓库扁平目录（`scripts/<file>`、`skills/<file>`）与 Turso 表结构（复用 `artifacts.meta_json`）的前提下，建立跨 Server、Web `/editor`、Extension Background 与 Preset 共享的纯函数解析与打标模块：

### 1.1 数据结构定义

```typescript
/** Script role within Magky's artifact taxonomy. */
export type MagkyScriptRole = 'standalone' | 'probe' | 'materialized'

/** How the artifact was created or materialized. */
export type MagkyArtifactSource =
  | `wake:${string}` // Materialized via background probe wake (e.g. "wake:video-auto-like.probe.ts")
  | `slash:/${string}` // Materialized via manual /skill-xxx command (e.g. "slash:/video-auto-like")
  | 'chat:agent' // Authored directly by Kiki from a normal user chat request
  | 'manual:editor' // Created manually in Web /editor

export interface ScriptProvenanceMeta {
  /** Normalized capability slug (e.g. "video-auto-like"), or null for standalone scripts. */
  capabilityId: string | null
  /** Linked Skill filename when part of a capability suite (e.g. "video-auto-like.skill.md"). */
  skillFile: string | null
  /** Role of this script ("standalone" | "probe" | "materialized"). */
  role: MagkyScriptRole
  /** Creation provenance tag (e.g. "wake:video-auto-like.probe.ts", "manual:editor"). */
  source?: string
  /** Normalized target base domain for materialized site adapters (e.g. "acfun.cn"). */
  site?: string
}
```

### 1.2 文件命名规范与解析优先级

1. **标准文件命名生成器**：
   - `buildCapabilitySkillFilename(capabilityId)` -> `${capabilityId}.skill.md`
   - `buildCapabilityProbeFilename(capabilityId)` -> `${capabilityId}.probe.ts`
   - `buildMaterializedAdapterFilename(capabilityId, host)` -> `${capabilityId}.dyn.${normalizeBaseDomain(host)}.ts`（例如 `www.acfun.cn` -> `video-auto-like.dyn.acfun.cn.ts`）
   - 三者全部天然满足 `isManagedScriptFilename()` / `isManagedSkillFilename()` 校验，无需放宽安全白名单。
2. **三层血缘识别优先级（兼顾新标准与存量平滑归组）**：
   - **优先级 1（显式 Header / `metaJson`）**：解析 `==UserScript==` 中的 `@skill`、`@magky-role`、`@magky-source`、`@magky-site`；
   - **优先级 2（标准文件名中缀）**：
     - `<cap>.probe.(ts|js)` 或 `<cap>-probe.(ts|js)` -> `{ capabilityId: <cap>, role: 'probe' }`；
     - `<cap>.dyn.<site>.(ts|js)` -> `{ capabilityId: <cap>, role: 'materialized', site: <site> }`；
   - **优先级 3（存量脚本软关联推断）**：
     - 若工作区存在已知的 `<cap>.skill.md`（例如 `video-auto-like.skill.md`），且某存量脚本源码不含 `GME_requestAgent`，但文件名匹配 `<site>-<cap>.(ts|js)`（如 `youtube-auto-like.ts` / `bilibili-auto-like.ts` / `acfun-auto-like.ts` 对齐 `*-auto-like` 尾缀且绑定了单域名 `@match`），自动推断归入 `<cap>` 的 `materialized` 子集并提取 `<site>`！

---

## 2. 程序确定性自动打标与规范命名链路

为了保证大模型生成时**100% 不会漏标或乱起名**，在两个写入入口由程序确定性接管：

```mermaid
flowchart LR
  Wake["Probe Wake / Slash /skill"] --> Engine["Background AgentRuntimeEngine"]
  Engine -- "activeExecutionProvenance { capabilityId, role, source, site }" --> Upsert["handleAgentScriptsUpsert"]
  Upsert --> Normalize["Normalize filename (<cap>.dyn.<site>.ts) & stamp ==UserScript== headers"]
  Normalize --> Server["PUT /api/v1/scripts/:file -> gitTursoStore.extractScriptMeta()"]
  Server --> Meta["Turso artifacts.metaJson + /api/tampermonkey/:key/scripts"]
```

1. **Background 运行时上下文透传（`agent-runtime-engine.ts` -> `agent-extension-tools.ts`）**：
   - 当 `start_run` 来自探针唤醒（`wake`）或 `/skill-xxx` 斜杠技能时，`AgentRuntimeEngine` 向工具执行器传入当前物化上下文：
     - `capabilityId`（去掉 `.skill.md` 的技能标识，如 `video-auto-like`）
     - `provenanceSource`（如 `wake:video-auto-like.probe.ts` 或 `slash:/video-auto-like`）
     - `targetSite`（当前标签页归一化域名，如 `acfun.cn`）
   - 当模型调用 `handleAgentScriptsUpsert` 时：
     - 若当前是单域名物化脚本（非全局 `*://*/*` 探针），若模型传入了旧式 `acfun-auto-like.ts`（且远端尚无该旧文件），自动规范化为 `video-auto-like.dyn.acfun.cn.ts`（并同步提示模型在下一步 `ext_rules_upsert` 绑定该文件名；同时在 `handleAgentRulesUpsert` 中若检测到刚重命名的映射也自动对齐 `script` 字段，双保险防脱节！）；
     - 自动在 `==UserScript==` 块内补齐或更新：
       ```ts
       // @skill        video-auto-like.skill.md
       // @magky-role   materialized
       // @magky-source wake:video-auto-like.probe.ts
       // @magky-site   acfun.cn
       ```
     - 若模型创建的是带 `GME_requestAgent` 的全局探针脚本，自动打标 `@magky-role probe` 与 `@magky-source chat:agent`；普通对话创建的独立脚本自动打标 `@magky-role standalone` 与 `@magky-source chat:agent`。
2. **编辑器新建模板打标（`FileListPanel/index.tsx`）**：
   - 在 `/editor` 点击新建脚本时，默认模板头部带 `// @magky-role   standalone` 与 `// @magky-source manual:editor`，源码来源一目了然。
3. **服务端索引透出（`gitTursoStore.ts` & `app/actions/tampermonkey.ts`）**：
   - `extractScriptMeta()` 自动解析 `@skill`、`@magky-role`、`@magky-source`、`@magky-site`（结合文件名解析兜底）存入 `artifacts.metaJson`；
   - `getScriptsWithMeta()`（`/api/tampermonkey/:key/scripts`）向插件端返回 `capabilityId`、`skillFile`、`role`、`source`、`site`，供插件 `Admin -> Scripts` 直接渲染能力套件分组，无需额外拉取每个脚本源码。

---

## 3. UI 归类视图与「一键端走」交互设计

### 3.1 共享分组构建器（`buildCapabilitySuiteGroups`）

在 `shared/capabilities/capability-grouping.ts` 提供统一纯函数，输入当前全部 `scripts` 与 `skills`，输出三组确定性结构：

1. `suites: CapabilitySuiteGroup[]`（每个套件含 `capabilityId`、`skill`、`probes[]`、`adapters[]`）；
2. `standaloneScripts: ScriptItem[]`（不属于任何套件的独立脚本）；
3. `standaloneSkills: SkillItem[]`（无任何关联 `probe` / `adapter` 的纯指令型 Skill）。

### 3.2 Web 端 `/editor` 左侧栏改造（`components/ScriptEditor/components/FileListPanel/`）

- 将左侧分区升级为三个清晰折叠区：
  1. **`CAPABILITIES`（能力套件）**：
     - 每个套件渲染为一个套件头（如 `✦ video-auto-like`，右侧显示已适配站点数徽章 `3` 及整套删除按钮/右键菜单）；
     - 展开后直接展示本体行：`[SKILL] video-auto-like.skill.md`、`[监听] video-auto-like.probe.ts`；
     - 下方展示可折叠子组 `动态生成 (3)`（默认收起；若当前 URL `?file=` 指向某个动态脚本则自动展开该子组并高亮定位！），子项显示紧凑域名徽章（如 `acfun.cn`）+ 文件名。
  2. **`MY SCRIPTS`（独立脚本）**：渲染所有 `standalone` 脚本。
  3. **`STANDALONE SKILLS`（独立技能，有独立 Skill 时展示）**：渲染纯指令型 `.skill.md`。
- **整套删除（「一键端走」）**：
  - 在套件头点击删除或右键选择「删除整个能力套件」，弹出 `ConfirmDialog` 明确列出将删除的 `.skill.md` + `.probe.ts` + `N` 个动态脚本 + `M` 条关联 URL 规则；
  - 确认后调用新增 Server Action `deleteCapabilitySuiteAction({ capabilityId, files })`：一次性在 GitHub + Turso 软删除所有套件文件，并自动从 `user_settings` URL 规则中剔除所有 `rule.script` 命中该套件文件集合的规则！

### 3.3 插件后台 `Admin -> Scripts` 改造（`extension/src/ui/scripts/`）

- 在每个 `scriptKey` 服务分组内：
  1. **能力套件卡片区**：将归属于同一 `capabilityId` 的 `probe` 与 `materialized` 脚本聚合为可折叠的能力套件组：
     - **套件头部**：显示能力名（`✦ video-auto-like`）、已适配站点数、**套件总开关**（一键联动启停该套件下 `probe + 所有动态脚本`）、以及**「整套删除」按钮**（调用服务端接口删除整套文件与 URL 规则并刷新扩展缓存）；
     - **套件内部**：展示 `[监听]` 探针行，以及可折叠的 `动态生成站点 (N)` 列表（每行带 `[动态 · acfun.cn]` 标签与独立站点开关，支持单独停用某一个网站）。
  2. **独立脚本列表区**：下方正常展示用户的所有 `standalone` 独立脚本，保持现有表格列与交互不变。

---

## 4. 涉及变更文件清单

| 模块                      | 文件路径                                                                                                                                          | 变更说明                                                                                              |
| :------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------ | :---------------------------------------------------------------------------------------------------- |
| **共享血缘与归组纯函数**  | `shared/capabilities/capability-metadata.ts`（新增）<br>`shared/capabilities/capability-grouping.ts`（新增）                                      | 定义 `@skill` / `@magky-role` / `@magky-source` / `@magky-site` 解析、注入、标准命名与三层归组算法    |
| **Background 确定性打标** | `extension/src/shell/agent-runtime-engine.ts`<br>`extension/src/shell/agent-extension-tools.ts`<br>`shared/agent/agent-wake.ts`                   | 唤醒与 `/skill` 物化时自动规范化 `.dyn.<site>.ts` 命名、强制注入 4 项头部血缘标识并支持整套删除工具   |
| **Server 索引与整套删除** | `services/artifacts/gitTursoStore.ts`<br>`app/actions/tampermonkey.ts`<br>`app/api/scripts/actions.ts`<br>`app/api/v1/capabilities/[id]/route.ts` | `extractScriptMeta` 提取血缘元数据；透出至脚本列表 API；新增整套原子删除（含关联 URL 规则清理）       |
| **Web `/editor` 归类树**  | `components/ScriptEditor/components/FileListPanel/*`<br>`app/editor/components/EditorContent.tsx`                                                 | 升级为「能力套件（含折叠动态脚本） / 独立脚本 / 独立技能」视图，支持 `?file=` 自动展开与整套删除确认  |
| **插件后台归类与联动**    | `extension/src/shared/extension-storage/script-list-cache.ts`<br>`extension/src/ui/scripts/*`                                                     | 缓存脚本血缘字段；`Admin -> Scripts` 支持能力套件聚合、动态站点折叠、套件总开关联动与一键整套删除     |
| **单元测试**              | `__tests__/shared/capabilities/capability-metadata.spec.ts`（新增）<br>`__tests__/shared/capabilities/capability-grouping.spec.ts`（新增）        | 验证头部解析与注入、新旧文件名识别（含存量 `youtube/bilibili/acfun-auto-like.ts` 归组）及整套清理逻辑 |

---

## 5. 分阶段实施计划

1. **Phase 1 — 共享血缘协议、自动打标与服务端整套清理 API**：完成 `capability-metadata.ts`、`capability-grouping.ts`、Background `ext_scripts_upsert` 自动打标与规范命名、`gitTursoStore` 元数据透出及整套删除（文件 + URL 规则联动清理）接口；
2. **Phase 2 — Web `/editor` 能力套件归类树与一键端走**：升级 `FileListPanel` 三段式能力套件视图、角色/站点徽章、`?file=` 自动展开定位与整套删除弹窗；
3. **Phase 3 — 插件 `Admin -> Scripts` 套件折叠、总开关联动与整套删除 + 全量单测验证**：对齐插件脚本管理页套件视图与总开关/单站点开关、跑通全量测试与构建。
