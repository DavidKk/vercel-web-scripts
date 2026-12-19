import { redirect } from 'next/navigation'

import { getTursoClient } from '@/services/turso/client'
import { getWorkspaceType } from '@/services/turso/workspace'

import { SsoPanel } from './SsoPanel'

export const dynamic = 'force-dynamic'

export default async function AdminSsoPage() {
  const db = getTursoClient()
  if (!db || (await getWorkspaceType(db)) !== 'team') {
    redirect('/settings/sso')
  }
  const signetConfigured = Boolean(process.env.SIGNET_SDK_URL?.trim())
  return <SsoPanel signetConfigured={signetConfigured} />
}
