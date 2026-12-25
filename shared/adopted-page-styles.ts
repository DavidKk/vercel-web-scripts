/**
 * Apply author CSS via constructable stylesheets (CSP-safe on strict pages).
 * Falls back to `<style>` only when the API is unavailable.
 */

function supportsConstructableStyleSheets(target: Document | ShadowRoot): boolean {
  try {
    return typeof CSSStyleSheet !== 'undefined' && typeof CSSStyleSheet.prototype.replaceSync === 'function' && 'adoptedStyleSheets' in target
  } catch {
    return false
  }
}

const constructedSheetCache = new Map<string, CSSStyleSheet>()
const fallbackAppendedCache = new WeakMap<Document | ShadowRoot, Set<string>>()

function getOrCreateConstructedSheet(cssText: string): CSSStyleSheet {
  let sheet = constructedSheetCache.get(cssText)
  if (!sheet) {
    sheet = new CSSStyleSheet()
    sheet.replaceSync(cssText)
    constructedSheetCache.set(cssText, sheet)
  }
  return sheet
}

/**
 * Append bundled CSS to a document or shadow root (deduplicating and caching constructable CSSStyleSheet instances).
 * @param target Document or open shadow root
 * @param cssText Stylesheet text
 * @returns True when constructable stylesheets were used
 */
export function appendAdoptedStyles(target: Document | ShadowRoot, cssText: string): boolean {
  if (!cssText || !cssText.trim()) {
    return supportsConstructableStyleSheets(target)
  }

  if (supportsConstructableStyleSheets(target)) {
    try {
      const sheet = getOrCreateConstructedSheet(cssText)
      if (!target.adoptedStyleSheets.includes(sheet)) {
        target.adoptedStyleSheets = [...target.adoptedStyleSheets, sheet]
      }
      return true
    } catch {
      // Fall through when replaceSync fails on invalid CSS.
    }
  }

  let appendedSet = fallbackAppendedCache.get(target)
  if (appendedSet?.has(cssText)) {
    return false
  }
  if (!appendedSet) {
    appendedSet = new Set<string>()
    fallbackAppendedCache.set(target, appendedSet)
  }
  appendedSet.add(cssText)

  const ownerDocument = target instanceof Document ? target : target.ownerDocument
  const style = (ownerDocument ?? document).createElement('style')
  style.textContent = cssText
  if (target instanceof Document) {
    target.head.appendChild(style)
  } else {
    const firstNonStyle = Array.from(target.children).find((el) => el.tagName !== 'STYLE') ?? null
    target.insertBefore(style, firstNonStyle)
  }
  return false
}
