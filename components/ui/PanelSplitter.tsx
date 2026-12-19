'use client'

import { useCallback, useEffect, useRef } from 'react'

export interface PanelSplitterProps {
  label: string
  value: number
  min: number
  max: number
  onResize: (delta: number) => void
  onResizeEnd?: () => void
  onAutoFit?: () => void
  line?: boolean
  className?: string
}

/**
 * Vertical drag-to-resize splitter modeled after YGGIT `PanelSplitter`.
 * Batches pointer deltas via `requestAnimationFrame`, supports double-click reset,
 * and exposes keyboard resize (`ArrowLeft` / `ArrowRight`, hold `Shift` for larger steps).
 */
export function PanelSplitter({ label, value, min, max, onResize, onResizeEnd, onAutoFit, line = true, className = '' }: PanelSplitterProps) {
  const originRef = useRef(0)
  const draggingRef = useRef(false)
  const activePointerIdRef = useRef<number | null>(null)
  const movedRef = useRef(false)
  const rafRef = useRef<number | null>(null)
  const pendingDeltaRef = useRef(0)
  const onResizeRef = useRef(onResize)
  onResizeRef.current = onResize
  const onResizeEndRef = useRef(onResizeEnd)
  onResizeEndRef.current = onResizeEnd
  const cleanupRef = useRef<(() => void) | null>(null)

  const stopDrag = useCallback((shouldCommit: boolean) => {
    if (!draggingRef.current) return
    draggingRef.current = false
    activePointerIdRef.current = null
    cleanupRef.current?.()
    cleanupRef.current = null
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current)
      rafRef.current = null
    }
    if (shouldCommit && pendingDeltaRef.current) {
      onResizeRef.current(pendingDeltaRef.current)
    }
    pendingDeltaRef.current = 0
    document.body.style.cursor = ''
    document.body.style.userSelect = ''
    if (movedRef.current) {
      onResizeEndRef.current?.()
    }
  }, [])

  useEffect(() => {
    return () => {
      cleanupRef.current?.()
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current)
    }
  }, [])

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={Math.round(value)}
      tabIndex={0}
      className={`group/split relative z-40 h-full w-0 shrink-0 cursor-col-resize touch-none outline-none ${className}`}
      onPointerDown={(event) => {
        if (event.button !== 0) return
        event.preventDefault()
        draggingRef.current = true
        activePointerIdRef.current = event.pointerId
        movedRef.current = false
        originRef.current = event.clientX
        pendingDeltaRef.current = 0
        try {
          event.currentTarget.setPointerCapture(event.pointerId)
        } catch {
          // Synthetic pointer events may not support capture
        }
        document.body.style.cursor = 'col-resize'
        document.body.style.userSelect = 'none'

        const targetEl = event.currentTarget
        const onWindowMove = (moveEvent: PointerEvent) => {
          if (!draggingRef.current) return
          if (activePointerIdRef.current !== null && moveEvent.pointerId !== activePointerIdRef.current) return
          const delta = moveEvent.clientX - originRef.current
          if (!delta) return
          originRef.current = moveEvent.clientX
          movedRef.current = true
          pendingDeltaRef.current += delta
          if (rafRef.current === null) {
            rafRef.current = requestAnimationFrame(() => {
              rafRef.current = null
              const d = pendingDeltaRef.current
              pendingDeltaRef.current = 0
              if (d) onResizeRef.current(d)
            })
          }
        }
        const onWindowUp = (upEvent: PointerEvent) => {
          if (activePointerIdRef.current !== null && upEvent.pointerId !== activePointerIdRef.current) return
          try {
            if (targetEl.hasPointerCapture(upEvent.pointerId)) {
              targetEl.releasePointerCapture(upEvent.pointerId)
            }
          } catch {
            // Ignore capture release errors
          }
          stopDrag(true)
        }
        const onWindowCancel = (cancelEvent: PointerEvent) => {
          if (activePointerIdRef.current !== null && cancelEvent.pointerId !== activePointerIdRef.current) return
          stopDrag(false)
        }

        window.addEventListener('pointermove', onWindowMove)
        window.addEventListener('pointerup', onWindowUp)
        window.addEventListener('pointercancel', onWindowCancel)
        cleanupRef.current = () => {
          window.removeEventListener('pointermove', onWindowMove)
          window.removeEventListener('pointerup', onWindowUp)
          window.removeEventListener('pointercancel', onWindowCancel)
        }
      }}
      onDoubleClick={(event) => {
        event.preventDefault()
        event.stopPropagation()
        onAutoFit?.()
      }}
      onKeyDown={(event) => {
        const step = event.shiftKey ? 32 : 8
        if (event.key === 'ArrowLeft') {
          event.preventDefault()
          onResize(-step)
          onResizeEnd?.()
        }
        if (event.key === 'ArrowRight') {
          event.preventDefault()
          onResize(step)
          onResizeEnd?.()
        }
      }}
    >
      <span className="absolute inset-y-0 -left-1.5 w-3 bg-transparent transition-colors hover:bg-[var(--mm-accent)]/30 group-focus-visible/split:bg-[var(--mm-accent)]/40" />
      {line ? <span className="pointer-events-none absolute inset-y-0 left-0 w-px bg-[var(--mm-border)]" /> : null}
    </div>
  )
}
