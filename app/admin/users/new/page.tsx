import { redirect } from 'next/navigation'

import { getCurrentSessionUser } from '@/services/auth/session'
import { getTursoClient } from '@/services/turso/client'
import { getWorkspaceType } from '@/services/turso/workspace'

import { UserEditorForm } from '../_components/UserEditorForm'

export const dynamic = 'force-dynamic'

export default async function AdminUserNewPage() {
  const session = await getCurrentSessionUser()
  if (!session) {
    redirect('/login?redirectUrl=%2Fadmin%2Fusers%2Fnew')
  }
  const db = getTursoClient()
  if (!db || (await getWorkspaceType(db)) !== 'team') {
    redirect('/settings/rules')
  }

  return <UserEditorForm mode="create" currentUserId={session.user.id} />
}
