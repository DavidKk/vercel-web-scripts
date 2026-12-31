/**
 * @jest-environment jsdom
 */

import { isOperableWebMcpTabUrl, isOwnExtensionWebMcpTabUrl } from '@ext/shell/webmcp/webmcp-support'
import { webMcpExecuteTool, webMcpListTools } from '@ext/shell/webmcp/webmcp-tab-proxy'
import { buildAdminPageWebMcpTools } from '@ext/ui/admin/admin-webmcp-host'
import { closeCapabilitySourceViewer, getActiveExtensionEditorHandle } from '@ext/ui/scripts/mm-source-viewer-modal'

import { executeLivePageTool, publishLivePageTools } from '@/initializer/webmcp/livePageTools'

describe('extension admin and capabilities CodeMirror 6 WebMCP host', () => {
  const EXT_ID = 'abcdefghijklmnopabcdefghijklmnop'
  const ADMIN_URL = `chrome-extension://${EXT_ID}/admin.html#scripts`
  let unpublish: (() => void) | null = null

  beforeEach(() => {
    document.body.innerHTML = `
      <mm-scripts-app>
        <div class="mm-scripts-main">
          <div data-ref="scripts-list-view"></div>
          <div class="hidden" data-ref="scripts-editor-view"></div>
        </div>
      </mm-scripts-app>
    `
    window.location.hash = '#scripts'

    ;(globalThis as unknown as { chrome: unknown }).chrome = {
      runtime: {
        id: EXT_ID,
        getURL: (relPath: string) => `chrome-extension://${EXT_ID}/${relPath.replace(/^\/+/, '')}`,
        sendMessage: jest.fn(async (msg: { type?: string; details?: Record<string, unknown> }) => {
          if (msg.type === 'AGENT_SCRIPTS_GET') {
            return {
              ok: true,
              data: {
                content: '// ==UserScript==\n// @name Demo Table\n// ==/UserScript==\nconst limit = 10;\nconsole.log(limit);',
              },
            }
          }
          if (msg.type === 'AGENT_SCRIPTS_UPSERT' || msg.type === 'AGENT_SKILLS_UPSERT') {
            return { ok: true, data: { saved: true } }
          }
          return { ok: true, data: {} }
        }),
      },
      tabs: {
        get: jest.fn(async (tabId: number) => ({
          id: tabId,
          url: tabId === 77 ? ADMIN_URL : 'chrome://extensions',
        })),
        sendMessage: jest.fn(async (_tabId: number, msg: { type?: string; payload?: { name?: string; args?: Record<string, unknown> } }) => {
          if (msg.type === 'MAGICKMONKEY_ADMIN_WEBMCP_LIST') {
            return {
              ok: true,
              tools: [
                {
                  name: 'editor_get_active_buffer',
                  description: 'Read active buffer',
                  provider: 'magickmonkey',
                  readOnlyHint: true,
                },
              ],
            }
          }
          if (msg.type === 'MAGICKMONKEY_ADMIN_WEBMCP_EXEC') {
            const result = await executeLivePageTool(msg.payload?.name ?? '', msg.payload?.args ?? {})
            return { ok: true, result }
          }
          return { ok: false }
        }),
      },
      storage: {
        local: {
          get: jest.fn(async () => ({})),
          set: jest.fn(async () => undefined),
        },
        onChanged: {
          addListener: jest.fn(),
        },
      },
    }

    unpublish = publishLivePageTools('test-ext-admin', buildAdminPageWebMcpTools())
  })

  afterEach(() => {
    closeCapabilitySourceViewer()
    unpublish?.()
    unpublish = null
  })

  it('should recognize own extension admin.html tabs as WebMCP-operable and proxy list/exec calls natively', async () => {
    expect(isOwnExtensionWebMcpTabUrl(ADMIN_URL)).toBe(true)
    expect(isOperableWebMcpTabUrl(ADMIN_URL)).toBe(true)
    expect(isOperableWebMcpTabUrl('https://example.com/docs')).toBe(true)
    expect(isOperableWebMcpTabUrl('chrome://extensions')).toBe(false)

    const listed = await webMcpListTools(77)
    expect(listed.ok).toBe(true)
    expect(listed.data?.tools.map((t) => t.name)).toEqual(['editor_get_active_buffer'])

    const navState = await webMcpExecuteTool(77, 'mm_nav_get_state', {})
    expect(navState.ok).toBe(true)
    expect(navState.data?.result).toMatchObject({
      ok: true,
      tab: 'scripts',
      editorOpen: false,
    })
  })

  it('should allow Kiki to create, read, patch, replace, discard, and save live CodeMirror 6 buffers via WebMCP tools', async () => {
    const createRes = (await executeLivePageTool('mm_capabilities_open_create', {
      kind: 'script',
      filename: 'kiki-authored.ts',
      content: '// ==UserScript==\n// @name Kiki Script\n// ==/UserScript==\nconst greeting: string = "hello";\nconsole.info(greeting);',
      wildcardRule: '*://*.example.com/*',
    })) as { ok: boolean; session?: { activeTab: string; readOnly: boolean } }

    expect(createRes.ok).toBe(true)
    expect(createRes.session).toMatchObject({
      activeTab: 'kiki-authored.ts',
      readOnly: false,
    })
    expect(getActiveExtensionEditorHandle()).not.toBeNull()

    const bufBefore = (await executeLivePageTool('editor_get_active_buffer', {})) as {
      ok: boolean
      buffer: { filename: string; content: string; hasUnsavedChanges: boolean }
    }
    expect(bufBefore.ok).toBe(true)
    expect(bufBefore.buffer.content).toContain('const greeting: string = "hello";')

    const patchRes = (await executeLivePageTool('editor_apply_patch', {
      search: '"hello"',
      replace: '"hello from Kiki"',
    })) as { ok: boolean; replacements: number; hasUnsavedChanges: boolean }
    expect(patchRes).toMatchObject({
      ok: true,
      replacements: 1,
      hasUnsavedChanges: true,
    })

    const bufPatched = (await executeLivePageTool('editor_get_active_buffer', {})) as {
      ok: boolean
      buffer: { content: string }
    }
    expect(bufPatched.buffer.content).toContain('const greeting: string = "hello from Kiki";')

    await executeLivePageTool('editor_discard_changes', {})
    const bufReverted = (await executeLivePageTool('editor_get_active_buffer', {})) as {
      ok: boolean
      buffer: { content: string; hasUnsavedChanges: boolean }
    }
    expect(bufReverted.buffer.content).toContain('const greeting: string = "hello";')
    expect(bufReverted.buffer.hasUnsavedChanges).toBe(false)

    await executeLivePageTool('editor_apply_buffer', {
      content: '// ==UserScript==\n// @name Updated By Kiki\n// ==/UserScript==\nconsole.info("updated");',
    })
    const saveRes = (await executeLivePageTool('editor_save_local', {})) as { ok: boolean; filename: string; saved: boolean }
    expect(saveRes).toEqual({
      ok: true,
      filename: 'kiki-authored.ts',
      saved: true,
    })
  })

  it('should block direct edits on read-only remote previews and fork cleanly to Local Browser via mm_capabilities_fork_to_local', async () => {
    await executeLivePageTool('mm_capabilities_open_editor', {
      file: 'smart-table-toolkit.ts',
      scriptKey: 'ee29a905e1b9811c5b285a14e35ba38614a27d1e387d2df14d1b1271e24be588',
      kind: 'script',
    })

    const readOnlyPatch = (await executeLivePageTool('editor_apply_patch', {
      search: 'limit = 10',
      replace: 'limit = 50',
    })) as { ok: boolean; error?: { code: string; message: string } }
    expect(readOnlyPatch.ok).toBe(false)
    expect(readOnlyPatch.error?.message).toContain('mm_capabilities_fork_to_local')

    const forkRes = (await executeLivePageTool('mm_capabilities_fork_to_local', {})) as {
      ok: boolean
      forkedFrom: string
      localFile: string
      session?: { readOnly: boolean }
    }
    expect(forkRes.ok).toBe(true)
    expect(forkRes.forkedFrom).toBe('smart-table-toolkit.ts')
    expect(forkRes.localFile).toBe('local-smart-table-toolkit.ts')
    expect(forkRes.session?.readOnly).toBe(false)

    const forkedPatch = (await executeLivePageTool('editor_apply_patch', {
      search: 'limit = 10',
      replace: 'limit = 50',
    })) as { ok: boolean; replacements: number }
    expect(forkedPatch).toMatchObject({ ok: true, replacements: 1 })
  })
})
