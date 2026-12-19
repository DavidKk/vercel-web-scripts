import { redirect } from 'next/navigation'

import { GitPanel } from '@/app/admin/git/GitPanel'
import { getCurrentSessionUser } from '@/services/auth/session'
import { getDefaultWorkspaceBranch } from '@/services/git/githubRepo'
import { getTursoClient } from '@/services/turso/client'
import { getPublicGitConnection } from '@/services/turso/gitConnections'
import { getWorkspaceType } from '@/services/turso/workspace'

export const dynamic = 'force-dynamic'

export default async function SettingsGitPage() {
  const db = getTursoClient()
  if (db && (await getWorkspaceType(db)) === 'team') {
    redirect('/admin/git')
  }
  const session = await getCurrentSessionUser()
  if (!session) {
    redirect('/login?redirectUrl=%2Fsettings%2Fgit')
  }
  const gitConnection = db ? await getPublicGitConnection(session.user.id, db) : null
  const githubOAuthConfigured = Boolean(process.env.GITHUB_CLIENT_ID?.trim() && process.env.GITHUB_CLIENT_SECRET?.trim())

  return <GitPanel initialGitConnection={gitConnection} defaultWorkspaceBranch={getDefaultWorkspaceBranch()} githubOAuthConfigured={githubOAuthConfigured} />
}
