---
name: ai
description: Project architecture and engineering standards live in docs/architecture/; read docs/architecture/developer-handbook.md before substantial architectural work.
---

# Project Architecture & Docs (`docs/`)

## Read First (Minimal — Do Not Preload Cold Docs)

1. `docs/architecture/developer-handbook.md` — System topology, task-to-doc routing, and hard invariants
2. `docs/architecture/engineering-standards.md` — File size, preflight border rules, zero native form controls
3. `docs/architecture/ui-interaction-standards.md` — Form control parity, toggles, and tooltip conventions

## By Task Type

| Task                                   | Read                                                                                                            |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Extension (admin, popup, inject, logs) | `docs/architecture/extension-shell.yaml`, `docs/technical/extension-injection-policy.md`, `extension/README.md` |
| In-page Kiki Pill / Side Panel / Agent | `docs/technical/in-page-agent-pill.md`, `docs/technical/background-agent-runtime.md`                            |
| Proactive Skills & Capability Suites   | `docs/technical/script-small-model-runtime.md`, `docs/technical/capability-suite-grouping.md`                   |
| Preset OTA / Module Split              | `docs/architecture/modules-registry.yaml`, `docs/technical/runtime-modularization.md`                           |
| Major Feature / Refactor               | `docs/runbooks/requirements-audit.md` → `docs/runbooks/module-development.md` (follow `$magky-docs` skill)      |

## Code Quality Skills (Sibling `.agents/skills/`)

After modifying code, follow `.agents/skills/code-quality-check/SKILL.md` (`pnpm format && pnpm lint && pnpm typecheck`), `.agents/skills/typescript-export-standards/SKILL.md`, `.agents/skills/typescript-jsdoc-standards/SKILL.md`, and `.agents/skills/test-naming-standards/SKILL.md`.
