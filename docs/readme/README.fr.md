<div align="center">

<img src="../../public/logo.svg" alt="Magky Logo" width="104" height="104" />

# Magky

**Skills IA proactifs, userscripts TypeScript typés & Kiki (`⌘J`) pour Chrome — adossés à votre serveur de synchronisation.**

Discutez avec **Kiki** sur n’importe quelle page dès la pilule flottante `⌘J` puis déployez le panneau latéral natif de Chrome, laissez vos **suites Skill + sonde proactives** proposer via la pilule de prendre en charge un nouveau site (ex. chapitres vidéo intelligents sur YouTube) à zéro jeton, et synchronisez tout entre l’**extension Chrome MV3**, votre **serveur Web Studio**, **GitHub** et vos agents **HTTP MCP**.

**Extension Chrome MV3 d’abord · Skills proactifs & WebMCP · Studio auto-hébergé · Open Source**

<p>
  <a href="https://magky.vercel.app/#extension"><strong>Installer l’extension</strong></a>
  &nbsp;·&nbsp;
  <a href="https://magky.vercel.app"><strong>Essayer la démo</strong></a>
  &nbsp;·&nbsp;
  <a href="https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fmagky-ai%2Fmagky"><strong>Déployer sur Vercel</strong></a>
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

## Pourquoi Magky ?

Les barres latérales IA classiques se contentent de résumer passivement du texte, tandis que les gestionnaires d’userscripts traditionnels exécutent du JavaScript isolé. Conçu **autour de l’extension Chrome**, Magky relie **le dialogue naturel en page**, **le déclenchement proactif Skill + sonde** et **la synchronisation bidirectionnelle avec votre serveur** :

- **Pilotez n’importe quelle page par le chat (`⌘J`)** — Appelez **Kiki** via la pilule flottante Shadow DOM ou le panneau latéral natif de Chrome pour inspecter le DOM et appeler les **outils WebMCP** (`GME_registerWebMcpTool`) exposés par vos scripts.
- **Rappel proactif Skill + sonde (adaptateurs dédiés à 0 jeton LLM)** — Associez un playbook `*.skill.md` à une sonde légère (`video-chapter-notes`). Sur un nouveau site vidéo comme YouTube, la **pilule flottante Kiki vous demande proactivement s’il faut prendre en charge ce site** ; après confirmation, Kiki génère l’adaptateur TypeScript dédié qui tourne ensuite sans aucun jeton.
- **Autonome hors ligne ou synchronisé avec votre serveur** — Utilisez l’extension seule hors ligne ou reliez un serveur **Personnel** (lecture/écriture) et **Team Demo** (catalogue partagé en lecture seule) propulsé par Docker SQLite ou Vercel + Turso + GitHub.

---

## Fonctionnalités clés (Extension → Skills proactifs → Serveur & Synchro)

### 1. Résolution directe en page : Pilule flottante (`⌘J`) → Panneau latéral natif Chrome

Commencez directement depuis la **pilule flottante (`⌘J` / `Ctrl+J`)** pour demander à **Kiki** d’exécuter un **outil WebMCP** sur la page (mise en évidence des régions à forte croissance et export CSV), puis déployez la conversation dans le **panneau latéral natif Chrome** avec barre de progression pour les modèles locaux.

<p><img src="./demos/01-chat-pill-and-sidepanel.gif" alt="Pilule flottante Kiki résolvant une tâche WebMCP puis ouverture du panneau latéral Chrome" width="880" /></p>

### 2. Rappel proactif de prise en charge : Suite + pilule Kiki (ex. Chapitres vidéo intelligents sur YouTube)

Avec la suite **`📁 video-chapter-notes`** (`skill.md` + `probe.ts`), dès que vous ouvrez une vidéo **YouTube** non encore adaptée, la **pilule flottante Kiki propose proactivement de prendre en charge `youtube.com`**. Un clic sur **Generate** crée `video-chapter-notes.youtube.com.ts` et affiche les chapitres intelligents à côté du lecteur (0 jeton ensuite).

<p><img src="./demos/02-proactive-video-skill-wake.gif" alt="Rappel proactif de la pilule Kiki sur YouTube et génération des chapitres vidéo intelligents" width="880" /></p>

### 3. Centre de capacités de l’extension : Suites groupées, interrupteurs actifs & IDE TS 5.9 intégré

Gérez vos **suites de capacités** (`📁 video-chapter-notes` regroupant `skill.md`, `probe.ts` et `youtube.com.ts`), basculez explicitement **Installation / Activation / Mise à jour auto**, protégez vos secrets dans le **Vault AES-256-GCM + TOTP 2FA** et ouvrez l’**éditeur TypeScript 5.9 intégré** directement dans l’extension.

<p><img src="./demos/03-extension-capabilities-and-editor.gif" alt="Suites de capacités Chrome, interrupteurs de sécurité et éditeur TS 5.9 intégré" width="880" /></p>

### 4. Serveur Web Studio : Gestion centralisée des scripts / Skills & Agent Kiki

Le serveur Magky offre un **Studio IDE** plein écran (`/editor`) partageant le même moteur CodeMirror 6 + Web Worker TypeScript 5.9 (`GM_*` et `GME_*` inclus) pour orchestrer scripts, `*.skill.md`, règles d’URL et canaux IA chiffrés avec l’**Agent Kiki**.

<p><img src="./demos/04-server-studio-scripts-and-skills.gif" alt="Serveur Web Studio IDE — Gestion des scripts, Skills et co-édition Kiki" width="880" /></p>

### 5. Synchronisation mutuelle Extension ⇄ Serveur, GitHub & HTTP MCP distant

Publiez ou modifiez des scripts et Skills sur le **serveur Web** (synchronisé en OAuth bidirectionnel avec **GitHub** dans `/settings/git` et ouvert à **Cursor / Claude Code / Antigravity** via **HTTP MCP** `/api/mcp`), ou poussez depuis une extension **Personnelle**, puis récupérez les mises à jour OTA dans Chrome en un clic.

<p><img src="./demos/05-bidirectional-extension-server-sync.gif" alt="Synchronisation mutuelle entre serveur Magky, GitHub et extension Chrome" width="880" /></p>

---

## Étape 1 : Installer l’extension Chrome MV3

1. **Télécharger & décompresser** — Récupérez le `.zip` sur [`https://magky.vercel.app/#extension`](https://magky.vercel.app/#extension) (ou `pnpm pack:extension`).
2. **Mode développeur** — Ouvrez `chrome://extensions` et activez le **Mode développeur**.
3. **Charger l’extension non empaquetée** — Sélectionnez le dossier extrait.
4. **Coder hors ligne ou relier un serveur** — Créez vos scripts locaux immédiatement ou connectez `https://magky.vercel.app` / votre serveur dans `#servers`.

---

## Étape 2 : Auto-héberger le serveur compagnon (optionnel)

```bash
git clone https://github.com/magky-ai/magky.git
cd magky && cp .env.example .env
docker compose up -d --build
```

Ouvrez [http://localhost:7272](http://localhost:7272) (`/setup` au premier lancement) ou déployez sur Vercel en suivant [`.env.example`](../../.env.example).

---

## Documentation & Licence

- [Modèle `.env.example`](../../.env.example) · [Guide IA & HTTP MCP](../../public/docs/scripts-ai-skill.md) · [Guide WebMCP en page](../../public/docs/gme-webmcp-skill.md) · [Schéma OpenAPI Tools](../../public/docs/scripts-function-tools.json)
- Distribué sous licence [MIT License](../../LICENSE).
