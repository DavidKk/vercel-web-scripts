<div align="center">

<img src="../../public/logo.svg" alt="Magky Logo" width="104" height="104" />

# Magky

**Skills de IA proativos, userscripts TypeScript tipados e a Kiki (`⌘J`) para Chrome — com servidor próprio de sincronização.**

Resolva tarefas diretamente pela pílula flutuante `⌘J` e expanda para o painel lateral nativo do Chrome, deixe **suítes proativas de Skill + sonda** perguntarem na pílula se deseja dar suporte a novos sites (como capítulos inteligentes no YouTube) sem custo de tokens, e sincronize tudo entre a **extensão Chrome MV3**, seu **servidor Web Studio**, **GitHub** e agentes **HTTP MCP**.

**Extensão Chrome MV3 em primeiro lugar · Skills proativos & WebMCP · Studio auto-hospedável · Open Source**

<p>
  <a href="https://magky.vercel.app/#extension"><strong>Instalar extensão</strong></a>
  &nbsp;·&nbsp;
  <a href="https://magky.vercel.app"><strong>Testar demo</strong></a>
  &nbsp;·&nbsp;
  <a href="https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fmagky-ai%2Fmagky"><strong>Deploy do servidor na Vercel</strong></a>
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

## Por que o Magky?

Barras laterais comuns de IA apenas resumem textos passivamente, e gerenciadores tradicionais de userscripts rodam JavaScript isolado. O Magky é construído **com foco na extensão do Chrome**, unindo **interação por chat**, **acionamento proativo via Skill + sonda** e **sincronização bidirecional com seu servidor**:

- **Converse e aja em qualquer página (`⌘J`)** — Chame a **Kiki** na pílula flutuante Shadow DOM ou no painel lateral nativo do Chrome para inspecionar o DOM ao vivo e acionar **ferramentas WebMCP** (`GME_registerWebMcpTool`).
- **Lembrete proativo Skill + sonda (adaptadores dedicados com 0 tokens)** — Combine um `*.skill.md` com uma sonda leve (`video-chapter-notes`). Ao entrar em um site novo como o YouTube, a **pílula flutuante da Kiki pergunta proativamente se você quer suportar o site**, gerando um adaptador TypeScript dedicado que roda com **0 tokens LLM** nas próximas visitas.
- **Autônomo offline ou sincronizado com seu servidor** — Use a extensão offline imediatamente ou conecte seu servidor **Pessoal** (leitura/escrita) e **Team Demo** (Docker SQLite ou Vercel + Turso + GitHub).

---

## Recursos principais (Extensão → Skills proativos → Servidor e Sync)

### 1. Resolução direta na página: Pílula flutuante (`⌘J`) → Painel lateral nativo do Chrome

Comece direto pela **pílula flutuante (`⌘J` / `Ctrl+J`)** pedindo para a **Kiki** executar **ferramentas WebMCP** na página (como destacar regiões de alto crescimento e exportar a tabela em CSV), e depois expanda para o **painel lateral nativo do Chrome** com barra de progresso para modelos locais.

<p><img src="./demos/01-chat-pill-and-sidepanel.gif" alt="Pílula flutuante Kiki resolvendo tarefa WebMCP e abrindo o painel lateral do Chrome" width="880" /></p>

### 2. Lembrete proativo de suporte: Suíte + pílula Kiki (ex.: Capítulos inteligentes no YouTube)

Com a suíte **`📁 video-chapter-notes`** (`skill.md` + `probe.ts`), ao abrir um vídeo do **YouTube** ainda não adaptado, a **pílula flutuante da Kiki sugere proativamente dar suporte a `youtube.com`**. Ao confirmar, a Kiki gera `video-chapter-notes.youtube.com.ts` e exibe capítulos interativos ao lado do player (0 tokens nas próximas visitas).

<p><img src="./demos/02-proactive-video-skill-wake.gif" alt="Pílula flutuante Kiki sugerindo suporte no YouTube e gerando capítulos inteligentes" width="880" /></p>

### 3. Central de capacidades da extensão: Suítes agrupadas, chaves interativas e IDE TS 5.9

Gerencie **Suítes de capacidades** (`📁 video-chapter-notes` unindo `skill.md`, `probe.ts` e `youtube.com.ts`), alterne **Instalar / Ativar / Atualização automática**, proteja segredos no **Vault AES-256-GCM + TOTP 2FA** e edite qualquer script no **editor TypeScript 5.9 embutido**.

<p><img src="./demos/03-extension-capabilities-and-editor.gif" alt="Suítes de capacidades no Chrome, chaves de segurança e editor TS 5.9" width="880" /></p>

### 4. Servidor Web Studio: Gestão centralizada de scripts / Skills e Agente Kiki

O servidor Magky oferece um **Studio IDE** completo (`/editor`) com o mesmo CodeMirror 6 + Web Worker TypeScript 5.9 (`GM_*` e `GME_*` inclusos) e coedição com o **Agente Kiki**.

<p><img src="./demos/04-server-studio-scripts-and-skills.gif" alt="Servidor Web Studio IDE — Scripts, Skills e coedição com a Kiki" width="880" /></p>

### 5. Sincronização mútua Extensão ⇄ Servidor, GitHub e HTTP MCP remoto

Publique ou edite scripts e Skills no **servidor Web** (com sincronização bidirecional **GitHub** em `/settings/git` e **HTTP MCP** `/api/mcp` para **Cursor**, **Claude Code** e **Antigravity**) ou envie da sua extensão **Pessoal**, recebendo atualizações OTA no Chrome em um clique.

<p><img src="./demos/05-bidirectional-extension-server-sync.gif" alt="Sincronização mútua entre servidor Magky, GitHub e extensão Chrome" width="880" /></p>

---

## Passo 1: Instalar a extensão Chrome MV3

1. **Baixar e extrair** — Baixe o `.zip` em [`https://magky.vercel.app/#extension`](https://magky.vercel.app/#extension) (ou `pnpm pack:extension`).
2. **Modo do desenvolvedor** — Abra `chrome://extensions` e ative o **Modo do desenvolvedor**.
3. **Carregar sem compactação** — Selecione a pasta extraída.
4. **Criar offline ou conectar servidor** — Crie scripts locais na hora ou conecte `https://magky.vercel.app` / seu servidor em `#servers`.

---

## Passo 2: Auto-hospedar o servidor companheiro (opcional)

```bash
git clone https://github.com/magky-ai/magky.git
cd magky && cp .env.example .env
docker compose up -d --build
```

Acesse [http://localhost:7272](http://localhost:7272) (`/setup` na primeira vez) ou faça deploy na Vercel seguindo [`.env.example`](../../.env.example).

---

## Documentação e Licença

- [`.env.example`](../../.env.example) · [Guia de IA e HTTP MCP](../../public/docs/scripts-ai-skill.md) · [Guia WebMCP na página](../../public/docs/gme-webmcp-skill.md) · [Schema OpenAPI Tools](../../public/docs/scripts-function-tools.json)
- Licenciado sob a [MIT License](../../LICENSE).
