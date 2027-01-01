'use client'

import type { ReactElement } from 'react'

/** Supported visual animation states for the Kiki mascot avatar. */
export type KikiState = 'idle' | 'working'

/** Props for rendering the Kiki mascot avatar component. */
export interface KikiAvatarProps {
  /** Animation state: `idle` (floating breath & blink) or `working` (luminous spirit orbit). */
  state?: KikiState
  /** Pixel size for both width and height. */
  size?: number
  /** Optional wrapper CSS class name. */
  className?: string
  /** Accessible alt text label. */
  alt?: string
}

/**
 * Render the 3D-shaded animated SVG Kiki mascot from `public/images/`.
 * Automatically falls back to a static PNG frame when `prefers-reduced-motion: reduce` is active.
 * @param props Avatar state, pixel dimensions, class name, and alt text
 * @returns Responsive `<picture>` element displaying Kiki
 */
export function KikiAvatar(props: KikiAvatarProps): ReactElement {
  const { state = 'idle', size = 24, className = '', alt = 'Kiki' } = props
  const animatedSrc = state === 'working' ? '/images/kiki-working.svg' : '/images/kiki-idle.svg'
  const staticSrc = state === 'working' ? '/images/kiki-working-static.png' : '/images/kiki-idle-static.png'

  return (
    <picture className={`inline-flex shrink-0 select-none items-center justify-center ${className}`} style={{ width: size, height: size }}>
      <source srcSet={staticSrc} media="(prefers-reduced-motion: reduce)" />
      <img src={animatedSrc} alt={alt} width={size} height={size} draggable={false} className="h-full w-full select-none object-contain pointer-events-none" />
    </picture>
  )
}
