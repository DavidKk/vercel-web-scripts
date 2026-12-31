import { sendShellMessage } from '@ext/shared/messages'
import { buildOfficialDemoGitHubFileUrl, isOfficialDemoEndpoint } from '@ext/shared/official-demo-workspace'
import { currentLocale, type Locale } from '@shared/i18n'

import { hydrateMmIcons } from '../mm-icons'
import type { MmToast } from '../shared/mm-toast'

/**
 * Descriptor passed to {@link openCapabilitySourceViewer} when inspecting a Script or Skill inside the extension.
 */
export interface CapabilitySourceViewTarget {
  /** Artifact kind (`script` or `skill`) */
  kind: 'script' | 'skill'
  /** Managed filename (e.g. `smart-table-toolkit.ts` or `custom-site-booster.skill.md`) */
  file: string
  /** Display title */
  title: string
  /** Owning service scriptKey */
  scriptKey: string
  /** Internal skill ID when `kind === 'skill'` */
  skillId?: string
  /** Optional semantic version string */
  version?: string
  /** Human-readable service label */
  serviceLabel?: string
  /** Base URL of the backing Magky server */
  serviceUrl?: string
  /** Optional toast controller for copy notifications */
  toast?: MmToast
}

interface ViewerLabels {
  readOnlyBadge: string
  loading: string
  loadFailed: string
  copyBtn: string
  copiedToast: string
  openGitHubBtn: string
  openEditorBtn: string
  closeAria: string
  linesUnit: string
}

const VIEWER_LABELS: Record<Locale, ViewerLabels> = {
  en: {
    readOnlyBadge: 'Read-only preview',
    loading: 'Loading source code…',
    loadFailed: 'Unable to load source code.',
    copyBtn: 'Copy code',
    copiedToast: 'Copied source code to clipboard.',
    openGitHubBtn: 'Public GitHub',
    openEditorBtn: 'Web Editor',
    closeAria: 'Close source viewer',
    linesUnit: 'lines',
  },
  zh: {
    readOnlyBadge: '只读源码预览',
    loading: '正在加载源码…',
    loadFailed: '无法加载源码内容。',
    copyBtn: '复制源码',
    copiedToast: '已复制源码到剪贴板。',
    openGitHubBtn: '公开 GitHub 仓库',
    openEditorBtn: '网页编辑器',
    closeAria: '关闭源码预览',
    linesUnit: '行',
  },
  cht: {
    readOnlyBadge: '唯讀原始碼預覽',
    loading: '正在載入原始碼…',
    loadFailed: '無法載入原始碼內容。',
    copyBtn: '複製原始碼',
    copiedToast: '已複製原始碼到剪貼簿。',
    openGitHubBtn: '公開 GitHub',
    openEditorBtn: '網頁編輯器',
    closeAria: '關閉原始碼預覽',
    linesUnit: '行',
  },
  ja: {
    readOnlyBadge: '読み取り専用プレビュー',
    loading: 'ソースコードを読み込み中…',
    loadFailed: 'ソースコードを読み込めませんでした。',
    copyBtn: 'コードをコピー',
    copiedToast: 'クリップボードにコピーしました。',
    openGitHubBtn: '公開 GitHub',
    openEditorBtn: 'Web エディタ',
    closeAria: 'プレビューを閉じる',
    linesUnit: '行',
  },
  ko: {
    readOnlyBadge: '읽기 전용 미리보기',
    loading: '소스 코드를 불러오는 중…',
    loadFailed: '소스 코드를 불러올 수 없습니다.',
    copyBtn: '코드 복사',
    copiedToast: '클립보드에 복사되었습니다.',
    openGitHubBtn: '공개 GitHub',
    openEditorBtn: '웹 에디터',
    closeAria: '미리보기 닫기',
    linesUnit: '줄',
  },
  de: {
    readOnlyBadge: 'Schreibgeschützte Vorschau',
    loading: 'Quellcode wird geladen…',
    loadFailed: 'Quellcode konnte nicht geladen werden.',
    copyBtn: 'Code kopieren',
    copiedToast: 'Quellcode in die Zwischenablage kopiert.',
    openGitHubBtn: 'GitHub',
    openEditorBtn: 'Web-Editor',
    closeAria: 'Vorschau schließen',
    linesUnit: 'Zeilen',
  },
  es: {
    readOnlyBadge: 'Vista previa de solo lectura',
    loading: 'Cargando código fuente…',
    loadFailed: 'No se pudo cargar el código fuente.',
    copyBtn: 'Copiar código',
    copiedToast: 'Código copiado al portapapeles.',
    openGitHubBtn: 'GitHub público',
    openEditorBtn: 'Editor web',
    closeAria: 'Cerrar vista previa',
    linesUnit: 'líneas',
  },
  fr: {
    readOnlyBadge: 'Aperçu en lecture seule',
    loading: 'Chargement du code source…',
    loadFailed: 'Impossible de charger le code source.',
    copyBtn: 'Copier le code',
    copiedToast: 'Code copié dans le presse-papiers.',
    openGitHubBtn: 'GitHub public',
    openEditorBtn: 'Éditeur web',
    closeAria: 'Fermer l’aperçu',
    linesUnit: 'lignes',
  },
  'pt-BR': {
    readOnlyBadge: 'Visualização somente leitura',
    loading: 'Carregando código-fonte…',
    loadFailed: 'Não foi possível carregar o código-fonte.',
    copyBtn: 'Copiar código',
    copiedToast: 'Código copiado para a área de transferência.',
    openGitHubBtn: 'GitHub público',
    openEditorBtn: 'Editor web',
    closeAria: 'Fechar visualização',
    linesUnit: 'linhas',
  },
  ru: {
    readOnlyBadge: 'Просмотр (только чтение)',
    loading: 'Загрузка исходного кода…',
    loadFailed: 'Не удалось загрузить исходный код.',
    copyBtn: 'Копировать код',
    copiedToast: 'Код скопирован в буфер обмена.',
    openGitHubBtn: 'Публичный GitHub',
    openEditorBtn: 'Веб-редактор',
    closeAria: 'Закрыть просмотр',
    linesUnit: 'строк',
  },
}

const MODAL_ID = 'mm-capability-source-viewer-overlay'

function closeExistingViewer(): void {
  document.getElementById(MODAL_ID)?.remove()
}

function renderCodeLines(container: HTMLElement, sourceText: string): number {
  container.replaceChildren()
  const lines = sourceText.replace(/\r\n/g, '\n').split('\n')
  const table = document.createElement('div')
  table.className = 'font-mono text-xs leading-5'

  for (let i = 0; i < lines.length; i += 1) {
    const lineRow = document.createElement('div')
    lineRow.className = 'flex hover:bg-mm-ink/[0.03]'

    const gutter = document.createElement('span')
    gutter.className = 'w-12 shrink-0 select-none pr-3 text-right text-[11px] text-mm-text-muted/70'
    gutter.textContent = String(i + 1)

    const codeSpan = document.createElement('span')
    codeSpan.className = 'min-w-0 flex-1 whitespace-pre-wrap break-all pr-4 text-mm-ink'
    codeSpan.textContent = lines[i] || ' '

    lineRow.append(gutter, codeSpan)
    table.append(lineRow)
  }

  container.append(table)
  return lines.length
}

/**
 * Open an in-extension read-only source code preview modal for a managed Userscript or Skill.
 * Works without requiring a Web `/editor` login session (supports public `x-script-key` Team Demo workspaces).
 * @param target Script or Skill metadata to inspect
 */
export async function openCapabilitySourceViewer(target: CapabilitySourceViewTarget): Promise<void> {
  closeExistingViewer()
  const labels = VIEWER_LABELS[currentLocale()] ?? VIEWER_LABELS.en

  const overlay = document.createElement('div')
  overlay.id = MODAL_ID
  overlay.className = 'fixed inset-0 z-[9999] flex items-center justify-center bg-black/60 p-4 backdrop-blur-[2px]'
  overlay.setAttribute('role', 'dialog')
  overlay.setAttribute('aria-modal', 'true')
  overlay.setAttribute('aria-label', target.file)

  const dialog = document.createElement('div')
  dialog.className = 'flex max-h-[86vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-mm-border-light bg-mm-surface shadow-2xl'

  // Header
  const header = document.createElement('div')
  header.className = 'flex flex-wrap items-center justify-between gap-3 border-b border-mm-border-light bg-mm-canvas/50 px-4 py-3'

  const titleGroup = document.createElement('div')
  titleGroup.className = 'flex min-w-0 items-center gap-2.5'

  const iconBadge = document.createElement('span')
  iconBadge.className =
    target.kind === 'skill'
      ? 'inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-purple-500/25 bg-purple-500/10 text-purple-500'
      : 'inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-mm-border-light bg-mm-surface text-mm-accent'
  const iconSlot = document.createElement('span')
  iconSlot.className = 'mm-icon-slot !h-4 !w-4'
  iconSlot.setAttribute('data-icon', target.kind === 'skill' ? 'chatSparkle' : 'scripts')
  iconBadge.append(iconSlot)

  const metaWrap = document.createElement('div')
  metaWrap.className = 'min-w-0'

  const topLine = document.createElement('div')
  topLine.className = 'flex flex-wrap items-center gap-2'

  const fileTitle = document.createElement('span')
  fileTitle.className = 'truncate font-mono text-sm font-semibold text-mm-ink'
  fileTitle.textContent = target.file
  topLine.append(fileTitle)

  if (target.version) {
    const verPill = document.createElement('span')
    verPill.className = 'rounded bg-mm-accent/12 px-1.5 py-0.5 font-mono text-[11px] font-medium text-mm-accent'
    verPill.textContent = `v${target.version.replace(/^v/i, '')}`
    topLine.append(verPill)
  }

  const roPill = document.createElement('span')
  roPill.className = 'rounded border border-mm-border-light bg-mm-surface px-1.5 py-0.5 text-[11px] text-mm-text-muted'
  roPill.textContent = labels.readOnlyBadge
  topLine.append(roPill)

  const subLine = document.createElement('div')
  subLine.className = 'mt-0.5 flex items-center gap-2 truncate text-xs text-mm-text-muted'
  const lineCountSpan = document.createElement('span')
  lineCountSpan.textContent = labels.loading
  subLine.append(lineCountSpan)
  if (target.serviceLabel) {
    const sep = document.createElement('span')
    sep.textContent = '·'
    const svcSpan = document.createElement('span')
    svcSpan.className = 'truncate'
    svcSpan.textContent = target.serviceLabel
    subLine.append(sep, svcSpan)
  }

  metaWrap.append(topLine, subLine)
  titleGroup.append(iconBadge, metaWrap)

  // Header right actions
  const actionsGroup = document.createElement('div')
  actionsGroup.className = 'flex shrink-0 items-center gap-2'

  let loadedContent = ''
  const copyBtn = document.createElement('button')
  copyBtn.type = 'button'
  copyBtn.disabled = true
  copyBtn.className =
    'inline-flex items-center gap-1.5 rounded-lg border border-mm-border-light bg-mm-surface px-2.5 py-1.5 text-xs font-medium text-mm-secondary hover:border-mm-accent/40 hover:text-mm-ink disabled:opacity-40'
  const copyIcon = document.createElement('span')
  copyIcon.className = 'mm-icon-slot !h-3.5 !w-3.5'
  copyIcon.setAttribute('data-icon', 'copy')
  const copyText = document.createElement('span')
  copyText.textContent = labels.copyBtn
  copyBtn.append(copyIcon, copyText)
  copyBtn.addEventListener('click', () => {
    if (!loadedContent) return
    void navigator.clipboard.writeText(loadedContent).then(() => {
      target.toast?.show(labels.copiedToast, 'success')
    })
  })
  actionsGroup.append(copyBtn)

  const isOfficialDemo = isOfficialDemoEndpoint({ baseUrl: target.serviceUrl, scriptKey: target.scriptKey })
  if (isOfficialDemo || target.serviceUrl) {
    const extLink = document.createElement('a')
    extLink.href = isOfficialDemo ? buildOfficialDemoGitHubFileUrl(target.file) : `${target.serviceUrl!.replace(/\/+$/, '')}/editor?file=${encodeURIComponent(target.file)}`
    extLink.target = '_blank'
    extLink.rel = 'noopener noreferrer'
    extLink.className =
      'inline-flex items-center gap-1 rounded-lg border border-mm-border-light bg-mm-surface px-2.5 py-1.5 text-xs font-medium text-mm-secondary no-underline hover:border-mm-accent/40 hover:text-mm-ink'
    const extText = document.createElement('span')
    extText.textContent = isOfficialDemo ? labels.openGitHubBtn : labels.openEditorBtn
    const extIcon = document.createElement('span')
    extIcon.className = 'mm-icon-slot !h-3.5 !w-3.5'
    extIcon.setAttribute('data-icon', 'externalLink')
    extLink.append(extText, extIcon)
    actionsGroup.append(extLink)
  }

  const closeBtn = document.createElement('button')
  closeBtn.type = 'button'
  closeBtn.className = 'mm-icon-btn'
  closeBtn.setAttribute('aria-label', labels.closeAria)
  const closeIcon = document.createElement('span')
  closeIcon.className = 'mm-icon-slot'
  closeIcon.setAttribute('data-icon', 'close')
  closeBtn.append(closeIcon)
  actionsGroup.append(closeBtn)

  header.append(titleGroup, actionsGroup)

  // Code body
  const body = document.createElement('div')
  body.className = 'min-h-[240px] flex-1 overflow-auto bg-mm-canvas py-3'
  const loadingMsg = document.createElement('div')
  loadingMsg.className = 'px-5 py-8 text-center text-xs text-mm-text-muted'
  loadingMsg.textContent = labels.loading
  body.append(loadingMsg)

  dialog.append(header, body)
  overlay.append(dialog)
  document.body.append(overlay)
  hydrateMmIcons(overlay)

  const cleanup = (): void => {
    window.removeEventListener('keydown', onKeyDown)
    overlay.remove()
  }
  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') {
      e.preventDefault()
      cleanup()
    }
  }
  window.addEventListener('keydown', onKeyDown)
  closeBtn.addEventListener('click', cleanup)
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) {
      cleanup()
    }
  })

  try {
    if (target.kind === 'skill') {
      const res = await sendShellMessage({
        type: 'AGENT_SKILLS_GET',
        details: { id: target.skillId, filename: target.file },
      })
      if (!res.ok || !('data' in res)) {
        throw new Error(!res.ok ? res.error : labels.loadFailed)
      }
      const payload = res.data as { content?: string; body?: string } | undefined
      loadedContent = typeof payload?.content === 'string' ? payload.content : typeof payload?.body === 'string' ? payload.body : ''
    } else {
      const res = await sendShellMessage({
        type: 'AGENT_SCRIPTS_GET',
        details: { scriptKey: target.scriptKey, file: target.file },
      })
      if (!res.ok || !('data' in res)) {
        throw new Error(!res.ok ? res.error : labels.loadFailed)
      }
      const payload = res.data as { content?: string } | undefined
      loadedContent = typeof payload?.content === 'string' ? payload.content : ''
    }

    if (!loadedContent) {
      throw new Error(labels.loadFailed)
    }
    const count = renderCodeLines(body, loadedContent)
    lineCountSpan.textContent = `${count} ${labels.linesUnit}`
    copyBtn.disabled = false
  } catch (err) {
    const errDiv = document.createElement('div')
    errDiv.className = 'px-5 py-8 text-center text-xs text-red-500'
    errDiv.textContent = err instanceof Error ? err.message : labels.loadFailed
    body.replaceChildren(errDiv)
    lineCountSpan.textContent = labels.loadFailed
  }
}
