import { redirect } from 'next/navigation'

import { ModelsPanel } from '@/app/admin/models/ModelsPanel'
import { listAiChannels } from '@/services/turso/aiChannels'
import { getTursoClient } from '@/services/turso/client'
import { getWorkspaceType } from '@/services/turso/workspace'

export const dynamic = 'force-dynamic'

export default async function SettingsModelsPage() {
  const db = getTursoClient()
  if (db && (await getWorkspaceType(db)) === 'team') {
    redirect('/admin/models')
  }
  const channels = db ? await listAiChannels(db) : []

  return <ModelsPanel initialChannels={channels} basePath="/settings/models" apiBasePath="/api/admin/models" />
}
