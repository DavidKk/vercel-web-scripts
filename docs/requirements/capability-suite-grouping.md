# 需求：能力套件（Skill + 监听脚本 + 动态派生脚本）来源标识、视图归类与整套清理

> **状态**：已实现并验证（IMPLEMENTED & VERIFIED）  
> **修订时间**：2026-12-25  
> **分支**：`main`  
> **关联规格**：
>
> - [`capability-suite-grouping.md`](./capability-suite-grouping.md)（技术规格文档）
> - [`script-small-model-runtime.md`](./script-small-model-runtime.md)（四段式探测与 `GME_requestAgent` 唤醒物化架构）
> - [`background-agent-runtime.md`](./background-agent-runtime.md)（Background 单一 Agent 运行引擎）

---

## 1. 背景与核心痛点

随着四段式「Skill + 全局监听探针（Probe） -> 按需为新站点动态物化（Materialize）专属适配脚本」模式跑通，用户在日常浏览（YouTube、Bilibili、AcFun 等数十个站点）过程中会自动沉淀大量动态生成的站点脚本。当前存在三个明显痛点：

1. **来源与角色难以一眼分辨**：
   - 用户主动创建的独立脚本（手写或对话让 Kiki 编写的常规单脚本，如 `shopline-debug.ts`）、与 Skill 配套的监听脚本（`video-auto-like-probe.ts`）、以及后台动态派生的站点脚本（`youtube-auto-like.ts`、`acfun-auto-like.ts`）无论从**文件名**还是**文件内容**上都缺少统一的血缘/来源标识。
2. **平铺列表刷屏，割裂了能力整体性**：
   - `video-auto-like.skill.md`（在 Skills 区）、`video-auto-like-probe.ts`（在 Scripts 区）和 N 个动态站点脚本（散落在 Scripts 区各处）原本属于**同一个能力整体**，平铺混排后既找不到父子关系，也会把用户自己维护的独立脚本淹没。
3. **停用或废弃某项能力时难以「一键端走」**：
   - 当用户不再需要某项跨站能力时，目前需要分别去删 `.skill.md`、删探针 `.ts`、逐个找出 N 个动态站点 `.ts`，再去 URL 规则页逐条删除绑定的域名规则，操作繁琐且极易残留孤儿规则。

---

## 2. 核心目标与业务需求

### R1. 文件名与文件内容双层来源标识（知道是谁、从哪来）

1. **文件名规范标识（Filename Convention）**：
   - **能力定义（Skill）**：`<capability>.skill.md`（例：`video-auto-like.skill.md`）；
   - **配套监听探针（Probe）**：`<capability>.probe.ts`（例：`video-auto-like.probe.ts`，同时兼容识别存量 `*-probe.ts`）；
   - **动态生成站点脚本（Materialized Adapter）**：`<capability>.dyn.<site>.ts`（例：`video-auto-like.dyn.acfun.cn.ts`，在 Git 目录、URL `?file=` 与列表排序中天然聚拢在一起，一眼看出所属能力、动态属性与目标站点）；
   - **用户独立脚本（Standalone）**：保持用户/Agent 指定的常规文件名（例：`shopline-debug.ts`），不加 `.probe.` / `.dyn.` 中缀。
2. **文件内容头部血缘标识（Content Provenance Headers）**：
   - 在 Userscript `==UserScript==` 头部规范化写入（由后台保存工具在物化/创建链路中**程序确定性自动注入/补全**，不依赖大模型记忆）：
     - `// @skill        <capability>.skill.md`：关联所属父级 Skill；
     - `// @magky-role   standalone | probe | materialized`：明确脚本角色（独立创建 / 监听探针 / 动态生成）；
     - `// @magky-source <provenance>`：明确产生来源，支持：
       - `wake:<probe-file>`（由某个监听探针在浏览页面时唤醒动态生成）
       - `slash:/<skill-name>`（由用户手动输入 `/skill-xxx` 为当前站点物化生成）
       - `chat:agent`（由用户对话主动让 Agent 创建的独立脚本或探针）
       - `manual:editor`（由用户在 `/editor` 手动新建）
     - `// @magky-site   <domain>`（动态生成脚本专属）：标记适配的目标主域名（如 `acfun.cn`）。

### R2. Web `/editor` 与插件后台 `Admin` 统一能力套件归类视图

在 Web 端 `/editor` 左侧文件树与插件后台 `Admin -> Scripts` 中统一按三类归组展示：

1. **📦 能力套件（Capabilities）**：
   - 以每个拥有配套脚本（`probe` 或 `materialized`）的 `capability`（如 `video-auto-like`）为一个整体卡片/树节点；
   - 套件内部上半部分固定展示**能力本体**：`[SKILL]` `<capability>.skill.md` + `[监听]` `<capability>.probe.ts`；
   - 套件内部下半部分为**可折叠的「动态生成 (N)」子分组**（默认折叠或按需展开，即使派生 30 个站点也保持清爽），每项带 `[动态 · <site>]` 徽章。
2. **📜 独立脚本（My Scripts）**：
   - 展示所有 `role === 'standalone'` 的用户自有/主动创建脚本（含编辑器新建与对话创建的常规脚本）。
3. **📘 独立技能（Standalone Skills，仅 `/editor` 文件树展示）**：
   - 展示没有任何关联 `probe` / `materialized` 脚本的纯指令型 `.skill.md`。

### R3. 存量制品平滑兼容与识别

- 对当前仓库已存在的存量文件（如 `video-auto-like.skill.md`、`video-auto-like-probe.ts`、`youtube-auto-like.ts`、`bilibili-auto-like.ts`、`acfun-auto-like.ts`），支持基于已有 `@skill`、Skill `triggers.scripts`、探针关联与文件命名特征**自动识别归入 `video-auto-like` 能力套件**，并提供保存/整理时自动补齐头部标签，无需手工删改重来。

### R4. 整套开关联动与「一键端走」（整套连根删除）

1. **套件级总开关（插件端 `Admin -> Scripts`）**：
   - 关闭某个能力套件开关时，一键暂停该套件下的监听脚本与所有动态站点脚本（以及禁用对应 Skill 自动触发）；同时保留对单个站点脚本的独立开关（例如保留 YouTube 开启、单独关闭 Bilibili）。
2. **一键端走（Delete Capability Suite）**：
   - 在 Web `/editor`（能力套件右键/删除按钮）与插件 `Admin -> Scripts`（套件操作项）均支持「**删除整个能力套件**」；
   - 二次确认弹窗清晰列出将一并清理的清单：**`1` 个 Skill + `1` 个监听脚本 + `N` 个动态生成站点脚本 + `M` 条关联的 URL 匹配规则**；
   - 确认后一次性连根删除文件与关联 URL 规则，并同步清空插件规则与模块缓存，零孤儿残留。

---

## 3. 验收标准（Acceptance Criteria）

1. **新物化脚本双标识齐全**：在任意新视频站触发唤醒或 `/video-auto-like` 物化后，生成的文件名自动规范为 `video-auto-like.dyn.<domain>.ts`（或带完整头部标识），打开源码可见 `@skill`、`@magky-role materialized`、`@magky-source`、`@magky-site` 四项血缘注释。
2. **视图归类清晰一致**：在 `/editor` 左侧栏与插件 `Admin -> Scripts` 中，`video-auto-like` 的 Skill、监听脚本与各站点动态脚本聚合在同一能力套件下，动态脚本折叠收纳，与 `shopline-debug.ts` 等独立脚本完全区分。
3. **存量无缝归组**：现有的 `video-auto-like-probe.ts` 与 `youtube / bilibili / acfun-auto-like.ts` 无需重做即可自动聚合显示在 `video-auto-like` 套件下。
4. **一键端走干净彻底**：对某能力套件执行「整套删除」后，其 `.skill.md`、监听 `.ts`、所有动态站点 `.ts` 以及指向这些脚本的所有 URL 规则全部一次性移除。
