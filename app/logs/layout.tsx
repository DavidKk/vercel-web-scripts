import { cookies } from 'next/headers'
import type { ReactNode } from 'react'

import type { UserMenuUser } from '@/components/auth/UserMenu'
import { checkAccess } from '@/services/auth/access'
import { AUTH_TOKEN_NAME } from '@/services/auth/constants'
import { getCurrentSessionUser } from '@/services/auth/session'
import { verifyToken } from '@/utils/jwt'

import { LogsShell } from './_components/LogsShell'

export const dynamic = 'force-dynamic'

export default async function LogsLayout({ children }: { children: ReactNode }) {
  await checkAccess({ isApiRouter: false, redirectUrl: '/logs' })

  const session = await getCurrentSessionUser().catch(() => null)
  const cookieStore = await cookies()
  const token = cookieStore.get(AUTH_TOKEN_NAME)?.value
  const payload = token ? ((await verifyToken(token)) as Record<string, unknown> | null) : null
  const username =
    session?.user.username ||
    (payload && typeof payload.preferred_username === 'string' && payload.preferred_username.trim()) ||
    (payload && typeof payload.username === 'string' && payload.username.trim()) ||
    process.env.ACCESS_USERNAME ||
    'User'

  const currentUser: UserMenuUser = session
    ? {
        username: session.user.username,
        email: session.user.email,
        role: session.user.role,
        avatarUrl: session.user.avatarUrl,
      }
    : {
        username,
        email: payload && typeof payload.email === 'string' ? payload.email : null,
        role: payload?.role === 'admin' ? 'admin' : 'user',
        avatarUrl: null,
      }

  return <LogsShell currentUser={currentUser}>{children}</LogsShell>
}
