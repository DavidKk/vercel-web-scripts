import { redirect } from 'next/navigation'

import { getTursoClient } from '@/services/turso/client'
import { getWorkspaceType } from '@/services/turso/workspace'

import { ModelChannelEditorForm } from '../_components/ModelChannelEditorForm'

export const dynamic = 'force-dynamic'

export default async function AdminModelNewPage() {
  const db = getTursoClient()
  if (!db || (await getWorkspaceType(db)) !== 'team') {
    redirect('/settings/models/new')
  }
  return <ModelChannelEditorForm mode="create" />
}
