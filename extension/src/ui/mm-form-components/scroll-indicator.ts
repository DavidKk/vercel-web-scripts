import {
  bindScrollIndicator as bindScrollIndicatorShared,
  ensureMenuScrollIndicator as ensureMenuScrollIndicatorShared,
  ensureScrollIndicator as ensureScrollIndicatorShared,
  type ScrollIndicatorAxis,
} from '@shared/ui/scroll-indicator'

export {
  type BindScrollIndicatorOptions,
  computeScrollThumbMetrics,
  type ComputeScrollThumbMetricsOptions,
  refreshScrollIndicator,
  type ScrollIndicatorAxis,
  type ScrollIndicatorPrefix,
  type ScrollThumbMetrics,
} from '@shared/ui/scroll-indicator'

/**
 * Bind a scroll position indicator to a scrollable element inside `.mm-scroll-indicator-shell`.
 * @param scroller Overflow element (must sit beside `.mm-scroll-indicator-track` in the shell)
 * @returns Function to refresh thumb position/size
 */
export function bindScrollIndicator(scroller: HTMLElement): () => void {
  return bindScrollIndicatorShared(scroller, { classPrefix: 'mm' })
}

/**
 * Wrap menu/list children in a scroll shell with a position indicator when missing.
 * @param menu Host element that currently holds option nodes directly
 * @returns Bound scroller and refresh callback, or null when already wrapped / empty
 */
export function ensureMenuScrollIndicator(menu: HTMLElement): { scroller: HTMLElement; refresh: () => void } | null {
  return ensureMenuScrollIndicatorShared(menu, { classPrefix: 'mm' })
}

/**
 * Ensure an element has custom scroll indicators attached.
 * @param container Host container or scroller
 * @param options Axis configuration
 */
export function ensureScrollIndicator(
  container: HTMLElement,
  options?: { axis?: ScrollIndicatorAxis; scrollerClassName?: string }
): { scroller: HTMLElement; refresh: () => void } {
  return ensureScrollIndicatorShared(container, { classPrefix: 'mm', ...options })
}
