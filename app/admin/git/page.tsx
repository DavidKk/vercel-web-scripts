import { redirect } from 'next/navigation'

import { getCurrentSessionUser } from '@/services/auth/session'
import { getDefaultWorkspaceBranch } from '@/services/git/githubRepo'
import { getTursoClient } from '@/services/turso/client'
import { getPublicGitConnection } from '@/services/turso/gitConnections'
import { getWorkspaceType } from '@/services/turso/workspace'

import { GitPanel } from './GitPanel'

export const dynamic = 'force-dynamic'

export default async function AdminGitPage() {
  const db = getTursoClient()
  if (!db || (await getWorkspaceType(db)) !== 'team') {
    redirect('/settings/git')
  }
  const session = await getCurrentSessionUser()
  if (!session) {
    redirect('/login?redirectUrl=%2Fadmin%2Fgit')
  }
  const gitConnection = await getPublicGitConnection(session.user.id, db)
  const githubOAuthConfigured = Boolean(process.env.GITHUB_CLIENT_ID?.trim() && process.env.GITHUB_CLIENT_SECRET?.trim())

  return <GitPanel initialGitConnection={gitConnection} defaultWorkspaceBranch={getDefaultWorkspaceBranch()} githubOAuthConfigured={githubOAuthConfigured} />
}
