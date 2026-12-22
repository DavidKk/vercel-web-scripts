import { redirect } from 'next/navigation'

import { getCurrentSessionUser } from '@/services/auth/session'
import { getTursoClient } from '@/services/turso/client'
import { getUserById } from '@/services/turso/users'
import { getWorkspaceType } from '@/services/turso/workspace'

import { UserEditorForm } from '../_components/UserEditorForm'

export const dynamic = 'force-dynamic'

export default async function AdminUserDetailPage(props: { params: Promise<{ id: string }> }) {
  const session = await getCurrentSessionUser()
  if (!session) {
    redirect('/login?redirectUrl=%2Fadmin%2Fusers')
  }
  const db = getTursoClient()
  if (!db || (await getWorkspaceType(db)) !== 'team') {
    redirect('/settings/rules')
  }
  const { id } = await props.params
  const user = await getUserById(id, db)

  return <UserEditorForm mode="edit" currentUserId={session.user.id} initialUser={user} />
}
