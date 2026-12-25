/**
 * Helper to attach the shared `<magky-*>` Shadow DOM Tailwind CSSStyleSheet
 * (plus optional component-specific CSS such as `@keyframes` or complex state transitions).
 */

import { appendAdoptedStyles } from '../adopted-page-styles'
import injectedTailwindCss from './injected-tailwind.generated.css?raw'

/**
 * Attach the shared `px`-based Magky Shadow Tailwind stylesheet and optional component CSS to a ShadowRoot.
 * @param shadowRoot Target open ShadowRoot
 * @param componentCss Optional component-specific stylesheet text
 */
export function applyMagkyShadowStyles(shadowRoot: ShadowRoot, componentCss?: string): void {
  appendAdoptedStyles(shadowRoot, injectedTailwindCss)
  if (componentCss) {
    appendAdoptedStyles(shadowRoot, componentCss)
  }
}
