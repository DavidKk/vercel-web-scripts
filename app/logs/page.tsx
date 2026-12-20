import { Suspense } from 'react'

import { OperationLogsView } from './_components/OperationLogsView'

export default function LogsPage() {
  return (
    <Suspense fallback={<div className="p-6 text-xs text-[var(--mm-ink-muted)]">Loading…</div>}>
      <OperationLogsView />
    </Suspense>
  )
}
