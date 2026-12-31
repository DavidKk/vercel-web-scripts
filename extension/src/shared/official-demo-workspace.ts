import { currentLocale, type Locale } from '@shared/i18n'

import type { ServiceProfile } from '../types'
import { normalizeBaseUrl, normalizeScriptKey } from './extension-services'
import { refreshExtensionServiceData } from './extension-storage/service-data-sync'
import { setServiceWorkspaceMeta, upsertService } from './extension-storage/services-crud'
import { serviceProfileToExtensionConfig } from './extension-storage/services-state'
import { sendShellMessage } from './messages'

/** Public read-only Team Demo server origin. */
export const OFFICIAL_DEMO_BASE_URL = 'https://magky.vercel.app'

/** Public read-only Team Demo script key (read-only sync via `x-script-key`). */
export const OFFICIAL_DEMO_SCRIPT_KEY = 'ee29a905e1b9811c5b285a14e35ba38614a27d1e387d2df14d1b1271e24be588'

/** Display label used when connecting the Official Demo workspace. */
export const OFFICIAL_DEMO_LABEL = 'Magky Official Demo'

/** Public GitHub repository backing the Official Demo workspace. */
export const OFFICIAL_DEMO_GITHUB_REPO_URL = 'https://github.com/magky-ai/demo-workspace'

/** Main open-source Magky project GitHub repository for self-hosting a Personal server. */
export const MAGKY_SOURCE_GITHUB_URL = 'https://github.com/magky-ai/magky'

/** Step-by-step Personal server self-hosting & 1-click Vercel deploy guide URL. */
export const MAGKY_SELF_HOST_DEPLOY_URL = 'https://magky.vercel.app/#deploy'

/**
 * Localized UI copy for one-click Official Demo Workspace onboarding and read-only source inspection.
 */
export interface DemoWorkspaceUiCopy {
  /** Primary button label to connect the Official Demo workspace */
  connectDemoBtn: string
  /** Short subtitle explaining what the Official Demo workspace provides */
  connectDemoHint: string
  /** Button label while connecting and syncing */
  connectingDemoBtn: string
  /** Success toast after connecting and syncing Demo capabilities */
  connectedDemoToast: string
  /** Tooltip for viewing source code inside the extension */
  viewSourceTip: string
  /** Tooltip for opening the file in the public Demo GitHub repository */
  viewPublicRepoTip: string
  /** Title for the self-hosting Personal server helper banner */
  selfHostTitle: string
  /** Description shown when adding a new server or in empty state */
  selfHostCreateDesc: string
  /** Description shown when inspecting a read-only Team/Demo server */
  selfHostReadOnlyDesc: string
  /** Link label for the 1-click Vercel + Turso deployment guide */
  selfHostDeployBtn: string
  /** Link label for the open-source GitHub repository */
  selfHostGithubBtn: string
}

const COPY_BY_LOCALE: Record<Locale, DemoWorkspaceUiCopy> = {
  en: {
    connectDemoBtn: 'Try Official Demo Workspace',
    connectDemoHint: '1-click read-only access to everyday sample scripts & WebMCP skills (no login required).',
    connectingDemoBtn: 'Connecting Demo…',
    connectedDemoToast: 'Connected Magky Official Demo workspace.',
    viewSourceTip: 'View source code (read-only)',
    viewPublicRepoTip: 'View file on public GitHub repository',
    selfHostTitle: 'Want to deploy your own Personal Server?',
    selfHostCreateDesc:
      'Magky is open-source and self-hosted. Deploy a free Personal Server (Vercel + Turso + GitHub) to author, save, and sync your own private scripts and skills.',
    selfHostReadOnlyDesc:
      'This Team/Demo workspace is read-only. Deploy your own free Personal Server and add it here — scripts created by Kiki will save to your Personal server automatically.',
    selfHostDeployBtn: '1-Click Deploy Guide',
    selfHostGithubBtn: 'GitHub (magky-ai/magky)',
  },
  zh: {
    connectDemoBtn: '一键接入官方示例工作区',
    connectDemoHint: '免登录只读体验日常实用脚本与 WebMCP 示例技能（随时可停用或移除）。',
    connectingDemoBtn: '正在接入示例库…',
    connectedDemoToast: '已接入 Magky 官方示例工作区。',
    viewSourceTip: '查看源码内容（只读）',
    viewPublicRepoTip: '在公开 GitHub 仓库中查看此文件',
    selfHostTitle: '还没有自己的个人服务器？',
    selfHostCreateDesc: 'Magky 采用开源自托管架构：可在 Vercel + Turso 免费一键部署你专属的个人服务，用于编写、保存和跨设备同步私有脚本与 Skill。',
    selfHostReadOnlyDesc: '当前示例/团队工作区为只读模式。你可以免费部署专属个人服务并同时连接，Kiki 生成的定制脚本会自动保存到你的个人服务器。',
    selfHostDeployBtn: '一键部署指南',
    selfHostGithubBtn: 'GitHub 开源仓库',
  },
  cht: {
    connectDemoBtn: '一鍵接入官方範例工作區',
    connectDemoHint: '免登入唯讀體驗日常實用腳本與 WebMCP 範例技能（隨時可停用或移除）。',
    connectingDemoBtn: '正在接入範例庫…',
    connectedDemoToast: '已接入 Magky 官方範例工作區。',
    viewSourceTip: '檢視原始碼內容（唯讀）',
    viewPublicRepoTip: '在公開 GitHub 儲存庫中檢視此檔案',
    selfHostTitle: '還沒有自己的個人伺服器？',
    selfHostCreateDesc: 'Magky 採用開源自託管架構：可在 Vercel + Turso 免費一鍵部署專屬個人服務，用於建立、儲存與跨裝置同步私有腳本與 Skill。',
    selfHostReadOnlyDesc: '目前範例/團隊工作區為唯讀模式。你可以免費部署個人服務並同時連接，Kiki 產生的自訂腳本會自動儲存至你的個人伺服器。',
    selfHostDeployBtn: '一鍵部署指南',
    selfHostGithubBtn: 'GitHub 開源儲存庫',
  },
  ja: {
    connectDemoBtn: '公式デモワークスペースに接続',
    connectDemoHint: 'ログイン不要・読み取り専用で実用的なサンプルスクリプトと WebMCP スキルを体験できます。',
    connectingDemoBtn: 'デモに接続中…',
    connectedDemoToast: 'Magky 公式デモワークスペースに接続しました。',
    viewSourceTip: 'ソースコードを表示（読み取り専用）',
    viewPublicRepoTip: '公開 GitHub リポジトリでファイルを表示',
    selfHostTitle: '自分専用のパーソナルサーバーをデプロイしますか？',
    selfHostCreateDesc: 'Magky はオープンソースのセルフホスト型です。Vercel + Turso で無料の個人サーバーを構築し、独自スクリプトやスキルを保存・同期できます。',
    selfHostReadOnlyDesc: 'このデモ/チーム環境は読み取り専用です。個人サーバーを追加接続すると、Kiki が生成したスクリプトは自動的に個人サーバーへ保存されます。',
    selfHostDeployBtn: 'デプロイガイド',
    selfHostGithubBtn: 'GitHub (magky-ai/magky)',
  },
  ko: {
    connectDemoBtn: '공식 데모 워크스페이스 연결',
    connectDemoHint: '로그인 없이 읽기 전용으로 실용적인 샘플 스크립트와 WebMCP 스킬을 바로 체험하세요.',
    connectingDemoBtn: '데모 연결 중…',
    connectedDemoToast: 'Magky 공식 데모 워크스페이스에 연결되었습니다.',
    viewSourceTip: '소스 코드 보기 (읽기 전용)',
    viewPublicRepoTip: '공개 GitHub 저장소에서 파일 보기',
    selfHostTitle: '나만의 개인 서버를 배포하시겠어요?',
    selfHostCreateDesc: 'Magky는 오픈소스 셀프 호스팅 구조입니다. Vercel + Turso에 무료 개인 서버를 배포하여 나만의 스크립트와 스킬을 저장하고 동기화하세요.',
    selfHostReadOnlyDesc: '이 데모/팀 워크스페이스는 읽기 전용입니다. 개인 서버를 함께 연결하면 Kiki가 생성한 스크립트가 자동으로 개인 서버에 저장됩니다.',
    selfHostDeployBtn: '원클릭 배포 가이드',
    selfHostGithubBtn: 'GitHub (magky-ai/magky)',
  },
  de: {
    connectDemoBtn: 'Offiziellen Demo-Workspace verbinden',
    connectDemoHint: 'Schreibgeschützter 1-Klick-Zugriff auf praktische Beispielskripte & WebMCP-Skills (ohne Login).',
    connectingDemoBtn: 'Verbinde Demo…',
    connectedDemoToast: 'Mit dem offiziellen Magky Demo-Workspace verbunden.',
    viewSourceTip: 'Quellcode anzeigen (schreibgeschützt)',
    viewPublicRepoTip: 'Datei im öffentlichen GitHub-Repository öffnen',
    selfHostTitle: 'Eigenen Personal Server bereitstellen?',
    selfHostCreateDesc: 'Magky ist Open Source zum Selbsthosten. Starten Sie kostenlos Ihren eigenen Server (Vercel + Turso), um private Skripte & Skills zu speichern.',
    selfHostReadOnlyDesc: 'Dieser Team-/Demo-Workspace ist schreibgeschützt. Verbinden Sie zusätzlich Ihren Personal Server, um neue Skripte automatisch dort zu speichern.',
    selfHostDeployBtn: 'Deploy-Anleitung',
    selfHostGithubBtn: 'GitHub (magky-ai/magky)',
  },
  es: {
    connectDemoBtn: 'Probar espacio Demo oficial',
    connectDemoHint: 'Acceso de solo lectura en 1 clic a scripts cotidianos y Skills WebMCP de ejemplo (sin iniciar sesión).',
    connectingDemoBtn: 'Conectando Demo…',
    connectedDemoToast: 'Conectado al espacio Demo oficial de Magky.',
    viewSourceTip: 'Ver código fuente (solo lectura)',
    viewPublicRepoTip: 'Ver archivo en el repositorio público de GitHub',
    selfHostTitle: '¿Quieres desplegar tu propio servidor personal?',
    selfHostCreateDesc: 'Magky es de código abierto y autoalojado. Despliega gratis tu servidor personal (Vercel + Turso) para guardar y sincronizar tus propios scripts.',
    selfHostReadOnlyDesc: 'Este espacio Demo/Equipo es de solo lectura. Añade tu propio servidor personal para que los scripts creados por Kiki se guarden allí automáticamente.',
    selfHostDeployBtn: 'Guía de despliegue',
    selfHostGithubBtn: 'GitHub (magky-ai/magky)',
  },
  fr: {
    connectDemoBtn: 'Essayer l’espace Démo officiel',
    connectDemoHint: 'Accès lecture seule en 1 clic à des scripts pratiques et Skills WebMCP d’exemple (sans connexion).',
    connectingDemoBtn: 'Connexion à la Démo…',
    connectedDemoToast: 'Connecté à l’espace Démo officiel Magky.',
    viewSourceTip: 'Voir le code source (lecture seule)',
    viewPublicRepoTip: 'Voir le fichier sur le dépôt GitHub public',
    selfHostTitle: 'Déployer votre propre serveur personnel ?',
    selfHostCreateDesc: 'Magky est open source et auto-hébergé. Déployez gratuitement votre serveur personnel (Vercel + Turso) pour créer et synchroniser vos scripts privés.',
    selfHostReadOnlyDesc:
      'Cet espace Démo/Équipe est en lecture seule. Ajoutez votre serveur personnel en parallèle pour y enregistrer automatiquement les scripts créés par Kiki.',
    selfHostDeployBtn: 'Guide de déploiement',
    selfHostGithubBtn: 'GitHub (magky-ai/magky)',
  },
  'pt-BR': {
    connectDemoBtn: 'Testar Workspace Demo Oficial',
    connectDemoHint: 'Acesso somente leitura em 1 clique a scripts práticos e Skills WebMCP de exemplo (sem login).',
    connectingDemoBtn: 'Conectando Demo…',
    connectedDemoToast: 'Conectado ao Workspace Demo Oficial do Magky.',
    viewSourceTip: 'Ver código-fonte (somente leitura)',
    viewPublicRepoTip: 'Ver arquivo no repositório público do GitHub',
    selfHostTitle: 'Quer implantar seu próprio Servidor Pessoal?',
    selfHostCreateDesc: 'O Magky é open-source e auto-hospedado. Implante grátis seu Servidor Pessoal (Vercel + Turso) para criar, salvar e sincronizar scripts privados.',
    selfHostReadOnlyDesc: 'Este workspace Demo/Equipe é somente leitura. Adicione seu Servidor Pessoal ao lado do Demo para salvar automaticamente os scripts gerados pela Kiki.',
    selfHostDeployBtn: 'Guia de Deploy',
    selfHostGithubBtn: 'GitHub (magky-ai/magky)',
  },
  ru: {
    connectDemoBtn: 'Подключить официальное демо',
    connectDemoHint: 'Доступ только для чтения в 1 клик к примерам скриптов и WebMCP-навыков (без входа).',
    connectingDemoBtn: 'Подключение демо…',
    connectedDemoToast: 'Официальное демо-пространство Magky подключено.',
    viewSourceTip: 'Просмотр исходного кода (только чтение)',
    viewPublicRepoTip: 'Открыть файл в публичном репозитории GitHub',
    selfHostTitle: 'Хотите развернуть собственный личный сервер?',
    selfHostCreateDesc: 'Magky — проект с открытым кодом (self-hosted). Бесплатно разверните личный сервер (Vercel + Turso), чтобы создавать и синхронизировать свои скрипты.',
    selfHostReadOnlyDesc:
      'Это демо/командное пространство доступно только для чтения. Добавьте свой личный сервер, и создаваемые Kiki скрипты будут автоматически сохраняться туда.',
    selfHostDeployBtn: 'Инструкция по деплою',
    selfHostGithubBtn: 'GitHub (magky-ai/magky)',
  },
}

/**
 * Get localized UI copy for the Official Demo Workspace helpers.
 * @param locale Optional locale override (defaults to active UI locale)
 * @returns Localized copy object
 */
export function getDemoWorkspaceCopy(locale: Locale = currentLocale()): DemoWorkspaceUiCopy {
  return COPY_BY_LOCALE[locale] ?? COPY_BY_LOCALE.en
}

/**
 * Check whether a service profile points at the Official Demo workspace.
 * @param service Candidate service profile or URL/scriptKey pair
 * @returns True when origin and script key match the Official Demo workspace
 */
export function isOfficialDemoEndpoint(service: { baseUrl?: string; scriptKey?: string } | null | undefined): boolean {
  if (!service?.baseUrl) return false
  const sameOrigin = normalizeBaseUrl(service.baseUrl) === OFFICIAL_DEMO_BASE_URL
  if (!service.scriptKey) return sameOrigin
  return sameOrigin && normalizeScriptKey(service.scriptKey) === OFFICIAL_DEMO_SCRIPT_KEY
}

/**
 * Check whether the Official Demo workspace is already present in a service list.
 * @param services Existing configured service profiles
 * @returns True when an Official Demo service entry already exists
 */
export function hasOfficialDemoService(services: readonly ServiceProfile[]): boolean {
  return services.some((s) => isOfficialDemoEndpoint(s))
}

/**
 * Build the public GitHub blob URL for a file hosted in the Official Demo workspace.
 * @param filename Managed script (`*.ts`/`*.js`) or skill (`*.skill.md`) filename
 * @returns Public GitHub blob URL on `magky-ai/demo-workspace`
 */
export function buildOfficialDemoGitHubFileUrl(filename: string): string {
  const clean = filename.trim()
  const folder = clean.toLowerCase().endsWith('.skill.md') ? 'skills' : 'scripts'
  return `${OFFICIAL_DEMO_GITHUB_REPO_URL}/blob/main/${folder}/${encodeURIComponent(clean)}`
}

/**
 * Connect (or re-enable) the read-only Official Demo Workspace and immediately sync its Scripts, URL Rules, and Skills.
 * Triggered only by explicit user click (never auto-connected silently in background).
 * @returns Connected service profile and whether it was newly created
 */
export async function connectOfficialDemoWorkspace(): Promise<{ created: boolean; service: ServiceProfile }> {
  const { created, service } = await upsertService({
    baseUrl: OFFICIAL_DEMO_BASE_URL,
    scriptKey: OFFICIAL_DEMO_SCRIPT_KEY,
    label: OFFICIAL_DEMO_LABEL,
    enabled: true,
    developMode: false,
  })
  await setServiceWorkspaceMeta(service.id, 'team')
  await Promise.allSettled([refreshExtensionServiceData(serviceProfileToExtensionConfig(service)), sendShellMessage({ type: 'AGENT_SKILLS_SYNC' })])
  return { created, service }
}
