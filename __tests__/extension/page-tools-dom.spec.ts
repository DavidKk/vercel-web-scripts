/**
 * @jest-environment jsdom
 */

import {
  domBatchActions,
  domExtractTable,
  domFind,
  domGetText,
  formSelect,
  iframeProbe,
  keyboardPress,
  mediaControl,
  pageStorageRead,
  popupDetect,
  popupDismiss,
} from '@ext/shell/webmcp/page-tools/page-tools-dom'

describe('page-tools-dom (P0-P2 DOM & popup tools)', () => {
  const originalGetBoundingClientRect = HTMLElement.prototype.getBoundingClientRect

  beforeAll(() => {
    // jsdom has no layout engine; return a non-zero box unless self or ancestor has display:none/visibility:hidden.
    HTMLElement.prototype.getBoundingClientRect = function getMockRect() {
      let cur: HTMLElement | null = this
      let hidden = false
      while (cur) {
        if (cur.style.display === 'none' || cur.style.visibility === 'hidden') {
          hidden = true
          break
        }
        cur = cur.parentElement
      }
      return {
        x: 0,
        y: 0,
        top: 0,
        left: 0,
        bottom: hidden ? 0 : 32,
        right: hidden ? 0 : 120,
        width: hidden ? 0 : 120,
        height: hidden ? 0 : 32,
        toJSON: () => ({}),
      } as DOMRect
    }
  })

  afterAll(() => {
    HTMLElement.prototype.getBoundingClientRect = originalGetBoundingClientRect
  })

  beforeEach(() => {
    document.body.innerHTML = ''
    localStorage.clear()
  })

  it('finds visible elements and redacts password input values', () => {
    document.body.innerHTML = `
      <button aria-label="Save changes">Save</button>
      <input id="pw" type="password" value="super-secret-123" />
      <div style="display:none"><button>Hidden save</button></div>
    `

    const found = domFind(document, { text: 'save' })
    expect(found.ok).toBe(true)
    expect(found.count).toBe(1)
    expect(found.matches[0]?.tag).toBe('button')

    const pw = domGetText(document, { selector: '#pw' })
    expect(pw.ok).toBe(true)
    expect(pw.value).toBe('[REDACTED]')
  })

  it('detects popups and dismisses safe close buttons while refusing destructive buttons', () => {
    const clicked: string[] = []
    document.body.innerHTML = `
      <div role="dialog" aria-modal="true" id="promo-modal">
        <p>Special offer</p>
        <button id="buy-btn">Buy now</button>
        <button id="close-btn" aria-label="Close">×</button>
      </div>
    `
    document.getElementById('buy-btn')?.addEventListener('click', () => clicked.push('buy'))
    document.getElementById('close-btn')?.addEventListener('click', () => clicked.push('close'))

    const detected = popupDetect(document)
    expect(detected.count).toBe(1)
    expect(detected.popups[0]?.closeButtons).toHaveLength(1)
    expect(detected.popups[0]?.closeButtons[0]?.selector).toBe('#close-btn')

    const dismissed = popupDismiss(document, {})
    expect(dismissed.ok).toBe(true)
    expect(clicked).toEqual(['close'])
  })

  it('refuses popup dismissal when only destructive buttons exist', () => {
    document.body.innerHTML = `
      <div role="dialog" aria-modal="true">
        <button>Delete account</button>
        <button>Pay now</button>
      </div>
    `
    const dismissed = popupDismiss(document, {})
    expect(dismissed.ok).toBe(false)
    expect(dismissed.error).toBe('no_safe_close_button')
  })

  it('supports formSelect, keyboardPress allowlist, domExtractTable, mediaControl, and iframeProbe', () => {
    document.body.innerHTML = `
      <select id="theme"><option value="light">Light</option><option value="dark">Dark</option></select>
      <table id="tbl">
        <thead><tr><th>Tool</th><th>Priority</th></tr></thead>
        <tbody><tr><td>dom_find</td><td>P0</td></tr></tbody>
      </table>
      <video id="vid"></video>
      <iframe id="frame" src="https://example.com/embed" title="Player"></iframe>
    `

    const sel = formSelect(document, { selector: '#theme', value: 'dark' })
    expect(sel.ok).toBe(true)
    expect((document.getElementById('theme') as HTMLSelectElement).value).toBe('dark')

    expect(keyboardPress(document, { key: 'Escape' }).ok).toBe(true)
    expect(keyboardPress(document, { key: 'F12' }).ok).toBe(false)

    const tbl = domExtractTable(document, { selector: '#tbl' })
    expect(tbl.ok).toBe(true)
    expect(tbl.headers).toEqual(['Tool', 'Priority'])
    expect(tbl.rows).toEqual([['dom_find', 'P0']])

    const media = mediaControl(document, { action: 'mute' })
    expect(media.ok).toBe(true)
    expect(media.muted).toBe(true)

    const frames = iframeProbe(document)
    expect(frames.count).toBe(1)
    expect(frames.frames[0]?.title).toBe('Player')
  })

  it('redacts sensitive localStorage keys and stops batch actions on error', async () => {
    localStorage.setItem('ui_theme', 'dark')
    localStorage.setItem('auth_token', 'sk-secret-value')
    const storage = pageStorageRead(document, { area: 'local' })
    expect(storage.ok).toBe(true)
    expect(storage.entries?.ui_theme).toBe('dark')
    expect(storage.entries?.auth_token).toBe('[REDACTED]')
    expect(storage.redactedKeys).toContain('auth_token')

    const batch = await domBatchActions(document, {
      steps: [
        { action: 'press', key: 'Escape' },
        { action: 'click', selector: '#does-not-exist' },
        { action: 'press', key: 'Enter' },
      ],
    })
    expect(batch.ok).toBe(false)
    expect(batch.stoppedAtStep).toBe(1)
  })
})
