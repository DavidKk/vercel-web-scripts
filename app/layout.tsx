import './globals.css'

import { Analytics } from '@vercel/analytics/react'
import { SpeedInsights } from '@vercel/speed-insights/next'
import type { Metadata } from 'next'
import { Geist, Geist_Mono } from 'next/font/google'
import { cookies, headers } from 'next/headers'

import { InPageAgentPillHost } from '@/components/agent/InPageAgentPillHost'
import { WorkspaceAgentDrawer, WorkspaceAgentProvider } from '@/components/agent/workspace-agent'
import { DebugMenu, DebugMenuProvider } from '@/components/debug'
import { LocaleProvider } from '@/components/i18n/LocaleProvider'
import { ThemeProvider } from '@/components/theme/ThemeProvider'
import { GlobalShellWebMcpHost } from '@/components/webmcp/GlobalShellWebMcpHost'
import { WorkspaceProvider } from '@/components/workspace/WorkspaceProvider'
import { AUTH_TOKEN_NAME } from '@/services/auth/constants'
import { getTursoClient } from '@/services/turso/client'
import { getWorkspaceType } from '@/services/turso/workspace'
import { isLocalePreference, type Locale, LOCALE_COOKIE_KEY, LOCALE_HTML_LANG, localeForPreference, localeFromLanguageTags, type LocalePreference } from '@/shared/i18n'
import type { WorkspaceType } from '@/shared/sync/extension-settings'
import type { ThemeMode, ThemePreference } from '@/shared/theme'
import { verifyToken } from '@/utils/jwt'

const geistSans = Geist({
  variable: '--font-geist-sans',
  subsets: ['latin'],
})

const geistMono = Geist_Mono({
  variable: '--font-geist-mono',
  subsets: ['latin'],
})

export const metadata: Metadata = {
  title: 'Magky — Self-Hosted Userscript, Skill & WebMCP Agent Workspace',
  description:
    'Open-source browser script, Skill, and Kiki WebMCP AI agent workspace — TypeScript 5.9 editor, Chrome MV3 extension, Docker SQLite or Vercel self-hosting, and HTTP MCP.',
  manifest: '/site.webmanifest',
  icons: {
    icon: [
      { url: '/favicon.svg?v=6', type: 'image/svg+xml' },
      { url: '/favicon.ico?v=6', sizes: 'any' },
      { url: '/favicon-32x32.png?v=6', type: 'image/png', sizes: '32x32' },
      { url: '/favicon-96x96.png?v=6', type: 'image/png', sizes: '96x96' },
      { url: '/android-icon-192x192.png?v=6', type: 'image/png', sizes: '192x192' },
    ],
    shortcut: ['/favicon.ico?v=6'],
    apple: [{ url: '/apple-icon-180x180.png?v=6', type: 'image/png', sizes: '180x180' }],
  },
}

interface RootLayoutProps {
  children: React.ReactNode
}

async function resolveInitialTheme(): Promise<{ theme: ThemeMode; preference: ThemePreference }> {
  const cookieStore = await cookies()
  const rawPref = cookieStore.get('magickmonkey.themePref')?.value
  const rawTheme = cookieStore.get('magickmonkey.theme')?.value
  const preference: ThemePreference = rawPref === 'light' || rawPref === 'dark' || rawPref === 'auto' ? rawPref : 'auto'
  const theme: ThemeMode = preference === 'light' || preference === 'dark' ? preference : rawTheme === 'light' ? 'light' : 'dark'
  return { theme, preference }
}

async function resolveInitialLocale(): Promise<{ locale: Locale; preference: LocalePreference }> {
  const [cookieStore, headerStore] = await Promise.all([cookies(), headers()])
  const rawPref = cookieStore.get(LOCALE_COOKIE_KEY)?.value
  const preference: LocalePreference = isLocalePreference(rawPref) ? rawPref : 'auto'
  const acceptLanguage = headerStore.get('accept-language') || ''
  const tags = acceptLanguage
    .split(',')
    .map((part) => part.split(';')[0]?.trim())
    .filter(Boolean)
  const systemLocale = localeFromLanguageTags(tags)
  const locale = localeForPreference(preference, systemLocale)
  return { locale, preference }
}

async function resolveWorkspaceType(): Promise<WorkspaceType> {
  const db = getTursoClient()
  if (!db) return 'personal'
  return getWorkspaceType(db).catch(() => 'personal')
}

async function resolveIsAuthenticated(): Promise<boolean> {
  try {
    const cookieStore = await cookies()
    const token = cookieStore.get(AUTH_TOKEN_NAME)?.value
    if (!token) return false
    const payload = await verifyToken(token)
    return Boolean(payload)
  } catch {
    return false
  }
}

export default async function RootLayout(props: Readonly<RootLayoutProps>) {
  const { children } = props
  const [{ theme, preference: themePreference }, { locale, preference: localePreference }, workspaceType, isAuthenticated] = await Promise.all([
    resolveInitialTheme(),
    resolveInitialLocale(),
    resolveWorkspaceType(),
    resolveIsAuthenticated(),
  ])

  return (
    <html lang={LOCALE_HTML_LANG[locale]} data-theme={theme} className={theme === 'dark' ? 'dark' : undefined} style={{ colorScheme: theme }} suppressHydrationWarning>
      <body suppressHydrationWarning className={`${geistSans.variable} ${geistMono.variable} antialiased min-h-screen flex flex-col bg-[var(--mm-canvas)] text-[var(--mm-ink)]`}>
        <WorkspaceProvider workspaceType={workspaceType}>
          <ThemeProvider initialTheme={theme} initialPreference={themePreference}>
            <LocaleProvider initialLocale={locale} initialPreference={localePreference}>
              <DebugMenuProvider>
                <WorkspaceAgentProvider initialAuthenticated={isAuthenticated}>
                  <div className="flex h-screen w-full min-h-0 overflow-hidden">
                    <div className="min-w-0 flex-1 h-full overflow-y-auto overflow-x-hidden">{children}</div>
                    <WorkspaceAgentDrawer />
                  </div>
                  <InPageAgentPillHost />
                  <GlobalShellWebMcpHost />
                  <DebugMenu />
                </WorkspaceAgentProvider>
              </DebugMenuProvider>
            </LocaleProvider>
          </ThemeProvider>
        </WorkspaceProvider>
        <Analytics />
        <SpeedInsights />
      </body>
    </html>
  )
}
