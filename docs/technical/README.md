# 技术文档目录（technical）

本目录存放 `Magky` 的技术设计方案与实现契约，按 **需求 PRD（`requirements/`）→ 技术方案（`technical/`）→ 任务拆解（`tasks/`）** 三层组织。全局模块地图见 [`../architecture/developer-handbook.md`](../architecture/developer-handbook.md)。

## 文档元数据约定

新建及本次实际修改的技术文档建议在文首包含：

- `状态`：草案 / 待评审 / 可实施 / 实施中 / 部分实现 / 已实现 / 已废弃 / 已取代
- `版本`：`YYYY-MM-DD`
- `需求` 或 `关联`：指向上游 `../requirements/<主题>.md` 或相关技术方案
- `范围`：明确负责与不负责的模块边界

## 维护与冷藏原则

- 日常开发仅查阅与修改**当前任务直接相关**的技术方案，不批量扫描或补齐未触达的历史文档。
- 新主题采用 kebab-case 同名主干（`docs/technical/<主题>.md`）；存量文档保留既有文件名与交叉链接。
