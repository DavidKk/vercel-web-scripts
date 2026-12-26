/**
 * @jest-environment jsdom
 */

import { isPageOrNativeFullscreenActive, observePageFullscreen } from '../../preset/src/ui/agent-pill/page-fullscreen-detector'

function setViewportSize(width: number, height: number): void {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: width })
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: height })
}

function mockElementRect(el: Element, rect: { left: number; top: number; width: number; height: number }): void {
  Object.defineProperty(el, 'getBoundingClientRect', {
    configurable: true,
    value: () => ({
      left: rect.left,
      top: rect.top,
      width: rect.width,
      height: rect.height,
      right: rect.left + rect.width,
      bottom: rect.top + rect.height,
      x: rect.left,
      y: rect.top,
      toJSON: () => ({}),
    }),
  })
}

describe('page-fullscreen-detector', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
    document.documentElement.style.overflow = ''
    document.body.style.overflow = ''
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: null })
    setViewportSize(1280, 720)
  })

  it('should return true when native fullscreenElement is active', () => {
    const div = document.createElement('div')
    document.body.appendChild(div)
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: div })

    expect(isPageOrNativeFullscreenActive(document, window)).toBe(true)
  })

  it('should return false for a normal non-fullscreen video player', () => {
    const video = document.createElement('video')
    document.body.appendChild(video)
    mockElementRect(video, { left: 80, top: 80, width: 880, height: 495 })

    expect(isPageOrNativeFullscreenActive(document, window)).toBe(false)
  })

  it('should return true for a CSS web-fullscreen video covering the viewport', () => {
    const wrapper = document.createElement('div')
    wrapper.style.position = 'fixed'
    wrapper.style.zIndex = '1000'
    const video = document.createElement('video')
    wrapper.appendChild(video)
    document.body.appendChild(wrapper)
    mockElementRect(video, { left: 0, top: 0, width: 1280, height: 720 })

    expect(isPageOrNativeFullscreenActive(document, window)).toBe(true)
  })

  it('should ignore muted looping autoplay decorative background videos without fixed overlay or scroll lock', () => {
    const video = document.createElement('video')
    video.muted = true
    video.loop = true
    video.autoplay = true
    document.body.appendChild(video)
    mockElementRect(video, { left: 0, top: 0, width: 1280, height: 720 })

    expect(isPageOrNativeFullscreenActive(document, window)).toBe(false)
  })

  it('should detect full-viewport video when body scroll is locked', () => {
    const video = document.createElement('video')
    video.muted = true
    video.loop = true
    video.autoplay = true
    document.body.style.overflow = 'hidden'
    document.body.appendChild(video)
    mockElementRect(video, { left: 0, top: 0, width: 1280, height: 720 })

    expect(isPageOrNativeFullscreenActive(document, window)).toBe(true)
  })

  it('should notify observer on initial check and native fullscreenchange transitions', () => {
    const changes: boolean[] = []
    const dispose = observePageFullscreen({
      doc: document,
      win: window,
      throttleMs: 10,
      onChange: (active) => changes.push(active),
    })

    expect(changes).toEqual([false])

    const div = document.createElement('div')
    document.body.appendChild(div)
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: div })
    document.dispatchEvent(new Event('fullscreenchange'))
    expect(changes).toEqual([false, true])

    Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: null })
    document.dispatchEvent(new Event('fullscreenchange'))
    expect(changes).toEqual([false, true, false])

    dispose()
  })

  it('should attach body and video observers even when mounted before document.body exists (document_start)', async () => {
    const savedBody = document.body
    const originalBodyDesc = Object.getOwnPropertyDescriptor(document, 'body')
    let fakeBody: HTMLElement | null = null
    Object.defineProperty(document, 'body', {
      configurable: true,
      get: () => fakeBody,
    })

    const changes: boolean[] = []
    const dispose = observePageFullscreen({
      doc: document,
      win: window,
      throttleMs: 10,
      onChange: (active) => changes.push(active),
    })

    expect(changes).toEqual([false])

    // Simulate browser parsing <body> and Bilibili inserting a fixed web-fullscreen <video>.
    fakeBody = savedBody
    const wrapper = document.createElement('div')
    wrapper.style.position = 'fixed'
    wrapper.style.zIndex = '100000'
    const video = document.createElement('video')
    wrapper.appendChild(video)
    mockElementRect(video, { left: 0, top: 0, width: 1280, height: 720 })
    document.documentElement.appendChild(savedBody)
    savedBody.appendChild(wrapper)

    await new Promise((resolve) => setTimeout(resolve, 60))
    expect(changes).toEqual([false, true])

    dispose()
    if (originalBodyDesc) {
      Object.defineProperty(document, 'body', originalBodyDesc)
    } else {
      delete (document as unknown as { body?: HTMLElement }).body
    }
  })

  it('should detect Bilibili bwp-video covering the viewport inside a fixed container', () => {
    const wrapper = document.createElement('div')
    wrapper.style.position = 'fixed'
    wrapper.style.zIndex = '100000'
    const bwp = document.createElement('bwp-video')
    wrapper.appendChild(bwp)
    document.body.appendChild(wrapper)
    mockElementRect(bwp, { left: 0, top: 0, width: 1280, height: 720 })

    expect(isPageOrNativeFullscreenActive(document, window)).toBe(true)
  })
})
