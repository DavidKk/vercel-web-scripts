'use client'

import { type CSSProperties, forwardRef, type HTMLAttributes, type ReactNode, type Ref, type UIEvent, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'

const INDICATOR_TRACK_PX = 1
const MIN_THUMB_PX = 12
const SCROLL_IDLE_MS = 800

export type ScrollIndicatorAxis = 'vertical' | 'horizontal' | 'both'

export type ScrollAreaProps = {
  children: ReactNode
  className?: string
  style?: CSSProperties
  scrollClassName?: string
  scrollRef?: Ref<HTMLDivElement>
  scrollProps?: Omit<HTMLAttributes<HTMLDivElement>, 'className' | 'children' | 'ref' | 'style'>
  /**
   * Custom position indicator axis:
   * - `true` / `vertical`: vertical only (default)
   * - `horizontal`: horizontal only
   * - `both`: vertical + horizontal
   */
  indicator?: boolean | ScrollIndicatorAxis
  /** Reserve gutter padding for the indicator (default: true) */
  reserveGutter?: boolean
}

type ThumbState = { offset: number; size: number }
type IndicatorMode = ScrollIndicatorAxis

function resolveIndicatorMode(indicator: boolean | ScrollIndicatorAxis | undefined): IndicatorMode {
  if (indicator === 'horizontal') return 'horizontal'
  if (indicator === 'both') return 'both'
  return 'vertical'
}

function thumbsEqual(a: ThumbState | null, b: ThumbState | null): boolean {
  if (a === null && b === null) return true
  if (a === null || b === null) return false
  return a.offset === b.offset && a.size === b.size
}

function computeVerticalThumb(el: HTMLElement): ThumbState | null {
  const { scrollHeight, clientHeight, scrollTop } = el
  if (scrollHeight <= clientHeight + 1 || clientHeight <= 0) return null

  const rawThumbSize = Math.max(MIN_THUMB_PX, Math.round((clientHeight / scrollHeight) * clientHeight))
  const maxScroll = Math.max(1, scrollHeight - clientHeight)
  const availableTrack = Math.max(0, clientHeight - rawThumbSize)

  let size = rawThumbSize
  let offset = 0

  if (scrollTop < 0) {
    const pull = Math.abs(scrollTop)
    const compression = Math.min(rawThumbSize - MIN_THUMB_PX, Math.round(pull * 0.4))
    size = Math.max(MIN_THUMB_PX, rawThumbSize - compression)
    offset = 0
  } else if (scrollTop > maxScroll) {
    const pull = scrollTop - maxScroll
    const compression = Math.min(rawThumbSize - MIN_THUMB_PX, Math.round(pull * 0.4))
    size = Math.max(MIN_THUMB_PX, rawThumbSize - compression)
    offset = clientHeight - size
  } else {
    offset = Math.round((scrollTop / maxScroll) * availableTrack)
  }

  return { offset, size }
}

function computeHorizontalThumb(el: HTMLElement): ThumbState | null {
  const { scrollWidth, clientWidth, scrollLeft } = el
  if (scrollWidth <= clientWidth + 1 || clientWidth <= 0) return null

  const rawThumbSize = Math.max(MIN_THUMB_PX, Math.round((clientWidth / scrollWidth) * clientWidth))
  const maxScroll = Math.max(1, scrollWidth - clientWidth)
  const availableTrack = Math.max(0, clientWidth - rawThumbSize)

  let size = rawThumbSize
  let offset = 0

  if (scrollLeft < 0) {
    const pull = Math.abs(scrollLeft)
    const compression = Math.min(rawThumbSize - MIN_THUMB_PX, Math.round(pull * 0.4))
    size = Math.max(MIN_THUMB_PX, rawThumbSize - compression)
    offset = 0
  } else if (scrollLeft > maxScroll) {
    const pull = scrollLeft - maxScroll
    const compression = Math.min(rawThumbSize - MIN_THUMB_PX, Math.round(pull * 0.4))
    size = Math.max(MIN_THUMB_PX, rawThumbSize - compression)
    offset = clientWidth - size
  } else {
    offset = Math.round((scrollLeft / maxScroll) * availableTrack)
  }

  return { offset, size }
}

function gutterClass(mode: IndicatorMode, reserve: boolean): string {
  if (!reserve) return ''
  if (mode === 'both') return 'pr-1 pb-1'
  if (mode === 'horizontal') return 'pb-1'
  return 'pr-1'
}

function cn(...inputs: (string | undefined | null | false)[]): string {
  return inputs.filter(Boolean).join(' ')
}

/**
 * Universal custom scroll container conforming to UI Interaction Skills: scroll-overflow.
 * Hides system scrollbar, displays non-interactive 2px position indicator.
 */
export const ScrollArea = forwardRef<HTMLDivElement, ScrollAreaProps>(function ScrollArea(
  { children, className, style, scrollClassName, scrollRef, scrollProps, indicator = true, reserveGutter = true },
  forwardedRef
) {
  const { onScroll: userOnScroll, ...restScrollProps } = scrollProps ?? {}
  const innerRef = useRef<HTMLDivElement | null>(null)
  const lastVerticalThumbRef = useRef<ThumbState | null | undefined>(undefined)
  const lastHorizontalThumbRef = useRef<ThumbState | null | undefined>(undefined)
  const rafSyncRef = useRef(0)
  const scrollIdleTimerRef = useRef(0)

  const setScrollElement = useCallback(
    (el: HTMLDivElement | null) => {
      innerRef.current = el
      if (typeof scrollRef === 'function') scrollRef(el)
      else if (scrollRef && 'current' in scrollRef) (scrollRef as { current: HTMLDivElement | null }).current = el
    },
    [scrollRef]
  )

  const indicatorMode = resolveIndicatorMode(indicator)
  const showVertical = indicatorMode === 'vertical' || indicatorMode === 'both'
  const showHorizontal = indicatorMode === 'horizontal' || indicatorMode === 'both'

  const [verticalThumb, setVerticalThumb] = useState<ThumbState | null>(null)
  const [horizontalThumb, setHorizontalThumb] = useState<ThumbState | null>(null)
  const [hovered, setHovered] = useState(false)
  const [scrolling, setScrolling] = useState(false)
  const showIndicator = hovered || scrolling

  const commitVerticalThumb = useCallback((next: ThumbState | null) => {
    if (lastVerticalThumbRef.current !== undefined && thumbsEqual(lastVerticalThumbRef.current, next)) return
    lastVerticalThumbRef.current = next
    setVerticalThumb(next)
  }, [])

  const commitHorizontalThumb = useCallback((next: ThumbState | null) => {
    if (lastHorizontalThumbRef.current !== undefined && thumbsEqual(lastHorizontalThumbRef.current, next)) return
    lastHorizontalThumbRef.current = next
    setHorizontalThumb(next)
  }, [])

  const markScrolling = useCallback(() => {
    setScrolling(true)
    if (scrollIdleTimerRef.current !== 0) window.clearTimeout(scrollIdleTimerRef.current)
    scrollIdleTimerRef.current = window.setTimeout(() => {
      scrollIdleTimerRef.current = 0
      setScrolling(false)
    }, SCROLL_IDLE_MS)
  }, [])

  const syncThumbs = useCallback(() => {
    const el = innerRef.current
    if (!el) {
      commitVerticalThumb(null)
      commitHorizontalThumb(null)
      return
    }
    commitVerticalThumb(showVertical ? computeVerticalThumb(el) : null)
    commitHorizontalThumb(showHorizontal ? computeHorizontalThumb(el) : null)
  }, [commitHorizontalThumb, commitVerticalThumb, showHorizontal, showVertical])

  const scheduleSyncThumbs = useCallback(() => {
    if (rafSyncRef.current !== 0) return
    rafSyncRef.current = requestAnimationFrame(() => {
      rafSyncRef.current = 0
      syncThumbs()
    })
  }, [syncThumbs])

  const handleScroll = useCallback(
    (event: UIEvent<HTMLDivElement>) => {
      markScrolling()
      scheduleSyncThumbs()
      userOnScroll?.(event)
    },
    [markScrolling, scheduleSyncThumbs, userOnScroll]
  )

  useLayoutEffect(() => {
    syncThumbs()
  }, [syncThumbs, children])

  useEffect(() => {
    return () => {
      if (scrollIdleTimerRef.current !== 0) window.clearTimeout(scrollIdleTimerRef.current)
    }
  }, [])

  useEffect(() => {
    const el = innerRef.current
    if (!el) return

    const ro = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(() => scheduleSyncThumbs())
    ro?.observe(el)
    const mo = typeof MutationObserver === 'undefined' ? undefined : new MutationObserver(() => scheduleSyncThumbs())
    mo?.observe(el, { childList: true, subtree: true })

    return () => {
      ro?.disconnect()
      mo?.disconnect()
      if (rafSyncRef.current !== 0) {
        cancelAnimationFrame(rafSyncRef.current)
        rafSyncRef.current = 0
      }
    }
  }, [scheduleSyncThumbs])

  const viewportAxisClass =
    indicatorMode === 'vertical' ? 'overflow-x-hidden overflow-y-auto' : indicatorMode === 'horizontal' ? 'overflow-x-auto overflow-y-hidden' : 'overflow-auto'

  const trackOpacity = showIndicator ? 'opacity-100' : 'opacity-25'

  return (
    <div
      ref={forwardedRef}
      className={cn('relative flex min-h-0 min-w-0 flex-col overflow-hidden', className)}
      style={style}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <div
        ref={setScrollElement}
        {...restScrollProps}
        onScroll={handleScroll}
        className={cn(
          'min-h-0 min-w-0 flex-1 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden [&::-webkit-scrollbar]:h-0 [&::-webkit-scrollbar]:w-0',
          viewportAxisClass,
          gutterClass(indicatorMode, reserveGutter),
          scrollClassName
        )}
        style={{ WebkitOverflowScrolling: 'touch' }}
      >
        {children}
      </div>
      {showVertical && verticalThumb ? (
        <div
          className={cn(
            'pointer-events-none absolute top-1 right-0.5 bottom-1 z-10 w-[1px] transition-opacity duration-200 ease-out motion-reduce:transition-none',
            trackOpacity,
            indicatorMode === 'both' && 'bottom-2'
          )}
          aria-hidden="true"
        >
          <div
            className="pointer-events-none absolute top-0 left-0 rounded-full bg-slate-400/50 dark:bg-slate-300/40"
            style={{ width: INDICATOR_TRACK_PX, height: verticalThumb.size, top: verticalThumb.offset }}
          />
        </div>
      ) : null}
      {showHorizontal && horizontalThumb ? (
        <div
          className={cn(
            'pointer-events-none absolute right-1 bottom-0.5 left-1 z-10 h-[1px] transition-opacity duration-200 ease-out motion-reduce:transition-none',
            trackOpacity,
            indicatorMode === 'both' && 'right-2'
          )}
          aria-hidden="true"
        >
          <div
            className="pointer-events-none absolute top-0 left-0 rounded-full bg-slate-400/50 dark:bg-slate-300/40"
            style={{ height: INDICATOR_TRACK_PX, width: horizontalThumb.size, left: horizontalThumb.offset }}
          />
        </div>
      ) : null}
    </div>
  )
})

ScrollArea.displayName = 'ScrollArea'
