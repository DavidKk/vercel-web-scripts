'use client'

import { useEffect, useRef, useState } from 'react'

export interface ResizerProps {
  /** Callback when resize starts */
  onResizeStart?: () => void
  /** Callback when resize ends */
  onResizeEnd?: () => void
  /** Callback when width changes during resize */
  onResize: (width: number) => void
  /** Initial width */
  initialWidth?: number
  /** Minimum width */
  minWidth?: number
  /** Maximum width */
  maxWidth?: number
  /** Direction of resize (horizontal for vertical splitter) */
  direction?: 'horizontal' | 'vertical'
  /** Reverse the drag direction (for right-side panels) */
  reverse?: boolean
}

/**
 * Resizable splitter component
 * Allows dragging to adjust panel width
 */
export function Resizer({ onResizeStart, onResizeEnd, onResize, initialWidth = 200, minWidth = 150, maxWidth = 800, direction = 'horizontal', reverse = false }: ResizerProps) {
  const [isDragging, setIsDragging] = useState(false)
  const [width, setWidth] = useState(initialWidth)
  const startXRef = useRef(0)
  const startYRef = useRef(0)
  const startWidthRef = useRef(initialWidth)
  const isDraggingRef = useRef(false)
  const onResizeRef = useRef(onResize)
  const minWidthRef = useRef(minWidth)
  const maxWidthRef = useRef(maxWidth)
  const onResizeStartRef = useRef(onResizeStart)
  const onResizeEndRef = useRef(onResizeEnd)
  const directionRef = useRef(direction)
  const reverseRef = useRef(reverse)

  // Update refs when props change
  useEffect(() => {
    onResizeRef.current = onResize
    minWidthRef.current = minWidth
    maxWidthRef.current = maxWidth
    onResizeStartRef.current = onResizeStart
    onResizeEndRef.current = onResizeEnd
    directionRef.current = direction
    reverseRef.current = reverse
  }, [onResize, minWidth, maxWidth, onResizeStart, onResizeEnd, direction, reverse])

  // Sync width with initialWidth prop (when parent state changes)
  useEffect(() => {
    if (!isDraggingRef.current) {
      setWidth(initialWidth)
    }
  }, [initialWidth])

  /**
   * Handle mouse move event during dragging
   */
  const handleMouseMoveRef = useRef<(event: MouseEvent) => void>((event: MouseEvent) => {
    if (!isDraggingRef.current) return

    let delta: number
    if (directionRef.current === 'vertical') {
      // For vertical resizer: use clientY
      const deltaY = event.clientY - startYRef.current
      if (reverseRef.current) {
        // For bottom panels: Resizer is above the panel
        // When dragging up (deltaY < 0), the resizer moves up, panel should expand
        // When dragging down (deltaY > 0), the resizer moves down, panel should shrink
        // So we need to reverse: newHeight = startHeight - deltaY
        delta = -deltaY
      } else {
        // For top panels: Resizer is below the panel
        // When dragging down (deltaY > 0), the resizer moves down, panel should expand
        // When dragging up (deltaY < 0), the resizer moves up, panel should shrink
        // So we use normal: newHeight = startHeight + deltaY
        delta = deltaY
      }
    } else {
      // For horizontal resizer: use clientX
      const deltaX = event.clientX - startXRef.current
      if (reverseRef.current) {
        // For right-side panels: Resizer is on the left side of the panel
        // When dragging left (deltaX < 0), the resizer moves left, panel should expand
        // When dragging right (deltaX > 0), the resizer moves right, panel should shrink
        // So we need to reverse: newWidth = startWidth - deltaX
        delta = -deltaX
      } else {
        // For left-side panels: Resizer is on the right side of the panel
        // When dragging right (deltaX > 0), the resizer moves right, panel should expand
        // When dragging left (deltaX < 0), the resizer moves left, panel should shrink
        // So we use normal: newWidth = startWidth + deltaX
        delta = deltaX
      }
    }

    const newWidth = startWidthRef.current + delta
    const clampedWidth = Math.max(minWidthRef.current, Math.min(maxWidthRef.current, newWidth))

    // Update internal state and notify parent
    setWidth(clampedWidth)
    // Always call onResize to ensure parent state is updated
    onResizeRef.current(clampedWidth)
  })

  /**
   * Handle mouse up event to end dragging
   */
  const handleMouseUpRef = useRef<() => void>(() => {
    if (!isDraggingRef.current) return

    isDraggingRef.current = false
    setIsDragging(false)

    if (onResizeEndRef.current) {
      onResizeEndRef.current()
    }

    document.removeEventListener('mousemove', handleMouseMoveRef.current)
    document.removeEventListener('mouseup', handleMouseUpRef.current)
  })

  /**
   * Handle mouse down event to start dragging
   */
  function handleMouseDown(event: React.MouseEvent) {
    event.preventDefault()
    event.stopPropagation()

    isDraggingRef.current = true
    setIsDragging(true)
    startXRef.current = event.clientX
    startYRef.current = event.clientY
    startWidthRef.current = width

    if (onResizeStartRef.current) {
      onResizeStartRef.current()
    }

    document.addEventListener('mousemove', handleMouseMoveRef.current)
    document.addEventListener('mouseup', handleMouseUpRef.current)
  }

  // Cleanup event listeners on unmount
  useEffect(() => {
    return () => {
      if (handleMouseMoveRef.current) {
        document.removeEventListener('mousemove', handleMouseMoveRef.current)
      }
      if (handleMouseUpRef.current) {
        document.removeEventListener('mouseup', handleMouseUpRef.current)
      }
    }
  }, [])

  const isHorizontal = direction === 'horizontal'

  return (
    <div className={`group relative z-20 flex-shrink-0 ${isHorizontal ? 'h-full w-0' : 'h-0 w-full'}`} role="separator" aria-orientation={direction} aria-label="Resize panel">
      <div
        className={`absolute ${isHorizontal ? 'inset-y-0 -left-[4px] w-[8px] cursor-col-resize' : 'inset-x-0 -top-[4px] h-[8px] cursor-row-resize'}`}
        onMouseDown={handleMouseDown}
      >
        <div
          className={`absolute transition-colors ${
            isHorizontal ? 'inset-y-0 left-1/2 w-[2px] -translate-x-1/2' : 'inset-x-0 top-1/2 h-[2px] -translate-y-1/2'
          } ${isDragging ? 'bg-[var(--mm-accent)]' : 'bg-transparent group-hover:bg-[var(--mm-accent)]/80'}`}
        />
      </div>
    </div>
  )
}
