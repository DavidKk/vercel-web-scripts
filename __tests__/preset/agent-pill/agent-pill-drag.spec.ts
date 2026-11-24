/**
 * @jest-environment jsdom
 */

/**
 * Unit tests for agent pill drag calculation and snap-to-bottom-center logic.
 */

import {
  computeSafePosition,
  getDefaultBottomCenterPosition,
  loadPillPosition,
  PILL_HEIGHT,
  PILL_POSITION_STORAGE_KEY,
  PILL_WIDTH,
  savePillPosition,
  shouldSnapToBottomCenter,
  VIEWPORT_MARGIN,
} from '@/preset/src/ui/agent-pill/agent-pill-drag'

describe('agent-pill-drag', () => {
  beforeEach(() => {
    window.localStorage.clear()
  })

  it('should clamp drag position inside viewport margins', () => {
    const windowWidth = 1000
    const windowHeight = 800
    const startOffset = { x: 20, y: 20 }

    // Far top-left
    const topLeft = computeSafePosition(-100, -100, startOffset, windowWidth, windowHeight)
    expect(topLeft.x).toBe(VIEWPORT_MARGIN)
    expect(topLeft.y).toBe(VIEWPORT_MARGIN)

    // Far bottom-right
    const bottomRight = computeSafePosition(2000, 2000, startOffset, windowWidth, windowHeight)
    expect(bottomRight.x).toBe(windowWidth - PILL_WIDTH - VIEWPORT_MARGIN)
    expect(bottomRight.y).toBe(windowHeight - PILL_HEIGHT - VIEWPORT_MARGIN)

    // Middle inside viewport
    const mid = computeSafePosition(500, 400, startOffset, windowWidth, windowHeight)
    expect(mid.x).toBe(480)
    expect(mid.y).toBe(380)
  })

  it('should detect when coordinates are near bottom-center and trigger snap', () => {
    const windowWidth = 1000
    const windowHeight = 800
    const defaultPos = getDefaultBottomCenterPosition(windowWidth, windowHeight)

    // Exact center
    expect(shouldSnapToBottomCenter(defaultPos, windowWidth, windowHeight)).toBe(true)

    // Close to center (within 30px)
    const closePos = { x: defaultPos.x + 20, y: defaultPos.y - 15 }
    expect(shouldSnapToBottomCenter(closePos, windowWidth, windowHeight)).toBe(true)

    // Far away (top-left)
    const farPos = { x: 50, y: 50 }
    expect(shouldSnapToBottomCenter(farPos, windowWidth, windowHeight)).toBe(false)
  })

  it('should persist and load clamped coordinates from localStorage', () => {
    const testPos = { x: 250, y: 350 }
    savePillPosition(testPos)

    const stored = window.localStorage.getItem(PILL_POSITION_STORAGE_KEY)
    expect(stored).toBeTruthy()

    const loaded = loadPillPosition(1000, 800)
    expect(loaded).toEqual(testPos)

    savePillPosition(null)
    expect(loadPillPosition(1000, 800)).toBeNull()
  })
})
