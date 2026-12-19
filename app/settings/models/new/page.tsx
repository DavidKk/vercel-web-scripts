import { redirect } from 'next/navigation'

import { ModelChannelEditorForm } from '@/app/admin/models/_components/ModelChannelEditorForm'
import { getTursoClient } from '@/services/turso/client'
import { getWorkspaceType } from '@/services/turso/workspace'

export const dynamic = 'force-dynamic'

export default async function SettingsModelNewPage() {
  const db = getTursoClient()
  if (db && (await getWorkspaceType(db)) === 'team') {
    redirect('/admin/models/new')
  }
  return <ModelChannelEditorForm mode="create" basePath="/settings/models" apiBasePath="/api/admin/models" />
}
