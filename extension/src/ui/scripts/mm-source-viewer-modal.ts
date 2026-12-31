import {
  buildDefaultLocalScriptTemplate,
  buildDefaultLocalSkillTemplate,
  getLocalWorkspaceCopy,
  isLocalWorkspaceScriptKey,
  LOCAL_WORKSPACE_SCRIPT_KEY,
} from '@ext/shared/local-workspace'
import { sendShellMessage } from '@ext/shared/messages'
import { buildOfficialDemoGitHubFileUrl, isOfficialDemoEndpoint } from '@ext/shared/official-demo-workspace'
import { currentLocale, type Locale } from '@shared/i18n'
import { isManagedScriptFilename } from '@shared/managed-script-files'
import { isManagedSkillFilename, toManagedSkillFilename } from '@shared/skills/filenames'

import { hydrateMmIcons } from '../mm-icons'
import type { MmToast } from '../shared/mm-toast'

/**
 * Descriptor passed to {@link openCapabilitySourceViewer} when inspecting or editing a Script or Skill inside the extension.
 */
export interface CapabilitySourceViewTarget {
  /** Artifact kind (`script` or `skill`) */
  kind: 'script' | 'skill'
  /** Managed filename (e.g. `smart-table-toolkit.ts` or `custom-site-booster.skill.md`) */
  file: string
  /** Display title */
  title: string
  /** Owning service scriptKey (`"local"` for browser-local capabilities) */
  scriptKey: string
  /** Internal skill ID when `kind === 'skill'` */
  skillId?: string
  /** Optional semantic version string */
  version?: string
  /** Human-readable service label */
  serviceLabel?: string
  /** Base URL of the backing Magky server */
  serviceUrl?: string
  /** True when creating a brand-new local script or skill */
  createNew?: boolean
  /** Optional callback fired after saving a local script or skill */
  onSaved?: () => void
  /** Optional toast controller for copy/save notifications */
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

function countLines(text: string): number {
  return text.replace(/\r\n/g, '\n').split('\n').length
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

function normalizeEditableFilename(raw: string, kind: 'script' | 'skill'): string {
  const trimmed = raw.trim().replace(/[\\/]/g, '-')
  if (!trimmed) {
    return kind === 'skill' ? 'my-page-workflow.skill.md' : 'my-local-helper.ts'
  }
  if (kind === 'skill') {
    return isManagedSkillFilename(trimmed) ? trimmed : toManagedSkillFilename(trimmed)
  }
  if (isManagedScriptFilename(trimmed)) {
    return trimmed
  }
  return `${trimmed.replace(/\.+$/, '')}.ts`
}

/**
 * Open the built-in create modal for a brand-new browser-local Userscript or WebMCP Skill.
 * @param params Creation options (`kind`, optional `toast` and `onSaved` callback)
 * @returns Promise resolved once the modal is mounted
 */
export async function openCreateLocalCapabilityModal(params: { kind: 'script' | 'skill'; toast?: MmToast; onSaved?: () => void }): Promise<void> {
  const localCopy = getLocalWorkspaceCopy()
  const defaultFile = params.kind === 'skill' ? 'my-page-workflow.skill.md' : 'my-local-helper.ts'
  return openCapabilitySourceViewer({
    kind: params.kind,
    file: defaultFile,
    title: defaultFile,
    scriptKey: LOCAL_WORKSPACE_SCRIPT_KEY,
    serviceLabel: localCopy.serviceLabel,
    createNew: true,
    toast: params.toast,
    onSaved: params.onSaved,
  })
}

/**
 * Open an in-extension source code modal:
 * - Browser-local capabilities (`scriptKey === "local"`): full editable code editor with `Tab` indentation and instant browser persistence.
 * - Remote capabilities: read-only numbered source code viewer (supports public `x-script-key` Team Demo workspaces without login).
 * @param target Script or Skill metadata to inspect or edit
 * @returns Promise resolved when initial content load finishes
 */
export async function openCapabilitySourceViewer(target: CapabilitySourceViewTarget): Promise<void> {
  closeExistingViewer()
  const labels = VIEWER_LABELS[currentLocale()] ?? VIEWER_LABELS.en
  const localCopy = getLocalWorkspaceCopy()
  const isEditableLocal = isLocalWorkspaceScriptKey(target.scriptKey) || target.createNew === true

  const overlay = document.createElement('div')
  overlay.id = MODAL_ID
  overlay.className = 'fixed inset-0 z-[9999] flex items-center justify-center bg-black/60 p-4 backdrop-blur-[2px]'
  overlay.setAttribute('role', 'dialog')
  overlay.setAttribute('aria-modal', 'true')
  overlay.setAttribute('aria-label', target.file)

  const dialog = document.createElement('div')
  dialog.className = 'flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-mm-border-light bg-mm-surface shadow-2xl'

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

  const modePill = document.createElement('span')
  modePill.className = isEditableLocal
    ? 'rounded border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 text-[11px] font-medium text-emerald-600 dark:text-emerald-400'
    : 'rounded border border-mm-border-light bg-mm-surface px-1.5 py-0.5 text-[11px] text-mm-text-muted'
  modePill.textContent = isEditableLocal ? localCopy.editableBadge : labels.readOnlyBadge
  topLine.append(modePill)

  const subLine = document.createElement('div')
  subLine.className = 'mt-0.5 flex items-center gap-2 truncate text-xs text-mm-text-muted'
  const lineCountSpan = document.createElement('span')
  lineCountSpan.textContent = labels.loading
  subLine.append(lineCountSpan)
  const svcDisplay = target.serviceLabel || (isEditableLocal ? localCopy.serviceLabel : '')
  if (svcDisplay) {
    const sep = document.createElement('span')
    sep.textContent = '·'
    const svcSpan = document.createElement('span')
    svcSpan.className = 'truncate'
    svcSpan.textContent = svcDisplay
    subLine.append(sep, svcSpan)
  }

  metaWrap.append(topLine, subLine)
  titleGroup.append(iconBadge, metaWrap)

  // Header right actions
  const actionsGroup = document.createElement('div')
  actionsGroup.className = 'flex shrink-0 items-center gap-2'

  let loadedContent = ''
  let editorTextarea: HTMLTextAreaElement | null = null
  let filenameInput: HTMLInputElement | null = null
  let urlRuleInput: HTMLInputElement | null = null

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
    const currentText = editorTextarea ? editorTextarea.value : loadedContent
    if (!currentText) return
    void navigator.clipboard.writeText(currentText).then(() => {
      target.toast?.show(labels.copiedToast, 'success')
    })
  })
  actionsGroup.append(copyBtn)

  let saveBtn: HTMLButtonElement | null = null
  if (isEditableLocal) {
    saveBtn = document.createElement('button')
    saveBtn.type = 'button'
    saveBtn.disabled = true
    saveBtn.className = 'mm-btn-primary !px-3 !py-1.5 !text-xs inline-flex items-center gap-1.5 disabled:opacity-40'
    const saveIcon = document.createElement('span')
    saveIcon.className = 'mm-icon-slot !h-3.5 !w-3.5'
    saveIcon.setAttribute('data-icon', 'check')
    const saveText = document.createElement('span')
    saveText.textContent = localCopy.saveBtn
    saveBtn.append(saveIcon, saveText)
    actionsGroup.append(saveBtn)
  } else {
    const isOfficialDemo = isOfficialDemoEndpoint({ baseUrl: target.serviceUrl, scriptKey: target.scriptKey })
    if (isOfficialDemo || (target.serviceUrl && !target.serviceUrl.startsWith('local://'))) {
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
  dialog.append(header)

  // Metadata inputs bar when creating a new local capability
  if (isEditableLocal && target.createNew) {
    const metaBar = document.createElement('div')
    metaBar.className = 'grid grid-cols-1 gap-3 border-b border-mm-border-light bg-mm-surface px-4 py-2.5 sm:grid-cols-2'

    const fileGroup = document.createElement('label')
    fileGroup.className = 'flex flex-col gap-1'
    const fileLbl = document.createElement('span')
    fileLbl.className = 'text-[11px] font-medium text-mm-text-muted'
    fileLbl.textContent = localCopy.filenameLabel
    filenameInput = document.createElement('input')
    filenameInput.type = 'text'
    filenameInput.value = target.file
    filenameInput.spellcheck = false
    filenameInput.className = 'rounded-md border border-mm-border-light bg-mm-canvas px-2.5 py-1.5 font-mono text-xs text-mm-ink outline-none focus:border-mm-accent'
    filenameInput.addEventListener('input', () => {
      fileTitle.textContent = filenameInput?.value.trim() || target.file
    })
    fileGroup.append(fileLbl, filenameInput)
    metaBar.append(fileGroup)

    if (target.kind === 'script') {
      const ruleGroup = document.createElement('label')
      ruleGroup.className = 'flex flex-col gap-1'
      const ruleLbl = document.createElement('span')
      ruleLbl.className = 'text-[11px] font-medium text-mm-text-muted'
      ruleLbl.textContent = localCopy.urlRuleLabel
      urlRuleInput = document.createElement('input')
      urlRuleInput.type = 'text'
      urlRuleInput.placeholder = '*://*.example.com/*'
      urlRuleInput.spellcheck = false
      urlRuleInput.className = 'rounded-md border border-mm-border-light bg-mm-canvas px-2.5 py-1.5 font-mono text-xs text-mm-ink outline-none focus:border-mm-accent'
      ruleGroup.append(ruleLbl, urlRuleInput)
      metaBar.append(ruleGroup)
    }

    dialog.append(metaBar)
  }

  // Code body
  const body = document.createElement('div')
  body.className = 'flex min-h-[320px] flex-1 flex-col overflow-auto bg-mm-canvas'
  const loadingMsg = document.createElement('div')
  loadingMsg.className = 'px-5 py-8 text-center text-xs text-mm-text-muted'
  loadingMsg.textContent = labels.loading
  body.append(loadingMsg)

  dialog.append(body)
  overlay.append(dialog)
  document.body.append(overlay)
  hydrateMmIcons(overlay)

  const cleanup = (): void => {
    window.removeEventListener('keydown', onKeyDown)
    overlay.remove()
  }

  const handleSaveLocal = async (): Promise<void> => {
    if (!isEditableLocal || !editorTextarea || !saveBtn || saveBtn.disabled) {
      return
    }
    const content = editorTextarea.value
    if (!content.trim()) {
      return
    }
    const finalFile = normalizeEditableFilename(filenameInput ? filenameInput.value : target.file, target.kind)
    const labelSpan = saveBtn.querySelector('span:last-child')
    saveBtn.disabled = true
    if (labelSpan) labelSpan.textContent = localCopy.savingBtn

    try {
      if (target.kind === 'skill') {
        const stem = finalFile.replace(/\.skill\.md$/i, '').trim() || 'local-skill'
        const skillId = target.skillId && target.skillId.startsWith('local:') ? target.skillId : `local:${stem}`
        const res = await sendShellMessage({
          type: 'AGENT_SKILLS_UPSERT',
          details: {
            id: skillId,
            target: 'local',
            filename: finalFile,
            content,
          },
        })
        if (!res.ok) {
          throw new Error(res.error)
        }
      } else {
        const res = await sendShellMessage({
          type: 'AGENT_SCRIPTS_UPSERT',
          details: {
            scriptKey: LOCAL_WORKSPACE_SCRIPT_KEY,
            file: finalFile,
            content,
            enabled: true,
            ...(urlRuleInput?.value.trim() ? { wildcardRule: urlRuleInput.value.trim() } : {}),
          },
        })
        if (!res.ok) {
          throw new Error(res.error)
        }
      }
      target.toast?.show(localCopy.savedToast, 'success')
      target.onSaved?.()
      cleanup()
    } catch (err) {
      target.toast?.show(err instanceof Error ? err.message : labels.loadFailed, 'error')
      saveBtn.disabled = false
      if (labelSpan) labelSpan.textContent = localCopy.saveBtn
    }
  }

  saveBtn?.addEventListener('click', () => {
    void handleSaveLocal()
  })

  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') {
      e.preventDefault()
      cleanup()
      return
    }
    if (isEditableLocal && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
      e.preventDefault()
      void handleSaveLocal()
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
    if (target.createNew) {
      loadedContent = target.kind === 'skill' ? buildDefaultLocalSkillTemplate() : buildDefaultLocalScriptTemplate()
    } else if (target.kind === 'skill') {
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

    if (!loadedContent && !target.createNew) {
      throw new Error(labels.loadFailed)
    }

    if (isEditableLocal) {
      editorTextarea = document.createElement('textarea')
      editorTextarea.value = loadedContent
      editorTextarea.spellcheck = false
      editorTextarea.className = 'min-h-[340px] w-full flex-1 resize-none border-0 bg-mm-canvas p-4 font-mono text-xs leading-5 text-mm-ink outline-none'
      editorTextarea.addEventListener('keydown', (e) => {
        if (e.key === 'Tab') {
          e.preventDefault()
          const ta = e.currentTarget as HTMLTextAreaElement
          const start = ta.selectionStart
          const end = ta.selectionEnd
          ta.value = `${ta.value.slice(0, start)}  ${ta.value.slice(end)}`
          ta.selectionStart = start + 2
          ta.selectionEnd = start + 2
          lineCountSpan.textContent = `${countLines(ta.value)} ${labels.linesUnit}`
        }
      })
      editorTextarea.addEventListener('input', () => {
        if (editorTextarea) {
          lineCountSpan.textContent = `${countLines(editorTextarea.value)} ${labels.linesUnit}`
        }
      })
      body.replaceChildren(editorTextarea)
      lineCountSpan.textContent = `${countLines(loadedContent)} ${labels.linesUnit}`
      copyBtn.disabled = false
      if (saveBtn) saveBtn.disabled = false
      if (filenameInput) {
        filenameInput.focus()
        filenameInput.select()
      } else {
        editorTextarea.focus()
      }
    } else {
      const count = renderCodeLines(body, loadedContent)
      lineCountSpan.textContent = `${count} ${labels.linesUnit}`
      copyBtn.disabled = false
    }
  } catch (err) {
    const errDiv = document.createElement('div')
    errDiv.className = 'px-5 py-8 text-center text-xs text-red-500'
    errDiv.textContent = err instanceof Error ? err.message : labels.loadFailed
    body.replaceChildren(errDiv)
    lineCountSpan.textContent = labels.loadFailed
  }
}
