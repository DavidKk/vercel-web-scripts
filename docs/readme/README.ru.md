<div align="center">

<img src="../../public/logo.svg" alt="Magky Logo" width="104" height="104" />

# Magky

**Проактивные AI Skills, типизированные TypeScript-скрипты и Kiki (`⌘J`) для Chrome — с вашим собственным сервером синхронизации.**

Решайте задачи прямо на странице через плавающую капсулу `⌘J` с переходом в нативную боковую панель Chrome, позволяйте **проактивным пакетам Skill + зонд** предлагать в капсуле поддержку новых сайтов (например, умные главы видео на YouTube) с нулевым расходом токенов, и синхронизируйте возможности между **расширением Chrome MV3**, **сервером Web Studio**, **GitHub** и агентами **HTTP MCP**.

**Расширение Chrome MV3 в центре · Проактивные Skills и WebMCP · Self-Hosted Studio · Open Source**

<p>
  <a href="https://magky.vercel.app/#extension"><strong>Установить расширение</strong></a>
  &nbsp;·&nbsp;
  <a href="https://magky.vercel.app"><strong>Попробовать демо</strong></a>
  &nbsp;·&nbsp;
  <a href="https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fmagky-ai%2Fmagky"><strong>Развернуть сервер на Vercel</strong></a>
</p>

<p>
  <a href="../../README.md">English</a> · <a href="./README.zh-CN.md">简体中文</a> · <a href="./README.zh-TW.md">繁體中文</a> · <a href="./README.ja.md">日本語</a> · <a href="./README.ko.md">한국어</a> · <a href="./README.fr.md">Français</a> · <a href="./README.de.md">Deutsch</a> · <a href="./README.es.md">Español</a> · <a href="./README.pt-BR.md">Português (Brasil)</a> · <a href="./README.ru.md">Русский</a>
</p>

<p>
  <a href="https://github.com/magky-ai/magky/actions/workflows/coverage.workflow.yml"><img src="https://github.com/magky-ai/magky/actions/workflows/coverage.workflow.yml/badge.svg" alt="CI Status" /></a>
  <a href="../../LICENSE"><img src="https://img.shields.io/badge/license-MIT-3B82F6?style=flat-square" alt="MIT License" /></a>
  <a href="../../extension/README.md"><img src="https://img.shields.io/badge/Chrome-MV3-06B6D4?style=flat-square&logo=googlechrome&logoColor=white" alt="Chrome MV3" /></a>
  <a href="https://www.typescriptlang.org/"><img src="https://img.shields.io/badge/TypeScript-5.9-2563EB?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript 5.9" /></a>
</p>

</div>

---

## Почему Magky?

Обычные ИИ-панели лишь пассивно пересказывают текст страницы, а классические менеджеры скриптов запускают изолированный JavaScript. Magky построен **вокруг браузерного расширения**, объединяя **живой чат-контроль**, **проактивный запуск Skill + зонд** и **двустороннюю синхронизацию с сервером**:

- **Чат и действия прямо на странице (`⌘J`)** — Вызывайте **Kiki** через плавающую Shadow DOM-капсулу или нативную боковую панель Chrome для анализа живого DOM и запуска **инструментов WebMCP** (`GME_registerWebMcpTool`).
- **Проактивное предложение поддержки сайта Skill + зонд (0 токенов на повторных визитах)** — Объедините `*.skill.md` с лёгким зондом (`video-chapter-notes`). При открытии нового сайта вроде YouTube **плавающая капсула Kiki проактивно спросит, нужно ли поддержать этот сайт**, и создаст готовый TypeScript-адаптер без расхода LLM-токенов в будущем.
- **Автономная работа в расширении или синхронизация с сервером** — Пишите скрипты офлайн сразу после установки либо подключите **Личный** (чтение/запись) и **Team Demo** сервер (Docker SQLite или Vercel + Turso + GitHub).

---

## Ключевые возможности (Расширение → Проактивные Skills → Сервер и Синхронизация)

### 1. Решение задач прямо на странице: капсула (`⌘J`) → нативная боковая панель Chrome

Начните прямо в **плавающей капсуле (`⌘J` / `Ctrl+J`)**: попросите **Kiki** выполнить **WebMCP-инструмент** на странице (выделить быстрорастущие регионы и экспортировать таблицу в CSV), а затем одним кликом разверните диалог в **нативную боковую панель Chrome** со шкалой прогресса локальных моделей.

<p><img src="./demos/01-chat-pill-and-sidepanel.gif" alt="Плавающая капсула Kiki решает задачу WebMCP и открывает боковую панель Chrome" width="880" /></p>

### 2. Проактивное напоминание о поддержке сайта: пакет + капсула Kiki (напр., умные главы на YouTube)

Установите пакет **`📁 video-chapter-notes`** (`skill.md` + `probe.ts`): при входе на ещё не адаптированную страницу **YouTube** зонд мгновенно покажет **проактивное уведомление над капсулой Kiki с предложением поддержать `youtube.com`**. После подтверждения Kiki сгенерирует `video-chapter-notes.youtube.com.ts` и встроит панель умных видеоглав (далее 0 токенов).

<p><img src="./demos/02-proactive-video-skill-wake.gif" alt="Проактивное предложение капсулы Kiki на YouTube и автогенерация умных видеоглав" width="880" /></p>

### 3. Центр возможностей расширения: пакеты, живые переключатели и встроенная TS 5.9 IDE

Управляйте пакетами **`📁 video-chapter-notes`** (`skill.md` + `probe.ts` + `youtube.com.ts`), переключайте **Установка / Включение / Автообновление**, храните секреты в локальном **AES-256-GCM + 2FA TOTP Vault** и редактируйте код прямо во встроенном **редакторе TypeScript 5.9**.

<p><img src="./demos/03-extension-capabilities-and-editor.gif" alt="Пакеты возможностей в Chrome, переключатели безопасности и редактор TS 5.9" width="880" /></p>

### 4. Серверная студия Web Studio: управление скриптами / Skills и агент Kiki

Сервер Magky предоставляет полноэкранную **Studio IDE** (`/editor`) на том же движке CodeMirror 6 + TypeScript 5.9 Web Worker (с типами `GM_*` и `GME_*`) и совместным редактированием с **агентом Kiki**.

<p><img src="./demos/04-server-studio-scripts-and-skills.gif" alt="Серверная Web Studio IDE — управление скриптами, Skills и агент Kiki" width="880" /></p>

### 5. Взаимная синхронизация Расширение ⇄ Сервер, GitHub и удалённый HTTP MCP

Обновляйте скрипты и Skills на **веб-сервере** (с двусторонней синхронизацией **GitHub** в `/settings/git` и доступом по **HTTP MCP** `/api/mcp` из **Cursor**, **Claude Code**, **Antigravity**) либо отправляйте их из **Личного** расширения и мгновенно получайте OTA-обновления в Chrome.

<p><img src="./demos/05-bidirectional-extension-server-sync.gif" alt="Взаимная синхронизация между сервером Magky, GitHub и расширением Chrome" width="880" /></p>

---

## Шаг 1: Установка расширения Chrome MV3

1. **Скачайте и распакуйте** — Загрузите `.zip` с [`https://magky.vercel.app/#extension`](https://magky.vercel.app/#extension) (или выполните `pnpm pack:extension`).
2. **Режим разработчика** — Откройте `chrome://extensions` и включите **Режим разработчика**.
3. **Загрузить распакованное расширение** — Выберите распакованную папку.
4. **Работайте офлайн или подключите сервер** — Создавайте локальные скрипты сразу либо подключите `https://magky.vercel.app` / свой сервер во вкладке `#servers`.

---

## Шаг 2: Развёртывание сервера синхронизации (опционально)

```bash
git clone https://github.com/magky-ai/magky.git
cd magky && cp .env.example .env
docker compose up -d --build
```

Откройте [http://localhost:7272](http://localhost:7272) (`/setup` при первом запуске) либо разверните на Vercel по шаблону [`.env.example`](../../.env.example).

---

## Документация и Лицензия

- [`.env.example`](../../.env.example) · [Руководство по ИИ и HTTP MCP](../../public/docs/scripts-ai-skill.md) · [Гайд по WebMCP на странице](../../public/docs/gme-webmcp-skill.md) · [Схема OpenAPI Tools](../../public/docs/scripts-function-tools.json)
- Распространяется под лицензией [MIT License](../../LICENSE).
