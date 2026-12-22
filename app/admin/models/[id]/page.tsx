import { redirect } from 'next/navigation'

import { getPublicAiChannelById } from '@/services/turso/aiChannels'
import { getTursoClient } from '@/services/turso/client'
import { getWorkspaceType } from '@/services/turso/workspace'

import { ModelChannelEditorForm } from '../_components/ModelChannelEditorForm'

export const dynamic = 'force-dynamic'

export default async function AdminModelDetailPage(props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params
  const db = getTursoClient()
  if (!db || (await getWorkspaceType(db)) !== 'team') {
    redirect(`/settings/models/${encodeURIComponent(id)}`)
  }
  const channel = await getPublicAiChannelById(id, db)

  return <ModelChannelEditorForm mode="edit" initialChannel={channel} />
}
