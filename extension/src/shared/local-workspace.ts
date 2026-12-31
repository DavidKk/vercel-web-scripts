import { type MagkyScriptRole, parseFilenameProvenance, parseUserscriptProvenanceHeaders } from '@shared/capabilities/capability-metadata'
import { currentLocale, type Locale } from '@shared/i18n'
import { REMOTE_SCRIPT_CACHE_KEY, REMOTE_SCRIPT_ETAG_KEY } from '@shared/launcher-constants'
import { isManagedScriptFilename } from '@shared/managed-script-files'
import { RULE_CACHE_KEY } from '@shared/runtime-cache-clear'
import { compileLocalUserscriptsBundle, computeDeterministicLocalHash, extractUserscriptMeta } from '@shared/scripts/local-userscript-compiler'

import { GM_STORAGE_PREFIX } from '../bridge/constants'
import { scriptEnabledStorageKey, scriptInstalledStorageKey, scriptKeyRulesStorageKey } from './extension-multi-service-pure'
import { setScriptEnabled } from './extension-storage/script-enabled'
import { setScriptInstalled } from './extension-storage/script-installed'
import type { ExtensionRuleEntry, ManagedScriptListEntry } from './extension-storage/types'

/** Reserved `scriptKey` representing the built-in browser-local workspace (`chrome.storage.local`). */
export const LOCAL_WORKSPACE_SCRIPT_KEY = 'local'

/** Virtual origin URL assigned to the browser-local workspace bootstrap entry. */
export const LOCAL_WORKSPACE_BASE_URL = 'local://workspace'

/** Virtual script bundle URL recognized by `preset-core` for zero-network local execution. */
export const LOCAL_WORKSPACE_BUNDLE_URL = 'local://workspace/tampermonkey-remote.js'

/** Isolated GM storage scope (`vws_gm:Local:*`) for browser-local scripts. */
export const LOCAL_WORKSPACE_GM_SCOPE = 'Local'

/** `chrome.storage.local` key storing user-authored browser-local `.ts` / `.js` scripts. */
export const LOCAL_SCRIPTS_STORAGE_KEY = 'vws_local_scripts_v1'

/**
 * Persisted browser-local userscript record stored inside `chrome.storage.local`.
 */
export interface LocalScriptRecord {
  /** Managed filename (e.g. `my-helper.ts`) */
  file: string
  /** Raw `.ts` or `.js` userscript source text */
  content: string
  /** Display title parsed from `@name` or filename */
  name: string
  /** Optional summary parsed from `@description` */
  description?: string
  /** Optional semver parsed from `@version` */
  version?: string
  /** Optional author parsed from `@author` */
  author?: string
  /** Optional icon URL parsed from `@icon` */
  icon?: string
  /** Wildcard patterns parsed from `@match` / `@include` */
  matches: string[]
  /** Deterministic content hash */
  contentHash: string
  /** Optional capability suite slug */
  capabilityId?: string
  /** Optional paired skill filename */
  skillFile?: string | null
  /** Optional provenance role */
  role?: MagkyScriptRole
  /** Optional provenance source tag */
  source?: string
  /** Optional target site domain */
  site?: string
  /** Creation epoch timestamp (ms) */
  createdAt: number
  /** Last modification epoch timestamp (ms) */
  updatedAt: number
}

/**
 * Localized UI copy for the built-in browser-local workspace and code editor modal.
 */
export interface LocalWorkspaceUiCopy {
  /** Group / service label shown in Capabilities and Rules */
  serviceLabel: string
  /** Short badge text shown next to filename */
  badgeLabel: string
  /** Button label to create a new local userscript */
  newScriptBtn: string
  /** Button label to create a new local Skill */
  newSkillBtn: string
  /** Tooltip for editing local source code */
  editLocalTip: string
  /** Tooltip for deleting a local script or skill */
  deleteLocalTip: string
  /** Tooltip for pushing a local script or skill to a connected Personal server */
  pushToPersonalTip: string
  /** Confirmation prompt before deleting a local file */
  deleteConfirmText: string
  /** Modal badge when editing local code */
  editableBadge: string
  /** Filename field label */
  filenameLabel: string
  /** Optional URL match rule input label */
  urlRuleLabel: string
  /** Save button label */
  saveBtn: string
  /** Saving button label */
  savingBtn: string
  /** Saved toast message */
  savedToast: string
  /** Deleted toast message */
  deletedToast: string
  /** Pushed to personal server toast message */
  pushedToast: string
}

const LOCAL_WORKSPACE_COPY: Record<Locale, LocalWorkspaceUiCopy> = {
  en: {
    serviceLabel: 'Local Browser',
    badgeLabel: 'LOCAL',
    newScriptBtn: '+ Local Script',
    newSkillBtn: '+ Local Skill',
    editLocalTip: 'Edit local source code',
    deleteLocalTip: 'Delete from this browser',
    pushToPersonalTip: 'Push to Personal Server',
    deleteConfirmText: 'Delete this local capability from this browser?',
    editableBadge: 'Local · Editable',
    filenameLabel: 'Filename',
    urlRuleLabel: 'URL Rule (optional)',
    saveBtn: 'Save to Browser',
    savingBtn: 'Saving…',
    savedToast: 'Saved to Local Browser workspace.',
    deletedToast: 'Deleted from Local Browser workspace.',
    pushedToast: 'Pushed to your Personal Server.',
  },
  zh: {
    serviceLabel: '本机浏览器',
    badgeLabel: '本机',
    newScriptBtn: '+ 新建本地脚本',
    newSkillBtn: '+ 新建本地 Skill',
    editLocalTip: '编辑本机源码',
    deleteLocalTip: '从当前浏览器删除',
    pushToPersonalTip: '一键同步到个人服务端',
    deleteConfirmText: '确定从当前浏览器删除该本地能力吗？',
    editableBadge: '本机存储 · 可直接编辑',
    filenameLabel: '文件名',
    urlRuleLabel: '匹配网址规则（可选）',
    saveBtn: '保存到本机运行',
    savingBtn: '保存中…',
    savedToast: '已保存到本机浏览器工作区。',
    deletedToast: '已从本机浏览器删除。',
    pushedToast: '已推送同步到你的个人服务端。',
  },
  cht: {
    serviceLabel: '本機瀏覽器',
    badgeLabel: '本機',
    newScriptBtn: '+ 新增本地腳本',
    newSkillBtn: '+ 新增本地 Skill',
    editLocalTip: '編輯本機原始碼',
    deleteLocalTip: '從目前瀏覽器刪除',
    pushToPersonalTip: '推送至個人伺服器',
    deleteConfirmText: '確定從目前瀏覽器刪除此本地能力嗎？',
    editableBadge: '本機儲存 · 可編輯',
    filenameLabel: '檔案名稱',
    urlRuleLabel: '網址匹配規則（選填）',
    saveBtn: '儲存至本機執行',
    savingBtn: '儲存中…',
    savedToast: '已儲存至本機瀏覽器工作區。',
    deletedToast: '已從本機瀏覽器刪除。',
    pushedToast: '已推送至你的個人伺服器。',
  },
  ja: {
    serviceLabel: 'ローカルブラウザ',
    badgeLabel: 'LOCAL',
    newScriptBtn: '+ ローカルスクリプト',
    newSkillBtn: '+ ローカル Skill',
    editLocalTip: 'ローカルコードを編集',
    deleteLocalTip: 'このブラウザから削除',
    pushToPersonalTip: '個人サーバーへアップロード',
    deleteConfirmText: 'このローカル機能をブラウザから削除しますか？',
    editableBadge: 'ローカル · 編集可能',
    filenameLabel: 'ファイル名',
    urlRuleLabel: 'URL ルール（任意）',
    saveBtn: 'ブラウザに保存',
    savingBtn: '保存中…',
    savedToast: 'ローカルブラウザに保存しました。',
    deletedToast: 'ローカルブラウザから削除しました。',
    pushedToast: '個人サーバーへ保存しました。',
  },
  ko: {
    serviceLabel: '로컬 브라우저',
    badgeLabel: 'LOCAL',
    newScriptBtn: '+ 로컬 스크립트',
    newSkillBtn: '+ 로컬 Skill',
    editLocalTip: '로컬 소스 코드 편집',
    deleteLocalTip: '이 브라우저에서 삭제',
    pushToPersonalTip: '개인 서버로 업로드',
    deleteConfirmText: '이 로컬 항목을 브라우저에서 삭제하시겠습니까?',
    editableBadge: '로컬 · 편집 가능',
    filenameLabel: '파일 이름',
    urlRuleLabel: 'URL 규칙 (선택)',
    saveBtn: '브라우저에 저장',
    savingBtn: '저장 중…',
    savedToast: '로컬 브라우저에 저장되었습니다.',
    deletedToast: '로컬 브라우저에서 삭제되었습니다.',
    pushedToast: '개인 서버로 업로드되었습니다.',
  },
  de: {
    serviceLabel: 'Lokaler Browser',
    badgeLabel: 'LOCAL',
    newScriptBtn: '+ Lokales Skript',
    newSkillBtn: '+ Lokaler Skill',
    editLocalTip: 'Lokalen Quellcode bearbeiten',
    deleteLocalTip: 'Aus diesem Browser löschen',
    pushToPersonalTip: 'Auf persönlichen Server hochladen',
    deleteConfirmText: 'Dieses lokale Element aus dem Browser löschen?',
    editableBadge: 'Lokal · Bearbeitbar',
    filenameLabel: 'Dateiname',
    urlRuleLabel: 'URL-Regel (optional)',
    saveBtn: 'Im Browser speichern',
    savingBtn: 'Speichern…',
    savedToast: 'Im lokalen Browser gespeichert.',
    deletedToast: 'Aus dem lokalen Browser gelöscht.',
    pushedToast: 'Auf persönlichen Server hochgeladen.',
  },
  es: {
    serviceLabel: 'Navegador local',
    badgeLabel: 'LOCAL',
    newScriptBtn: '+ Script local',
    newSkillBtn: '+ Skill local',
    editLocalTip: 'Editar código local',
    deleteLocalTip: 'Eliminar de este navegador',
    pushToPersonalTip: 'Subir al servidor personal',
    deleteConfirmText: '¿Eliminar este elemento local del navegador?',
    editableBadge: 'Local · Editable',
    filenameLabel: 'Archivo',
    urlRuleLabel: 'Regla URL (opcional)',
    saveBtn: 'Guardar en navegador',
    savingBtn: 'Guardando…',
    savedToast: 'Guardado en el navegador local.',
    deletedToast: 'Eliminado del navegador local.',
    pushedToast: 'Subido a tu servidor personal.',
  },
  fr: {
    serviceLabel: 'Navigateur local',
    badgeLabel: 'LOCAL',
    newScriptBtn: '+ Script local',
    newSkillBtn: '+ Skill local',
    editLocalTip: 'Modifier le code local',
    deleteLocalTip: 'Supprimer de ce navigateur',
    pushToPersonalTip: 'Envoyer vers le serveur personnel',
    deleteConfirmText: 'Supprimer cet élément local du navigateur ?',
    editableBadge: 'Local · Modifiable',
    filenameLabel: 'Nom du fichier',
    urlRuleLabel: 'Règle URL (optionnel)',
    saveBtn: 'Enregistrer localement',
    savingBtn: 'Enregistrement…',
    savedToast: 'Enregistré dans le navigateur local.',
    deletedToast: 'Supprimé du navigateur local.',
    pushedToast: 'Envoyé vers votre serveur personnel.',
  },
  'pt-BR': {
    serviceLabel: 'Navegador local',
    badgeLabel: 'LOCAL',
    newScriptBtn: '+ Script local',
    newSkillBtn: '+ Skill local',
    editLocalTip: 'Editar código local',
    deleteLocalTip: 'Excluir deste navegador',
    pushToPersonalTip: 'Enviar ao servidor pessoal',
    deleteConfirmText: 'Excluir este item local deste navegador?',
    editableBadge: 'Local · Editável',
    filenameLabel: 'Arquivo',
    urlRuleLabel: 'Regra de URL (opcional)',
    saveBtn: 'Salvar no navegador',
    savingBtn: 'Salvando…',
    savedToast: 'Salvo no navegador local.',
    deletedToast: 'Excluído do navegador local.',
    pushedToast: 'Enviado ao seu servidor pessoal.',
  },
  ru: {
    serviceLabel: 'Локальный браузер',
    badgeLabel: 'LOCAL',
    newScriptBtn: '+ Локальный скрипт',
    newSkillBtn: '+ Локальный Skill',
    editLocalTip: 'Редактировать локальный код',
    deleteLocalTip: 'Удалить из этого браузера',
    pushToPersonalTip: 'Отправить на личный сервер',
    deleteConfirmText: 'Удалить этот локальный элемент из браузера?',
    editableBadge: 'Локально · Редактируемый',
    filenameLabel: 'Имя файла',
    urlRuleLabel: 'URL-правило (опционально)',
    saveBtn: 'Сохранить в браузере',
    savingBtn: 'Сохранение…',
    savedToast: 'Сохранено в локальном браузере.',
    deletedToast: 'Удалено из локального браузера.',
    pushedToast: 'Отправлено на ваш личный сервер.',
  },
}

/**
 * Return localized UI copy for the built-in browser-local workspace.
 * @param locale Explicit locale override (defaults to active extension locale)
 * @returns Localized strings
 */
export function getLocalWorkspaceCopy(locale: Locale = currentLocale()): LocalWorkspaceUiCopy {
  return LOCAL_WORKSPACE_COPY[locale] ?? LOCAL_WORKSPACE_COPY.en
}

/**
 * Check whether a `scriptKey` identifies the built-in browser-local workspace (`"local"`).
 * @param scriptKey Candidate scriptKey
 * @returns True when `scriptKey` normalizes to `"local"`
 */
export function isLocalWorkspaceScriptKey(scriptKey: string | null | undefined): boolean {
  return (scriptKey ?? '').trim().toLowerCase() === LOCAL_WORKSPACE_SCRIPT_KEY
}

/**
 * Build default starter code for a new browser-local TypeScript userscript.
 * @param activeHost Optional hostname of the current tab for a helpful `@match` default
 * @returns Starter userscript source text
 */
export function buildDefaultLocalScriptTemplate(activeHost = 'example.com'): string {
  const cleanHost =
    activeHost
      .trim()
      .replace(/^https?:\/\//i, '')
      .replace(/\/.*$/, '') || 'example.com'
  return [
    '// ==UserScript==',
    '// @name         My Local Page Helper',
    '// @version      0.1.0',
    `// @description  Custom local helper for ${cleanHost}`,
    `// @match        *://${cleanHost}/*`,
    '// @run-at       document-idle',
    '// ==/UserScript==',
    '',
    '(() => {',
    '  const badgeId = "magky-local-helper-tip";',
    '  if (document.getElementById(badgeId)) return;',
    '',
    '  console.info("[Magky Local] Running on", location.href);',
    '})();',
    '',
  ].join('\n')
}

/**
 * Build default starter Markdown for a new browser-local WebMCP Skill.
 * @returns Starter `SKILL.md` document
 */
export function buildDefaultLocalSkillTemplate(): string {
  return [
    '---',
    'name: my-page-workflow',
    'description: "Summarize structured data or automate a repeatable task on the current page"',
    'version: 0.1.0',
    'triggers:',
    '  autoRun: ask',
    '---',
    '',
    '# My Page Workflow',
    '',
    '1. Inspect the current page structure using `page_get_interactive_elements` or `page_read_text`.',
    '2. Perform the requested extraction or create a reusable local userscript with `ext_scripts_upsert` if the user wants zero-token automation.',
    '',
  ].join('\n')
}

/**
 * Load the raw filename-indexed map of browser-local userscripts from `chrome.storage.local`.
 * @returns Map of filename to {@link LocalScriptRecord}
 */
export async function loadLocalScriptsMap(): Promise<Record<string, LocalScriptRecord>> {
  const data = await chrome.storage.local.get(LOCAL_SCRIPTS_STORAGE_KEY)
  const raw = data?.[LOCAL_SCRIPTS_STORAGE_KEY]
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {}
  }
  const out: Record<string, LocalScriptRecord> = {}
  for (const [file, rec] of Object.entries(raw as Record<string, LocalScriptRecord>)) {
    if (rec && typeof rec === 'object' && typeof rec.content === 'string' && isManagedScriptFilename(file)) {
      out[file] = { ...rec, file }
    }
  }
  return out
}

/**
 * List all browser-local userscripts sorted alphabetically by filename.
 * @returns Array of {@link LocalScriptRecord}
 */
export async function listLocalScripts(): Promise<LocalScriptRecord[]> {
  const map = await loadLocalScriptsMap()
  return Object.values(map).sort((a, b) => a.file.localeCompare(b.file))
}

/**
 * Convert browser-local script records into {@link ManagedScriptListEntry} rows for Capabilities / Rules UIs.
 * @returns Managed script list entries for `scriptKey === "local"`
 */
export async function listLocalScriptsAsManagedEntries(): Promise<ManagedScriptListEntry[]> {
  const list = await listLocalScripts()
  return list.map((item) => ({
    file: item.file,
    name: item.name || item.file,
    ...(item.description ? { description: item.description } : {}),
    ...(item.version ? { version: item.version } : {}),
    ...(item.author ? { author: item.author } : {}),
    ...(item.icon ? { icon: item.icon } : {}),
    contentHash: item.contentHash,
    updatedAt: item.updatedAt,
    ...(item.capabilityId ? { capabilityId: item.capabilityId } : {}),
    ...(item.skillFile ? { skillFile: item.skillFile } : {}),
    ...(item.role ? { role: item.role } : {}),
    ...(item.source ? { source: item.source } : {}),
    ...(item.site ? { site: item.site } : {}),
  }))
}

/**
 * Read a single browser-local userscript by filename.
 * @param file Managed `.ts` or `.js` filename
 * @returns Matching {@link LocalScriptRecord} or `null`
 */
export async function getLocalScript(file: string): Promise<LocalScriptRecord | null> {
  const trimmed = file.trim()
  if (!trimmed || !isManagedScriptFilename(trimmed)) {
    return null
  }
  const map = await loadLocalScriptsMap()
  return map[trimmed] ?? null
}

function readLocalRulesFromRaw(raw: unknown): ExtensionRuleEntry[] {
  if (!Array.isArray(raw)) {
    return []
  }
  return raw.filter((r): r is ExtensionRuleEntry => Boolean(r && typeof r === 'object' && typeof (r as ExtensionRuleEntry).script === 'string'))
}

/**
 * Recompile all browser-local scripts and synchronize the compiled bundle + local URL rules
 * into isolated `Local` GM storage (`vws_gm:Local_*`) so `preset-core` executes them with zero network calls.
 * @returns Promise resolved after storage update
 */
export async function syncLocalWorkspaceRuntimeCache(): Promise<void> {
  const rulesKey = scriptKeyRulesStorageKey(LOCAL_WORKSPACE_SCRIPT_KEY)
  const [scriptsMap, rulesRaw] = await Promise.all([loadLocalScriptsMap(), chrome.storage.local.get(rulesKey)])
  const localRules = readLocalRulesFromRaw(rulesRaw?.[rulesKey]).filter((r) => r.enabled !== false && r.mode !== 'exclude')

  const compileInputs: Record<string, { content: string; updatedAt?: number }> = {}
  for (const [file, rec] of Object.entries(scriptsMap)) {
    compileInputs[file] = { content: rec.content, updatedAt: rec.updatedAt }
  }
  const { bundleCode, bundleHash } = compileLocalUserscriptsBundle(compileInputs)

  const cacheScope = encodeURIComponent(`${LOCAL_WORKSPACE_BASE_URL}|${LOCAL_WORKSPACE_SCRIPT_KEY}`)
  const gmPrefix = `${GM_STORAGE_PREFIX}${LOCAL_WORKSPACE_GM_SCOPE}_`
  const rulesJson = JSON.stringify(
    localRules.map((r) => ({
      id: r.id,
      wildcard: r.wildcard,
      script: r.script,
      ...(r.targetType ? { targetType: r.targetType } : {}),
    }))
  )

  await chrome.storage.local.set({
    [`${gmPrefix}${REMOTE_SCRIPT_CACHE_KEY}`]: bundleCode,
    [`${gmPrefix}${REMOTE_SCRIPT_CACHE_KEY}:${cacheScope}`]: bundleCode,
    [`${gmPrefix}${REMOTE_SCRIPT_ETAG_KEY}`]: bundleHash,
    [`${gmPrefix}${REMOTE_SCRIPT_ETAG_KEY}:${cacheScope}`]: bundleHash,
    [`${gmPrefix}${RULE_CACHE_KEY}`]: rulesJson,
  })
}

/**
 * Create or update a browser-local userscript, optionally seeding `@match` rules into `vws_scriptkey_rules:local`,
 * and recompile the `Local` GM runtime bundle immediately.
 * @param params Filename, raw `.ts`/`.js` content, optional enabled toggle, and optional extra URL wildcard rule
 * @returns Saved {@link LocalScriptRecord}
 */
export async function upsertLocalScript(params: { file: string; content: string; enabled?: boolean; wildcardRule?: string }): Promise<LocalScriptRecord> {
  const file = params.file.trim()
  if (!file || !isManagedScriptFilename(file)) {
    throw new Error('Invalid script filename (must end with .ts or .js).')
  }
  const content = params.content
  if (!content.trim()) {
    throw new Error('Script content cannot be empty.')
  }

  const now = Date.now()
  const map = await loadLocalScriptsMap()
  const existing = map[file]
  const meta = extractUserscriptMeta(content)
  const headerProv = parseUserscriptProvenanceHeaders(content)
  const fileProv = parseFilenameProvenance(file)
  const capabilityId = headerProv.capabilityId || fileProv.capabilityId
  const role = headerProv.role || fileProv.role
  const site = headerProv.site || fileProv.site

  const record: LocalScriptRecord = {
    file,
    content,
    name: meta.name || file.replace(/\.[^/.]+$/, ''),
    ...(meta.description ? { description: meta.description } : {}),
    ...(meta.version ? { version: meta.version } : {}),
    ...(meta.author ? { author: meta.author } : {}),
    ...(meta.icon ? { icon: meta.icon } : {}),
    matches: meta.matches,
    contentHash: computeDeterministicLocalHash(content),
    ...(capabilityId ? { capabilityId } : {}),
    ...(headerProv.skillFile !== undefined ? { skillFile: headerProv.skillFile } : capabilityId ? { skillFile: `${capabilityId}.skill.md` } : {}),
    ...(role ? { role } : {}),
    ...(headerProv.source ? { source: headerProv.source } : {}),
    ...(site ? { site } : {}),
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  }

  map[file] = record
  await chrome.storage.local.set({ [LOCAL_SCRIPTS_STORAGE_KEY]: map })
  await setScriptInstalled(LOCAL_WORKSPACE_SCRIPT_KEY, file, true)
  await setScriptEnabled(LOCAL_WORKSPACE_SCRIPT_KEY, file, params.enabled !== false)

  // Seed `@match` patterns or explicit `wildcardRule` into `vws_scriptkey_rules:local` so Local Rules UI displays them
  const rulesKey = scriptKeyRulesStorageKey(LOCAL_WORKSPACE_SCRIPT_KEY)
  const rulesData = await chrome.storage.local.get(rulesKey)
  const currentRules = readLocalRulesFromRaw(rulesData?.[rulesKey])
  const candidateWildcards = [...(params.wildcardRule?.trim() ? [params.wildcardRule.trim()] : []), ...(currentRules.some((r) => r.script === file) ? [] : meta.matches)]
  if (candidateWildcards.length > 0) {
    let mutated = false
    const nextRules = [...currentRules]
    for (const wildcard of candidateWildcards) {
      if (!wildcard) continue
      const dup = nextRules.some((r) => r.script === file && r.wildcard === wildcard && (r.mode ?? 'include') !== 'exclude')
      if (!dup) {
        nextRules.push({
          id: typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : `local-rule-${now}-${nextRules.length}`,
          wildcard,
          script: file,
          enabled: true,
          mode: 'include',
          targetType: 'script',
        })
        mutated = true
      }
    }
    if (mutated) {
      await chrome.storage.local.set({ [rulesKey]: nextRules })
    }
  }

  await syncLocalWorkspaceRuntimeCache()
  return record
}

/**
 * Delete a browser-local userscript and clean up its local rules and toggle keys.
 * @param file Managed `.ts` or `.js` filename
 * @returns `true` if an existing local script was deleted
 */
export async function deleteLocalScript(file: string): Promise<boolean> {
  const trimmed = file.trim()
  if (!trimmed) {
    return false
  }
  const map = await loadLocalScriptsMap()
  if (!(trimmed in map)) {
    return false
  }
  delete map[trimmed]
  const rulesKey = scriptKeyRulesStorageKey(LOCAL_WORKSPACE_SCRIPT_KEY)
  const rulesData = await chrome.storage.local.get(rulesKey)
  const currentRules = readLocalRulesFromRaw(rulesData?.[rulesKey])
  const filteredRules = currentRules.filter((r) => r.script !== trimmed)

  await Promise.all([
    chrome.storage.local.set({
      [LOCAL_SCRIPTS_STORAGE_KEY]: map,
      [rulesKey]: filteredRules,
    }),
    chrome.storage.local.remove([scriptEnabledStorageKey(LOCAL_WORKSPACE_SCRIPT_KEY, trimmed), scriptInstalledStorageKey(LOCAL_WORKSPACE_SCRIPT_KEY, trimmed)]),
  ])
  await syncLocalWorkspaceRuntimeCache()
  return true
}
