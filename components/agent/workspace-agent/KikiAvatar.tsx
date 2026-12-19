'use client'

export type KikiState = 'idle' | 'working'

export interface KikiAvatarProps {
  /** Animation state: `idle` (relaxed waiting) or `working` (typing / coding). */
  state?: KikiState
  /** Pixel size (width & height). */
  size?: number
  className?: string
  alt?: string
}

/**
 * Smooth animated Kiki mascot rendered from baseline-aligned looping WebP animations in `public/images/`.
 * Respects `prefers-reduced-motion: reduce` by swapping to a crisp static frame PNG.
 */
export function KikiAvatar({ state = 'idle', size = 24, className = '', alt = 'Kiki' }: KikiAvatarProps) {
  const animatedSrc = state === 'working' ? '/images/kiki-working.webp' : '/images/kiki-idle.webp'
  const staticSrc = state === 'working' ? '/images/kiki-working-static.png' : '/images/kiki-idle-static.png'

  return (
    <picture className={`inline-flex shrink-0 select-none items-center justify-center ${className}`} style={{ width: size, height: size }}>
      <source srcSet={staticSrc} media="(prefers-reduced-motion: reduce)" />
      <img src={animatedSrc} alt={alt} width={size} height={size} draggable={false} className="h-full w-full select-none object-contain pointer-events-none" />
    </picture>
  )
}
