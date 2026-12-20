'use client'

import Link from 'next/link'
import { Children, type ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import { LuPlus, LuSearch } from 'react-icons/lu'

import { Tooltip } from '@/components/Tooltip'

import { EmptyState } from './EmptyState'
import { InfiniteScrollSentinel } from './InfiniteScrollSentinel'
import { Input } from './Input'
import { ScrollArea } from './ScrollArea'

const DEFAULT_INFINITE_BATCH_SIZE = 20

export interface CardListAddAction {
  /** Link destination for creating a new item. */
  href?: string
  /** Optional click handler when not navigating by link. */
  onClick?: () => void
  /** Tooltip & aria-label text for the `+` icon button. */
  label: string
}

export interface CardListProps {
  /** List title rendered in the list header bar (same text-xs size as body, bold). */
  title: string
  /** Optional description rendered directly below the list title. */
  description?: string
  /** Item count rendered as a pill badge next to the list title. */
  count: number
  /** Controlled search query value. Pass with `onSearchChange` to display the header search box. */
  searchValue?: string
  /** Search change handler. */
  onSearchChange?: (value: string) => void
  /** Placeholder text for the search input. */
  searchPlaceholder?: string
  /** Optional primary `+` icon button with Tooltip rendered on the right of the search box. */
  addAction?: CardListAddAction
  /** Optional extra controls rendered on the right of the list header bar before search. */
  headerExtra?: ReactNode
  /** Whether the filtered list has zero items. */
  isEmpty?: boolean
  /** Title shown inside `EmptyState` when `isEmpty` is true. */
  emptyTitle?: string
  /** Optional hint shown inside `EmptyState` when `isEmpty` is true. */
  emptyHint?: string
  /** Optional custom icon for `EmptyState`. */
  emptyIcon?: ReactNode | null
  /** Enable progressive infinite scrolling for long lists (default: true). */
  infiniteScroll?: boolean
  /** Number of items rendered per batch when `infiniteScroll` is enabled (default: 20). */
  batchSize?: number
  /** Max height class for the internal `ScrollArea` viewport (default: one-screen fit). Pass `null` to disable. */
  scrollMaxHeightClass?: string | null
  /** Optional className override for the count badge. */
  badgeClassName?: string
  /** List items (`<li>` elements). */
  children: ReactNode
  className?: string
}

/**
 * Shared bordered list container with an integrated header bar (title + count + search box).
 * Keeps search paired directly with the list across all `/settings/*` and `/admin/*` pages,
 * and optionally supports progressive infinite scrolling inside a bounded `ScrollArea`.
 */
export function CardList({
  title,
  description,
  count,
  searchValue,
  onSearchChange,
  searchPlaceholder = 'Search',
  addAction,
  headerExtra,
  isEmpty = false,
  emptyTitle = 'No data',
  emptyHint,
  emptyIcon,
  infiniteScroll = true,
  batchSize = DEFAULT_INFINITE_BATCH_SIZE,
  scrollMaxHeightClass = 'max-h-[calc(100vh-240px)]',
  badgeClassName = 'border border-[color-mix(in_srgb,var(--mm-accent)_28%,transparent)] bg-[var(--mm-accent-soft)] text-[var(--mm-accent-text)]',
  children,
  className = '',
}: CardListProps) {
  const showSearch = onSearchChange !== undefined
  const scrollRef = useRef<HTMLDivElement>(null)
  const items = Children.toArray(children)
  const [visibleCount, setVisibleCount] = useState(batchSize)

  useEffect(() => {
    setVisibleCount(batchSize)
  }, [searchValue, batchSize])

  const hasMore = infiniteScroll && visibleCount < items.length
  const renderedItems = infiniteScroll ? items.slice(0, visibleCount) : items

  const handleLoadMore = useCallback(() => {
    setVisibleCount((prev) => Math.min(items.length, prev + batchSize))
  }, [items.length, batchSize])

  const listBody = (
    <>
      <ul className="divide-y divide-[var(--mm-border-subtle)]">{renderedItems}</ul>
      {hasMore ? (
        <InfiniteScrollSentinel
          hasMore={hasMore}
          onLoadMore={handleLoadMore}
          rootRef={scrollMaxHeightClass ? scrollRef : undefined}
          loadedCount={renderedItems.length}
          totalCount={items.length}
          className="border-t border-[var(--mm-border-subtle)]"
        />
      ) : null}
    </>
  )

  const addBtnClass =
    'box-border inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[var(--mm-accent)] bg-[var(--mm-accent)] text-white transition-colors hover:bg-[var(--mm-accent-hover)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--mm-accent)]'

  return (
    <div className={`overflow-hidden rounded-lg border border-[var(--mm-border)] bg-[var(--mm-surface)] ${className}`}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--mm-border-subtle)] bg-[var(--mm-surface-2)]/55 px-3.5 py-2.5">
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-1.5">
            <h3 className="truncate text-xs font-semibold text-[var(--mm-ink-strong)]">{title}</h3>
            <span className={`shrink-0 rounded-full px-1.5 py-0.5 font-mono text-[10px] font-medium leading-none tabular-nums ${badgeClassName}`}>{count}</span>
          </div>
          {description ? <p className="mt-0.5 truncate text-[11px] leading-snug text-[var(--mm-ink-muted)]">{description}</p> : null}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {headerExtra}
          {showSearch ? (
            <div className="relative w-44 sm:w-52">
              <LuSearch className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--mm-ink-subtle)]" aria-hidden="true" />
              <Input
                type="search"
                size="sm"
                value={searchValue ?? ''}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder={searchPlaceholder}
                className="pl-8"
                aria-label={searchPlaceholder}
              />
            </div>
          ) : null}
          {addAction ? (
            <Tooltip content={addAction.label} placement="top">
              {addAction.href ? (
                <Link href={addAction.href} aria-label={addAction.label} className={addBtnClass}>
                  <LuPlus className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              ) : (
                <button type="button" onClick={addAction.onClick} aria-label={addAction.label} className={addBtnClass}>
                  <LuPlus className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </Tooltip>
          ) : null}
        </div>
      </div>

      {isEmpty ? (
        <EmptyState density="compact" icon={emptyIcon} title={emptyTitle} hint={emptyHint} />
      ) : scrollMaxHeightClass ? (
        <ScrollArea scrollRef={scrollRef} reserveGutter={false} className={scrollMaxHeightClass}>
          {listBody}
        </ScrollArea>
      ) : (
        listBody
      )}
    </div>
  )
}
