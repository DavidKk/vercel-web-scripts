import { redirect } from 'next/navigation'

import { getCurrentSessionUser } from '@/services/auth/session'
import { getTursoClient } from '@/services/turso/client'
import { listUsers } from '@/services/turso/users'
import { getWorkspaceType } from '@/services/turso/workspace'

import { UsersPanel } from './UsersPanel'

export const dynamic = 'force-dynamic'

export default async function AdminUsersPage() {
  const session = await getCurrentSessionUser()
  if (!session) {
    redirect('/login?redirectUrl=%2Fadmin%2Fusers')
  }
  const db = getTursoClient()
  if (!db || (await getWorkspaceType(db)) !== 'team') {
    redirect('/settings/rules')
  }
  const users = await listUsers(db)

  return <UsersPanel currentUserId={session.user.id} initialUsers={users} />
}
