'use client'

import { createContext, type ReactNode, useCallback, useContext, useEffect, useRef, useState } from 'react'

export interface DebugActionItem {
  id: string
  label: string
  run: () => void
  disabled?: boolean
  active?: boolean
  closeOnRun?: boolean
}

export interface DebugRegistration {
  id: string
  order?: number
  title: string
  description?: string
  actions: DebugActionItem[]
  custom?: ReactNode
}

function compareEntries(a: DebugRegistration, b: DebugRegistration): number {
  const orderDiff = (a.order ?? 1000) - (b.order ?? 1000)
  if (orderDiff !== 0) return orderDiff
  return a.id.localeCompare(b.id)
}

function upsertEntry(all: DebugRegistration[], entry: DebugRegistration): DebugRegistration[] {
  const index = all.findIndex((item) => item.id === entry.id)
  if (index === -1) {
    return [...all, entry].sort(compareEntries)
  }
  if (all[index] === entry) return all
  const next = all.slice()
  next[index] = entry
  next.sort(compareEntries)
  return next
}

const RegisterContext = createContext<{
  upsert: (entry: DebugRegistration) => void
  remove: (id: string) => void
} | null>(null)
const EntriesContext = createContext<DebugRegistration[]>([])

/**
 * Global context collecting page-level debug registrations (aligned with YGGIT DebugMenuProvider).
 */
export function DebugMenuProvider({ children }: { children: ReactNode }) {
  const [entries, setEntries] = useState<DebugRegistration[]>([])

  const upsert = useCallback((entry: DebugRegistration) => {
    setEntries((all) => upsertEntry(all, entry))
  }, [])

  const remove = useCallback((id: string) => {
    setEntries((all) => (all.some((item) => item.id === id) ? all.filter((item) => item.id !== id) : all))
  }, [])

  const api = useRef({ upsert, remove }).current

  return (
    <RegisterContext.Provider value={api}>
      <EntriesContext.Provider value={entries}>{children}</EntriesContext.Provider>
    </RegisterContext.Provider>
  )
}

/**
 * Register a debug menu section while the calling component is mounted.
 * Memoize `entry` to avoid unnecessary updates.
 */
export function useDebugMenuRegistration(entry: DebugRegistration | null) {
  const ctx = useContext(RegisterContext)
  const entryId = entry?.id

  useEffect(() => {
    if (!ctx || !entry) return
    ctx.upsert(entry)
  }, [ctx, entry])

  useEffect(() => {
    if (!ctx || !entryId) return
    return () => {
      ctx.remove(entryId)
    }
  }, [ctx, entryId])
}

export function useDebugMenuEntries() {
  return useContext(EntriesContext)
}
