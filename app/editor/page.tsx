import { cookies } from 'next/headers'

import { getRules } from '@/app/actions/tampermonkey'
import { fetchFiles } from '@/app/api/scripts/actions'
import type { UserMenuUser } from '@/components/auth/UserMenu'
import { checkAccess } from '@/services/auth/access'
import { AUTH_TOKEN_NAME } from '@/services/auth/constants'
import { getCurrentSessionUser } from '@/services/auth/session'
import { getTampermonkeyScriptKey } from '@/services/runtime/scriptKey'
import { verifyToken } from '@/utils/jwt'

import Editor from './Editor'
import { loadTampermonkeyTypings } from './typings'

/** Auth reads cookies; cannot be statically generated at build time. */
export const dynamic = 'force-dynamic'

interface EditorFilesResult {
  files: Record<string, { content: string; rawUrl: string }>
  updatedAt: number
}

async function loadEditorFilesWithFallback(): Promise<EditorFilesResult> {
  try {
    return await fetchFiles()
  } catch (error) {
    // eslint-disable-next-line no-console -- keep remote/network failures visible
    console.error('[editor] fetchFiles failed, fallback to empty files:', error)
    return {
      files: {},
      updatedAt: Date.now(),
    }
  }
}

async function loadRulesWithFallback() {
  try {
    return await getRules()
  } catch (error) {
    // eslint-disable-next-line no-console -- keep remote/network failures visible
    console.error('[editor] getRules failed, fallback to empty rules:', error)
    return []
  }
}

export default async function Home({ searchParams }: { searchParams: Promise<{ file?: string | string[] }> }) {
  await checkAccess({ isApiRouter: false, redirectUrl: '/editor' })

  try {
    const resolvedSearchParams = await searchParams
    const rawFile = resolvedSearchParams?.file
    const initialFile = typeof rawFile === 'string' && rawFile.trim() ? rawFile.trim() : null
    const scriptKey = getTampermonkeyScriptKey()
    const { files, updatedAt } = await loadEditorFilesWithFallback()
    const tampermonkeyTypings = loadTampermonkeyTypings()
    const rules = await loadRulesWithFallback()

    const session = await getCurrentSessionUser().catch(() => null)
    const cookieStore = await cookies()
    const token = cookieStore.get(AUTH_TOKEN_NAME)?.value
    const payload = token ? await verifyToken(token) : null
    const p = payload as Record<string, unknown> | undefined
    /** Prefer readable profile claims; `sub` is an opaque id from Vercel 2FA. */
    const displayUsername =
      session?.user.username ||
      (p && typeof p.preferred_username === 'string' && p.preferred_username.trim()) ||
      (p && typeof p.username === 'string' && p.username.trim()) ||
      (p && typeof p.email === 'string' && p.email.trim()) ||
      (p && typeof p.sub === 'string' && p.sub.trim()) ||
      process.env.ACCESS_USERNAME ||
      'Admin'

    const currentUser: UserMenuUser = session
      ? {
          username: session.user.username,
          email: session.user.email,
          role: session.user.role,
          avatarUrl: session.user.avatarUrl,
        }
      : {
          username: displayUsername,
          email: p && typeof p.email === 'string' ? p.email : null,
          role: p?.role === 'admin' ? 'admin' : 'user',
          avatarUrl: null,
        }

    return (
      <Editor
        displayUsername={displayUsername}
        currentUser={currentUser}
        files={files}
        scriptKey={scriptKey}
        updatedAt={updatedAt}
        tampermonkeyTypings={tampermonkeyTypings}
        rules={rules}
        initialFile={initialFile}
      />
    )
  } catch (err) {
    // eslint-disable-next-line no-console -- editor page errors must be visible in terminal
    console.error('[editor] page failed:', err)
    throw err
  }
}
