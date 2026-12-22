import { redirect } from 'next/navigation'

import { getTursoClient } from '@/services/turso/client'
import { getWorkspaceType } from '@/services/turso/workspace'

export const dynamic = 'force-dynamic'

const VALID_SECTIONS = new Set(['users', 'models', 'git', 'sso', 'tokens', 'about'])

export default async function AdminIndexPage(props: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await props.searchParams
  const rawSection = typeof sp.section === 'string' ? sp.section : ''
  const target = VALID_SECTIONS.has(rawSection) ? rawSection : 'models'

  const qs = new URLSearchParams()
  for (const [k, v] of Object.entries(sp)) {
    if (k === 'section' || typeof v !== 'string') continue
    qs.set(k, v)
  }
  const suffix = qs.toString() ? `?${qs.toString()}` : ''

  const db = getTursoClient()
  const workspaceType = db ? await getWorkspaceType(db).catch(() => 'personal' as const) : 'personal'
  if (workspaceType === 'personal') {
    redirect(`/settings/${target === 'users' ? 'rules' : target}${suffix}`)
  }

  redirect(`/admin/${target}${suffix}`)
}
