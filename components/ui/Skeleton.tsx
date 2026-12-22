'use client'

import type { HTMLAttributes } from 'react'

export interface SkeletonProps extends HTMLAttributes<HTMLDivElement> {
  /** Extra classes for sizing and radius. */
  className?: string
}

/**
 * Theme-aware skeleton pulse block (`--mm-border-subtle`) for initial loading states.
 */
export function Skeleton({ className = '', ...rest }: SkeletonProps) {
  return <div aria-hidden="true" className={`animate-pulse rounded bg-[var(--mm-border-subtle)] motion-reduce:animate-none ${className}`} {...rest} />
}

const FILE_ROW_WIDTHS = ['w-3/5', 'w-4/5', 'w-2/3', 'w-1/2', 'w-3/4', 'w-3/5'] as const
const CODE_LINE_WIDTHS = ['w-1/4', 'w-3/5', 'w-1/2', 'w-4/5', 'w-2/3', 'w-1/3', 'w-3/4', 'w-2/5', 'w-3/5', 'w-1/2'] as const

/**
 * Skeleton placeholder matching the grouped `FileListPanel` (`SCRIPTS` / `SKILLS`).
 */
export function FileListSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div role="status" aria-busy="true" aria-label="Loading files" className="flex w-full flex-col">
      {/* Group header 1 */}
      <div className="flex h-[28px] items-center gap-2 border-b border-[var(--mm-border-subtle)] px-2">
        <Skeleton className="h-3 w-3 rounded-sm" />
        <Skeleton className="h-2.5 w-14" />
        <Skeleton className="h-3.5 w-6 rounded-full" />
      </div>
      <div className="flex flex-col gap-1 py-1.5">
        {Array.from({ length: rows }).map((_, i) => (
          <div key={i} className="flex h-[26px] items-center gap-2 px-3">
            <Skeleton className="h-3.5 w-3.5 shrink-0 rounded-sm" />
            <Skeleton className={`h-3 ${FILE_ROW_WIDTHS[i % FILE_ROW_WIDTHS.length]}`} />
          </div>
        ))}
      </div>
      {/* Group header 2 */}
      <div className="flex h-[28px] items-center gap-2 border-y border-[var(--mm-border-subtle)] px-2">
        <Skeleton className="h-3 w-3 rounded-sm" />
        <Skeleton className="h-2.5 w-12" />
        <Skeleton className="h-3.5 w-5 rounded-full" />
      </div>
      <div className="flex flex-col gap-1 py-1.5">
        {[0, 1].map((i) => (
          <div key={i} className="flex h-[26px] items-center gap-2 px-3">
            <Skeleton className="h-3.5 w-3.5 shrink-0 rounded-sm" />
            <Skeleton className={`h-3 ${i === 0 ? 'w-2/3' : 'w-1/2'}`} />
          </div>
        ))}
      </div>
    </div>
  )
}

function CodeLinesPane({ lines = 10 }: { lines?: number }) {
  return (
    <div className="flex flex-1 flex-col gap-2.5 overflow-hidden p-4">
      {Array.from({ length: lines }).map((_, i) => (
        <div key={i} className="flex items-center gap-4">
          <Skeleton className="h-3 w-5 shrink-0 rounded-sm opacity-60" />
          <Skeleton className={`h-3 ${CODE_LINE_WIDTHS[i % CODE_LINE_WIDTHS.length]}`} />
        </div>
      ))}
    </div>
  )
}

/**
 * Skeleton placeholder matching Monaco editor (single or side-by-side diff).
 */
export function CodeEditorSkeleton({ diff = false }: { diff?: boolean }) {
  return (
    <div role="status" aria-busy="true" aria-label={diff ? 'Loading diff editor' : 'Loading editor'} className="flex h-full w-full overflow-hidden bg-[var(--mm-surface)]">
      <CodeLinesPane lines={12} />
      {diff ? (
        <>
          <div className="w-px shrink-0 bg-[var(--mm-border)]" aria-hidden="true" />
          <CodeLinesPane lines={12} />
        </>
      ) : null}
    </div>
  )
}

/**
 * Full-page skeleton for `/editor` initial route loading (`app/editor/loading.tsx`).
 */
export function EditorPageSkeleton() {
  return (
    <div role="status" aria-busy="true" aria-label="Loading workspace" className="flex h-screen w-full flex-col overflow-hidden bg-[var(--mm-canvas)]">
      {/* Top header skeleton */}
      <div className="flex h-11 shrink-0 items-center justify-between border-b border-[var(--mm-border)] bg-[var(--mm-header)] px-3">
        <div className="flex items-center gap-2.5">
          <Skeleton className="h-6 w-6 rounded-md" />
          <Skeleton className="h-3.5 w-28" />
        </div>
        <div className="flex items-center gap-2">
          <Skeleton className="h-7 w-7 rounded-md" />
          <Skeleton className="h-7 w-7 rounded-md" />
          <Skeleton className="h-7 w-16 rounded-md" />
          <Skeleton className="h-7 w-7 rounded-full" />
        </div>
      </div>

      {/* Main split layout */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Left file tree */}
        <div className="flex w-60 shrink-0 flex-col border-r border-[var(--mm-border)] bg-[var(--mm-header)]">
          <div className="flex h-[33px] shrink-0 items-center justify-between border-b border-[var(--mm-border)] px-3">
            <Skeleton className="h-3 w-10" />
            <Skeleton className="h-4 w-4 rounded-sm" />
          </div>
          <FileListSkeleton rows={7} />
        </div>

        {/* Center tab bar + code editor */}
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          <div className="flex h-[33px] shrink-0 items-center gap-2 border-b border-[var(--mm-border)] bg-[var(--mm-surface-2)] px-3">
            <Skeleton className="h-4 w-28 rounded-sm" />
            <Skeleton className="h-4 w-24 rounded-sm opacity-60" />
          </div>
          <div className="min-h-0 flex-1">
            <CodeEditorSkeleton />
          </div>
        </div>
      </div>
    </div>
  )
}

/**
 * Standard skeleton for `/settings/*` and `/admin/*` pages (`loading.tsx`),
 * matching `AdminPageFrame` left-aligned header bar and compact margins pixel-for-pixel.
 */
export function PageListSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div role="status" aria-busy="true" aria-label="Loading page" className="w-full">
      {/* Full-width top section header bar */}
      <div className="border-b border-[var(--mm-border)] bg-[var(--mm-header)]/70 px-4 py-2.5">
        <div className="space-y-1.5">
          <Skeleton className="h-3.5 w-32" />
          <Skeleton className="h-2.5 w-64 max-w-full" />
        </div>
      </div>

      {/* Left-aligned compact body matching AdminPageFrame + flat CardList */}
      <div className="w-full max-w-5xl p-4 space-y-3">
        <div className="overflow-hidden rounded-lg border border-[var(--mm-border)] bg-[var(--mm-surface)]">
          <div className="flex items-center justify-between gap-3 border-b border-[var(--mm-border-subtle)] bg-[var(--mm-surface-2)]/55 px-3.5 py-2.5">
            <div className="space-y-1.5">
              <Skeleton className="h-3 w-28" />
              <Skeleton className="h-2.5 w-52 max-w-full" />
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <Skeleton className="h-8 w-44 rounded-md" />
              <Skeleton className="h-8 w-8 rounded-md" />
            </div>
          </div>
          <div className="divide-y divide-[var(--mm-border-subtle)]">
            {Array.from({ length: rows }).map((_, i) => (
              <div key={i} className="flex items-center justify-between gap-3 px-3 py-2.5">
                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                  <Skeleton className="h-7 w-7 shrink-0 rounded-md" />
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <Skeleton className={`h-3 ${i % 2 === 0 ? 'w-44' : 'w-36'}`} />
                    <Skeleton className={`h-2.5 ${i % 2 === 0 ? 'w-64' : 'w-52'} max-w-full`} />
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <Skeleton className="h-7 w-7 rounded-md" />
                  <Skeleton className="h-7 w-7 rounded-md" />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
