import { redirect } from 'next/navigation'

import { TokenEditorForm } from '@/app/admin/tokens/_components/TokenEditorForm'
import { getCurrentSessionUser } from '@/services/auth/session'
import { getTursoClient } from '@/services/turso/client'
import { getWorkspaceType } from '@/services/turso/workspace'

export const dynamic = 'force-dynamic'

export default async function SettingsTokenNewPage() {
  const db = getTursoClient()
  if (db && (await getWorkspaceType(db)) === 'team') {
    redirect('/admin/tokens/new')
  }
  const session = await getCurrentSessionUser()
  if (!session) {
    redirect('/login?redirectUrl=%2Fsettings%2Ftokens%2Fnew')
  }

  return <TokenEditorForm mode="create" basePath="/settings/tokens" />
}
