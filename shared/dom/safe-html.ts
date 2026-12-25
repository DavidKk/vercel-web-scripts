/**
 * Trusted-Types-safe HTML / SVG fragment parser and DOM assignment helpers.
 *
 * Strategy:
 * 1. Try `<template>.innerHTML` (using `vwsTrustedHtml` or `defaultPolicy` when Trusted Types exist).
 * 2. Try `DOMParser.parseFromString` when `<template>` is unavailable.
 * 3. Fall back to a pure zero-sink DOM/SVG tree builder (`createElement` / `createElementNS` /
 *    `setAttribute` / `createTextNode`) so strict CSP sites like YouTube (`require-trusted-types-for 'script'`
 *    with locked policy allowlists) never throw `TrustedHTML` assignment errors even in MAIN world.
 */

const TRUSTED_HTML_POLICY_NAME = 'vwsTrustedHtml'
const SVG_NS = 'http://www.w3.org/2000/svg'

const VOID_HTML_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr'])

const SVG_TAGS = new Set([
  'svg',
  'g',
  'path',
  'circle',
  'ellipse',
  'line',
  'polygon',
  'polyline',
  'rect',
  'defs',
  'clippath',
  'lineargradient',
  'radialgradient',
  'stop',
  'mask',
  'pattern',
  'symbol',
  'use',
  'text',
  'tspan',
  'foreignobject',
])

const SVG_CASE_SENSITIVE_TAGS: Record<string, string> = {
  clippath: 'clipPath',
  lineargradient: 'linearGradient',
  radialgradient: 'radialGradient',
  foreignobject: 'foreignObject',
}

const SVG_CASE_SENSITIVE_ATTRS: Record<string, string> = {
  viewbox: 'viewBox',
  gradientunits: 'gradientUnits',
  gradienttransform: 'gradientTransform',
  clippathunits: 'clipPathUnits',
  preserveaspectratio: 'preserveAspectRatio',
  patternunits: 'patternUnits',
  patterntransform: 'patternTransform',
  spreadmethod: 'spreadMethod',
}

const BLOCKED_TAGS = new Set(['script', 'object', 'embed'])

interface TrustedHtmlPolicy {
  createHTML(input: string): unknown
}

interface TrustedTypePolicyFactoryLike {
  createPolicy(name: string, rules: { createHTML: (input: string) => string }): TrustedHtmlPolicy
  defaultPolicy?: TrustedHtmlPolicy | null
}

/**
 * Whether an error was thrown by Trusted Types blocking HTML assignment.
 * @param error Caught DOM assignment error
 * @returns True when error message mentions TrustedHTML
 */
export function isTrustedTypesHtmlError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false
  }
  return /TrustedHTML/i.test(error.message)
}

let trustedHtmlPolicy: TrustedHtmlPolicy | null | undefined

function getTrustedHtmlPolicy(): TrustedHtmlPolicy | null {
  if (trustedHtmlPolicy !== undefined) {
    return trustedHtmlPolicy
  }

  trustedHtmlPolicy = null
  if (typeof window === 'undefined') {
    return trustedHtmlPolicy
  }

  const factory = (window as Window & { trustedTypes?: TrustedTypePolicyFactoryLike }).trustedTypes
  if (!factory?.createPolicy) {
    return trustedHtmlPolicy
  }

  try {
    trustedHtmlPolicy = factory.createPolicy(TRUSTED_HTML_POLICY_NAME, { createHTML: (input: string) => input })
  } catch {
    trustedHtmlPolicy = factory.defaultPolicy ?? null
  }

  return trustedHtmlPolicy
}

function tryCreateTrustedHtml(html: string): unknown {
  const policy = getTrustedHtmlPolicy()
  if (!policy) {
    return html
  }
  try {
    return policy.createHTML(html)
  } catch {
    return html
  }
}

function tryParseViaTemplate(html: string): DocumentFragment | null {
  const template = document.createElement('template')
  const candidate = tryCreateTrustedHtml(html)

  try {
    template.innerHTML = candidate as string
  } catch (error) {
    if (isTrustedTypesHtmlError(error)) {
      return null
    }
    throw error
  }

  if (html.trim() && template.content.childNodes.length === 0) {
    return null
  }

  const fragment = document.createDocumentFragment()
  while (template.content.firstChild) {
    fragment.appendChild(template.content.firstChild)
  }
  return fragment
}

function tryParseViaDomParser(html: string): DocumentFragment | null {
  if (typeof DOMParser === 'undefined') {
    return null
  }
  try {
    const candidate = tryCreateTrustedHtml(html)
    const doc = new DOMParser().parseFromString(candidate as string, 'text/html')
    const fragment = document.createDocumentFragment()
    for (const node of [...doc.head.childNodes, ...doc.body.childNodes]) {
      fragment.appendChild(document.importNode(node, true))
    }
    return fragment
  } catch (error) {
    if (isTrustedTypesHtmlError(error)) {
      return null
    }
    return null
  }
}

function decodeHtmlEntities(raw: string): string {
  if (!raw.includes('&')) {
    return raw
  }
  return raw.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g, (full, entity: string) => {
    if (entity.startsWith('#x') || entity.startsWith('#X')) {
      const code = Number.parseInt(entity.slice(2), 16)
      return Number.isFinite(code) ? String.fromCodePoint(code) : full
    }
    if (entity.startsWith('#')) {
      const code = Number.parseInt(entity.slice(1), 10)
      return Number.isFinite(code) ? String.fromCodePoint(code) : full
    }
    switch (entity) {
      case 'amp':
        return '&'
      case 'lt':
        return '<'
      case 'gt':
        return '>'
      case 'quot':
        return '"'
      case 'apos':
        return "'"
      case 'nbsp':
        return '\u00A0'
      case 'middot':
        return '·'
      case 'mdash':
        return '—'
      case 'ndash':
        return '–'
      case 'hellip':
        return '…'
      default:
        return full
    }
  })
}

function applyParsedAttributes(el: Element, attrText: string, inSvg: boolean): void {
  const attrRe = /([^\s=/>"'`]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g
  let match: RegExpExecArray | null = attrRe.exec(attrText)
  while (match) {
    const rawName = match[1]
    const lowerName = rawName.toLowerCase()
    if (!lowerName.startsWith('on')) {
      const rawVal = match[2] ?? match[3] ?? match[4] ?? ''
      const value = decodeHtmlEntities(rawVal)
      const isUnsafeHref = (lowerName === 'href' || lowerName === 'xlink:href' || lowerName === 'src') && /^\s*javascript:/i.test(value)
      if (!isUnsafeHref) {
        const attrName = inSvg && SVG_CASE_SENSITIVE_ATTRS[lowerName] ? SVG_CASE_SENSITIVE_ATTRS[lowerName] : rawName
        try {
          el.setAttribute(attrName, value)
        } catch {
          // Ignore invalid attribute names in malformed input
        }
      }
    }
    match = attrRe.exec(attrText)
  }
}

/**
 * Zero-sink HTML + inline SVG fragment builder using only `createElement` / `createElementNS` /
 * `createTextNode` / `setAttribute`. Used only when Trusted Types block both `<template>` and `DOMParser`.
 * @param html Trusted internal UI HTML or sanitized Markdown HTML
 * @returns Constructed DocumentFragment
 */
export function parseHtmlViaDomApis(html: string): DocumentFragment {
  const root = document.createDocumentFragment()
  if (!html) {
    return root
  }

  const stack: Array<{ node: Node; tag: string; inSvg: boolean }> = [{ node: root, tag: '#root', inSvg: false }]
  let blockedDepth = 0
  const tokenRe = /<!--[\s\S]*?-->|<\/([a-zA-Z][\w:-]*)\s*>|<([a-zA-Z][\w:-]*)((?:\s+[^<>]*?)?)\s*(\/?)>|([^<]+)/g

  let match: RegExpExecArray | null = tokenRe.exec(html)
  while (match) {
    const full = match[0]
    if (!full.startsWith('<!--')) {
      const closingTag = match[1]
      const openingTag = match[2]
      const attrChunk = match[3] ?? ''
      const selfClosing = match[4] === '/'
      const textChunk = match[5]

      if (closingTag) {
        const lowerClose = closingTag.toLowerCase()
        if (BLOCKED_TAGS.has(lowerClose)) {
          if (blockedDepth > 0) blockedDepth -= 1
        } else if (blockedDepth === 0) {
          for (let i = stack.length - 1; i >= 1; i--) {
            if (stack[i].tag === lowerClose) {
              stack.length = i
              break
            }
          }
        }
      } else if (openingTag) {
        const lowerOpen = openingTag.toLowerCase()
        if (BLOCKED_TAGS.has(lowerOpen)) {
          if (!selfClosing) {
            blockedDepth += 1
          }
        } else if (blockedDepth === 0) {
          const parent = stack[stack.length - 1]
          const nextInSvg = lowerOpen === 'svg' || (parent.inSvg && lowerOpen !== 'foreignobject')
          let el: Element
          if (nextInSvg || SVG_TAGS.has(lowerOpen)) {
            const svgTag = SVG_CASE_SENSITIVE_TAGS[lowerOpen] ?? openingTag
            el = document.createElementNS(SVG_NS, svgTag)
          } else {
            el = document.createElement(lowerOpen)
          }
          if (attrChunk.trim()) {
            applyParsedAttributes(el, attrChunk, nextInSvg || SVG_TAGS.has(lowerOpen))
          }
          parent.node.appendChild(el)
          if (!selfClosing && !VOID_HTML_TAGS.has(lowerOpen)) {
            stack.push({ node: el, tag: lowerOpen, inSvg: nextInSvg && lowerOpen !== 'foreignobject' })
          }
        }
      } else if (textChunk !== undefined && blockedDepth === 0) {
        const decoded = decodeHtmlEntities(textChunk)
        if (decoded) {
          stack[stack.length - 1].node.appendChild(document.createTextNode(decoded))
        }
      }
    }
    match = tokenRe.exec(html)
  }

  return root
}

/**
 * Parse an HTML/SVG snippet into a DocumentFragment without throwing under strict Trusted Types.
 * @param html HTML/SVG string
 * @returns Parsed DocumentFragment
 */
export function parseSafeHtmlFragment(html: string): DocumentFragment {
  if (!html) {
    return document.createDocumentFragment()
  }
  const viaTemplate = tryParseViaTemplate(html)
  if (viaTemplate) {
    return viaTemplate
  }
  const viaParser = tryParseViaDomParser(html)
  if (viaParser) {
    return viaParser
  }
  return parseHtmlViaDomApis(html)
}

/**
 * Clear all children of an element or shadow root without touching `innerHTML`.
 * @param target Element or ShadowRoot
 */
export function clearElementChildren(target: Element | ShadowRoot): void {
  target.replaceChildren()
}

/**
 * Replace an element or shadow root's children with parsed HTML/SVG safely under Trusted Types.
 * @param target Target Element or ShadowRoot
 * @param html HTML/SVG string
 */
export function setSafeInnerHtml(target: Element | ShadowRoot, html: string): void {
  target.replaceChildren()
  if (!html) {
    return
  }
  const fragment = parseSafeHtmlFragment(html)
  target.appendChild(fragment)
}
