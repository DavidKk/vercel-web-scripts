/**
 * Page-fullscreen (CSS web-fullscreen) & native fullscreen detector for the in-page Agent pill.
 *
 * Detects both:
 * 1. Native browser Fullscreen API (`document.fullscreenElement` / `webkitFullscreenElement`).
 * 2. CSS web-fullscreen video modes (e.g. Bilibili, AcFun, YouTube, iQIYI, Tencent Video) where
 *    a `<video>` or `<bwp-video>` expands to fill the viewport without firing `fullscreenchange`.
 *
 * Safe to call at `document_start` before `document.body` exists: all observers attach to
 * `document.documentElement` and bind `document.body` automatically as soon as it is created.
 */

const MEDIA_SELECTOR = 'video, bwp-video'
const MIN_VIEWPORT_WIDTH_RATIO = 0.9
const MIN_VIEWPORT_HEIGHT_RATIO = 0.85
const MAX_VIEWPORT_EDGE_OFFSET_RATIO = 0.1
const MIN_VIEWPORT_FAR_EDGE_RATIO = 0.9
const MAX_ANCESTOR_DEPTH = 12
const DEFAULT_THROTTLE_MS = 150

/**
 * Check whether the document is currently in native Fullscreen API mode.
 * @param doc Document instance to inspect
 * @returns True when a fullscreen element is active
 */
export function isNativeFullscreenActive(doc: Document = document): boolean {
  const vendorDoc = doc as Document & { webkitFullscreenElement?: Element | null }
  return Boolean(doc.fullscreenElement || vendorDoc.webkitFullscreenElement)
}

function isScrollLocked(doc: Document, win: Window): boolean {
  const targets = [doc.documentElement, doc.body]
  for (const el of targets) {
    if (!el) continue
    const style = win.getComputedStyle(el)
    if (style.overflow === 'hidden' || style.overflow === 'clip' || style.overflowY === 'hidden' || style.overflowY === 'clip') {
      return true
    }
  }
  return false
}

function isElementVisible(el: Element, win: Window): boolean {
  const style = win.getComputedStyle(el)
  if (style.display === 'none' || style.visibility === 'hidden') {
    return false
  }
  const opacity = Number.parseFloat(style.opacity || '1')
  return !Number.isFinite(opacity) || opacity > 0
}

function hasForegroundFixedAncestor(el: Element, doc: Document, win: Window): boolean {
  let current: Element | null = el
  let depth = 0
  while (current && current !== doc.documentElement && depth <= MAX_ANCESTOR_DEPTH) {
    const style = win.getComputedStyle(current)
    if (style.position === 'fixed') {
      const z = style.zIndex
      if (z === 'auto' || !z) {
        return true
      }
      const numericZ = Number.parseInt(z, 10)
      if (!Number.isFinite(numericZ) || numericZ >= 0) {
        return true
      }
    }
    current = current.parentElement
    depth += 1
  }
  return false
}

function isDecorativeBackgroundVideo(el: Element): boolean {
  if (el.tagName !== 'VIDEO') {
    return false
  }
  const video = el as HTMLVideoElement
  return Boolean(video.muted && video.loop && video.autoplay)
}

function isMediaCoveringViewport(el: Element, doc: Document, win: Window): boolean {
  const vw = win.innerWidth
  const vh = win.innerHeight
  if (vw <= 0 || vh <= 0) {
    return false
  }

  const rect = el.getBoundingClientRect()
  if (rect.width < vw * MIN_VIEWPORT_WIDTH_RATIO || rect.height < vh * MIN_VIEWPORT_HEIGHT_RATIO) {
    return false
  }
  if (rect.left > vw * MAX_VIEWPORT_EDGE_OFFSET_RATIO || rect.right < vw * MIN_VIEWPORT_FAR_EDGE_RATIO) {
    return false
  }
  if (rect.top > vh * MAX_VIEWPORT_EDGE_OFFSET_RATIO || rect.bottom < vh * MIN_VIEWPORT_FAR_EDGE_RATIO) {
    return false
  }

  if (!isElementVisible(el, win)) {
    return false
  }

  // Require at least one non-background signal to avoid hiding the pill on marketing hero videos.
  if (isScrollLocked(doc, win)) {
    return true
  }
  if (hasForegroundFixedAncestor(el, doc, win)) {
    return true
  }
  return !isDecorativeBackgroundVideo(el)
}

/**
 * Determine whether the page is in native fullscreen or displays a page-fullscreen video element.
 * @param doc Document instance to inspect (defaults to global `document`)
 * @param win Window instance to inspect (defaults to global `window`)
 * @returns True when native fullscreen or a web-fullscreen video is detected
 */
export function isPageOrNativeFullscreenActive(doc: Document = document, win: Window = window): boolean {
  if (isNativeFullscreenActive(doc)) {
    return true
  }
  const mediaEls = doc.querySelectorAll(MEDIA_SELECTOR)
  for (const el of mediaEls) {
    if (isMediaCoveringViewport(el, doc, win)) {
      return true
    }
  }
  return false
}

/**
 * Options for `observePageFullscreen`.
 */
export interface ObservePageFullscreenOptions {
  /** Callback invoked on initial check and whenever the fullscreen state changes */
  onChange: (isFullscreen: boolean) => void
  /** Document to observe (defaults to global `document`) */
  doc?: Document
  /** Window to observe (defaults to global `window`) */
  win?: Window
  /** Debounce delay in milliseconds for resize/DOM signals (defaults to 150ms) */
  throttleMs?: number
}

function collectMediaFromNode(node: Node, out: Set<Element>): void {
  if (node.nodeType !== 1) return
  const el = node as Element
  if (el.matches(MEDIA_SELECTOR)) {
    out.add(el)
  }
  for (const child of el.querySelectorAll(MEDIA_SELECTOR)) {
    out.add(child)
  }
}

/**
 * Observe native fullscreen and CSS page-fullscreen video transitions with minimal overhead.
 * Safe to invoke at `document_start` before `document.body` exists.
 * @param options Observer configuration and change callback
 * @returns Cleanup function removing all listeners and observers
 */
export function observePageFullscreen(options: ObservePageFullscreenOptions): () => void {
  const doc = options.doc ?? document
  const win = options.win ?? window
  const throttleMs = options.throttleMs ?? DEFAULT_THROTTLE_MS

  let lastState = isPageOrNativeFullscreenActive(doc, win)
  let timer: ReturnType<typeof setTimeout> | null = null
  const observedMedia = new Set<Element>()
  let bodyObserved = false

  const emitIfChanged = (): void => {
    const next = isPageOrNativeFullscreenActive(doc, win)
    if (next !== lastState) {
      lastState = next
      options.onChange(next)
    }
  }

  const scheduleCheck = (): void => {
    if (timer !== null) return
    timer = setTimeout(() => {
      timer = null
      emitIfChanged()
    }, throttleMs)
  }

  const onNativeFullscreenChange = (): void => {
    if (timer !== null) {
      clearTimeout(timer)
      timer = null
    }
    emitIfChanged()
  }

  const resizeObserver = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(scheduleCheck) : null

  const syncObservedMedia = (el: Element, add: boolean): void => {
    if (add) {
      if (observedMedia.has(el)) return
      observedMedia.add(el)
      resizeObserver?.observe(el)
    } else if (observedMedia.delete(el)) {
      resizeObserver?.unobserve(el)
    }
  }

  const rootAttrObserver = typeof MutationObserver !== 'undefined' ? new MutationObserver(scheduleCheck) : null

  const ensureBodyObserved = (): void => {
    if (bodyObserved || !doc.body || !rootAttrObserver) return
    bodyObserved = true
    rootAttrObserver.observe(doc.body, { attributes: true, attributeFilter: ['class', 'style'] })
  }

  const scanAndObserveAllMedia = (): void => {
    for (const el of doc.querySelectorAll(MEDIA_SELECTOR)) {
      syncObservedMedia(el, true)
    }
  }

  if (rootAttrObserver && doc.documentElement) {
    rootAttrObserver.observe(doc.documentElement, { attributes: true, attributeFilter: ['class', 'style'] })
  }
  ensureBodyObserved()
  scanAndObserveAllMedia()

  // Observe from documentElement (not doc.body!) so mounting at `document_start` never misses body or video nodes.
  const domRoot = doc.documentElement ?? doc.body
  const mediaDomObserver =
    typeof MutationObserver !== 'undefined' && domRoot
      ? new MutationObserver((records) => {
          if (!bodyObserved && doc.body) {
            ensureBodyObserved()
          }
          let mediaChanged = false
          const added = new Set<Element>()
          const removed = new Set<Element>()
          for (const record of records) {
            for (const node of record.addedNodes) {
              collectMediaFromNode(node, added)
            }
            for (const node of record.removedNodes) {
              collectMediaFromNode(node, removed)
            }
          }
          for (const el of removed) {
            if (!added.has(el)) {
              syncObservedMedia(el, false)
              mediaChanged = true
            }
          }
          for (const el of added) {
            syncObservedMedia(el, true)
            mediaChanged = true
          }
          if (mediaChanged) {
            scheduleCheck()
          }
        })
      : null
  if (mediaDomObserver && domRoot) {
    mediaDomObserver.observe(domRoot, { childList: true, subtree: true })
  }

  const onDomReady = (): void => {
    ensureBodyObserved()
    scanAndObserveAllMedia()
    scheduleCheck()
  }

  doc.addEventListener('fullscreenchange', onNativeFullscreenChange)
  doc.addEventListener('webkitfullscreenchange', onNativeFullscreenChange)
  doc.addEventListener('DOMContentLoaded', onDomReady)
  win.addEventListener('resize', scheduleCheck)
  win.addEventListener('load', onDomReady)

  // Emit initial state immediately so hosts synchronize on mount.
  options.onChange(lastState)

  return () => {
    if (timer !== null) {
      clearTimeout(timer)
      timer = null
    }
    doc.removeEventListener('fullscreenchange', onNativeFullscreenChange)
    doc.removeEventListener('webkitfullscreenchange', onNativeFullscreenChange)
    doc.removeEventListener('DOMContentLoaded', onDomReady)
    win.removeEventListener('resize', scheduleCheck)
    win.removeEventListener('load', onDomReady)
    resizeObserver?.disconnect()
    observedMedia.clear()
    rootAttrObserver?.disconnect()
    mediaDomObserver?.disconnect()
  }
}
