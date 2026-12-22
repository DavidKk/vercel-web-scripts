import { redirect } from 'next/navigation'

import { getCurrentSessionUser } from '@/services/auth/session'
import { getPublicApiTokenById } from '@/services/turso/apiTokens'
import { getTursoClient } from '@/services/turso/client'
import { getWorkspaceType } from '@/services/turso/workspace'

import { TokenEditorForm } from '../_components/TokenEditorForm'

export const dynamic = 'force-dynamic'

export default async function AdminTokenDetailPage(props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params
  const db = getTursoClient()
  if (!db || (await getWorkspaceType(db)) !== 'team') {
    redirect(`/settings/tokens/${encodeURIComponent(id)}`)
  }
  const session = await getCurrentSessionUser()
  if (!session) {
    redirect('/login?redirectUrl=%2Fadmin%2Ftokens')
  }
  const token = await getPublicApiTokenById(session.user.id, id, db)

  return <TokenEditorForm mode="edit" initialToken={token} />
}
