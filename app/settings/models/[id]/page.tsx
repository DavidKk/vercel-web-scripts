import { redirect } from 'next/navigation'

import { ModelChannelEditorForm } from '@/app/admin/models/_components/ModelChannelEditorForm'
import { getPublicAiChannelById } from '@/services/turso/aiChannels'
import { getTursoClient } from '@/services/turso/client'
import { getWorkspaceType } from '@/services/turso/workspace'

export const dynamic = 'force-dynamic'

export default async function SettingsModelDetailPage(props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params
  const db = getTursoClient()
  if (db && (await getWorkspaceType(db)) === 'team') {
    redirect(`/admin/models/${encodeURIComponent(id)}`)
  }
  const channel = db ? await getPublicAiChannelById(id, db) : null

  return <ModelChannelEditorForm mode="edit" initialChannel={channel} basePath="/settings/models" apiBasePath="/api/admin/models" />
}
