import { redirect } from 'next/navigation'

import { SsoPanel } from '@/app/admin/sso/SsoPanel'
import { getTursoClient } from '@/services/turso/client'
import { getWorkspaceType } from '@/services/turso/workspace'

export const dynamic = 'force-dynamic'

export default async function SettingsSsoPage() {
  const db = getTursoClient()
  if (db && (await getWorkspaceType(db)) === 'team') {
    redirect('/admin/sso')
  }
  const signetConfigured = Boolean(process.env.SIGNET_SDK_URL?.trim())
  return <SsoPanel signetConfigured={signetConfigured} />
}
