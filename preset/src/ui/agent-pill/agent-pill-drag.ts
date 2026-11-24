/**
 * PointerCapture drag and magnetic snap-to-center physics for the in-page Agent Pill.
 */

export interface PillPosition {
  x: number
  y: number
}

export const PILL_WIDTH = 148
export const PILL_HEIGHT = 40
export const VIEWPORT_MARGIN = 12
export const SNAP_THRESHOLD_DISTANCE = 72
export const PILL_POSITION_STORAGE_KEY = 'vws.agent.pill.position.v1'

/**
 * Compute viewport-bounded safe coordinates during drag.
 * @param clientX Current pointer clientX
 * @param clientY Current pointer clientY
 * @param startOffset Distance from pointer to element origin
 * @param windowWidth Viewport width (defaults to window.innerWidth)
 * @param windowHeight Viewport height (defaults to window.innerHeight)
 * @returns Clamped safe coordinates
 */
export function computeSafePosition(
  clientX: number,
  clientY: number,
  startOffset: { x: number; y: number },
  windowWidth = typeof window !== 'undefined' ? window.innerWidth : 1024,
  windowHeight = typeof window !== 'undefined' ? window.innerHeight : 768
): PillPosition {
  const rawX = clientX - startOffset.x
  const rawY = clientY - startOffset.y

  const minX = VIEWPORT_MARGIN
  const maxX = Math.max(minX, windowWidth - PILL_WIDTH - VIEWPORT_MARGIN)
  const minY = VIEWPORT_MARGIN
  const maxY = Math.max(minY, windowHeight - PILL_HEIGHT - VIEWPORT_MARGIN)

  return {
    x: Math.max(minX, Math.min(maxX, rawX)),
    y: Math.max(minY, Math.min(maxY, rawY)),
  }
}

/**
 * Compute the default resting position (bottom-center of screen).
 * @param windowWidth Viewport width
 * @param windowHeight Viewport height
 * @returns Default bottom-center coordinates
 */
export function getDefaultBottomCenterPosition(
  windowWidth = typeof window !== 'undefined' ? window.innerWidth : 1024,
  windowHeight = typeof window !== 'undefined' ? window.innerHeight : 768
): PillPosition {
  return {
    x: Math.max(VIEWPORT_MARGIN, (windowWidth - PILL_WIDTH) / 2),
    y: Math.max(VIEWPORT_MARGIN, windowHeight - PILL_HEIGHT - 20),
  }
}

/**
 * Determine if a position is within the magnetic snap zone of bottom-center.
 * @param pos Current coordinates
 * @param windowWidth Viewport width
 * @param windowHeight Viewport height
 * @returns True if within snap distance
 */
export function shouldSnapToBottomCenter(
  pos: PillPosition,
  windowWidth = typeof window !== 'undefined' ? window.innerWidth : 1024,
  windowHeight = typeof window !== 'undefined' ? window.innerHeight : 768
): boolean {
  const defaultPos = getDefaultBottomCenterPosition(windowWidth, windowHeight)
  const distance = Math.hypot(pos.x - defaultPos.x, pos.y - defaultPos.y)
  return distance < SNAP_THRESHOLD_DISTANCE
}

/**
 * Persist pill position to localStorage.
 * @param pos Coordinates to save, or null to clear
 */
export function savePillPosition(pos: PillPosition | null): void {
  if (typeof window === 'undefined') return
  try {
    if (pos) {
      window.localStorage.setItem(PILL_POSITION_STORAGE_KEY, JSON.stringify(pos))
    } else {
      window.localStorage.removeItem(PILL_POSITION_STORAGE_KEY)
    }
  } catch {
    // Ignore quota/private browsing errors
  }
}

/**
 * Load persisted pill position from localStorage with viewport safety clamping.
 * @param windowWidth Viewport width
 * @param windowHeight Viewport height
 * @returns Clamped coordinates, or null if unset/invalid
 */
export function loadPillPosition(
  windowWidth = typeof window !== 'undefined' ? window.innerWidth : 1024,
  windowHeight = typeof window !== 'undefined' ? window.innerHeight : 768
): PillPosition | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.localStorage.getItem(PILL_POSITION_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<PillPosition> | null
    if (typeof parsed?.x === 'number' && typeof parsed?.y === 'number') {
      const minX = VIEWPORT_MARGIN
      const maxX = Math.max(minX, windowWidth - PILL_WIDTH - VIEWPORT_MARGIN)
      const minY = VIEWPORT_MARGIN
      const maxY = Math.max(minY, windowHeight - PILL_HEIGHT - VIEWPORT_MARGIN)
      return {
        x: Math.max(minX, Math.min(maxX, parsed.x)),
        y: Math.max(minY, Math.min(maxY, parsed.y)),
      }
    }
  } catch {
    // Fall back to default
  }
  return null
}
