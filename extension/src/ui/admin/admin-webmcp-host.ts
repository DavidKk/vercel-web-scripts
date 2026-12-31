import { isLocalWorkspaceScriptKey, LOCAL_WORKSPACE_SCRIPT_KEY } from '@ext/shared/local-workspace'
import { sendShellMessage } from '@ext/shared/messages'
import type { WebMcpListedTool } from '@ext/shell/webmcp/webmcp-types'
import { currentLocale, currentLocalePreference, isLocalePreference, setLocale } from '@shared/i18n'
import { currentTheme, currentThemePreference, isThemePreference, setTheme } from '@shared/theme'

import { executeLivePageTool, getLivePageTools, publishLivePageTools } from '@/initializer/webmcp/livePageTools'
import { getDocumentModelContext, isWebMcpSupported, type WebMcpToolDefinition } from '@/initializer/webmcp/modelContext'
import { registerPageTools } from '@/initializer/webmcp/registerPageTool'

import type { MmScriptsApp } from '../scripts/mm-scripts-app'
import { reloadList } from '../scripts/mm-scripts-list-data'
import { closeCapabilitySourceViewer, getActiveExtensionEditorHandle, openCapabilitySourceViewer, openCreateLocalCapabilityModal } from '../scripts/mm-source-viewer-modal'
import { parseAdminHash } from './mm-admin-hash'

const ADMIN_WEBMCP_SCOPE = 'ext-admin-page'

function webMcpError(code: string, message: string) {
  return { ok: false as const, error: { code, message } }
}

function getScriptsApp(): MmScriptsApp | null {
  return document.querySelector('mm-scripts-app') as MmScriptsApp | null
}

function ensureOnCapabilitiesTab(): MmScriptsApp | null {
  const current = parseAdminHash(window.location.hash)
  if (current.tab !== 'scripts' || (current.subview && current.subview !== 'scripts')) {
    window.location.hash = '#scripts'
  }
  return getScriptsApp()
}

interface CapabilityLookupMatch {
  kind: 'script' | 'skill'
  file: string
  label: string
  scriptKey: string
  skillId?: string
  version?: string
  serviceLabel?: string
  serviceUrl?: string
  installed: boolean
  enabled: boolean
}

function findCapabilityInScriptsApp(app: MmScriptsApp | null, query: { file?: string; scriptKey?: string; kind?: 'script' | 'skill' }): CapabilityLookupMatch | null {
  if (!app || !Array.isArray(app.groups)) return null
  const rawFile = (query.file ?? '').trim()
  if (!rawFile) return null
  const normalizedQuery = rawFile.toLowerCase()
  const reqKey = query.scriptKey?.trim().toLowerCase() || ''

  for (const group of app.groups) {
    if (reqKey && group.scriptKey.toLowerCase() !== reqKey) {
      continue
    }
    if (query.kind !== 'skill') {
      const scriptMatch = group.rows.find(
        (r) => r.file.toLowerCase() === normalizedQuery || r.label.toLowerCase() === normalizedQuery || r.file.replace(/\.(ts|js)$/i, '').toLowerCase() === normalizedQuery
      )
      if (scriptMatch) {
        return {
          kind: 'script',
          file: scriptMatch.file,
          label: scriptMatch.label,
          scriptKey: scriptMatch.scriptKey,
          version: scriptMatch.version,
          serviceLabel: scriptMatch.serviceLabel,
          serviceUrl: scriptMatch.serviceUrl,
          installed: scriptMatch.installed,
          enabled: scriptMatch.enabled,
        }
      }
    }
    if (query.kind !== 'script') {
      const skillMatch = (group.skills ?? []).find(
        (sk) =>
          sk.file.toLowerCase() === normalizedQuery ||
          sk.id.toLowerCase() === normalizedQuery ||
          sk.label.toLowerCase() === normalizedQuery ||
          sk.file.replace(/\.skill\.md$/i, '').toLowerCase() === normalizedQuery
      )
      if (skillMatch) {
        return {
          kind: 'skill',
          file: skillMatch.file,
          label: skillMatch.label,
          scriptKey: skillMatch.scriptKey,
          skillId: skillMatch.id,
          version: skillMatch.version,
          serviceLabel: skillMatch.serviceLabel,
          serviceUrl: skillMatch.serviceUrl,
          installed: skillMatch.installed,
          enabled: skillMatch.enabled,
        }
      }
    }
  }
  return null
}

async function readCapabilitySource(target: { kind: 'script' | 'skill'; file: string; scriptKey?: string; skillId?: string }): Promise<string> {
  if (target.kind === 'skill') {
    const res = await sendShellMessage({
      type: 'AGENT_SKILLS_GET',
      details: { id: target.skillId, filename: target.file },
    })
    if (!res.ok || !('data' in res)) {
      throw new Error(!res.ok ? res.error : `Failed to load skill "${target.file}"`)
    }
    const payload = res.data as { content?: string; body?: string } | undefined
    return typeof payload?.content === 'string' ? payload.content : typeof payload?.body === 'string' ? payload.body : ''
  }
  const res = await sendShellMessage({
    type: 'AGENT_SCRIPTS_GET',
    details: { scriptKey: target.scriptKey, file: target.file },
  })
  if (!res.ok || !('data' in res)) {
    throw new Error(!res.ok ? res.error : `Failed to load script "${target.file}"`)
  }
  const payload = res.data as { content?: string } | undefined
  return typeof payload?.content === 'string' ? payload.content : ''
}

/**
 * Build the complete set of WebMCP tools exposed on `chrome-extension://<id>/admin.html`
 * (aligned 1:1 with Web `/editor` `editor_*` tools, `/settings/rules` `mm_*` tools, and `GlobalShellWebMcpHost`).
 * @returns Array of live WebMCP tool definitions
 */
export function buildAdminPageWebMcpTools(): WebMcpToolDefinition[] {
  return [
    // 1. Admin Shell Navigation & Appearance Tools (`mm_nav_*`, `mm_ui_*`)
    {
      name: 'mm_nav_get_state',
      description: 'Read current Extension Admin hash route, active tab/subview, theme, locale, and whether the Capabilities CodeMirror editor is open.',
      annotations: { readOnlyHint: true },
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      execute() {
        const route = parseAdminHash(window.location.hash)
        const editorHandle = getActiveExtensionEditorHandle()
        return {
          ok: true,
          hash: window.location.hash || '#servers',
          tab: route.tab,
          subview: route.subview ?? route.tab,
          theme: currentTheme(),
          themePreference: currentThemePreference(),
          locale: currentLocale(),
          localePreference: currentLocalePreference(),
          editorOpen: Boolean(editorHandle),
          ...(editorHandle ? { editorSession: editorHandle.getSessionSnapshot() } : {}),
        }
      },
    },
    {
      name: 'mm_nav_goto',
      description:
        'Navigate between Extension Admin pages by hash (e.g. "#servers", "#scripts" for Capabilities, "#scripts/rules", "#scripts/permissions", "#vault", "#agents/models", "#logs", "#settings").',
      inputSchema: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Admin hash route such as "#scripts", "#servers", "#scripts/rules", "#vault", or "#logs".' },
        },
        required: ['path'],
        additionalProperties: false,
      },
      execute(raw) {
        const candidate = typeof raw?.path === 'string' ? raw.path.trim() : ''
        if (!candidate) {
          return webMcpError('invalid_path', 'path is required (e.g. "#scripts").')
        }
        const hash = candidate.startsWith('#') ? candidate : `#${candidate.replace(/^\/+/, '').replace(/^admin\.html#?/, '')}`
        window.location.hash = hash
        const route = parseAdminHash(window.location.hash)
        return { ok: true, hash: window.location.hash, tab: route.tab, subview: route.subview ?? route.tab }
      },
    },
    {
      name: 'mm_ui_set_theme',
      description: 'Switch Magky Extension UI theme preference ("light", "dark", or "auto").',
      inputSchema: {
        type: 'object',
        properties: {
          theme: { type: 'string', enum: ['light', 'dark', 'auto'] },
        },
        required: ['theme'],
        additionalProperties: false,
      },
      execute(raw) {
        if (!isThemePreference(raw?.theme)) {
          return webMcpError('invalid_theme', 'theme must be "light", "dark", or "auto".')
        }
        setTheme(raw.theme)
        return { ok: true, themePreference: raw.theme, resolvedTheme: currentTheme() }
      },
    },
    {
      name: 'mm_ui_set_locale',
      description: 'Switch Magky Extension UI display language ("en", "zh", "cht", "ja", "ko", "de", "es", "fr", "pt-BR", "ru", or "auto").',
      inputSchema: {
        type: 'object',
        properties: {
          locale: { type: 'string' },
        },
        required: ['locale'],
        additionalProperties: false,
      },
      execute(raw) {
        if (!isLocalePreference(raw?.locale)) {
          return webMcpError('invalid_locale', 'Unsupported locale code.')
        }
        setLocale(raw.locale)
        return { ok: true, localePreference: raw.locale, resolvedLocale: currentLocale() }
      },
    },
    {
      name: 'mm_page_tools_list',
      description: 'List all WebMCP tools currently available on this Extension Admin page.',
      annotations: { readOnlyHint: true },
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      execute() {
        const tools = getLivePageTools().map((t) => ({
          name: t.name,
          description: t.description,
          readOnly: Boolean(t.annotations?.readOnlyHint),
        }))
        return { ok: true, count: tools.length, tools }
      },
    },

    // 2. Capabilities List & Viewer/Editor Navigation Tools (`mm_capabilities_*`)
    {
      name: 'mm_capabilities_list',
      description:
        'List all Scripts and WebMCP Skills currently loaded in Extension Capabilities (#scripts), including Local Browser items and connected Server/Demo items, with their installed/enabled/editable states.',
      annotations: { readOnlyHint: true },
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      async execute() {
        const app = ensureOnCapabilitiesTab()
        if (!app) {
          return webMcpError('capabilities_unavailable', 'Capabilities component is not mounted.')
        }
        if (Array.isArray(app.groups) && app.groups.length === 0) {
          await reloadList(app, app).catch(() => undefined)
        }
        const groups = Array.isArray(app.groups) ? app.groups : []
        const items: Array<{
          kind: 'script' | 'skill'
          file: string
          label: string
          scriptKey: string
          serviceLabel: string
          version?: string
          installed: boolean
          enabled: boolean
          editable: boolean
        }> = []

        for (const group of groups) {
          const editable = isLocalWorkspaceScriptKey(group.scriptKey)
          for (const row of group.rows) {
            items.push({
              kind: 'script',
              file: row.file,
              label: row.label,
              scriptKey: row.scriptKey,
              serviceLabel: row.serviceLabel,
              ...(row.version ? { version: row.version } : {}),
              installed: row.installed,
              enabled: row.enabled,
              editable,
            })
          }
          for (const sk of group.skills ?? []) {
            items.push({
              kind: 'skill',
              file: sk.file,
              label: sk.label,
              scriptKey: sk.scriptKey,
              serviceLabel: sk.serviceLabel,
              ...(sk.version ? { version: sk.version } : {}),
              installed: sk.installed,
              enabled: sk.enabled,
              editable: editable || sk.id.startsWith('local:'),
            })
          }
        }
        return {
          ok: true,
          total: items.length,
          editorOpen: Boolean(getActiveExtensionEditorHandle()),
          items,
        }
      },
    },
    {
      name: 'mm_capabilities_get_source',
      description: 'Read the full source code of any Script or Skill in Capabilities (Local Browser or remote Server/Demo) without modifying it.',
      annotations: { readOnlyHint: true },
      inputSchema: {
        type: 'object',
        properties: {
          file: { type: 'string', description: 'Script or Skill filename (e.g. "smart-table-toolkit.ts" or "table-data-exporter.skill.md").' },
          scriptKey: { type: 'string', description: 'Optional scriptKey filter ("local" or remote workspace key).' },
          kind: { type: 'string', enum: ['script', 'skill'], description: 'Optional artifact kind; inferred if omitted.' },
        },
        required: ['file'],
        additionalProperties: false,
      },
      async execute(raw) {
        const fileQuery = typeof raw?.file === 'string' ? raw.file.trim() : ''
        if (!fileQuery) {
          return webMcpError('invalid_input', 'file is required.')
        }
        const app = getScriptsApp()
        const kindHint = raw?.kind === 'skill' || raw?.kind === 'script' ? raw.kind : /\.skill\.md$/i.test(fileQuery) ? 'skill' : undefined
        const matched = findCapabilityInScriptsApp(app, {
          file: fileQuery,
          scriptKey: typeof raw?.scriptKey === 'string' ? raw.scriptKey : undefined,
          kind: kindHint,
        })
        const effectiveKind = matched?.kind ?? kindHint ?? 'script'
        const effectiveFile = matched?.file ?? fileQuery
        try {
          const content = await readCapabilitySource({
            kind: effectiveKind,
            file: effectiveFile,
            scriptKey: matched?.scriptKey ?? (typeof raw?.scriptKey === 'string' ? raw.scriptKey.trim() : undefined),
            skillId: matched?.skillId,
          })
          return {
            ok: true,
            kind: effectiveKind,
            file: effectiveFile,
            scriptKey: matched?.scriptKey ?? (typeof raw?.scriptKey === 'string' ? raw.scriptKey.trim() : ''),
            editable: isLocalWorkspaceScriptKey(matched?.scriptKey ?? (typeof raw?.scriptKey === 'string' ? raw.scriptKey : '')),
            content,
          }
        } catch (err) {
          return webMcpError('read_failed', err instanceof Error ? err.message : String(err))
        }
      },
    },
    {
      name: 'mm_capabilities_open_editor',
      description:
        'Open a Script or Skill inside the Capabilities in-page CodeMirror 6 editor subview (editable for Local Browser items, read-only syntax-highlighted preview for remote Server/Demo items).',
      inputSchema: {
        type: 'object',
        properties: {
          file: { type: 'string', description: 'Script or Skill filename to open.' },
          scriptKey: { type: 'string', description: 'Optional scriptKey ("local" or remote workspace key).' },
          kind: { type: 'string', enum: ['script', 'skill'], description: 'Optional artifact kind.' },
        },
        required: ['file'],
        additionalProperties: false,
      },
      async execute(raw) {
        const fileQuery = typeof raw?.file === 'string' ? raw.file.trim() : ''
        if (!fileQuery) {
          return webMcpError('invalid_input', 'file is required.')
        }
        const app = ensureOnCapabilitiesTab()
        if (app && Array.isArray(app.groups) && app.groups.length === 0) {
          await reloadList(app, app).catch(() => undefined)
        }
        const kindHint = raw?.kind === 'skill' || raw?.kind === 'script' ? raw.kind : /\.skill\.md$/i.test(fileQuery) ? 'skill' : undefined
        const matched = findCapabilityInScriptsApp(app, {
          file: fileQuery,
          scriptKey: typeof raw?.scriptKey === 'string' ? raw.scriptKey : undefined,
          kind: kindHint,
        })
        const effectiveKind = matched?.kind ?? kindHint ?? 'script'
        const effectiveFile = matched?.file ?? fileQuery
        const effectiveKey = matched?.scriptKey ?? (typeof raw?.scriptKey === 'string' && raw.scriptKey.trim() ? raw.scriptKey.trim() : LOCAL_WORKSPACE_SCRIPT_KEY)
        await openCapabilitySourceViewer({
          kind: effectiveKind,
          file: effectiveFile,
          title: matched?.label ?? effectiveFile,
          scriptKey: effectiveKey,
          skillId: matched?.skillId,
          version: matched?.version,
          serviceLabel: matched?.serviceLabel,
          serviceUrl: matched?.serviceUrl,
          onSaved: () => {
            if (app && Array.isArray(app.groups)) void reloadList(app, app)
          },
        })
        const handle = getActiveExtensionEditorHandle()
        return {
          ok: true,
          opened: effectiveFile,
          ...(handle ? { session: handle.getSessionSnapshot() } : {}),
        }
      },
    },
    {
      name: 'mm_capabilities_open_create',
      description: 'Open the Capabilities in-page CodeMirror 6 editor to create a new Local Browser Script (.ts/.js) or Skill (.skill.md), optionally pre-filled with code.',
      inputSchema: {
        type: 'object',
        properties: {
          kind: { type: 'string', enum: ['script', 'skill'], description: 'Capability type to create ("script" or "skill").' },
          filename: { type: 'string', description: 'Optional initial filename (e.g. "my-helper.ts" or "my-workflow.skill.md").' },
          content: { type: 'string', description: 'Optional initial source code to populate into CodeMirror.' },
          wildcardRule: { type: 'string', description: 'Optional URL match wildcard rule for scripts (e.g. "*://*.example.com/*").' },
        },
        required: ['kind'],
        additionalProperties: false,
      },
      async execute(raw) {
        const kind = raw?.kind === 'skill' ? 'skill' : 'script'
        const app = ensureOnCapabilitiesTab()
        await openCreateLocalCapabilityModal({
          kind,
          ...(typeof raw?.filename === 'string' && raw.filename.trim() ? { file: raw.filename.trim() } : {}),
          ...(typeof raw?.content === 'string' ? { initialContent: raw.content } : {}),
          ...(typeof raw?.wildcardRule === 'string' ? { initialWildcardRule: raw.wildcardRule } : {}),
          onSaved: () => {
            if (app && Array.isArray(app.groups)) void reloadList(app, app)
          },
        })
        const handle = getActiveExtensionEditorHandle()
        return {
          ok: true,
          ...(handle ? { session: handle.getSessionSnapshot() } : {}),
        }
      },
    },
    {
      name: 'mm_capabilities_fork_to_local',
      description:
        'Fork a read-only Team/Official Demo Script or Skill (either the currently open preview or a specified file) into an editable Local Browser copy and open it in CodeMirror 6 for editing.',
      inputSchema: {
        type: 'object',
        properties: {
          file: { type: 'string', description: 'Optional source filename; defaults to the currently open read-only preview.' },
          newFilename: { type: 'string', description: 'Optional target local filename (defaults to "local-<file>").' },
        },
        additionalProperties: false,
      },
      async execute(raw) {
        const app = ensureOnCapabilitiesTab()
        const currentHandle = getActiveExtensionEditorHandle()
        let kind: 'script' | 'skill' = 'script'
        let sourceFile = typeof raw?.file === 'string' ? raw.file.trim() : ''
        let content = ''

        if (!sourceFile && currentHandle) {
          const buf = currentHandle.getActiveBuffer()
          kind = buf.kind
          sourceFile = buf.filename
          content = buf.content
        } else if (sourceFile) {
          const matched = findCapabilityInScriptsApp(app, { file: sourceFile })
          kind = matched?.kind ?? (/\.skill\.md$/i.test(sourceFile) ? 'skill' : 'script')
          sourceFile = matched?.file ?? sourceFile
          content = await readCapabilitySource({
            kind,
            file: sourceFile,
            scriptKey: matched?.scriptKey,
            skillId: matched?.skillId,
          })
        } else {
          return webMcpError('no_source_file', 'Provide "file" or open a capability in the viewer first.')
        }

        const targetFile =
          typeof raw?.newFilename === 'string' && raw.newFilename.trim() ? raw.newFilename.trim() : sourceFile.startsWith('local-') ? sourceFile : `local-${sourceFile}`

        await openCreateLocalCapabilityModal({
          kind,
          file: targetFile,
          initialContent: content,
          onSaved: () => {
            if (app && Array.isArray(app.groups)) void reloadList(app, app)
          },
        })
        const nextHandle = getActiveExtensionEditorHandle()
        return {
          ok: true,
          forkedFrom: sourceFile,
          localFile: targetFile,
          ...(nextHandle ? { session: nextHandle.getSessionSnapshot() } : {}),
        }
      },
    },
    {
      name: 'mm_capabilities_set_filter',
      description: 'Update search input or install filter ("all", "installed", "uninstalled") on the Capabilities list view.',
      inputSchema: {
        type: 'object',
        properties: {
          search: { type: 'string', description: 'Optional search query text.' },
          filter: { type: 'string', enum: ['all', 'installed', 'uninstalled'], description: 'Optional install state filter.' },
        },
        additionalProperties: false,
      },
      execute(raw) {
        const app = ensureOnCapabilitiesTab()
        if (!app) {
          return webMcpError('capabilities_unavailable', 'Capabilities component is not mounted.')
        }
        closeCapabilitySourceViewer()
        if (typeof raw?.search === 'string') {
          const searchInput = app.querySelector<HTMLInputElement>('[data-ref="search"]')
          if (searchInput) {
            searchInput.value = raw.search
          }
        }
        if (raw?.filter === 'all' || raw?.filter === 'installed' || raw?.filter === 'uninstalled') {
          const filterHidden = app.querySelector<HTMLInputElement>('[data-ref="filter"]')
          if (filterHidden) {
            filterHidden.value = raw.filter
          }
        }
        if (typeof app.applyFilters === 'function') {
          app.applyFilters()
        }
        return { ok: true, search: raw?.search, filter: raw?.filter }
      },
    },

    // 3. In-Page CodeMirror 6 + TypeScript 5.9 Live Buffer Tools (`editor_*` — aligned 1:1 with Web `/editor`)
    {
      name: 'editor_get_session',
      description: 'Return active Capabilities CodeMirror 6 editor session snapshot (active file, kind, read-only flag, unsaved changes, line count, TS error count).',
      annotations: { readOnlyHint: true },
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      execute() {
        const handle = getActiveExtensionEditorHandle()
        if (!handle) {
          return { ok: true, editorOpen: false, session: null }
        }
        return { ok: true, editorOpen: true, session: handle.getSessionSnapshot() }
      },
    },
    {
      name: 'editor_get_active_buffer',
      description: 'Read the active file buffer currently open in the Capabilities CodeMirror 6 editor (full content, cursor line/col, dirty status, and readOnly flag).',
      annotations: { readOnlyHint: true },
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      execute() {
        const handle = getActiveExtensionEditorHandle()
        if (!handle) {
          return webMcpError('editor_closed', 'No file is currently open in the Capabilities editor. Call mm_capabilities_open_editor or mm_capabilities_open_create first.')
        }
        return { ok: true, buffer: handle.getActiveBuffer() }
      },
    },
    {
      name: 'editor_get_diagnostics',
      description: 'Return live TypeScript 5.9 diagnostics (line, column, TS error code, severity, message) for the active script buffer in the Capabilities CodeMirror 6 editor.',
      annotations: { readOnlyHint: true },
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      async execute() {
        const handle = getActiveExtensionEditorHandle()
        if (!handle) {
          return webMcpError('editor_closed', 'No file is currently open in the Capabilities editor.')
        }
        const diag = await handle.getDiagnostics()
        return { ok: true, ...diag }
      },
    },
    {
      name: 'editor_open_tab',
      description: 'Open a Script or Skill in the Capabilities CodeMirror 6 editor by filename.',
      inputSchema: {
        type: 'object',
        properties: {
          filename: { type: 'string', description: 'Script or Skill filename to open.' },
        },
        required: ['filename'],
        additionalProperties: false,
      },
      async execute(raw) {
        return executeLivePageTool('mm_capabilities_open_editor', { file: raw?.filename })
      },
    },
    {
      name: 'editor_create_file',
      description: 'Create and open a new Local Browser Script (.ts/.js) or Skill (.skill.md) in the Capabilities CodeMirror 6 editor.',
      inputSchema: {
        type: 'object',
        properties: {
          filename: { type: 'string', description: 'New filename (e.g. "page-enhancer.ts" or "my-helper.skill.md").' },
          content: { type: 'string', description: 'Optional initial source content.' },
        },
        required: ['filename'],
        additionalProperties: false,
      },
      async execute(raw) {
        const fn = typeof raw?.filename === 'string' ? raw.filename.trim() : ''
        const kind = /\.skill\.md$/i.test(fn) ? 'skill' : 'script'
        return executeLivePageTool('mm_capabilities_open_create', { kind, filename: fn, content: raw?.content })
      },
    },
    {
      name: 'editor_close_tab',
      description: 'Close the Capabilities CodeMirror 6 editor subview and return to the Capabilities list.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      execute() {
        closeCapabilitySourceViewer()
        return { ok: true, editorOpen: false }
      },
    },
    {
      name: 'editor_apply_buffer',
      description:
        'Replace the full content of the active editable CodeMirror 6 buffer (preserving Ctrl/Cmd+Z undo history). Call editor_get_diagnostics afterwards on .ts/.js scripts, and call editor_save_local to persist to Local Browser storage.',
      inputSchema: {
        type: 'object',
        properties: {
          content: { type: 'string', description: 'New complete buffer content.' },
          filename: { type: 'string', description: 'Optional updated filename when creating a new local capability.' },
          wildcardRule: { type: 'string', description: 'Optional URL match wildcard pattern when creating a new local script.' },
        },
        required: ['content'],
        additionalProperties: false,
      },
      execute(raw) {
        if (typeof raw?.content !== 'string') {
          return webMcpError('invalid_input', 'content string is required.')
        }
        const handle = getActiveExtensionEditorHandle()
        if (!handle) {
          return webMcpError('editor_closed', 'No file is currently open in the Capabilities editor. Call mm_capabilities_open_editor or mm_capabilities_open_create first.')
        }
        try {
          const res = handle.applyBuffer(raw.content, {
            ...(typeof raw.filename === 'string' ? { filename: raw.filename } : {}),
            ...(typeof raw.wildcardRule === 'string' ? { wildcardRule: raw.wildcardRule } : {}),
          })
          return { ok: true, ...res }
        } catch (err) {
          return webMcpError('apply_failed', err instanceof Error ? err.message : String(err))
        }
      },
    },
    {
      name: 'editor_apply_patch',
      description:
        'Search and replace text inside the active editable CodeMirror 6 buffer (preserving Ctrl/Cmd+Z undo history). Call editor_get_diagnostics afterwards on .ts/.js scripts, and call editor_save_local to persist.',
      inputSchema: {
        type: 'object',
        properties: {
          search: { type: 'string', description: 'Exact existing text to find in the buffer.' },
          replace: { type: 'string', description: 'Replacement text.' },
          replaceAll: { type: 'boolean', description: 'Replace all occurrences when true (default false).' },
        },
        required: ['search', 'replace'],
        additionalProperties: false,
      },
      execute(raw) {
        if (typeof raw?.search !== 'string' || !raw.search || typeof raw?.replace !== 'string') {
          return webMcpError('invalid_input', 'search and replace strings are required.')
        }
        const handle = getActiveExtensionEditorHandle()
        if (!handle) {
          return webMcpError('editor_closed', 'No file is currently open in the Capabilities editor.')
        }
        try {
          const res = handle.applyPatch(raw.search, raw.replace, Boolean(raw.replaceAll))
          return { ok: true, ...res }
        } catch (err) {
          return webMcpError('patch_failed', err instanceof Error ? err.message : String(err))
        }
      },
    },
    {
      name: 'editor_discard_changes',
      description: 'Revert unsaved modifications in the active Capabilities CodeMirror 6 buffer back to its last saved content.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      execute() {
        const handle = getActiveExtensionEditorHandle()
        if (!handle) {
          return webMcpError('editor_closed', 'No file is currently open in the Capabilities editor.')
        }
        try {
          return { ok: true, ...handle.discardChanges() }
        } catch (err) {
          return webMcpError('discard_failed', err instanceof Error ? err.message : String(err))
        }
      },
    },
    {
      name: 'editor_navigate_to_line',
      description: 'Move the cursor and scroll the Capabilities CodeMirror 6 editor to a 1-based line number.',
      inputSchema: {
        type: 'object',
        properties: {
          line: { type: 'number', description: '1-based line number.' },
        },
        required: ['line'],
        additionalProperties: false,
      },
      execute(raw) {
        const line = typeof raw?.line === 'number' ? raw.line : Number(raw?.line)
        if (!Number.isFinite(line) || line < 1) {
          return webMcpError('invalid_input', 'line must be a positive number >= 1.')
        }
        const handle = getActiveExtensionEditorHandle()
        if (!handle) {
          return webMcpError('editor_closed', 'No file is currently open in the Capabilities editor.')
        }
        try {
          return { ok: true, ...handle.navigateToLine(line) }
        } catch (err) {
          return webMcpError('navigate_failed', err instanceof Error ? err.message : String(err))
        }
      },
    },
    {
      name: 'editor_save_local',
      description: 'Save the active editable CodeMirror 6 buffer to Local Browser storage and recompile the local userscript runtime bundle.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      async execute() {
        const handle = getActiveExtensionEditorHandle()
        if (!handle) {
          return webMcpError('editor_closed', 'No file is currently open in the Capabilities editor.')
        }
        try {
          const res = await handle.saveLocal()
          return { ok: true, ...res }
        } catch (err) {
          return webMcpError('save_failed', err instanceof Error ? err.message : String(err))
        }
      },
    },
  ]
}

function serializeLiveToolsForExtensionProxy(): WebMcpListedTool[] {
  return getLivePageTools().map((tool) => ({
    name: tool.name,
    description: tool.description,
    inputSchema: tool.inputSchema,
    provider: 'magickmonkey' as const,
    readOnlyHint: tool.annotations?.readOnlyHint === true,
  }))
}

let installed = false

/**
 * Install the Extension Admin WebMCP Host on `admin.html`:
 * 1. Publishes live WebMCP tools (`mm_nav_*`, `mm_capabilities_*`, `editor_*`) to `livePageTools`.
 * 2. Registers them on `navigator.modelContext` when browser-native WebMCP is enabled.
 * 3. Answers `MAGICKMONKEY_ADMIN_WEBMCP_LIST` & `MAGICKMONKEY_ADMIN_WEBMCP_EXEC` from Kiki Side Panel and Background Agent Runtime.
 */
export function installAdminPageWebMcpHost(): void {
  if (installed) {
    return
  }
  installed = true

  const tools = buildAdminPageWebMcpTools()
  publishLivePageTools(ADMIN_WEBMCP_SCOPE, tools)

  const controller = new AbortController()
  if (isWebMcpSupported() && getDocumentModelContext()) {
    void registerPageTools(ADMIN_WEBMCP_SCOPE, tools, controller.signal).catch(() => undefined)
  }

  if (typeof chrome !== 'undefined' && chrome.runtime?.onMessage) {
    chrome.runtime.onMessage.addListener((message: { type?: string; payload?: unknown }, _sender, sendResponse) => {
      if (message?.type === 'MAGICKMONKEY_ADMIN_WEBMCP_LIST') {
        sendResponse({ ok: true, tools: serializeLiveToolsForExtensionProxy() })
        return false
      }
      if (message?.type === 'MAGICKMONKEY_ADMIN_WEBMCP_EXEC') {
        const payload = (message.payload ?? {}) as { name?: string; args?: Record<string, unknown> }
        const name = typeof payload.name === 'string' ? payload.name.trim() : ''
        const args = payload.args && typeof payload.args === 'object' ? payload.args : {}
        void executeLivePageTool(name, args)
          .then((result) => sendResponse({ ok: true, result }))
          .catch((err) => sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) }))
        return true
      }
      return false
    })
  }
}
