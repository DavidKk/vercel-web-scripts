<div align="center">

<img src="../../public/logo.svg" alt="Magky Logo" width="104" height="104" />

# Magky

**Proaktive KI-Skills, typisierte TypeScript-Userscripts & Kiki (`⌘J`) für Chrome — ergänzt durch deinen eigenen Sync-Server.**

Löse Aufgaben direkt auf jeder Webseite über die `⌘J`-Floating-Pill und erweitere nahtlos in das native Chrome-Sidepanel, lass **proaktive Skill- + Probe-Suiten** auf neuen Seiten (z. B. YouTube) über die Pille fragen, ob die Website unterstützt werden soll, und synchronisiere Fähigkeiten zwischen **Chrome-MV3-Erweiterung**, **Web-Studio-Server**, **GitHub** und **HTTP-MCP**-Agenten.

**Chrome-MV3-Erweiterung im Zentrum · Proaktive Skills & WebMCP · Self-Hosted Studio · Open Source**

<p>
  <a href="https://magky.vercel.app/#extension"><strong>Erweiterung installieren</strong></a>
  &nbsp;·&nbsp;
  <a href="https://magky.vercel.app"><strong>Demo testen</strong></a>
  &nbsp;·&nbsp;
  <a href="https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fmagky-ai%2Fmagky"><strong>Server auf Vercel deployen</strong></a>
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

## Warum Magky?

Gewöhnliche Browser-KI-Seitenleisten fassen Texte nur passiv zusammen, während klassische Userscript-Manager statisches JavaScript ohne Agenten-Anbindung ausführen. Magky stellt die **Chrome-Erweiterung in den Mittelpunkt** und verbindet **Chat-Interaktion**, **proaktive Skill- + Probe-Auslösung** und **bidirektionale Server-Synchronisation**:

- **Per Chat jede Webseite steuern (`⌘J`)** — Rufe **Kiki** über die Shadow-DOM-Pille oder das native Chrome-Sidepanel auf, inspiziere das Live-DOM und führe typisierte **WebMCP-Tools** (`GME_registerWebMcpTool`) aus.
- **Proaktive Website-Unterstützung per Skill + Probe (Zero-Token-Adapter)** — Kombiniere ein `*.skill.md`-Playbook mit einem Probe-Skript (`video-chapter-notes`). Beim Besuch einer neuen Video-Seite wie YouTube **fragt die Kiki-Floating-Pill proaktiv, ob die Seite unterstützt werden soll**, und generiert einen dedizierten TypeScript-Adapter für **0 LLM-Tokens** bei allen Folgebesuchen.
- **Offline in der Erweiterung oder synchron mit deinem Server** — Nutze die Erweiterung komplett eigenständig oder verbinde einen **persönlichen** (Lesen/Schreiben) bzw. **Team-Demo**-Server (Docker SQLite oder Vercel + Turso + GitHub).

---

## Kernfunktionen (Erweiterung → Proaktive Skills → Server & Sync)

### 1. Direkte Problemlösung auf der Seite: Floating Pill (`⌘J`) → Natives Chrome-Sidepanel

Starte direkt in der **In-Page Floating Pill (`⌘J` / `Ctrl+J`)**, lass **Kiki** per **WebMCP-Tool** Live-Aufgaben auf der Seite erledigen (z. B. wachstumsstarke Regionen hervorheben & als CSV exportieren) und wechsle nahtlos in das angedockte **Chrome-Sidepanel** inklusive Fortschrittsbalken für lokale Modelle.

<p><img src="./demos/01-chat-pill-and-sidepanel.gif" alt="In-Page-Kiki-Pille löst Live-WebMCP-Aufgabe und öffnet das Chrome-Sidepanel" width="880" /></p>

### 2. Proaktive Website-Erinnerung: Capability Suite + Pill-Wake (z. B. YouTube Smart Video Chapters)

Mit der installierten Suite **`📁 video-chapter-notes`** (`skill.md` + `probe.ts`) erkennt das Probe-Skript beim Öffnen von **YouTube** den noch nicht adaptierten Player und **fragt proaktiv über die Kiki-Floating-Pill, ob `youtube.com` unterstützt werden soll**. Ein Klick auf **Generate** erzeugt `video-chapter-notes.youtube.com.ts` und blendet interaktive Video-Kapitel ein (danach 0 Tokens).

<p><img src="./demos/02-proactive-video-skill-wake.gif" alt="Proaktive Kiki-Pille auf YouTube fragt nach Website-Support und generiert Smart Video Chapters" width="880" /></p>

### 3. Fähigkeitszentrum der Erweiterung: Gruppierte Suiten, aktive Schalter & TS-5.9-Editor

Verwalte gruppierte **Capability Suites** (`📁 video-chapter-notes` aus `skill.md`, `probe.ts` und `youtube.com.ts`), schalte **Installieren / Aktivieren / Auto-Update** explizit um, nutze den lokalen **AES-256-GCM + 2FA-TOTP-Vault** und bearbeite Skripte direkt im integrierten **TypeScript-5.9-Editor**.

<p><img src="./demos/03-extension-capabilities-and-editor.gif" alt="Capability Suites, Sicherheitsschalter & integrierter TS-5.9-Editor" width="880" /></p>

### 4. Backend-Service-Studio: Zentrale Skript- / Skill-Verwaltung & Kiki-Agent

Der begleitende Magky-Webserver bietet eine Vollbild-**Studio-IDE** (`/editor`) mit demselben CodeMirror-6- + TypeScript-5.9-Web-Worker (`GM_*` & `GME_*` integriert) und Co-Editing durch den **Kiki Workspace Agent**.

<p><img src="./demos/04-server-studio-scripts-and-skills.gif" alt="Magky Web-Server Studio-IDE — Skripte, Skills & Kiki-Agent" width="880" /></p>

### 5. Gegenseitiger Sync zwischen Erweiterung ⇄ Server, GitHub & Remote-HTTP-MCP

Aktualisiere Skripte und Skills im **Web-Server** (mit bidirektionalem **GitHub-Sync** unter `/settings/git` sowie **HTTP MCP** `/api/mcp` für **Cursor**, **Claude Code** und **Antigravity**) oder pushe aus deiner **persönlichen** Erweiterung — und ziehe OTA-Updates direkt in Chrome.

<p><img src="./demos/05-bidirectional-extension-server-sync.gif" alt="Gegenseitiger Sync zwischen Magky-Server, GitHub & Chrome-Erweiterung" width="880" /></p>

---

## Schritt 1: Chrome-MV3-Erweiterung installieren

1. **Herunterladen & Entpacken** — Lade die `.zip` von [`https://magky.vercel.app/#extension`](https://magky.vercel.app/#extension) herunter (oder `pnpm pack:extension`).
2. **Entwicklermodus aktivieren** — Öffne `chrome://extensions` und aktiviere den **Entwicklermodus**.
3. **Entpackte Erweiterung laden** — Wähle den entpackten Ordner aus.
4. **Offline starten oder Server koppeln** — Schreibe sofort lokale Skripte oder verbinde `https://magky.vercel.app` bzw. deinen eigenen Server unter `#servers`.

---

## Schritt 2: Begleitenden Sync-Server selbst hosten (optional)

```bash
git clone https://github.com/magky-ai/magky.git
cd magky && cp .env.example .env
docker compose up -d --build
```

Öffne [http://localhost:7272](http://localhost:7272) (beim Erststart `/setup`) oder deploye per 1-Klick auf Vercel (siehe [`.env.example`](../../.env.example)).

---

## Dokumentation & Lizenz

- [`.env.example`](../../.env.example) · [KI- & HTTP-MCP-Guide](../../public/docs/scripts-ai-skill.md) · [In-Page-WebMCP-Guide](../../public/docs/gme-webmcp-skill.md) · [OpenAPI-Tool-Schema](../../public/docs/scripts-function-tools.json)
- Veröffentlicht unter der [MIT-Lizenz](../../LICENSE).
