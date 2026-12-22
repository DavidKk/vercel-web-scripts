import { redirect } from 'next/navigation'

import { getTursoClient } from '@/services/turso/client'
import { getWorkspaceType } from '@/services/turso/workspace'

import { AboutPanel } from './AboutPanel'

export const dynamic = 'force-dynamic'

export default async function AdminAboutPage() {
  const db = getTursoClient()
  const workspaceType = db ? await getWorkspaceType(db) : 'personal'
  if (workspaceType !== 'team') {
    redirect('/settings/about')
  }
  return <AboutPanel workspaceType={workspaceType} />
}
