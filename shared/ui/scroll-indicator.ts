/**
 * Non-interactive scroll position indicator (1px track) for custom overflow regions.
 * Complies with UI Interaction Skills: scroll-overflow specification.
 * Hides native scrollbars; wheel, trackpad, touch, and keyboard scrolling remain authoritative.
 */

const MIN_THUMB_PX = 12
const SCROLL_IDLE_MS = 800

export type ScrollIndicatorAxis = 'vertical' | 'horizontal' | 'both'

export interface ScrollThumbMetrics {
  scrollable: boolean
  thumbHeight: number
  thumbTop: number
  horizontalScrollable?: boolean
  thumbWidth?: number
  thumbLeft?: number
}

export const SCROLL_INDICATOR_CLASS_PREFIX = {
  mm: {
    shell: 'mm-scroll-indicator-shell',
    scroller: 'mm-scroll-indicator-scroller',
    track: 'mm-scroll-indicator-track',
    thumb: 'mm-scroll-indicator-thumb',
    trackHorizontal: 'mm-scroll-indicator-track--horizontal',
    thumbHorizontal: 'mm-scroll-indicator-thumb--horizontal',
  },
  vws: {
    shell: 'vws-scroll-indicator-shell',
    scroller: 'vws-scroll-indicator-scroller',
    track: 'vws-scroll-indicator-track',
    thumb: 'vws-scroll-indicator-thumb',
    trackHorizontal: 'vws-scroll-indicator-track--horizontal',
    thumbHorizontal: 'vws-scroll-indicator-thumb--horizontal',
  },
} as const

export type ScrollIndicatorPrefix = keyof typeof SCROLL_INDICATOR_CLASS_PREFIX

export interface ComputeScrollThumbMetricsOptions {
  minThumbHeight?: number
  axis?: ScrollIndicatorAxis
}

export interface BindScrollIndicatorOptions {
  classPrefix?: ScrollIndicatorPrefix
  axis?: ScrollIndicatorAxis
  reserveGutter?: boolean
}

export interface EnsureMenuScrollIndicatorOptions {
  classPrefix?: ScrollIndicatorPrefix
  scrollerClassName?: string
}

type ScrollerWithRefresh = HTMLElement & {
  __mmScrollRefresh?: () => void
  __vwsScrollRefresh?: () => void
  __mmScrollCleanup?: () => void
  __vwsScrollCleanup?: () => void
}

function getRefreshKey(prefix: ScrollIndicatorPrefix): '__mmScrollRefresh' | '__vwsScrollRefresh' {
  return prefix === 'mm' ? '__mmScrollRefresh' : '__vwsScrollRefresh'
}

function getCleanupKey(prefix: ScrollIndicatorPrefix): '__mmScrollCleanup' | '__vwsScrollCleanup' {
  return prefix === 'mm' ? '__mmScrollCleanup' : '__vwsScrollCleanup'
}

/** Position the thumb without inline style properties (CSP-safe). */
function applyVerticalThumbLayout(thumb: HTMLElement, thumbHeight: number, thumbTop: number): void {
  if (typeof thumb.getAnimations === 'function') {
    thumb.getAnimations().forEach((animation) => animation.cancel())
  }
  if (typeof thumb.animate === 'function') {
    thumb.animate(
      {
        height: `${thumbHeight}px`,
        transform: `translateY(${thumbTop}px)`,
      },
      {
        duration: 0,
        fill: 'forwards',
      }
    )
  } else {
    thumb.style.height = `${thumbHeight}px`
    thumb.style.transform = `translateY(${thumbTop}px)`
  }
}

function applyHorizontalThumbLayout(thumb: HTMLElement, thumbWidth: number, thumbLeft: number): void {
  if (typeof thumb.getAnimations === 'function') {
    thumb.getAnimations().forEach((animation) => animation.cancel())
  }
  if (typeof thumb.animate === 'function') {
    thumb.animate(
      {
        width: `${thumbWidth}px`,
        transform: `translateX(${thumbLeft}px)`,
      },
      {
        duration: 0,
        fill: 'forwards',
      }
    )
  } else {
    thumb.style.width = `${thumbWidth}px`
    thumb.style.transform = `translateX(${thumbLeft}px)`
  }
}

/**
 * Compute scroll indicator thumb size and position from layout metrics.
 * Supports elastic compression when input pulls past start or end boundary.
 */
export function computeScrollThumbMetrics(
  params: {
    scrollHeight: number
    clientHeight: number
    scrollTop: number
    trackHeight: number
    scrollWidth?: number
    clientWidth?: number
    scrollLeft?: number
    trackWidth?: number
  },
  options?: ComputeScrollThumbMetricsOptions
): ScrollThumbMetrics {
  const minThumbHeight = options?.minThumbHeight ?? MIN_THUMB_PX
  const { scrollHeight, clientHeight, scrollTop, trackHeight } = params
  const scrollable = scrollHeight > clientHeight + 1

  let thumbHeight = 0
  let thumbTop = 0

  if (scrollable && trackHeight > 0) {
    const rawThumbHeight = Math.max(minThumbHeight, Math.round((clientHeight / scrollHeight) * trackHeight))
    const maxScroll = Math.max(1, scrollHeight - clientHeight)
    const availableTrack = Math.max(0, trackHeight - rawThumbHeight)

    if (scrollTop < 0) {
      // Pulling past top edge: anchor to top, compress from pulled bottom
      const pull = Math.abs(scrollTop)
      const compression = Math.min(rawThumbHeight - minThumbHeight, Math.round(pull * 0.4))
      thumbHeight = Math.max(minThumbHeight, rawThumbHeight - compression)
      thumbTop = 0
    } else if (scrollTop > maxScroll) {
      // Pulling past bottom edge: anchor to bottom, compress from top
      const pull = scrollTop - maxScroll
      const compression = Math.min(rawThumbHeight - minThumbHeight, Math.round(pull * 0.4))
      thumbHeight = Math.max(minThumbHeight, rawThumbHeight - compression)
      thumbTop = trackHeight - thumbHeight
    } else {
      thumbHeight = rawThumbHeight
      thumbTop = Math.round((scrollTop / maxScroll) * availableTrack)
    }
  }

  // Horizontal calculation if metrics provided
  let horizontalScrollable = false
  let thumbWidth = 0
  let thumbLeft = 0

  if (params.scrollWidth !== undefined && params.clientWidth !== undefined && params.trackWidth !== undefined && params.trackWidth > 0) {
    const { scrollWidth, clientWidth, scrollLeft = 0, trackWidth } = params
    horizontalScrollable = scrollWidth > clientWidth + 1

    if (horizontalScrollable) {
      const rawThumbWidth = Math.max(minThumbHeight, Math.round((clientWidth / scrollWidth) * trackWidth))
      const maxScrollX = Math.max(1, scrollWidth - clientWidth)
      const availableTrackX = Math.max(0, trackWidth - rawThumbWidth)

      if (scrollLeft < 0) {
        const pull = Math.abs(scrollLeft)
        const compression = Math.min(rawThumbWidth - minThumbHeight, Math.round(pull * 0.4))
        thumbWidth = Math.max(minThumbHeight, rawThumbWidth - compression)
        thumbLeft = 0
      } else if (scrollLeft > maxScrollX) {
        const pull = scrollLeft - maxScrollX
        const compression = Math.min(rawThumbWidth - minThumbHeight, Math.round(pull * 0.4))
        thumbWidth = Math.max(minThumbHeight, rawThumbWidth - compression)
        thumbLeft = trackWidth - thumbWidth
      } else {
        thumbWidth = rawThumbWidth
        thumbLeft = Math.round((scrollLeft / maxScrollX) * availableTrackX)
      }
    }
  }

  return {
    scrollable,
    thumbHeight,
    thumbTop,
    horizontalScrollable,
    thumbWidth,
    thumbLeft,
  }
}

/**
 * Bind a scroll position indicator to a scrollable element inside a scroll-indicator shell.
 * @param scroller Overflow element (must sit beside the track in the shell)
 * @param options Class prefix, axis, and gutter options
 * @returns Function to refresh thumb position/size
 */
export function bindScrollIndicator(scroller: HTMLElement, options?: BindScrollIndicatorOptions): () => void {
  const classPrefix = options?.classPrefix ?? 'vws'
  const axis = options?.axis ?? 'vertical'
  const classes = SCROLL_INDICATOR_CLASS_PREFIX[classPrefix]
  const refreshKey = getRefreshKey(classPrefix)
  const cleanupKey = getCleanupKey(classPrefix)
  const scrollerElement = scroller as ScrollerWithRefresh

  const cached = scrollerElement[refreshKey]
  if (cached) {
    cached()
    return cached
  }

  const shell = scroller.closest(`.${classes.shell}`) as HTMLElement | null
  const track = shell?.querySelector(`.${classes.track}`) as HTMLElement | null
  const thumb = track?.querySelector(`.${classes.thumb}`) as HTMLElement | null
  const trackH = shell?.querySelector(`.${classes.trackHorizontal}`) as HTMLElement | null
  const thumbH = trackH?.querySelector(`.${classes.thumbHorizontal}`) as HTMLElement | null

  // Ensure native scrollbar is hidden on scroller
  scroller.classList.add(classes.scroller)

  let idleTimer: ReturnType<typeof setTimeout> | undefined
  let isHovered = false

  const markActive = (): void => {
    track?.classList.add('is-active')
    trackH?.classList.add('is-active')
    if (idleTimer) {
      clearTimeout(idleTimer)
    }
    idleTimer = setTimeout(() => {
      idleTimer = undefined
      if (!isHovered) {
        track?.classList.remove('is-active')
        trackH?.classList.remove('is-active')
      }
    }, SCROLL_IDLE_MS)
  }

  const update = (): void => {
    requestAnimationFrame(() => {
      const { scrollHeight, clientHeight, scrollTop, scrollWidth, clientWidth, scrollLeft } = scroller
      const trackHeight = track?.clientHeight ?? 0
      const trackWidth = trackH?.clientWidth ?? 0

      const metrics = computeScrollThumbMetrics({
        scrollHeight,
        clientHeight,
        scrollTop,
        trackHeight,
        scrollWidth,
        clientWidth,
        scrollLeft,
        trackWidth,
      })

      if (track && thumb && (axis === 'vertical' || axis === 'both')) {
        track.classList.toggle('hidden', !metrics.scrollable)
        if (!metrics.scrollable) {
          applyVerticalThumbLayout(thumb, 0, 0)
        } else {
          applyVerticalThumbLayout(thumb, metrics.thumbHeight, metrics.thumbTop)
        }
      }

      if (trackH && thumbH && (axis === 'horizontal' || axis === 'both')) {
        trackH.classList.toggle('hidden', !metrics.horizontalScrollable)
        if (!metrics.horizontalScrollable) {
          applyHorizontalThumbLayout(thumbH, 0, 0)
        } else {
          applyHorizontalThumbLayout(thumbH, metrics.thumbWidth ?? 0, metrics.thumbLeft ?? 0)
        }
      }
    })
  }

  const onScroll = (): void => {
    markActive()
    update()
  }

  const onMouseEnter = (): void => {
    isHovered = true
    track?.classList.add('is-active')
    trackH?.classList.add('is-active')
  }

  const onMouseLeave = (): void => {
    isHovered = false
    if (!idleTimer) {
      track?.classList.remove('is-active')
      trackH?.classList.remove('is-active')
    }
  }

  scroller.addEventListener('scroll', onScroll, { passive: true })
  if (shell) {
    shell.addEventListener('mouseenter', onMouseEnter)
    shell.addEventListener('mouseleave', onMouseLeave)
  }

  let resizeObserver: ResizeObserver | undefined
  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(update)
    resizeObserver.observe(scroller)
    if (shell) {
      resizeObserver.observe(shell)
    }
  }

  let mutationObserver: MutationObserver | undefined
  if (typeof MutationObserver !== 'undefined') {
    mutationObserver = new MutationObserver(update)
    mutationObserver.observe(scroller, { childList: true, subtree: true, characterData: true })
  }

  update()
  scrollerElement[refreshKey] = update
  scrollerElement[cleanupKey] = () => {
    scroller.removeEventListener('scroll', onScroll)
    if (shell) {
      shell.removeEventListener('mouseenter', onMouseEnter)
      shell.removeEventListener('mouseleave', onMouseLeave)
    }
    resizeObserver?.disconnect()
    mutationObserver?.disconnect()
    if (idleTimer) {
      clearTimeout(idleTimer)
      idleTimer = undefined
    }
    delete scrollerElement[refreshKey]
    delete scrollerElement[cleanupKey]
  }

  return update
}

/**
 * Refresh scroll indicator if already bound on this scroller.
 * @param scroller Bound overflow element
 */
export function refreshScrollIndicator(scroller: HTMLElement | null | undefined): void {
  if (!scroller) return
  const element = scroller as ScrollerWithRefresh
  element.__vwsScrollRefresh?.()
  element.__mmScrollRefresh?.()
}

/**
 * Wrap an arbitrary container element in a custom scroll shell with a 2px indicator.
 * If already wrapped or already has a track, binds it directly.
 */
export function ensureScrollIndicator(
  container: HTMLElement,
  options?: { classPrefix?: ScrollIndicatorPrefix; axis?: ScrollIndicatorAxis; scrollerClassName?: string }
): { scroller: HTMLElement; refresh: () => void } {
  const classPrefix = options?.classPrefix ?? 'mm'
  const classes = SCROLL_INDICATOR_CLASS_PREFIX[classPrefix]
  const axis = options?.axis ?? 'vertical'

  // If container is already a shell, find scroller and bind
  if (container.classList.contains(classes.shell)) {
    const scroller = container.querySelector(`.${classes.scroller}`) as HTMLElement | null
    if (scroller) {
      return { scroller, refresh: bindScrollIndicator(scroller, { classPrefix, axis }) }
    }
  }

  // If container contains a shell
  const existingShell = container.querySelector(`.${classes.shell}`) as HTMLElement | null
  if (existingShell) {
    const scroller = existingShell.querySelector(`.${classes.scroller}`) as HTMLElement | null
    if (scroller) {
      return { scroller, refresh: bindScrollIndicator(scroller, { classPrefix, axis }) }
    }
  }

  // If container has track directly
  const existingTrack = container.querySelector(`.${classes.track}`) as HTMLElement | null
  if (existingTrack) {
    return { scroller: container, refresh: bindScrollIndicator(container, { classPrefix, axis }) }
  }

  // Create shell or inject track into container
  container.classList.add(classes.shell)
  container.classList.add('relative')

  let scroller = container.querySelector(`.${classes.scroller}`) as HTMLElement | null
  if (!scroller) {
    scroller = container
    scroller.classList.add(classes.scroller)
  }

  const track = document.createElement('div')
  track.className = classes.track
  track.setAttribute('aria-hidden', 'true')
  const thumb = document.createElement('span')
  thumb.className = classes.thumb
  track.appendChild(thumb)
  container.appendChild(track)

  if (axis === 'horizontal' || axis === 'both') {
    const trackH = document.createElement('div')
    trackH.className = classes.trackHorizontal
    trackH.setAttribute('aria-hidden', 'true')
    const thumbH = document.createElement('span')
    thumbH.className = classes.thumbHorizontal
    trackH.appendChild(thumbH)
    container.appendChild(trackH)
  }

  return { scroller, refresh: bindScrollIndicator(scroller, { classPrefix, axis }) }
}

/**
 * Wrap menu/list children in a scroll shell with a position indicator when missing.
 */
export function ensureMenuScrollIndicator(menu: HTMLElement, options?: EnsureMenuScrollIndicatorOptions): { scroller: HTMLElement; refresh: () => void } | null {
  const classPrefix = options?.classPrefix ?? 'mm'
  const classes = SCROLL_INDICATOR_CLASS_PREFIX[classPrefix]
  const scrollerClassName = options?.scrollerClassName ?? 'mm-select-menu-scroll'

  if (menu.querySelector(`.${classes.shell}`)) {
    const scroller = menu.querySelector(`.${classes.scroller}`) as HTMLElement | null
    return scroller ? { scroller, refresh: bindScrollIndicator(scroller, { classPrefix }) } : null
  }

  const shell = document.createElement('div')
  shell.className = classes.shell
  const scroller = document.createElement('div')
  scroller.className = `${classes.scroller} ${scrollerClassName}`
  scroller.setAttribute('role', 'presentation')

  while (menu.firstChild) {
    scroller.appendChild(menu.firstChild)
  }
  if (!scroller.childElementCount) {
    return null
  }

  const track = document.createElement('div')
  track.className = classes.track
  track.setAttribute('aria-hidden', 'true')
  const thumb = document.createElement('span')
  thumb.className = classes.thumb
  track.appendChild(thumb)

  shell.appendChild(scroller)
  shell.appendChild(track)
  menu.appendChild(shell)

  return { scroller, refresh: bindScrollIndicator(scroller, { classPrefix }) }
}
