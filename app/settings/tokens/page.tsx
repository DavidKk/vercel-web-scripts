import { redirect } from 'next/navigation'

import { TokensPanel } from '@/app/admin/tokens/TokensPanel'
import { getCurrentSessionUser } from '@/services/auth/session'
import { listApiTokensForUser } from '@/services/turso/apiTokens'
import { getTursoClient } from '@/services/turso/client'
import { getWorkspaceType } from '@/services/turso/workspace'

export const dynamic = 'force-dynamic'

export default async function SettingsTokensPage() {
  const db = getTursoClient()
  if (db && (await getWorkspaceType(db)) === 'team') {
    redirect('/admin/tokens')
  }
  const session = await getCurrentSessionUser()
  if (!session) {
    redirect('/login?redirectUrl=%2Fsettings%2Ftokens')
  }
  const tokens = db ? await listApiTokensForUser(session.user.id, db) : []

  return <TokensPanel initialApiTokens={tokens} basePath="/settings/tokens" />
}
