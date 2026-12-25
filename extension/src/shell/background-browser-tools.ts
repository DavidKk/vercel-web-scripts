import { THEME_STORAGE_KEY } from '@shared/theme'

import { captureVisibleTabThrottled } from './capture-visible-tab-throttle'

const ADMIN_VIEW_ROUTES: Record<string, string> = {
  servers: 'admin.html#servers',
  capabilities: 'admin.html#scripts',
  scripts: 'admin.html#scripts',
  skills: 'admin.html#scripts',
  permissions: 'admin.html#scripts/permissions',
  rules: 'admin.html#scripts/rules',
  models: 'admin.html#agents/models',
  embedding: 'admin.html#agents/embedding',
  inpage: 'admin.html#agents/inpage',
  logs: 'admin.html#logs',
  agent_logs: 'admin.html#logs/agent',
  settings: 'admin.html#logs/settings',
}

function isSafeHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch {
    return false
  }
}

async function resolveTargetTab(tabId?: number): Promise<chrome.tabs.Tab | undefined> {
  if (typeof tabId === 'number' && tabId >= 0) {
    try {
      return await chrome.tabs.get(tabId)
    } catch {
      return undefined
    }
  }
  const [active] = await chrome.tabs.query({ active: true, currentWindow: true })
  return active
}

export type BrowserControlResult = { ok: true; data?: unknown } | { ok: false; error: string }

/**
 * Execute P0–P2 extension/browser control tools (`app_set_theme`, `app_navigate`, `page_navigate`,
 * `page_screenshot`, `tabs_manage`, `page_vision_analyze`).
 */
export async function executeBackgroundBrowserTool(
  tool: string,
  details: Record<string, unknown>,
  tabId: number | undefined,
  focusOrOpenPage: (page: string) => Promise<unknown>
): Promise<BrowserControlResult> {
  switch (tool) {
    case 'app_set_theme': {
      const mode = typeof details.mode === 'string' ? details.mode : ''
      if (mode !== 'light' && mode !== 'dark' && mode !== 'auto') {
        return { ok: false, error: 'mode must be "light", "dark", or "auto".' }
      }
      await chrome.storage.local.set({ [THEME_STORAGE_KEY]: mode })
      return { ok: true, data: { mode } }
    }

    case 'app_navigate': {
      const view = typeof details.view === 'string' ? details.view.trim() : ''
      const route = ADMIN_VIEW_ROUTES[view]
      if (!route) {
        return { ok: false, error: `Unknown admin view: "${view}". Allowed: ${Object.keys(ADMIN_VIEW_ROUTES).join(', ')}` }
      }
      await focusOrOpenPage(route)
      return { ok: true, data: { view, route } }
    }

    case 'page_navigate': {
      const tab = await resolveTargetTab(tabId)
      if (!tab?.id) return { ok: false, error: 'No active tab.' }
      const action = typeof details.action === 'string' ? details.action : ''
      if (action === 'back') {
        await chrome.tabs.goBack(tab.id)
        return { ok: true, data: { action: 'back', tabId: tab.id } }
      }
      if (action === 'forward') {
        await chrome.tabs.goForward(tab.id)
        return { ok: true, data: { action: 'forward', tabId: tab.id } }
      }
      if (action === 'reload') {
        await chrome.tabs.reload(tab.id)
        return { ok: true, data: { action: 'reload', tabId: tab.id } }
      }
      if (action === 'goto') {
        const url = typeof details.url === 'string' ? details.url.trim() : ''
        if (!isSafeHttpUrl(url)) {
          return { ok: false, error: 'Only http(s) URLs are allowed for page_navigate goto.' }
        }
        await chrome.tabs.update(tab.id, { url })
        return { ok: true, data: { action: 'goto', tabId: tab.id, url } }
      }
      return { ok: false, error: 'action must be "back", "forward", "reload", or "goto".' }
    }

    case 'page_screenshot':
    case 'page_vision_analyze': {
      const tab = await resolveTargetTab(tabId)
      if (!tab?.windowId && tab?.windowId !== 0) {
        return { ok: false, error: 'No active window to capture.' }
      }
      const format = details.format === 'png' ? 'png' : 'jpeg'
      const rawQuality = typeof details.quality === 'number' ? details.quality : 70
      const quality = format === 'jpeg' ? Math.max(20, Math.min(95, Math.round(rawQuality))) : undefined
      const dataUrl = await captureVisibleTabThrottled(tab.windowId, format === 'jpeg' ? { format, quality } : { format })
      return {
        ok: true,
        data: {
          tabId: tab.id,
          url: tab.url ?? '',
          title: tab.title ?? '',
          format,
          bytesApprox: Math.round((dataUrl.length * 3) / 4),
          dataUrl,
          ...(tool === 'page_vision_analyze'
            ? {
                question: typeof details.question === 'string' ? details.question : 'Describe visible controls and popups.',
                note: 'Screenshot captured. Vision-capable L2 models can inspect dataUrl directly; text-only L1 models should escalate or use dom_find / popup_detect.',
              }
            : {}),
        },
      }
    }

    case 'tabs_manage': {
      const action = typeof details.action === 'string' ? details.action : 'list'
      if (action === 'list') {
        const tabs = await chrome.tabs.query({ currentWindow: true })
        const items = tabs.map((t) => ({ id: t.id, title: t.title ?? '', url: t.url ?? '', active: Boolean(t.active) }))
        const summary = `${items.length} tab(s):\n${items.map((t, i) => `${i + 1}. ${t.title || t.url}${t.active ? ' (active)' : ''} — ${t.url}`).join('\n')}`
        return {
          ok: true,
          data: {
            count: items.length,
            summary,
            tabs: items,
          },
        }
      }
      if (action === 'switch') {
        const targetId = typeof details.tabId === 'number' ? details.tabId : -1
        if (targetId < 0) return { ok: false, error: 'tabId is required for switch.' }
        await chrome.tabs.update(targetId, { active: true })
        return { ok: true, data: { action: 'switch', tabId: targetId } }
      }
      if (action === 'open') {
        const url = typeof details.url === 'string' && details.url.trim() ? details.url.trim() : ''
        if (url && !isSafeHttpUrl(url)) {
          return { ok: false, error: 'Only http(s) URLs are allowed when opening a tab.' }
        }
        const created = await chrome.tabs.create(url ? { url } : {})
        return { ok: true, data: { action: 'open', tabId: created.id, url: created.url ?? url } }
      }
      if (action === 'close') {
        const targetId = typeof details.tabId === 'number' ? details.tabId : -1
        if (targetId < 0) return { ok: false, error: 'tabId is required for close.' }
        await chrome.tabs.remove(targetId)
        return { ok: true, data: { action: 'close', tabId: targetId } }
      }
      return { ok: false, error: 'action must be "list", "switch", "open", or "close".' }
    }

    default:
      return { ok: false, error: `Unknown browser control tool: ${tool}` }
  }
}
