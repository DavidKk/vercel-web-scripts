<div align="center">

<img src="../../public/logo.svg" alt="Magky Logo" width="104" height="104" />

# Magky

**Chrome 拡張を核としたプロアクティブ AI Skill・TypeScript スクリプト・精霊 Kiki（`⌘J`）— 双方向同期サーバー対応。**

任意の Web ページで `⌘J`（`Ctrl+J`）を押してフローティングピルから直接タスクを実行し、そのまま Chrome ネイティブサイドパネルへ展開。**プロアクティブ Skill + プローブ**が未対応サイト（YouTube 動画ページなど）でピル上に「このサイトに対応しますか？」と提案してゼロトークンの専用スクリプトを自動生成し、**Chrome MV3 拡張**・**Web Studio サーバー**・**GitHub**・外部 **HTTP MCP** エージェント間で双方向同期します。

**Chrome MV3 拡張ファースト · プロアクティブ Skill & WebMCP · セルフホスト Studio · オープンソース**

<p>
  <a href="https://magky.vercel.app/#extension"><strong>拡張機能をインストール</strong></a>
  &nbsp;·&nbsp;
  <a href="https://magky.vercel.app"><strong>デモを試す</strong></a>
  &nbsp;·&nbsp;
  <a href="https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fmagky-ai%2Fmagky"><strong>Vercel にサーバーをデプロイ</strong></a>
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

## なぜ Magky なのか？

一般的な AI サイドバーはページ本文を受動的に要約するだけで、従来のユーザースクリプト管理拡張は静的な JS を実行するだけです。Magky は **拡張機能ファースト** の設計により、**自然言語チャット操作**・**Skill + プローブによる能動的トリガー**・**バックエンド同期**をひとつのループに統合します：

- **チャットで即座にページ操作（`⌘J`）** — Shadow DOM フローティングピルまたは Chrome ネイティブサイドパネルから **Kiki** を呼び出し、ライブ DOM 解析や型付き **WebMCP ツール**（`GME_registerWebMcpTool`）を実行。
- **プロアクティブ Skill + プローブ提案（0 トークンのサイト専用アダプタ生成）** — `*.skill.md` と軽量プローブ（例：スマート動画チャプター `video-chapter-notes`）を組み合わせ、YouTube などの未対応サイトを開くと **Kiki フローティングピルが「このサイトをサポートしますか？」と能動的に通知**。承認すると専用 TypeScript スクリプトを生成し、次回以降は **LLM トークン消費ゼロ** で動作します。
- **拡張単体でも、セルフホスト同期サーバーと連携しても動作** — サーバーなしでも拡張内蔵 IDE で即利用可能。Docker ローカル SQLite や Vercel + Turso + GitHub サーバーと接続すれば、複数端末・外部 MCP エージェントと双方向同期できます。

---

## コア機能（拡張インタラクション → プロアクティブ起動 → サーバー管理・双方向同期）

### 1. チャット対話ファースト：フローティングピル（`⌘J`）で即解決 → Chrome ネイティブサイドパネルへ展開

ページ上の **フローティングピル（`⌘J` / `Ctrl+J`）** から直接 **Kiki** に指示を出して **WebMCP ツール**を実行（高成長リージョンのハイライト＆CSV エクスポートなど）し、ワンクリックで右側の **Chrome ネイティブサイドパネル** へシームレスに展開できます。ローカルモデル起動時は**進捗バー**を表示します。

<p><img src="./demos/01-chat-pill-and-sidepanel.gif" alt="ページ内 Kiki フローティングピルでのタスク解決から Chrome ネイティブサイドパネル展開まで" width="880" /></p>

### 2. プロアクティブなサイト対応提案：ケイパビリティスイート + ピル通知（例：YouTube スマート動画チャプター）

`skill.md` と `probe.ts` から成る **`📁 video-chapter-notes` スイート**を導入すると、未対応の **YouTube** 動画ページを開いた瞬間に **Kiki フローティングピルが「このサイトに対応しますか？」とプロアクティブにリマインド**。承認するだけで `video-chapter-notes.youtube.com.ts` を自動生成し、動画横にスマートチャプターパネルをマウントします（次回以降は 0 トークン）。

<p><img src="./demos/02-proactive-video-skill-wake.gif" alt="YouTube 訪問時の Kiki フローティングピルによるプロアクティブ通知とスマートチャプター自動生成" width="880" /></p>

### 3. 拡張機能ケイパビリティセンター：スイート管理・安全スイッチ操作・内蔵 TS 5.9 IDE

Chrome 拡張管理画面（`admin.html`）で **`📁 video-chapter-notes` ケイパビリティスイート**（`skill.md` + `probe.ts` + `youtube.com.ts`）を一元管理。明示的な **インストール / 有効 / 自動更新** スイッチを切り替えたり、内蔵 **TypeScript 5.9 エディタ**を開いてその場でコード編集でき、ローカル **AES-256-GCM + 2FA TOTP Vault** も備えています。

<p><img src="./demos/03-extension-capabilities-and-editor.gif" alt="Chrome 拡張ケイパビリティスイート・3 段階安全スイッチ・内蔵 TS 5.9 エディタ" width="880" /></p>

### 4. バックエンド Studio サーバー：スクリプト / Skill 一元管理と Kiki エージェント

Web サーバー側の **Studio IDE**（`/editor`）は拡張と同一の CodeMirror 6 + TypeScript 5.9 Web Worker（`GM_*` / `GME_*` 型定義内蔵）を提供。**Kiki ワークスペースエージェント**と並走してスクリプト・`*.skill.md`・URL ルール・暗号化 AI チャネルを集中管理できます。

<p><img src="./demos/04-server-studio-scripts-and-skills.gif" alt="バックエンド Web Studio IDE — スクリプト・Skill 管理と Kiki 共同編集" width="880" /></p>

### 5. 拡張 ⇄ サーバー ⇄ GitHub / HTTP MCP の双方向リアルタイム同期

**Web サーバー**で公開・更新したスクリプトや Skill（`/settings/git` の **GitHub 双方向同期** や **Cursor / Claude Code / Antigravity** 向け **HTTP MCP** `/api/mcp` 連携を含む）を、**Chrome 拡張**側へ即座に OTA 同期して明示的に有効化できます。個人サーバー接続時は拡張側からサーバーへの保存も可能です。

<p><img src="./demos/05-bidirectional-extension-server-sync.gif" alt="Magky サーバー・GitHub リポジトリ・Chrome 拡張間の双方向同期" width="880" /></p>

---

## ステップ 1：Chrome MV3 拡張機能のインストール

1. **ダウンロード＆解凍** — [`https://magky.vercel.app/#extension`](https://magky.vercel.app/#extension) から最新 `.zip` を取得（または `pnpm pack:extension`）して展開します。
2. **デベロッパーモードを ON** — `chrome://extensions` を開き、右上の**デベロッパーモード**を有効にします。
3. **パッケージ化されていない拡張機能を読み込む** — 展開したフォルダを選択します。
4. **すぐ使う / サーバー連携** — オフラインでそのままローカル作成するか、`#servers` で公式デモ `https://magky.vercel.app` や自前サーバーに接続します。

---

## ステップ 2：同期サーバーのセルフホスト（任意）

```bash
git clone https://github.com/magky-ai/magky.git
cd magky && cp .env.example .env
docker compose up -d --build
```

[http://localhost:7272](http://localhost:7272)（初回 `/setup`）を開いて初期化するか、Vercel へワンクリックデプロイ（[`.env.example`](../../.env.example) 参照）できます。

---

## ドキュメント & ライセンス

- [`.env.example`](../../.env.example) · [AI & HTTP MCP ガイド](../../public/docs/scripts-ai-skill.md) · [ページ内 WebMCP ガイド](../../public/docs/gme-webmcp-skill.md) · [OpenAPI Tools スキーマ](../../public/docs/scripts-function-tools.json)
- [MIT License](../../LICENSE) のもとで公開されています。
