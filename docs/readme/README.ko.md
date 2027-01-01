<div align="center">

<img src="../../public/logo.svg" alt="Magky Logo" width="104" height="104" />

# Magky

**Chrome 확장 프로그램 중심의 능동형 AI Skill, TypeScript 유저스크립트 & 정령 Kiki(`⌘J`) — 양방향 동기화 서버 지원.**

어떤 웹페이지에서든 `⌘J`(`Ctrl+J`) 플로팅 필에서 바로 문제를 해결하고 Chrome 네이티브 사이드패널로 확장하세요. **능동형 Skill + 프로브 스크립트**가 새 사이트(예: YouTube) 방문 시 플로팅 필 알림으로 사이트 지원 여부를 먼저 제안해 제로 토큰 전용 스크립트를 자동 생성하며, **Chrome MV3 확장**, **Web Studio 서버**, **GitHub**, 외부 **HTTP MCP** 에이전트 간 양방향 동기화를 제공합니다.

**Chrome MV3 확장 우선 · 능동형 Skill & WebMCP · 셀프 호스팅 Studio · 오픈소스**

<p>
  <a href="https://magky.vercel.app/#extension"><strong>확장 프로그램 설치</strong></a>
  &nbsp;·&nbsp;
  <a href="https://magky.vercel.app"><strong>데모 워크스페이스 체험</strong></a>
  &nbsp;·&nbsp;
  <a href="https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fmagky-ai%2Fmagky"><strong>Vercel에 서버 배포</strong></a>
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

## 왜 Magky인가요?

일반 브라우저 AI 사이드바는 텍스트 요약에만 머물고, 기존 유저스크립트 관리자는 정적 JS만 실행합니다. Magky는 **확장 프로그램 우선(Extension-first)** 아키텍처로 **자연어 채팅 제어**, **능동형 Skill + 프로브 감지**, **백엔드 양방향 동기화**를 하나로 묶습니다:

- **채팅으로 즉시 웹페이지 조작 (`⌘J`)** — 인페이지 플로팅 필 또는 Chrome 네이티브 사이드패널에서 **Kiki**를 호출해 실시간 DOM을 읽고 스크립트가 등록한 **WebMCP 도구**(`GME_registerWebMcpTool`)를 실행합니다.
- **능동형 Skill + 프로브 사이트 지원 알림 (0 토큰 사이트 어댑터 생성)** — `*.skill.md`와 가벼운 프로브(예: 스마트 영상 챕터 `video-chapter-notes`)가 YouTube 같은 미지원 사이트를 만나면 **Kiki 플로팅 필에서 해당 사이트 지원 여부를 능동적으로 제안**하고, 승인 즉시 전용 TypeScript 스크립트를 생성해 이후 방문부터 **LLM 토큰 소모 0**으로 동작합니다.
- **확장 단독 오프라인 실행부터 서버 양방향 동기화까지** — 서버 없이도 확장 내장 IDE에서 즉시 코딩 가능하며, 로컬 Docker SQLite 또는 Vercel + Turso + GitHub 서버와 연결해 자산을 양방향 동기화할 수 있습니다.

---

## 핵심 기능 (확장 채팅 → 능동형 감지 → 서버 관리 및 양방향 동기화)

### 1. 채팅 인터랙션 우선: 인페이지 플로팅 필(`⌘J`) 문제 해결 → Chrome 네이티브 사이드패널 확장

페이지 위 **인페이지 플로팅 필(`⌘J` / `Ctrl+J`)**에서 바로 **Kiki**에게 요청해 **WebMCP 도구**로 실시간 작업(고성장 지역 하이라이트 및 CSV 내보내기 등)을 처리한 뒤, 원클릭으로 우측 **Chrome 네이티브 사이드패널**로 매끄럽게 확장할 수 있습니다. 로컬 모델 구동 시 **진행률 바**를 제공합니다.

<p><img src="./demos/01-chat-pill-and-sidepanel.gif" alt="인페이지 Kiki 플로팅 필 실시간 문제 해결 및 Chrome 네이티브 사이드패널 확장" width="880" /></p>

### 2. 능동형 사이트 지원 알림: 능력 스위트 + 플로팅 필 리마인더 (예: YouTube 스마트 영상 챕터)

`skill.md`와 `probe.ts`로 구성된 **`📁 video-chapter-notes` 능력 스위트**가 설치된 상태에서 **YouTube** 영상 페이지에 접속하면, 프로브가 **Kiki 플로팅 필 위로 "이 사이트를 지원할까요?" 알림을 능동적으로 띄웁니다**. 승인 클릭 한 번으로 `video-chapter-notes.youtube.com.ts`가 자동 생성되어 YouTube 스마트 챕터 패널을 마운트하며 이후 0 토큰으로 동작합니다.

<p><img src="./demos/02-proactive-video-skill-wake.gif" alt="YouTube 방문 시 Kiki 플로팅 필의 능동형 지원 알림 및 스마트 영상 챕터 자동 생성" width="880" /></p>

### 3. 확장 프로그램 능력 센터: 스위트 그룹, 인터랙티브 스위치 & 내장 TS 5.9 IDE

Chrome 확장 관리 페이지(`admin.html`)에서 **`📁 video-chapter-notes` 능력 스위트**(`skill.md` + `probe.ts` + `youtube.com.ts`)를 한눈에 관리하고, 명시적인 **설치 / 활성화 / 자동 업데이트** 스위치를 토글하거나 내장 **TypeScript 5.9 편집기**를 열어 코드를 바로 수정할 수 있으며 로컬 **AES-256-GCM + 2FA TOTP Vault**를 포함합니다.

<p><img src="./demos/03-extension-capabilities-and-editor.gif" alt="Chrome 확장 능력 스위트, 3단계 안전 스위치 및 내장 TS 5.9 편집기" width="880" /></p>

### 4. 백엔드 서버 Studio: 스크립트 / Skill 통합 관리 & Kiki 에이전트

동반 Magky 웹 서버(`/editor`)는 확장과 동일한 CodeMirror 6 + TypeScript 5.9 Web Worker(`GM_*` / `GME_*` 타입 내장)를 제공합니다. **Kiki 워크스페이스 에이전트**와 함께 스크립트, `*.skill.md`, URL 규칙, 암호화된 AI 모델 채널을 중앙에서 관리하세요.

<p><img src="./demos/04-server-studio-scripts-and-skills.gif" alt="백엔드 Web Studio IDE — 스크립트·Skill 관리 및 Kiki 공동 편집" width="880" /></p>

### 5. 확장 ⇄ 서버 ⇄ GitHub / HTTP MCP 양방향 실시간 동기화

**웹 서버**에서 작성·업데이트한 스크립트와 Skill(`/settings/git` **GitHub 양방향 저장소 동기화** 및 **Cursor / Claude Code / Antigravity**용 **HTTP MCP** `/api/mcp` 연동 포함)을 **Chrome 확장**에서 원클릭 OTA 동기화로 받아 명시적으로 활성화할 수 있으며, 개인 서버 모드에서는 확장 측에서 생성한 스크립트를 서버로 푸시할 수도 있습니다.

<p><img src="./demos/05-bidirectional-extension-server-sync.gif" alt="Magky 서버, GitHub 저장소 및 Chrome 확장 간 양방향 동기화" width="880" /></p>

---

## 1단계: Chrome MV3 확장 프로그램 설치

1. **다운로드 및 압축 해제** — [`https://magky.vercel.app/#extension`](https://magky.vercel.app/#extension)에서 최신 `.zip`을 받아 압축을 풉니다.
2. **개발자 모드 켜기** — `chrome://extensions`에서 우측 상단 **개발자 모드**를 활성화합니다.
3. **압축해제된 확장 프로그램을 로드합니다** — 압축을 푼 폴더를 선택합니다.
4. **오프라인 코딩 또는 서버 연결** — 즉시 로컬 스크립트를 작성하거나 `#servers`에서 `https://magky.vercel.app` 또는 개인 서버를 연결하세요.

---

## 2단계: 동기화 서버 셀프 호스팅 (선택)

```bash
git clone https://github.com/magky-ai/magky.git
cd magky && cp .env.example .env
docker compose up -d --build
```

[http://localhost:7272](http://localhost:7272)(첫 실행 시 `/setup`)를 열어 관리자 계정을 초기화하거나 Vercel 원클릭 배포([`.env.example`](../../.env.example) 참고)를 사용할 수 있습니다.

---

## 문서 및 라이선스

- [`.env.example`](../../.env.example) · [AI 및 HTTP MCP 연동 가이드](../../public/docs/scripts-ai-skill.md) · [인페이지 WebMCP 가이드](../../public/docs/gme-webmcp-skill.md) · [OpenAPI Tools 스키마](../../public/docs/scripts-function-tools.json)
- [MIT License](../../LICENSE) 하에 배포됩니다.
