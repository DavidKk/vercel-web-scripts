<div align="center">

<img src="../../public/logo.svg" alt="Magky Logo" width="104" height="104" />

# Magky

**Skills de IA proactivos, userscripts TypeScript tipados y Kiki (`⌘J`) para Chrome — respaldados por tu propio servidor de sincronización.**

Resuelve tareas directamente desde la píldora flotante `⌘J` y expándela al panel lateral nativo de Chrome, deja que las **suites proactivas de Skill + sonda** pregunten en la píldora si deseas dar soporte a sitios nuevos (como capítulos inteligentes en YouTube) sin coste de tokens, y sincroniza capacidades entre la **extensión Chrome MV3**, tu **servidor Web Studio**, **GitHub** y agentes **HTTP MCP**.

**Extensión Chrome MV3 primero · Skills proactivos y WebMCP · Studio autoalojable · Código abierto**

<p>
  <a href="https://magky.vercel.app/#extension"><strong>Instalar extensión</strong></a>
  &nbsp;·&nbsp;
  <a href="https://magky.vercel.app"><strong>Probar demo</strong></a>
  &nbsp;·&nbsp;
  <a href="https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fmagky-ai%2Fmagky"><strong>Desplegar servidor en Vercel</strong></a>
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

## ¿Por qué Magky?

Las barras laterales genéricas de IA solo resumen texto de forma pasiva, y los gestores clásicos de userscripts ejecutan JavaScript aislado. Magky pone la **extensión de Chrome en el centro**, uniendo **control por chat**, **activación proactiva mediante Skill + sonda** y **sincronización bidireccional con tu servidor**:

- **Chatea y actúa sobre cualquier página (`⌘J`)** — Invoca a **Kiki** en la píldora flotante Shadow DOM o en el panel lateral nativo de Chrome para inspeccionar el DOM y ejecutar **herramientas WebMCP** (`GME_registerWebMcpTool`).
- **Recordatorio proactivo Skill + sonda (adaptadores con 0 tokens)** — Combina un `*.skill.md` con una sonda ligera (`video-chapter-notes`). Al abrir un sitio nuevo como YouTube, la **píldora flotante de Kiki te pregunta proactivamente si deseas soportar ese sitio**, generando un adaptador TypeScript dedicado que funciona con **0 tokens LLM** en adelante.
- **Extensión autónoma offline o sincronizada con tu servidor** — Funciona sin servidor desde el primer minuto, o conectada a tu servidor **Personal** (lectura/escritura) y **Team Demo** (Docker SQLite o Vercel + Turso + GitHub).

---

## Capacidades principales (Extensión → Skills proactivos → Servidor y Sync)

### 1. Resolución directa en página: Píldora flotante (`⌘J`) → Panel lateral nativo de Chrome

Empieza desde la **píldora flotante (`⌘J` / `Ctrl+J`)** pidiendo a **Kiki** que ejecute **herramientas WebMCP** en vivo (como resaltar regiones de alto crecimiento y exportar la tabla a CSV), y luego expande la sesión al **panel lateral nativo de Chrome** con barra de progreso para modelos locales.

<p><img src="./demos/01-chat-pill-and-sidepanel.gif" alt="Píldora flotante Kiki resolviendo una tarea WebMCP y abriendo el panel lateral de Chrome" width="880" /></p>

### 2. Recordatorio proactivo de soporte: Suite + píldora Kiki (ej. Capítulos inteligentes en YouTube)

Con la suite **`📁 video-chapter-notes`** (`skill.md` + `probe.ts`), al entrar en un vídeo de **YouTube** aún no adaptado, la **píldora flotante de Kiki sugiere proactivamente dar soporte a `youtube.com`**. Al confirmar, Kiki genera `video-chapter-notes.youtube.com.ts` y monta capítulos interactivos junto al reproductor (0 tokens en futuras visitas).

<p><img src="./demos/02-proactive-video-skill-wake.gif" alt="Píldora flotante Kiki sugiriendo soporte en YouTube y generando capítulos inteligentes" width="880" /></p>

### 3. Centro de capacidades en la extensión: Suites agrupadas, interruptores e IDE TS 5.9

Gestiona **Suites de capacidades** (`📁 video-chapter-notes` con `skill.md`, `probe.ts` y `youtube.com.ts`), alterna **Instalación / Activación / Auto-actualización**, protege credenciales en el **Vault AES-256-GCM + TOTP 2FA** y abre cualquier script en el **editor TypeScript 5.9 integrado**.

<p><img src="./demos/03-extension-capabilities-and-editor.gif" alt="Suites de capacidades en Chrome, 3 interruptores de seguridad y editor TS 5.9" width="880" /></p>

### 4. Servidor Web Studio: Gestión centralizada de scripts / Skills y Agente Kiki

El servidor Magky ofrece un **Studio IDE** completo (`/editor`) con el mismo motor CodeMirror 6 + Web Worker TypeScript 5.9 (`GM_*` y `GME_*` incluidos) junto al **Agente Kiki**.

<p><img src="./demos/04-server-studio-scripts-and-skills.gif" alt="Servidor Web Studio IDE — Gestión de scripts, Skills y Agente Kiki" width="880" /></p>

### 5. Sincronización mutua Extensión ⇄ Servidor, GitHub y HTTP MCP remoto

Actualiza scripts y Skills en el **servidor Web** (con sincronización bidireccional **GitHub** en `/settings/git` y **HTTP MCP** `/api/mcp` para **Cursor**, **Claude Code** y **Antigravity**) o envía cambios desde tu extensión **Personal**, recibiendo actualizaciones OTA en Chrome al instante.

<p><img src="./demos/05-bidirectional-extension-server-sync.gif" alt="Sincronización mutua entre servidor Magky, GitHub y extensión Chrome" width="880" /></p>

---

## Paso 1: Instalar la extensión Chrome MV3

1. **Descargar y descomprimir** — Descarga el `.zip` desde [`https://magky.vercel.app/#extension`](https://magky.vercel.app/#extension) (o `pnpm pack:extension`).
2. **Modo de desarrollador** — Abre `chrome://extensions` y activa **Modo de desarrollador**.
3. **Cargar descomprimida** — Selecciona la carpeta descomprimida.
4. **Programar offline o vincular servidor** — Crea scripts locales al instante o conecta `https://magky.vercel.app` / tu servidor en `#servers`.

---

## Paso 2: Autoalojar el servidor compañero (opcional)

```bash
git clone https://github.com/magky-ai/magky.git
cd magky && cp .env.example .env
docker compose up -d --build
```

Abre [http://localhost:7272](http://localhost:7272) (`/setup` en el primer inicio) o despliega en Vercel siguiendo [`.env.example`](../../.env.example).

---

## Documentación y Licencia

- [`.env.example`](../../.env.example) · [Guía IA y HTTP MCP](../../public/docs/scripts-ai-skill.md) · [Guía WebMCP en página](../../public/docs/gme-webmcp-skill.md) · [Esquema OpenAPI Tools](../../public/docs/scripts-function-tools.json)
- Publicado bajo la licencia [MIT License](../../LICENSE).
