'use client'

import { usePathname, useRouter } from 'next/navigation'
import { useRef } from 'react'

import { useWorkspaceAgent } from '@/components/agent/workspace-agent'
import { useLocale } from '@/components/i18n/LocaleProvider'
import { useTheme } from '@/components/theme/ThemeProvider'
import { useWorkspaceType } from '@/components/workspace/WorkspaceProvider'
import { popupDetect, popupDismiss } from '@/extension/src/shell/webmcp/page-tools/page-tools-dom'
import { getLivePageTools, usePageWebMcp, type WebMcpToolDefinition } from '@/initializer/webmcp'

interface GlobalShellContext {
  pathname: string
  theme: string
  themePreference: string
  locale: string
  localePreference: string
  workspaceType: string
  canUseAgent: boolean
  drawerOpen: boolean
  setTheme: (next: 'light' | 'dark' | 'auto') => void
  setLocale: (next: 'zh' | 'en' | 'auto') => void
  setDrawerOpen: (next: boolean) => void
  toggleDrawer: () => void
  navigate: (href: string) => void
}

function normalizeSafeInternalPath(rawCandidate: string): string | null {
  const trimmed = rawCandidate.trim()
  if (!trimmed) return null
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed
  }
  if (typeof window !== 'undefined') {
    try {
      const parsed = new URL(trimmed)
      if ((parsed.protocol === 'http:' || parsed.protocol === 'https:') && parsed.origin === window.location.origin) {
        return `${parsed.pathname}${parsed.search}${parsed.hash}`
      }
    } catch {
      return null
    }
  }
  return null
}

function buildGlobalShellTools(getContext: () => GlobalShellContext | null): WebMcpToolDefinition[] {
  return [
    {
      name: 'mm_nav_get_state',
      description: 'Read current Magky route, document title, theme, locale, workspace type, and Kiki drawer state.',
      annotations: { readOnlyHint: true },
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      execute() {
        const ctx = getContext()
        if (!ctx) return { ok: false, error: { code: 'context_stale', message: 'App shell is not active.' } }
        return {
          ok: true,
          pathname: ctx.pathname,
          href: typeof window !== 'undefined' ? window.location.href : ctx.pathname,
          title: typeof document !== 'undefined' ? document.title : 'Magky',
          theme: ctx.theme,
          themePreference: ctx.themePreference,
          locale: ctx.locale,
          localePreference: ctx.localePreference,
          workspaceType: ctx.workspaceType,
          drawerOpen: ctx.drawerOpen,
        }
      },
    },
    {
      name: 'mm_nav_goto',
      description: 'Navigate to an internal Magky page (e.g. /editor, /settings/rules, /settings/skills, /settings/models, /settings/tokens, /settings/git, /admin/users).',
      inputSchema: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Internal route starting with `/`.' },
        },
        required: ['path'],
        additionalProperties: false,
      },
      execute(raw) {
        const ctx = getContext()
        if (!ctx) return { ok: false, error: { code: 'context_stale', message: 'App shell is not active.' } }
        const rawPath = typeof raw?.path === 'string' && raw.path.trim() ? raw.path : typeof raw?.url === 'string' ? raw.url : ''
        const safePath = normalizeSafeInternalPath(rawPath)
        if (!safePath) {
          return { ok: false, error: { code: 'invalid_path', message: 'Path must be an internal route starting with "/" or a same-origin URL.' } }
        }
        ctx.navigate(safePath)
        return { ok: true, navigatedTo: safePath }
      },
    },
    {
      name: 'mm_ui_set_theme',
      description: 'Switch Magky UI theme preference (light, dark, or auto).',
      inputSchema: {
        type: 'object',
        properties: {
          preference: { type: 'string', enum: ['light', 'dark', 'auto'] },
        },
        required: ['preference'],
        additionalProperties: false,
      },
      execute(raw) {
        const ctx = getContext()
        if (!ctx) return { ok: false, error: { code: 'context_stale', message: 'App shell is not active.' } }
        const preference = raw?.preference
        if (preference !== 'light' && preference !== 'dark' && preference !== 'auto') {
          return { ok: false, error: { code: 'invalid_theme', message: 'preference must be light, dark, or auto.' } }
        }
        ctx.setTheme(preference)
        return { ok: true, preference }
      },
    },
    {
      name: 'mm_ui_set_locale',
      description: 'Switch Magky UI locale preference (zh, en, or auto).',
      inputSchema: {
        type: 'object',
        properties: {
          preference: { type: 'string', enum: ['zh', 'en', 'auto'] },
        },
        required: ['preference'],
        additionalProperties: false,
      },
      execute(raw) {
        const ctx = getContext()
        if (!ctx) return { ok: false, error: { code: 'context_stale', message: 'App shell is not active.' } }
        const preference = raw?.preference
        if (preference !== 'zh' && preference !== 'en' && preference !== 'auto') {
          return { ok: false, error: { code: 'invalid_locale', message: 'preference must be zh, en, or auto.' } }
        }
        ctx.setLocale(preference)
        return { ok: true, preference }
      },
    },
    {
      name: 'mm_agent_drawer',
      description: 'Open, close, or toggle the right-hand Kiki workspace drawer.',
      inputSchema: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['open', 'close', 'toggle'] },
        },
        required: ['action'],
        additionalProperties: false,
      },
      execute(raw) {
        const ctx = getContext()
        if (!ctx) return { ok: false, error: { code: 'context_stale', message: 'App shell is not active.' } }
        if (!ctx.canUseAgent) return { ok: false, error: { code: 'auth_required', message: 'Server Kiki drawer requires signing in.' } }
        const action = raw?.action
        if (action === 'open') {
          ctx.setDrawerOpen(true)
          return { ok: true, drawerOpen: true }
        }
        if (action === 'close') {
          ctx.setDrawerOpen(false)
          return { ok: true, drawerOpen: false }
        }
        if (action === 'toggle') {
          ctx.toggleDrawer()
          return { ok: true, drawerOpen: !ctx.drawerOpen }
        }
        return { ok: false, error: { code: 'invalid_action', message: 'action must be open, close, or toggle.' } }
      },
    },
    {
      name: 'mm_page_tools_list',
      description: 'List all currently active live WebMCP tools registered on this page.',
      annotations: { readOnlyHint: true },
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      execute() {
        const tools = getLivePageTools().map((tool) => ({
          name: tool.name,
          description: tool.description,
          readOnly: tool.annotations?.readOnlyHint === true,
        }))
        return { ok: true, count: tools.length, tools }
      },
    },
    {
      name: 'popup_detect',
      description: 'Detect visible modals, dialogs, cookie banners, or overlays and their safe close/dismiss buttons.',
      annotations: { readOnlyHint: true },
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      execute() {
        if (typeof document === 'undefined') return { ok: false, error: { code: 'no_document', message: 'Document unavailable.' } }
        return popupDetect(document)
      },
    },
    {
      name: 'popup_dismiss',
      description: 'Safely click the close or dismiss button on a visible modal, dialog, or overlay (refuses destructive/payment buttons).',
      annotations: { readOnlyHint: false },
      inputSchema: {
        type: 'object',
        properties: {
          popupIndex: { type: 'integer', description: 'Optional popup index from popup_detect.' },
          label: { type: 'string', description: 'Optional close button label filter.' },
        },
        additionalProperties: false,
      },
      execute(raw) {
        if (typeof document === 'undefined') return { ok: false, error: { code: 'no_document', message: 'Document unavailable.' } }
        return popupDismiss(document, {
          popupIndex: typeof raw?.popupIndex === 'number' ? raw.popupIndex : undefined,
          label: typeof raw?.label === 'string' ? raw.label : undefined,
        })
      },
    },
  ]
}

/**
 * Registers shell-level WebMCP tools on every Magky page so both the embedded Kiki Agent
 * and the Chrome extension Agent can inspect state, navigate, switch theme/locale, and control the drawer.
 */
export function GlobalShellWebMcpHost() {
  const pathname = usePathname() || '/'
  const router = useRouter()
  const workspaceType = useWorkspaceType()
  const { theme, preference: themePreference, setTheme } = useTheme()
  const { locale, preference: localePreference, setLocale } = useLocale()
  const { canUseAgent, open: drawerOpen, setOpen: setDrawerOpen, toggle: toggleDrawer } = useWorkspaceAgent()

  const ctxRef = useRef<GlobalShellContext | null>(null)
  ctxRef.current = {
    pathname,
    theme,
    themePreference,
    locale,
    localePreference,
    workspaceType,
    canUseAgent,
    drawerOpen,
    setTheme,
    setLocale,
    setDrawerOpen,
    toggleDrawer,
    navigate: (href) => router.push(href),
  }

  usePageWebMcp('app-shell', () => {
    const tools = buildGlobalShellTools(() => ctxRef.current)
    return canUseAgent ? tools : tools.filter((tool) => tool.name !== 'mm_agent_drawer')
  })
  return null
}
