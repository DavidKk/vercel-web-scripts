import { redirect } from 'next/navigation'

import { listAiChannels } from '@/services/turso/aiChannels'
import { getTursoClient } from '@/services/turso/client'
import { getWorkspaceType } from '@/services/turso/workspace'

import { ModelsPanel } from './ModelsPanel'

export const dynamic = 'force-dynamic'

export default async function AdminModelsPage() {
  const db = getTursoClient()
  if (!db || (await getWorkspaceType(db)) !== 'team') {
    redirect('/settings/models')
  }
  const channels = await listAiChannels(db)

  return <ModelsPanel initialChannels={channels} />
}
