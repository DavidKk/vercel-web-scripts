/**
 * @jest-environment jsdom
 */

import * as cspExecutor from '@shared/csp-script-executor'

import { installGmApiOnPage } from '@/extension/src/page/gm-bridge'

describe('GM_addElement Trusted Types and overload support', () => {
  afterEach(() => {
    jest.restoreAllMocks()
    delete (window as unknown as { trustedTypes?: unknown }).trustedTypes
  })

  it('should support both (tagName, attributes) and (parentNode, tagName, attributes) signatures', () => {
    const gm = installGmApiOnPage()
    const container = document.createElement('div')
    document.body.appendChild(container)

    const el1 = gm.GM_addElement('span', { id: 'gm-span-1', textContent: 'hello' })
    expect(el1.tagName).toBe('SPAN')
    expect(el1.id).toBe('gm-span-1')
    expect(el1.textContent).toBe('hello')

    const el2 = gm.GM_addElement(container, 'p', { id: 'gm-p-2', textContent: 'world' })
    expect(el2.parentElement).toBe(container)
    expect(el2.textContent).toBe('world')

    el1.remove()
    container.remove()
  })

  it('should fall back to extension userScripts execution instead of throwing when TrustedScript blocks inline script textContent', () => {
    const fallbackSpy = jest.spyOn(cspExecutor, 'requestExtensionUserScriptExecute').mockResolvedValue({ cspReload: false })
    const origDesc = Object.getOwnPropertyDescriptor(Node.prototype, 'textContent')

    Object.defineProperty(HTMLScriptElement.prototype, 'textContent', {
      configurable: true,
      get() {
        return origDesc?.get?.call(this) ?? ''
      },
      set() {
        throw new TypeError("Failed to set the 'textContent' property on 'HTMLScriptElement': This document requires 'TrustedScript' assignment.")
      },
    })

    try {
      const gm = installGmApiOnPage()
      const scriptEl = gm.GM_addElement('script', { textContent: 'window.__vwsTtTest = 1;' })
      expect(scriptEl.tagName).toBe('SCRIPT')
      expect(fallbackSpy).toHaveBeenCalledWith({
        mode: 'global',
        withBody: 'window.__vwsTtTest = 1;',
      })
    } finally {
      delete (HTMLScriptElement.prototype as unknown as { textContent?: unknown }).textContent
    }
  })
})
