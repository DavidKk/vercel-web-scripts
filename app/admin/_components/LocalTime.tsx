'use client'

import { useEffect, useState } from 'react'

/**
 * Hydration-safe timestamp renderer: outputs a deterministic placeholder on SSR
 * and formats in the user's local timezone/locale after mount.
 */
export function LocalTime({ ts }: { ts: number | null }) {
  const [text, setText] = useState<string>('—')

  useEffect(() => {
    if (!ts) {
      setText('—')
      return
    }
    setText(new Date(ts).toLocaleString())
  }, [ts])

  return <span suppressHydrationWarning>{ts ? text : '—'}</span>
}
