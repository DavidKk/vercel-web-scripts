/** @jest-environment jsdom */

import { clearElementChildren, parseHtmlViaDomApis, setSafeInnerHtml } from '@/shared/dom/safe-html'

describe('Trusted-Types-safe zero-sink HTML and SVG builder', () => {
  it('should render nested HTML, inline SVG with viewBox, and decoded entities via parseHtmlViaDomApis without touching innerHTML', () => {
    const fragment = parseHtmlViaDomApis(`
      <!-- Leading comment -->
      <div class="pill-head" data-action="open" onclick="alert(1)">
        <svg viewBox="0 0 24 24" width="14" height="14">
          <path d="M5 12h14" stroke="currentColor" />
        </svg>
        <span>Ask Kiki &amp; run &middot; &ldquo;fast&rdquo;</span>
        <input type="text" placeholder="Type &gt; for commands" autocomplete="off" />
      </div>
      <script>window.__hacked = true</script>
    `)

    const container = document.createElement('div')
    container.appendChild(fragment)

    const head = container.querySelector('.pill-head')
    expect(head).not.toBeNull()
    expect(head?.getAttribute('data-action')).toBe('open')
    expect(head?.hasAttribute('onclick')).toBe(false)

    const svg = container.querySelector('svg')
    expect(svg).not.toBeNull()
    expect(svg?.namespaceURI).toBe('http://www.w3.org/2000/svg')
    expect(svg?.getAttribute('viewBox')).toBe('0 0 24 24')

    const path = container.querySelector('path')
    expect(path?.namespaceURI).toBe('http://www.w3.org/2000/svg')
    expect(path?.getAttribute('d')).toBe('M5 12h14')

    const input = container.querySelector('input')
    expect(input?.getAttribute('placeholder')).toBe('Type > for commands')
    expect(container.querySelector('script')).toBeNull()
  })

  it('should fall back cleanly to zero-sink DOM builder when both template.innerHTML and DOMParser throw TrustedHTML errors', () => {
    const templateProto = Object.getOwnPropertyDescriptor(Element.prototype, 'innerHTML')
    const originalDomParser = globalThis.DOMParser

    Object.defineProperty(HTMLTemplateElement.prototype, 'innerHTML', {
      configurable: true,
      set() {
        throw new TypeError("Failed to set the 'innerHTML' property on 'Element': This document requires 'TrustedHTML' assignment.")
      },
    })
    ;(globalThis as unknown as { DOMParser: unknown }).DOMParser = class {
      parseFromString(): Document {
        throw new TypeError("Failed to execute 'parseFromString' on 'DOMParser': This document requires 'TrustedHTML' assignment.")
      }
    }

    try {
      const host = document.createElement('div')
      expect(() => {
        setSafeInnerHtml(
          host,
          `<button type="button" class="agent-handle-btn"><span class="label">Kiki</span><svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="6"/></svg></button>`
        )
      }).not.toThrow()

      expect(host.querySelector('.agent-handle-btn .label')?.textContent).toBe('Kiki')
      expect(host.querySelector('svg')?.getAttribute('viewBox')).toBe('0 0 16 16')
      expect(host.querySelector('circle')?.namespaceURI).toBe('http://www.w3.org/2000/svg')

      clearElementChildren(host)
      expect(host.childElementCount).toBe(0)
    } finally {
      delete (HTMLTemplateElement.prototype as unknown as { innerHTML?: unknown }).innerHTML
      if (templateProto) {
        Object.defineProperty(Element.prototype, 'innerHTML', templateProto)
      }
      globalThis.DOMParser = originalDomParser
    }
  })
})
