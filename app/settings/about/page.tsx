import { redirect } from 'next/navigation'

import { AboutPanel } from '@/app/admin/about/AboutPanel'
import { getTursoClient } from '@/services/turso/client'
import { getWorkspaceType } from '@/services/turso/workspace'

export const dynamic = 'force-dynamic'

export default async function SettingsAboutPage() {
  const db = getTursoClient()
  const workspaceType = db ? await getWorkspaceType(db) : 'personal'
  if (workspaceType === 'team') {
    redirect('/admin/about')
  }
  return <AboutPanel workspaceType={workspaceType} />
}
