import { closeBrackets } from '@codemirror/autocomplete'
import { history } from '@codemirror/commands'
import { bracketMatching, foldGutter, indentOnInput } from '@codemirror/language'
import { forceLinting } from '@codemirror/lint'
import { highlightSelectionMatches } from '@codemirror/search'
import { Compartment, EditorState } from '@codemirror/state'
import { drawSelection, EditorView, highlightActiveLine, highlightActiveLineGutter, highlightSpecialChars, lineNumbers } from '@codemirror/view'
import { navigateExtensionPage } from '@ext/shared/focus-or-open-tab'
import {
  buildDefaultLocalScriptTemplate,
  buildDefaultLocalSkillTemplate,
  getLocalWorkspaceCopy,
  isLocalWorkspaceScriptKey,
  LOCAL_WORKSPACE_SCRIPT_KEY,
} from '@ext/shared/local-workspace'
import { sendShellMessage } from '@ext/shared/messages'
import { buildOfficialDemoGitHubFileUrl, isOfficialDemoEndpoint } from '@ext/shared/official-demo-workspace'
import { currentLocale, type Locale, t } from '@shared/i18n'
import { isManagedScriptFilename } from '@shared/managed-script-files'
import type { ScriptTsDiagnostic } from '@shared/scripts/ts-diagnostics'
import { isManagedSkillFilename, toManagedSkillFilename } from '@shared/skills/filenames'

import { buildCodeMirrorLanguage, buildCodeMirrorTheme, buildTypeScriptIntelligenceExtensions } from '@/components/ScriptEditor/components/Editor/config'
import { buildCodeMirrorKeymap } from '@/components/ScriptEditor/components/Editor/shortcuts'
import { isTypeScriptIntelligenceFile, requestTsDiagnostics, syncTsWorkerExtraLibs } from '@/components/ScriptEditor/components/Editor/ts-client'
import { editorTypingsSource } from '@/lib/tampermonkey-editor-typings.generated'

import { hydrateMmIcons } from '../mm-icons'
import { buildRulesPageScriptUrl } from '../rules/mm-rules-hash'
import type { MmToast } from '../shared/mm-toast'

const EXTENSION_EXTRA_LIBS = [
  {
    filePath: 'file:///node_modules/@types/tampermonkey/index.d.ts',
    content: editorTypingsSource,
  },
]

/**
 * Descriptor passed to {@link openCapabilitySourceViewer} when inspecting or editing a Script or Skill
 * inside the Capabilities in-page CodeMirror 6 + TypeScript 5.9 subview.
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
  /** Optional initial buffer content override when opening `createNew` or forking to local */
  initialContent?: string
  /** Optional initial URL match wildcard rule when opening `createNew` for a script */
  initialWildcardRule?: string
  /** Optional callback fired after saving a local script or skill */
  onSaved?: () => void
  /** Optional toast controller for copy/save notifications */
  toast?: MmToast
}

/**
 * Programmatic WebMCP handle for inspecting and editing the mounted Capabilities CodeMirror 6 subview.
 */
export interface ActiveExtensionEditorHandle {
  /** Return editor session metadata (filename, kind, read-only status, dirty flag, line count, diagnostic counts) */
  getSessionSnapshot(): {
    activeTab: string
    kind: 'script' | 'skill'
    scriptKey: string
    serviceLabel: string
    readOnly: boolean
    createNew: boolean
    hasUnsavedChanges: boolean
    lineCount: number
    errorCount: number
    warningCount: number
  }
  /** Read the live CodeMirror 6 buffer text and cursor coordinates */
  getActiveBuffer(): {
    filename: string
    kind: 'script' | 'skill'
    scriptKey: string
    readOnly: boolean
    hasUnsavedChanges: boolean
    lineCount: number
    cursorLine: number
    cursorCol: number
    content: string
  }
  /** Compute fresh TypeScript 5.9 diagnostics on the live buffer */
  getDiagnostics(): Promise<{
    activeTab: string
    errorCount: number
    warningCount: number
    diagnostics: ScriptTsDiagnostic[]
  }>
  /** Replace the full CodeMirror 6 buffer content (preserving undo history) */
  applyBuffer(content: string, options?: { filename?: string; wildcardRule?: string }): { filename: string; lineCount: number; hasUnsavedChanges: boolean }
  /** Apply a search/replace patch inside the live CodeMirror 6 buffer (preserving undo history) */
  applyPatch(search: string, replace: string, replaceAll?: boolean): { filename: string; replacements: number; lineCount: number; hasUnsavedChanges: boolean }
  /** Revert unsaved buffer modifications back to last saved content */
  discardChanges(): { filename: string; lineCount: number }
  /** Move cursor and scroll CodeMirror 6 to a 1-based line number */
  navigateToLine(line: number): { filename: string; line: number }
  /** Persist the active editable buffer to Local Browser storage (`chrome.storage.local`) */
  saveLocal(): Promise<{ filename: string; saved: boolean }>
  /** Close the editor subview and return to the Capabilities list */
  close(): void
}

interface ViewerLabels {
  backTip: string
  renameTip: string
  readOnlyBadge: string
  loading: string
  loadFailed: string
  copyTip: string
  copiedToast: string
  openGitHubTip: string
  openEditorTip: string
  saveTip: string
  linesUnit: string
}

const VIEWER_LABELS: Record<Locale, ViewerLabels> = {
  en: {
    backTip: 'Back to Capabilities list (Esc)',
    renameTip: 'Rename file',
    readOnlyBadge: 'Read-only preview',
    loading: 'Loading source code…',
    loadFailed: 'Unable to load source code.',
    copyTip: 'Copy source code',
    copiedToast: 'Copied source code to clipboard.',
    openGitHubTip: 'Open in public GitHub repository',
    openEditorTip: 'Open in Web Editor',
    saveTip: 'Save to Local Browser (⌘S / Ctrl+S)',
    linesUnit: 'lines',
  },
  zh: {
    backTip: '返回能力列表 (Esc)',
    renameTip: '修改文件名',
    readOnlyBadge: '只读源码预览',
    loading: '正在加载源码…',
    loadFailed: '无法加载源码内容。',
    copyTip: '复制源码',
    copiedToast: '已复制源码到剪贴板。',
    openGitHubTip: '在公开 GitHub 仓库中查看',
    openEditorTip: '在网页编辑器中打开',
    saveTip: '保存到本机运行 (⌘S / Ctrl+S)',
    linesUnit: '行',
  },
  cht: {
    backTip: '返回能力清單 (Esc)',
    renameTip: '修改檔案名稱',
    readOnlyBadge: '唯讀原始碼預覽',
    loading: '正在載入原始碼…',
    loadFailed: '無法載入原始碼內容。',
    copyTip: '複製原始碼',
    copiedToast: '已複製原始碼到剪貼簿。',
    openGitHubTip: '在公開 GitHub 儲存庫檢視',
    openEditorTip: '在網頁編輯器中開啟',
    saveTip: '儲存至本機執行 (⌘S / Ctrl+S)',
    linesUnit: '行',
  },
  ja: {
    backTip: '一覧に戻る (Esc)',
    renameTip: 'ファイル名を変更',
    readOnlyBadge: '読み取り専用プレビュー',
    loading: 'ソースコードを読み込み中…',
    loadFailed: 'ソースコードを読み込めませんでした。',
    copyTip: 'ソースコードをコピー',
    copiedToast: 'クリップボードにコピーしました。',
    openGitHubTip: '公開 GitHub リポジトリで開く',
    openEditorTip: 'Web エディタで開く',
    saveTip: 'ローカルブラウザに保存 (⌘S / Ctrl+S)',
    linesUnit: '行',
  },
  ko: {
    backTip: '목록으로 돌아가기 (Esc)',
    renameTip: '파일 이름 변경',
    readOnlyBadge: '읽기 전용 미리보기',
    loading: '소스 코드를 불러오는 중…',
    loadFailed: '소스 코드를 불러올 수 없습니다.',
    copyTip: '소스 코드 복사',
    copiedToast: '클립보드에 복사되었습니다.',
    openGitHubTip: '공개 GitHub 저장소에서 열기',
    openEditorTip: '웹 에디터에서 열기',
    saveTip: '로컬 브라우저에 저장 (⌘S / Ctrl+S)',
    linesUnit: '줄',
  },
  de: {
    backTip: 'Zurück zur Liste (Esc)',
    renameTip: 'Dateiname ändern',
    readOnlyBadge: 'Schreibgeschützte Vorschau',
    loading: 'Quellcode wird geladen…',
    loadFailed: 'Quellcode konnte nicht geladen werden.',
    copyTip: 'Quellcode kopieren',
    copiedToast: 'Quellcode in die Zwischenablage kopiert.',
    openGitHubTip: 'Auf GitHub öffnen',
    openEditorTip: 'Im Web-Editor öffnen',
    saveTip: 'Im lokalen Browser speichern (⌘S / Ctrl+S)',
    linesUnit: 'Zeilen',
  },
  es: {
    backTip: 'Volver a la lista (Esc)',
    renameTip: 'Cambiar nombre de archivo',
    readOnlyBadge: 'Vista previa de solo lectura',
    loading: 'Cargando código fuente…',
    loadFailed: 'No se pudo cargar el código fuente.',
    copyTip: 'Copiar código fuente',
    copiedToast: 'Código copiado al portapapeles.',
    openGitHubTip: 'Abrir en GitHub público',
    openEditorTip: 'Abrir en el editor web',
    saveTip: 'Guardar en navegador local (⌘S / Ctrl+S)',
    linesUnit: 'líneas',
  },
  fr: {
    backTip: 'Retour à la liste (Esc)',
    renameTip: 'Renommer le fichier',
    readOnlyBadge: 'Aperçu en lecture seule',
    loading: 'Chargement du code source…',
    loadFailed: 'Impossible de charger le code source.',
    copyTip: 'Copier le code source',
    copiedToast: 'Code copié dans le presse-papiers.',
    openGitHubTip: 'Ouvrir sur GitHub public',
    openEditorTip: 'Ouvrir dans l’éditeur web',
    saveTip: 'Enregistrer dans le navigateur local (⌘S / Ctrl+S)',
    linesUnit: 'lignes',
  },
  'pt-BR': {
    backTip: 'Voltar para a lista (Esc)',
    renameTip: 'Renomear arquivo',
    readOnlyBadge: 'Visualização somente leitura',
    loading: 'Carregando código-fonte…',
    loadFailed: 'Não foi possível carregar o código-fonte.',
    copyTip: 'Copiar código-fonte',
    copiedToast: 'Código copiado para a área de transferência.',
    openGitHubTip: 'Abrir no GitHub público',
    openEditorTip: 'Abrir no editor web',
    saveTip: 'Salvar no navegador local (⌘S / Ctrl+S)',
    linesUnit: 'linhas',
  },
  ru: {
    backTip: 'Назад к списку (Esc)',
    renameTip: 'Переименовать файл',
    readOnlyBadge: 'Просмотр (только чтение)',
    loading: 'Загрузка исходного кода…',
    loadFailed: 'Не удалось загрузить исходный код.',
    copyTip: 'Копировать исходный код',
    copiedToast: 'Код скопирован в буфер обмена.',
    openGitHubTip: 'Открыть в публичном GitHub',
    openEditorTip: 'Открыть в веб-редакторе',
    saveTip: 'Сохранить в локальном браузере (⌘S / Ctrl+S)',
    linesUnit: 'строк',
  },
}

function resolveThemeMode(): 'light' | 'dark' {
  const root = document.documentElement
  const dataTheme = root.getAttribute('data-theme')
  if (dataTheme === 'dark') return 'dark'
  if (dataTheme === 'light') return 'light'
  if (root.classList.contains('dark')) return 'dark'
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

let activeTeardown: (() => void) | null = null
let activeEditorHandle: ActiveExtensionEditorHandle | null = null

/**
 * Return the currently mounted Capabilities CodeMirror 6 editor WebMCP handle, or `null` when on the list view.
 * @returns Active editor handle or `null`
 */
export function getActiveExtensionEditorHandle(): ActiveExtensionEditorHandle | null {
  return activeEditorHandle
}

/**
 * Close the active Capabilities in-page CodeMirror editor subview and return to the Capabilities list view.
 */
export function closeCapabilitySourceViewer(): void {
  activeEditorHandle = null
  if (activeTeardown) {
    const fn = activeTeardown
    activeTeardown = null
    fn()
  }
}

function resolveFixedExtension(initialFile: string, kind: 'script' | 'skill'): string {
  if (kind === 'skill') {
    return '.skill.md'
  }
  return /\.js$/i.test(initialFile.trim()) ? '.js' : '.ts'
}

function extractFilenameStem(raw: string, kind: 'script' | 'skill', fixedExt: string): string {
  let stem = raw.trim().replace(/[\\/]/g, '-')
  if (stem.toLowerCase().endsWith(fixedExt.toLowerCase())) {
    stem = stem.slice(0, stem.length - fixedExt.length)
  } else if (kind === 'skill') {
    stem = stem.replace(/\.(?:skill\.md|md)$/i, '')
  } else {
    stem = stem.replace(/\.(?:ts|js)$/i, '')
  }
  stem = stem.replace(/\.+$/, '').trim()
  if (!stem) {
    return kind === 'skill' ? 'my-page-workflow' : 'my-local-helper'
  }
  return stem
}

function buildFilenameWithFixedExtension(raw: string, kind: 'script' | 'skill', fixedExt: string): string {
  const stem = extractFilenameStem(raw, kind, fixedExt)
  const candidate = `${stem}${fixedExt}`
  if (kind === 'skill') {
    return isManagedSkillFilename(candidate) ? candidate : toManagedSkillFilename(stem)
  }
  return isManagedScriptFilename(candidate) ? candidate : `${stem}.ts`
}

/**
 * Open the built-in Capabilities inner editor page to author a brand-new browser-local Userscript or WebMCP Skill.
 * @param params Creation options (`kind`, optional `toast` and `onSaved` callback)
 * @returns Promise resolved once the CodeMirror 6 + TypeScript 5.9 editor subview is mounted
 */
export async function openCreateLocalCapabilityModal(params: {
  kind: 'script' | 'skill'
  file?: string
  initialContent?: string
  initialWildcardRule?: string
  toast?: MmToast
  onSaved?: () => void
}): Promise<void> {
  const localCopy = getLocalWorkspaceCopy()
  const defaultFile = params.file?.trim() || (params.kind === 'skill' ? 'my-page-workflow.skill.md' : 'my-local-helper.ts')
  return openCapabilitySourceViewer({
    kind: params.kind,
    file: defaultFile,
    title: defaultFile,
    scriptKey: LOCAL_WORKSPACE_SCRIPT_KEY,
    serviceLabel: localCopy.serviceLabel,
    createNew: true,
    ...(params.initialContent !== undefined ? { initialContent: params.initialContent } : {}),
    ...(params.initialWildcardRule !== undefined ? { initialWildcardRule: params.initialWildcardRule } : {}),
    toast: params.toast,
    onSaved: params.onSaved,
  })
}

/**
 * Open the Capabilities in-page CodeMirror 6 + TypeScript 5.9 subview (shares the exact same editor engine,
 * `GM_*`/`GME_*`/DOM typings, autocomplete, signature help, hover quick-info, and live TS diagnostics as Web `/editor`).
 * @param target Script or Skill metadata to inspect or edit
 * @returns Promise resolved when initial content finishes loading into CodeMirror
 */
export async function openCapabilitySourceViewer(target: CapabilitySourceViewTarget): Promise<void> {
  closeCapabilitySourceViewer()

  const hostApp = document.querySelector('mm-scripts-app')
  const listView = hostApp?.querySelector<HTMLElement>('[data-ref="scripts-list-view"]')
  const editorViewHost = hostApp?.querySelector<HTMLElement>('[data-ref="scripts-editor-view"]')
  if (!listView || !editorViewHost) {
    return
  }

  const labels = VIEWER_LABELS[currentLocale()] ?? VIEWER_LABELS.en
  const localCopy = getLocalWorkspaceCopy()
  const isEditableLocal = isLocalWorkspaceScriptKey(target.scriptKey) || target.createNew === true
  const fixedExt = resolveFixedExtension(target.file, target.kind)
  const initialNormalizedFile = isEditableLocal ? buildFilenameWithFixedExtension(target.file, target.kind, fixedExt) : target.file
  const pathRef = { current: initialNormalizedFile }
  const svcDisplay = target.serviceLabel || (isEditableLocal ? localCopy.serviceLabel : '')
  let persistedFile = initialNormalizedFile
  let persistedSkillId = target.skillId

  listView.classList.add('hidden')
  editorViewHost.classList.remove('hidden')
  editorViewHost.classList.add('flex')
  editorViewHost.replaceChildren()

  // 1. Minimal single-row header bar (filename text + pen icon to rename stem with locked suffix)
  const header = document.createElement('div')
  header.className = 'mm-scripts-head'

  const leftGroup = document.createElement('div')
  leftGroup.className = 'flex min-w-0 flex-1 items-center gap-2'

  const backBtn = document.createElement('button')
  backBtn.type = 'button'
  backBtn.className = 'mm-icon-btn'
  backBtn.setAttribute('aria-label', labels.backTip)
  backBtn.setAttribute('data-mm-tooltip', labels.backTip)
  backBtn.setAttribute('data-mm-tooltip-placement', 'bottom')
  const backIcon = document.createElement('span')
  backIcon.className = 'mm-icon-slot'
  backIcon.setAttribute('data-icon', 'back')
  backBtn.append(backIcon)

  const iconBadge = document.createElement('span')
  iconBadge.className =
    target.kind === 'skill'
      ? 'inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-purple-500/25 bg-purple-500/10 text-purple-500'
      : 'inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-mm-accent/25 bg-mm-accent/10 text-mm-accent'
  const iconSlot = document.createElement('span')
  iconSlot.className = 'mm-icon-slot !h-3.5 !w-3.5 !text-current'
  iconSlot.setAttribute('data-icon', target.kind === 'skill' ? 'chatSparkle' : 'scripts')
  iconBadge.append(iconSlot)

  let cmView: EditorView | null = null
  let loadedContent = ''
  let isRenamingFilename = false
  let stemInput: HTMLInputElement | null = null
  let stemMirror: HTMLSpanElement | null = null
  let extSpan: HTMLSpanElement | null = null
  let renameBtn: HTMLButtonElement | null = null
  let penIcon: HTMLSpanElement | null = null

  const nameWrap = document.createElement('div')
  const NAME_WRAP_REST_CLASS = 'inline-flex max-w-[65%] items-center rounded border border-transparent bg-transparent px-1.5 py-0.5 transition-colors'
  const NAME_WRAP_EDIT_CLASS = 'inline-flex max-w-[65%] items-center rounded border border-mm-accent bg-mm-canvas/90 px-1.5 py-0.5 transition-colors'
  nameWrap.className = NAME_WRAP_REST_CLASS

  const readOnlyTitleSpan = document.createElement('span')
  readOnlyTitleSpan.className = 'truncate font-mono text-xs font-semibold leading-5 text-mm-ink'
  readOnlyTitleSpan.textContent = pathRef.current

  const syncFilenameDisplay = (fullFilename: string): void => {
    readOnlyTitleSpan.textContent = fullFilename
    if (stemInput && stemMirror) {
      const nextStem = extractFilenameStem(fullFilename, target.kind, fixedExt)
      stemInput.value = nextStem
      stemMirror.textContent = nextStem || ' '
    }
  }

  const dirtyDot = document.createElement('span')
  dirtyDot.className = 'hidden h-2 w-2 shrink-0 rounded-full bg-amber-500'
  dirtyDot.title = 'Unsaved changes'

  const diagPill = document.createElement('span')
  diagPill.className = 'hidden shrink-0 rounded border border-red-500/30 bg-red-500/10 px-1.5 py-0.5 font-mono text-[10px] font-medium leading-none text-red-500'

  const languageCompartment = new Compartment()

  const syncDirtyDot = (): void => {
    if (!isEditableLocal) return
    const docChanged = cmView ? cmView.state.doc.toString() !== loadedContent : false
    const nameChanged = pathRef.current !== persistedFile
    dirtyDot.classList.toggle('hidden', !(docChanged || nameChanged))
  }

  const exitRenameEditMode = (commit: boolean): void => {
    if (!isEditableLocal || !isRenamingFilename || !stemInput || !stemMirror || !extSpan) {
      return
    }
    isRenamingFilename = false
    if (commit) {
      const nextFile = buildFilenameWithFixedExtension(stemInput.value, target.kind, fixedExt)
      pathRef.current = nextFile
      syncFilenameDisplay(nextFile)
      syncDirtyDot()
      if (cmView) {
        cmView.dispatch({
          effects: languageCompartment.reconfigure(buildCodeMirrorLanguage(undefined, nextFile)),
        })
        forceLinting(cmView)
      }
    } else {
      syncFilenameDisplay(pathRef.current)
    }
    stemInput.readOnly = true
    stemInput.tabIndex = -1
    stemInput.classList.add('pointer-events-none')
    stemInput.setSelectionRange(0, 0)
    nameWrap.className = NAME_WRAP_REST_CLASS
    extSpan.classList.remove('text-mm-text-muted')
    extSpan.classList.add('text-mm-ink')
    penIcon?.classList.remove('!text-mm-accent')
  }

  const enterRenameEditMode = (): void => {
    if (!isEditableLocal || !stemInput || !stemMirror || !extSpan) {
      return
    }
    isRenamingFilename = true
    syncFilenameDisplay(pathRef.current)
    nameWrap.className = NAME_WRAP_EDIT_CLASS
    extSpan.classList.remove('text-mm-ink')
    extSpan.classList.add('text-mm-text-muted')
    penIcon?.classList.add('!text-mm-accent')
    stemInput.readOnly = false
    stemInput.tabIndex = 0
    stemInput.classList.remove('pointer-events-none')
    stemInput.focus()
    stemInput.select()
  }

  if (isEditableLocal) {
    const initialStem = extractFilenameStem(pathRef.current, target.kind, fixedExt)
    const stemGrid = document.createElement('span')
    stemGrid.style.display = 'inline-grid'
    stemGrid.style.alignItems = 'center'
    stemGrid.className = 'min-w-0'

    stemMirror = document.createElement('span')
    stemMirror.style.gridArea = '1 / 1'
    stemMirror.setAttribute('aria-hidden', 'true')
    stemMirror.className = 'pointer-events-none invisible m-0 whitespace-pre border-0 p-0 pr-[1px] font-mono text-xs font-semibold leading-5'
    stemMirror.textContent = initialStem || ' '

    stemInput = document.createElement('input')
    stemInput.type = 'text'
    stemInput.size = 1
    stemInput.readOnly = true
    stemInput.tabIndex = -1
    stemInput.spellcheck = false
    stemInput.value = initialStem
    stemInput.style.gridArea = '1 / 1'
    stemInput.setAttribute('aria-label', localCopy.filenameLabel)
    stemInput.className =
      'pointer-events-none m-0 w-full min-w-[1ch] appearance-none border-0 bg-transparent p-0 pr-[1px] font-mono text-xs font-semibold leading-5 text-mm-ink outline-none'

    stemGrid.append(stemMirror, stemInput)

    extSpan = document.createElement('span')
    extSpan.className = 'm-0 shrink-0 select-none border-0 p-0 font-mono text-xs font-semibold leading-5 text-mm-ink'
    extSpan.textContent = fixedExt

    nameWrap.append(stemGrid, extSpan)
    nameWrap.addEventListener('dblclick', () => {
      if (!isRenamingFilename) {
        enterRenameEditMode()
      }
    })

    stemInput.addEventListener('input', () => {
      if (!stemInput || !stemMirror) return
      stemMirror.textContent = stemInput.value || ' '
    })
    stemInput.addEventListener('keydown', (e) => {
      if (!isRenamingFilename) return
      if (e.key === 'Enter') {
        e.preventDefault()
        e.stopPropagation()
        exitRenameEditMode(true)
        cmView?.focus()
      } else if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        exitRenameEditMode(false)
        cmView?.focus()
      }
    })
    stemInput.addEventListener('blur', () => {
      if (isRenamingFilename) {
        exitRenameEditMode(true)
      }
    })

    renameBtn = document.createElement('button')
    renameBtn.type = 'button'
    renameBtn.className = 'mm-icon-btn !h-6 !w-6'
    renameBtn.setAttribute('aria-label', labels.renameTip)
    renameBtn.setAttribute('data-mm-tooltip', labels.renameTip)
    renameBtn.setAttribute('data-mm-tooltip-placement', 'bottom')
    penIcon = document.createElement('span')
    penIcon.className = 'mm-icon-slot !h-3.5 !w-3.5 text-mm-icon'
    penIcon.setAttribute('data-icon', 'editor')
    renameBtn.append(penIcon)
    renameBtn.addEventListener('mousedown', (e) => {
      if (isRenamingFilename) {
        e.preventDefault()
      }
    })
    renameBtn.addEventListener('click', () => {
      if (isRenamingFilename) {
        exitRenameEditMode(true)
        cmView?.focus()
      } else {
        enterRenameEditMode()
      }
    })
  } else {
    nameWrap.append(readOnlyTitleSpan)
  }

  leftGroup.append(backBtn, iconBadge, nameWrap)
  if (renameBtn) {
    leftGroup.append(renameBtn)
  }
  leftGroup.append(dirtyDot, diagPill)

  if (!isEditableLocal) {
    const modePill = document.createElement('span')
    modePill.className = 'shrink-0 rounded border border-mm-border-light bg-mm-canvas px-1.5 py-0.5 text-[10px] leading-none text-mm-text-muted'
    modePill.textContent = labels.readOnlyBadge
    leftGroup.append(modePill)
  }

  // Right icon-only action toolbar with tooltips
  const actionsGroup = document.createElement('div')
  actionsGroup.className = 'flex shrink-0 items-center gap-1.5'

  if (target.kind === 'script' && !target.createNew) {
    const rulesBtn = document.createElement('button')
    rulesBtn.type = 'button'
    rulesBtn.className = 'mm-icon-btn'
    rulesBtn.setAttribute('aria-label', t('scripts.manageLocalRules'))
    rulesBtn.setAttribute('data-mm-tooltip', t('scripts.manageLocalRules'))
    rulesBtn.setAttribute('data-mm-tooltip-placement', 'bottom')
    const rulesIcon = document.createElement('span')
    rulesIcon.className = 'mm-icon-slot'
    rulesIcon.setAttribute('data-icon', 'rulesManage')
    rulesBtn.append(rulesIcon)
    rulesBtn.addEventListener('click', () => {
      navigateExtensionPage(buildRulesPageScriptUrl(target.scriptKey, pathRef.current))
    })
    actionsGroup.append(rulesBtn)
  }

  let saveBtn: HTMLButtonElement | null = null
  if (isEditableLocal) {
    saveBtn = document.createElement('button')
    saveBtn.type = 'button'
    saveBtn.disabled = true
    saveBtn.className = 'mm-icon-btn !bg-mm-accent !text-white hover:!opacity-90 disabled:opacity-40'
    saveBtn.setAttribute('aria-label', labels.saveTip)
    saveBtn.setAttribute('data-mm-tooltip', labels.saveTip)
    saveBtn.setAttribute('data-mm-tooltip-placement', 'bottom')
    const saveIcon = document.createElement('span')
    saveIcon.className = 'mm-icon-slot !h-4 !w-4 !text-white'
    saveIcon.setAttribute('data-icon', 'save')
    saveBtn.append(saveIcon)
    actionsGroup.append(saveBtn)
  } else {
    const isOfficialDemo = isOfficialDemoEndpoint({ baseUrl: target.serviceUrl, scriptKey: target.scriptKey })
    if (isOfficialDemo || (target.serviceUrl && !target.serviceUrl.startsWith('local://'))) {
      const extLink = document.createElement('a')
      extLink.href = isOfficialDemo ? buildOfficialDemoGitHubFileUrl(target.file) : `${target.serviceUrl!.replace(/\/+$/, '')}/editor?file=${encodeURIComponent(target.file)}`
      extLink.target = '_blank'
      extLink.rel = 'noopener noreferrer'
      extLink.className = 'mm-icon-btn no-underline'
      const extTip = isOfficialDemo ? labels.openGitHubTip : labels.openEditorTip
      extLink.setAttribute('aria-label', extTip)
      extLink.setAttribute('data-mm-tooltip', extTip)
      extLink.setAttribute('data-mm-tooltip-placement', 'bottom')
      const extIcon = document.createElement('span')
      extIcon.className = 'mm-icon-slot'
      extIcon.setAttribute('data-icon', 'externalLink')
      extLink.append(extIcon)
      actionsGroup.append(extLink)
    }
  }

  header.append(leftGroup, actionsGroup)
  editorViewHost.append(header)

  // 3. Full-height CodeMirror 6 + TypeScript 5.9 container
  const cmMount = document.createElement('div')
  cmMount.className = 'h-full min-h-0 flex-1 overflow-hidden bg-mm-surface'
  const loadingMsg = document.createElement('div')
  loadingMsg.className = 'px-5 py-10 text-center text-xs text-mm-text-muted'
  loadingMsg.textContent = labels.loading
  cmMount.append(loadingMsg)
  editorViewHost.append(cmMount)

  hydrateMmIcons(editorViewHost)

  let themeObserver: MutationObserver | null = null
  let destroyed = false
  let latestDiagnostics: ScriptTsDiagnostic[] = []
  let isCreateNewSession = Boolean(target.createNew)

  const teardown = (): void => {
    if (destroyed) return
    destroyed = true
    activeEditorHandle = null
    window.removeEventListener('keydown', onWindowKeyDown)
    themeObserver?.disconnect()
    themeObserver = null
    cmView?.destroy()
    cmView = null
    editorViewHost.replaceChildren()
    editorViewHost.classList.add('hidden')
    editorViewHost.classList.remove('flex')
    listView.classList.remove('hidden')
  }
  activeTeardown = teardown

  backBtn.addEventListener('click', () => {
    closeCapabilitySourceViewer()
  })

  const handleSaveLocal = async (options?: { stayOpen?: boolean }): Promise<string> => {
    if (!isEditableLocal || !cmView || !saveBtn || saveBtn.disabled) {
      throw new Error('Editor is not ready or is in read-only mode.')
    }
    const content = cmView.state.doc.toString()
    if (!content.trim()) {
      throw new Error('Buffer content cannot be empty.')
    }
    if (isRenamingFilename) {
      exitRenameEditMode(true)
    }
    const finalFile = buildFilenameWithFixedExtension(pathRef.current, target.kind, fixedExt)
    pathRef.current = finalFile
    saveBtn.disabled = true

    try {
      if (target.kind === 'skill') {
        const stem = finalFile.replace(/\.skill\.md$/i, '').trim() || 'local-skill'
        const nextSkillId = `local:${stem}`
        const res = await sendShellMessage({
          type: 'AGENT_SKILLS_UPSERT',
          details: {
            id: nextSkillId,
            target: 'local',
            filename: finalFile,
            content,
          },
        })
        if (!res.ok) {
          throw new Error(res.error)
        }
        if (!isCreateNewSession && persistedSkillId && persistedSkillId !== nextSkillId && persistedSkillId.startsWith('local:')) {
          await sendShellMessage({
            type: 'AGENT_SKILLS_DELETE',
            details: { id: persistedSkillId, scriptKey: LOCAL_WORKSPACE_SCRIPT_KEY, filename: persistedFile },
          }).catch(() => undefined)
        }
        persistedSkillId = nextSkillId
      } else {
        const res = await sendShellMessage({
          type: 'AGENT_SCRIPTS_UPSERT',
          details: {
            scriptKey: LOCAL_WORKSPACE_SCRIPT_KEY,
            file: finalFile,
            content,
            enabled: true,
            ...(target.initialWildcardRule?.trim() ? { wildcardRule: target.initialWildcardRule.trim() } : {}),
          },
        })
        if (!res.ok) {
          throw new Error(res.error)
        }
        if (!isCreateNewSession && persistedFile && persistedFile !== finalFile) {
          await sendShellMessage({
            type: 'AGENT_SCRIPTS_DELETE',
            details: { scriptKey: LOCAL_WORKSPACE_SCRIPT_KEY, file: persistedFile },
          }).catch(() => undefined)
        }
      }
      loadedContent = content
      persistedFile = finalFile
      syncFilenameDisplay(finalFile)
      dirtyDot.classList.add('hidden')
      target.toast?.show(localCopy.savedToast, 'success')
      target.onSaved?.()
      if (isCreateNewSession && !options?.stayOpen) {
        closeCapabilitySourceViewer()
      } else {
        isCreateNewSession = false
      }
      return finalFile
    } catch (err) {
      target.toast?.show(err instanceof Error ? err.message : labels.loadFailed, 'error')
      throw err
    } finally {
      if (!destroyed && saveBtn) {
        saveBtn.disabled = false
      }
    }
  }

  saveBtn?.addEventListener('click', () => {
    void handleSaveLocal().catch(() => undefined)
  })

  const onSaveRef = {
    current: isEditableLocal
      ? () => {
          void handleSaveLocal().catch(() => undefined)
        }
      : undefined,
  }

  const onWindowKeyDown = (e: KeyboardEvent): void => {
    if (e.key === 'Escape' && !cmMount.querySelector('.cm-panels') && !cmMount.querySelector('.cm-tooltip-autocomplete')) {
      e.preventDefault()
      closeCapabilitySourceViewer()
      return
    }
    if (isEditableLocal && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
      e.preventDefault()
      void handleSaveLocal().catch(() => undefined)
    }
  }
  window.addEventListener('keydown', onWindowKeyDown)

  // Warm up shared TypeScript 5.9 Web Worker with full `GM_*` / `GME_*` / DOM ambient typings in parallel
  if (isTypeScriptIntelligenceFile(pathRef.current)) {
    void syncTsWorkerExtraLibs(EXTENSION_EXTRA_LIBS).then(() => {
      if (!destroyed && cmView) {
        forceLinting(cmView)
      }
    })
  }

  try {
    if (target.initialContent !== undefined) {
      loadedContent = target.initialContent
    } else if (target.createNew) {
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

    if (destroyed) {
      return
    }
    if (!loadedContent && !target.createNew) {
      throw new Error(labels.loadFailed)
    }

    cmMount.replaceChildren()
    const themeCompartment = new Compartment()

    const handleDiagnostics = (diagnostics: ScriptTsDiagnostic[]): void => {
      latestDiagnostics = diagnostics
      if (destroyed || !isTypeScriptIntelligenceFile(pathRef.current)) {
        diagPill.classList.add('hidden')
        return
      }
      const errCount = diagnostics.filter((d) => d.severity === 'error').length
      if (errCount > 0) {
        diagPill.classList.remove('hidden')
        diagPill.textContent = `${errCount} error${errCount > 1 ? 's' : ''}`
      } else {
        diagPill.classList.add('hidden')
      }
    }

    const startState = EditorState.create({
      doc: loadedContent,
      extensions: [
        lineNumbers(),
        highlightActiveLineGutter(),
        highlightSpecialChars(),
        history(),
        foldGutter(),
        drawSelection(),
        EditorState.allowMultipleSelections.of(true),
        indentOnInput(),
        bracketMatching(),
        closeBrackets(),
        highlightActiveLine(),
        highlightSelectionMatches(),
        buildCodeMirrorKeymap(onSaveRef),
        themeCompartment.of(buildCodeMirrorTheme(resolveThemeMode())),
        languageCompartment.of(buildCodeMirrorLanguage(undefined, pathRef.current)),
        EditorState.readOnly.of(!isEditableLocal),
        EditorView.editable.of(isEditableLocal),
        ...buildTypeScriptIntelligenceExtensions(pathRef, handleDiagnostics),
        EditorView.updateListener.of((update) => {
          if (isEditableLocal && update.docChanged) {
            const isDirty = update.state.doc.toString() !== loadedContent || pathRef.current !== persistedFile
            dirtyDot.classList.toggle('hidden', !isDirty)
          }
        }),
      ],
    })

    cmView = new EditorView({
      state: startState,
      parent: cmMount,
    })

    activeEditorHandle = {
      getSessionSnapshot() {
        const docText = cmView ? cmView.state.doc.toString() : loadedContent
        const lines = cmView ? cmView.state.doc.lines : docText.split('\n').length
        return {
          activeTab: pathRef.current,
          kind: target.kind,
          scriptKey: target.scriptKey,
          serviceLabel: svcDisplay,
          readOnly: !isEditableLocal,
          createNew: isCreateNewSession,
          hasUnsavedChanges: isEditableLocal && docText !== loadedContent,
          lineCount: lines,
          errorCount: latestDiagnostics.filter((d) => d.severity === 'error').length,
          warningCount: latestDiagnostics.filter((d) => d.severity === 'warning').length,
        }
      },
      getActiveBuffer() {
        if (!cmView) {
          return {
            filename: pathRef.current,
            kind: target.kind,
            scriptKey: target.scriptKey,
            readOnly: !isEditableLocal,
            hasUnsavedChanges: false,
            lineCount: loadedContent.split('\n').length,
            cursorLine: 1,
            cursorCol: 1,
            content: loadedContent,
          }
        }
        const headPos = cmView.state.selection.main.head
        const lineObj = cmView.state.doc.lineAt(headPos)
        const content = cmView.state.doc.toString()
        return {
          filename: pathRef.current,
          kind: target.kind,
          scriptKey: target.scriptKey,
          readOnly: !isEditableLocal,
          hasUnsavedChanges: isEditableLocal && content !== loadedContent,
          lineCount: cmView.state.doc.lines,
          cursorLine: lineObj.number,
          cursorCol: headPos - lineObj.from + 1,
          content,
        }
      },
      async getDiagnostics() {
        const docText = cmView ? cmView.state.doc.toString() : loadedContent
        if (!isTypeScriptIntelligenceFile(pathRef.current)) {
          return { activeTab: pathRef.current, errorCount: 0, warningCount: 0, diagnostics: [] }
        }
        await syncTsWorkerExtraLibs(EXTENSION_EXTRA_LIBS)
        const fresh = await requestTsDiagnostics(pathRef.current, docText)
        latestDiagnostics = fresh
        handleDiagnostics(fresh)
        return {
          activeTab: pathRef.current,
          errorCount: fresh.filter((d) => d.severity === 'error').length,
          warningCount: fresh.filter((d) => d.severity === 'warning').length,
          diagnostics: fresh,
        }
      },
      applyBuffer(nextContent, options) {
        if (!isEditableLocal || !cmView) {
          throw new Error('Active capability is a read-only remote/Demo file. Call mm_capabilities_fork_to_local first to fork an editable copy into Local Browser workspace.')
        }
        if (options?.filename?.trim()) {
          const normalized = buildFilenameWithFixedExtension(options.filename, target.kind, fixedExt)
          pathRef.current = normalized
          syncFilenameDisplay(normalized)
          syncDirtyDot()
          cmView.dispatch({
            effects: languageCompartment.reconfigure(buildCodeMirrorLanguage(undefined, normalized)),
          })
        }
        cmView.dispatch({
          changes: { from: 0, to: cmView.state.doc.length, insert: nextContent },
        })
        forceLinting(cmView)
        return {
          filename: pathRef.current,
          lineCount: cmView.state.doc.lines,
          hasUnsavedChanges: nextContent !== loadedContent,
        }
      },
      applyPatch(search, replace, replaceAll = false) {
        if (!isEditableLocal || !cmView) {
          throw new Error('Active capability is a read-only remote/Demo file. Call mm_capabilities_fork_to_local first to fork an editable copy into Local Browser workspace.')
        }
        const currentText = cmView.state.doc.toString()
        if (!search || !currentText.includes(search)) {
          throw new Error(`Search pattern not found in active buffer "${pathRef.current}". Call editor_get_active_buffer to inspect exact lines first.`)
        }
        const changes: Array<{ from: number; to: number; insert: string }> = []
        let cursor = 0
        while (cursor <= currentText.length) {
          const foundIdx = currentText.indexOf(search, cursor)
          if (foundIdx === -1) break
          changes.push({ from: foundIdx, to: foundIdx + search.length, insert: replace })
          if (!replaceAll) break
          cursor = foundIdx + search.length
        }
        cmView.dispatch({ changes })
        forceLinting(cmView)
        const updatedText = cmView.state.doc.toString()
        return {
          filename: pathRef.current,
          replacements: changes.length,
          lineCount: cmView.state.doc.lines,
          hasUnsavedChanges: updatedText !== loadedContent,
        }
      },
      discardChanges() {
        if (!isEditableLocal || !cmView) {
          throw new Error('Active capability is read-only.')
        }
        cmView.dispatch({
          changes: { from: 0, to: cmView.state.doc.length, insert: loadedContent },
        })
        forceLinting(cmView)
        dirtyDot.classList.add('hidden')
        return {
          filename: pathRef.current,
          lineCount: cmView.state.doc.lines,
        }
      },
      navigateToLine(line) {
        if (!cmView) {
          throw new Error('CodeMirror editor is not mounted.')
        }
        const clampedLine = Math.max(1, Math.min(Math.floor(line), cmView.state.doc.lines))
        const lineObj = cmView.state.doc.line(clampedLine)
        cmView.dispatch({
          selection: { anchor: lineObj.from },
          effects: EditorView.scrollIntoView(lineObj.from, { y: 'center' }),
        })
        return { filename: pathRef.current, line: clampedLine }
      },
      async saveLocal() {
        const savedFile = await handleSaveLocal({ stayOpen: true })
        return { filename: savedFile, saved: true }
      },
      close() {
        closeCapabilitySourceViewer()
      },
    }

    themeObserver = new MutationObserver(() => {
      cmView?.dispatch({
        effects: themeCompartment.reconfigure(buildCodeMirrorTheme(resolveThemeMode())),
      })
    })
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme', 'class'],
    })

    if (saveBtn) saveBtn.disabled = false
    if (isEditableLocal) {
      cmView.focus()
    }
  } catch (err) {
    if (destroyed) return
    const errDiv = document.createElement('div')
    errDiv.className = 'px-5 py-10 text-center text-xs text-red-500'
    errDiv.textContent = err instanceof Error ? err.message : labels.loadFailed
    cmMount.replaceChildren(errDiv)
  }
}
