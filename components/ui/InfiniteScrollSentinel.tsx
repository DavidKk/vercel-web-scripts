'use client'

import { type RefObject, useEffect, useRef } from 'react'

export interface InfiniteScrollSentinelProps {
  /** Whether additional items remain to be revealed/loaded. */
  hasMore: boolean
  /** Callback invoked when the sentinel enters the scroll viewport or is clicked. */
  onLoadMore: () => void
  /** Optional scroll container ref used as the `IntersectionObserver` root (defaults to window viewport). */
  rootRef?: RefObject<Element | null>
  /** Preload margin passed to `IntersectionObserver` (default `'120px 0px'`). */
  rootMargin?: string
  /** Number of items currently displayed. */
  loadedCount?: number
  /** Total number of items available. */
  totalCount?: number
  /** Optional custom button label when `loadedCount`/`totalCount` are omitted. */
  label?: string
  className?: string
}

/**
 * Lightweight `IntersectionObserver` sentinel for progressive infinite scrolling.
 * Falls back to a clickable compact footer button for keyboard users or unsupported environments.
 */
export function InfiniteScrollSentinel({
  hasMore,
  onLoadMore,
  rootRef,
  rootMargin = '120px 0px',
  loadedCount,
  totalCount,
  label = 'Load more',
  className = '',
}: InfiniteScrollSentinelProps) {
  const sentinelRef = useRef<HTMLDivElement>(null)
  const onLoadMoreRef = useRef(onLoadMore)
  onLoadMoreRef.current = onLoadMore

  useEffect(() => {
    if (!hasMore) return
    const node = sentinelRef.current
    if (!node || typeof IntersectionObserver === 'undefined') return

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          onLoadMoreRef.current()
        }
      },
      {
        root: rootRef?.current ?? null,
        rootMargin,
        threshold: 0,
      }
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [hasMore, rootRef, rootMargin, loadedCount, totalCount])

  if (!hasMore) return null

  const counterText = typeof loadedCount === 'number' && typeof totalCount === 'number' ? `${loadedCount} / ${totalCount}` : label

  return (
    <div ref={sentinelRef} className={`flex items-center justify-center py-1.5 ${className}`}>
      <button
        type="button"
        onClick={onLoadMore}
        className="rounded px-2 py-0.5 font-mono text-[10px] leading-none tabular-nums text-[var(--mm-ink-muted)] transition-colors hover:bg-[var(--mm-hover)] hover:text-[var(--mm-ink-strong)]"
      >
        {counterText}
      </button>
    </div>
  )
}
