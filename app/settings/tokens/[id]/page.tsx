import { redirect } from 'next/navigation'

import { TokenEditorForm } from '@/app/admin/tokens/_components/TokenEditorForm'
import { getCurrentSessionUser } from '@/services/auth/session'
import { getPublicApiTokenById } from '@/services/turso/apiTokens'
import { getTursoClient } from '@/services/turso/client'
import { getWorkspaceType } from '@/services/turso/workspace'

export const dynamic = 'force-dynamic'

export default async function SettingsTokenDetailPage(props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params
  const db = getTursoClient()
  if (db && (await getWorkspaceType(db)) === 'team') {
    redirect(`/admin/tokens/${encodeURIComponent(id)}`)
  }
  const session = await getCurrentSessionUser()
  if (!session) {
    redirect('/login?redirectUrl=%2Fsettings%2Ftokens')
  }
  const token = db ? await getPublicApiTokenById(session.user.id, id, db) : null

  return <TokenEditorForm mode="edit" initialToken={token} basePath="/settings/tokens" />
}
