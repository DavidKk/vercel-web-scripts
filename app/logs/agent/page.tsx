import { Suspense } from 'react'

import { AgentLogsView } from './AgentLogsView'

export default function AgentLogsPage() {
  return (
    <Suspense fallback={<div className="p-6 text-xs text-[var(--mm-ink-muted)]">Loading…</div>}>
      <AgentLogsView />
    </Suspense>
  )
}
