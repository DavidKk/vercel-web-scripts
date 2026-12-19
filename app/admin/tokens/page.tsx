import { redirect } from 'next/navigation'

import { getCurrentSessionUser } from '@/services/auth/session'
import { listApiTokensForUser } from '@/services/turso/apiTokens'
import { getTursoClient } from '@/services/turso/client'
import { getWorkspaceType } from '@/services/turso/workspace'

import { TokensPanel } from './TokensPanel'

export const dynamic = 'force-dynamic'

export default async function AdminTokensPage() {
  const db = getTursoClient()
  if (!db || (await getWorkspaceType(db)) !== 'team') {
    redirect('/settings/tokens')
  }
  const session = await getCurrentSessionUser()
  if (!session) {
    redirect('/login?redirectUrl=%2Fadmin%2Ftokens')
  }
  const tokens = await listApiTokensForUser(session.user.id, db)

  return <TokensPanel initialApiTokens={tokens} />
}
