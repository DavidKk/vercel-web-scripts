import { redirect } from 'next/navigation'

import { getTursoClient } from '@/services/turso/client'
import { getWorkspaceType } from '@/services/turso/workspace'

import { TokenEditorForm } from '../_components/TokenEditorForm'

export const dynamic = 'force-dynamic'

export default async function AdminTokenNewPage() {
  const db = getTursoClient()
  if (!db || (await getWorkspaceType(db)) !== 'team') {
    redirect('/settings/tokens/new')
  }
  return <TokenEditorForm mode="create" />
}
