import { sanitizeString } from '@shared/agent/sensitive-filter'
import { maskSensitiveTokens } from '@shared/security/secret-rules'

const MAX_FIND_MATCHES = 20
const MAX_TABLE_ROWS = 40
const MAX_TABLE_COLS = 16
const MAX_CONSOLE_ERRORS = 30
const MAX_MUTATION_EVENTS = 25
const MAX_BATCH_STEPS = 10

const DESTRUCTIVE_WORDS_RE =
  /\b(buy|purchase|checkout|pay|payment|order|delete|remove|destroy|uninstall|reset|logout|sign\s*out|cancel\s*subscription|confirm\s*order)\b|购买|支付|结算|下单|提交订单|删除|卸载|重置|退出登录|注销/i
const DISMISS_WORDS_RE =
  /\b(close|dismiss|skip|got\s*it|no\s*thanks|not\s*now|later|accept\s*essential|reject\s*all|decline|cancel)\b|关闭|知道了|我知道了|跳过|以后再说|稍后|暂不|取消|拒绝|忽略/i
const SAFE_KEYS = new Set(['Escape', 'Enter', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' ', 'Space', 'Backspace'])
const SENSITIVE_STORAGE_KEY_RE = /(token|secret|password|passwd|auth|cookie|session|jwt|bearer|api[_-]?key|credential|refresh)/i
const SAFE_ATTRS = [
  'aria-label',
  'aria-pressed',
  'aria-expanded',
  'aria-checked',
  'aria-selected',
  'aria-current',
  'href',
  'src',
  'title',
  'role',
  'placeholder',
  'alt',
  'type',
  'disabled',
] as const

const CONSOLE_ERROR_BUFFER: Array<{ t: number; type: 'error' | 'rejection'; message: string }> = []
const WATCHER_STATE: {
  observer: MutationObserver | null
  expiresAt: number
  selector?: string
  text?: string
  events: Array<{ t: number; tag: string; text: string }>
} = {
  observer: null,
  expiresAt: 0,
  events: [],
}
let consoleWatchInstalled = false

function isElementVisible(el: Element, doc: Document): boolean {
  const htmlEl = el as HTMLElement
  const view = doc.defaultView
  if (htmlEl.hidden) return false
  if (htmlEl.getAttribute('aria-hidden') === 'true') return false
  let position = ''
  if (view?.getComputedStyle) {
    const style = view.getComputedStyle(htmlEl)
    position = style.position
    if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity || '1') === 0) {
      return false
    }
  }
  const rect = htmlEl.getBoundingClientRect?.()
  if (rect && rect.width === 0 && rect.height === 0 && htmlEl.offsetParent === null && position !== 'fixed') {
    return false
  }
  return true
}

function compactText(value: string | null | undefined, maxLen = 160): string {
  const cleaned = sanitizeString((value ?? '').replace(/\s+/g, ' ').trim())
  return cleaned.length > maxLen ? `${cleaned.slice(0, maxLen - 1)}…` : cleaned
}

function escapeCssIdent(raw: string): string {
  if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') {
    return CSS.escape(raw)
  }
  return raw.replace(/([^a-zA-Z0-9_-])/g, '\\$1')
}

function buildAncestorContext(el: Element): string | undefined {
  const parts: string[] = []
  let cur = el.parentElement
  let depth = 0
  while (cur && depth < 10 && parts.length < 4) {
    const tag = cur.tagName.toLowerCase()
    if (tag === 'html' || tag === 'body') break
    const id = cur.id?.trim()
    const role = cur.getAttribute('role')?.trim()
    const isCustomEl = tag.includes('-')
    const isLandmark = tag === 'main' || tag === 'header' || tag === 'nav' || tag === 'aside' || tag === 'footer' || tag === 'section' || tag === 'article'
    if (id) {
      parts.unshift(`${tag}#${id}`)
    } else if (isCustomEl || isLandmark) {
      parts.unshift(tag)
    } else if (role) {
      parts.unshift(`${tag}[role="${role}"]`)
    }
    cur = cur.parentElement
    depth += 1
  }
  return parts.length > 0 ? parts.join(' > ') : undefined
}

function countSafeQueryMatches(doc: Document | null, selector: string): number {
  if (!doc) return 0
  try {
    return doc.querySelectorAll(selector).length
  } catch {
    return 0
  }
}

function buildCompactSelector(el: Element): string {
  const doc = el.ownerDocument
  const tag = el.tagName.toLowerCase()
  if (el.id) {
    const idSel = `#${escapeCssIdent(el.id)}`
    if (countSafeQueryMatches(doc, idSel) === 1) {
      return idSel
    }
  }
  const testId = el.getAttribute('data-testid')
  if (testId) {
    const testSel = `${tag}[data-testid="${testId.replace(/"/g, '\\"')}"]`
    if (countSafeQueryMatches(doc, testSel) === 1) {
      return testSel
    }
  }

  // Prefer custom-element or unique-#id ancestor chain when available (disambiguates primary vs comment controls)
  const customAncestors: string[] = []
  let cur = el.parentElement
  let depth = 0
  while (cur && depth < 8 && customAncestors.length < 2) {
    const pTag = cur.tagName.toLowerCase()
    if (pTag === 'html' || pTag === 'body') break
    if (cur.id && countSafeQueryMatches(doc, `#${escapeCssIdent(cur.id)}`) === 1) {
      customAncestors.unshift(`#${escapeCssIdent(cur.id)}`)
      break
    }
    if (pTag.includes('-')) {
      customAncestors.unshift(pTag)
    }
    cur = cur.parentElement
    depth += 1
  }

  const leafIdOrTag = el.id ? `${tag}#${escapeCssIdent(el.id)}` : tag
  if (customAncestors.length > 0) {
    const scopedSel = `${customAncestors.join(' ')} ${leafIdOrTag}`
    const scopedCount = countSafeQueryMatches(doc, scopedSel)
    if (scopedCount >= 1 && scopedCount <= 3) {
      return scopedSel
    }
  }

  if (el.id) return `${tag}#${escapeCssIdent(el.id)}`
  const aria = el.getAttribute('aria-label')
  if (aria && aria.length < 64) return `${tag}[aria-label="${aria.replace(/"/g, '\\"')}"]`
  const cls = Array.from(el.classList).slice(0, 2)
  return cls.length > 0 ? `${tag}.${cls.join('.')}` : tag
}

function safeRect(el: Element) {
  const r = (el as HTMLElement).getBoundingClientRect?.()
  if (!r) return null
  return { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) }
}

function queryMatches(
  doc: Document,
  options: { selector?: string; text?: string; role?: string; label?: string; placeholder?: string; visibleOnly?: boolean; limit?: number }
): Element[] {
  const visibleOnly = options.visibleOnly !== false
  const limit = Math.min(Math.max(Number(options.limit) || 10, 1), MAX_FIND_MATCHES)
  let candidates: Element[] = []
  if (options.selector?.trim()) {
    try {
      candidates = Array.from(doc.querySelectorAll(options.selector.trim()))
    } catch {
      return []
    }
  } else {
    candidates = Array.from(doc.querySelectorAll('a,button,input,select,textarea,[role],[aria-label],[placeholder],h1,h2,h3,p,span,div'))
  }

  const textNeedle = options.text?.trim().toLowerCase()
  const roleNeedle = options.role?.trim().toLowerCase()
  const labelNeedle = options.label?.trim().toLowerCase()
  const placeholderNeedle = options.placeholder?.trim().toLowerCase()

  const out: Element[] = []
  for (const el of candidates) {
    if (visibleOnly && !isElementVisible(el, doc)) continue
    if (roleNeedle && (el.getAttribute('role') ?? el.tagName.toLowerCase()).toLowerCase() !== roleNeedle) continue
    if (labelNeedle && !(el.getAttribute('aria-label') ?? '').toLowerCase().includes(labelNeedle)) continue
    if (placeholderNeedle && !(el.getAttribute('placeholder') ?? '').toLowerCase().includes(placeholderNeedle)) continue
    if (textNeedle) {
      const hay = `${el.textContent ?? ''} ${el.getAttribute('aria-label') ?? ''} ${el.getAttribute('title') ?? ''} ${el.getAttribute('placeholder') ?? ''}`.toLowerCase()
      if (!hay.includes(textNeedle)) continue
    }
    out.push(el)
    if (out.length >= limit) break
  }
  return out
}

export function domFind(doc: Document, input: { selector?: string; text?: string; role?: string; label?: string; placeholder?: string; visibleOnly?: boolean; limit?: number }) {
  const matches = queryMatches(doc, input).map((el) => {
    const ariaLabel = el.getAttribute('aria-label')
    const ariaPressed = el.getAttribute('aria-pressed')
    const ariaChecked = el.getAttribute('aria-checked')
    const title = el.getAttribute('title')
    const ancestors = buildAncestorContext(el)
    return {
      tag: el.tagName.toLowerCase(),
      ...(el.getAttribute('role') ? { role: el.getAttribute('role')! } : {}),
      selector: buildCompactSelector(el),
      text: compactText(el.textContent || ariaLabel || el.getAttribute('placeholder'), 120),
      ...(ariaLabel ? { ariaLabel: compactText(ariaLabel, 140) } : {}),
      ...(ariaPressed !== null ? { ariaPressed } : {}),
      ...(ariaChecked !== null ? { ariaChecked } : {}),
      ...(title ? { title: compactText(title, 100) } : {}),
      ...(ancestors ? { ancestors } : {}),
      rect: safeRect(el),
    }
  })
  return { ok: true, count: matches.length, matches }
}

export function domGetText(doc: Document, input: { selector?: string; text?: string; includeAttributes?: boolean }) {
  let [el] = queryMatches(doc, { selector: input.selector, text: input.text, limit: 1 })
  if (!el && input.selector?.trim()) {
    ;[el] = queryMatches(doc, { selector: input.selector, text: input.text, visibleOnly: false, limit: 1 })
  }
  if (!el) return { ok: false, error: 'not_found', message: 'No matching element found.' }
  const isPassword = el.tagName.toLowerCase() === 'input' && (el as HTMLInputElement).type.toLowerCase() === 'password'
  const rawValue = 'value' in el && typeof (el as HTMLInputElement).value === 'string' ? (el as HTMLInputElement).value : undefined
  const attrs: Record<string, string> = {}
  if (input.includeAttributes !== false) {
    for (const key of SAFE_ATTRS) {
      const val = el.getAttribute(key)
      if (val !== null) attrs[key] = compactText(val, 200)
    }
  }
  return {
    ok: true,
    tag: el.tagName.toLowerCase(),
    selector: buildCompactSelector(el),
    text: compactText(el.textContent, 2000),
    ...(rawValue !== undefined ? { value: isPassword ? '[REDACTED]' : compactText(rawValue, 1000) } : {}),
    attributes: attrs,
  }
}

interface DetectedPopup {
  index: number
  tag: string
  role: string
  selector: string
  text: string
  closeButtons: Array<{ selector: string; label: string; element: Element }>
}

function findVisiblePopups(doc: Document): DetectedPopup[] {
  const view = doc.defaultView
  const selector =
    '[role="dialog"],[role="alertdialog"],dialog[open],[aria-modal="true"],[class*="modal"],[class*="dialog"],[class*="popup"],[class*="banner"],[class*="cookie"],[id*="cookie"]'
  const raw = Array.from(doc.querySelectorAll(selector))
  const seen = new Set<Element>()
  const popups: DetectedPopup[] = []

  for (const el of raw) {
    if (seen.has(el) || !isElementVisible(el, doc)) continue
    const style = view?.getComputedStyle?.(el as HTMLElement)
    const isSemantic = el.matches('[role="dialog"],[role="alertdialog"],dialog[open],[aria-modal="true"]')
    const isOverlay = style ? (style.position === 'fixed' || style.position === 'absolute') && (Number.parseInt(style.zIndex || '0', 10) || 0) >= 10 : false
    if (!isSemantic && !isOverlay) continue
    seen.add(el)

    const buttons = Array.from(el.querySelectorAll('button,[role="button"],a[aria-label],a[class*="close"]'))
    const closeButtons: DetectedPopup['closeButtons'] = []
    for (const btn of buttons) {
      if (!isElementVisible(btn, doc)) continue
      const label = `${btn.getAttribute('aria-label') ?? ''} ${btn.getAttribute('title') ?? ''} ${btn.textContent ?? ''}`.replace(/\s+/g, ' ').trim()
      if (!label && !/^[×✕✖x]$/i.test((btn.textContent ?? '').trim())) continue
      if (DESTRUCTIVE_WORDS_RE.test(label)) continue
      const isCloseClass = /close|dismiss/i.test(`${btn.className ?? ''}`)
      const isCloseText = DISMISS_WORDS_RE.test(label) || /^[×✕✖x]$/i.test(label.trim())
      if (isCloseClass || isCloseText) {
        closeButtons.push({ selector: buildCompactSelector(btn), label: compactText(label || 'close', 60), element: btn })
      }
    }

    popups.push({
      index: popups.length,
      tag: el.tagName.toLowerCase(),
      role: el.getAttribute('role') || 'overlay',
      selector: buildCompactSelector(el),
      text: compactText(el.textContent, 200),
      closeButtons,
    })
    if (popups.length >= 10) break
  }
  return popups
}

export function popupDetect(doc: Document) {
  const popups = findVisiblePopups(doc).map((p) => ({
    index: p.index,
    tag: p.tag,
    role: p.role,
    selector: p.selector,
    text: p.text,
    closeButtons: p.closeButtons.map((b) => ({ selector: b.selector, label: b.label })),
  }))
  return { ok: true, count: popups.length, popups }
}

export function popupDismiss(doc: Document, input: { popupIndex?: number; label?: string }) {
  const popups = findVisiblePopups(doc)
  if (popups.length === 0) {
    return { ok: false, error: 'no_popup', message: 'No visible popup, modal, or banner detected.' }
  }
  const target = typeof input.popupIndex === 'number' ? popups[input.popupIndex] : (popups.find((p) => p.closeButtons.length > 0) ?? popups[0])
  if (!target) {
    return { ok: false, error: 'popup_not_found', message: 'Requested popupIndex is out of range.' }
  }
  const needle = input.label?.trim().toLowerCase()
  const chosen = needle ? target.closeButtons.find((b) => b.label.toLowerCase().includes(needle)) : target.closeButtons[0]
  if (!chosen) {
    return { ok: false, error: 'no_safe_close_button', message: 'Popup detected, but no safe close/dismiss button was found.' }
  }
  ;(chosen.element as HTMLElement).click()
  return { ok: true, popupSelector: target.selector, clickedSelector: chosen.selector, clickedLabel: chosen.label }
}

export function domHighlight(doc: Document, input: { selector?: string; text?: string; durationMs?: number }) {
  const matches = queryMatches(doc, { selector: input.selector, text: input.text, limit: 5 })
  if (matches.length === 0) return { ok: false, error: 'not_found', message: 'No matching element to highlight.' }
  const durationMs = Math.min(Math.max(Number(input.durationMs) || 2500, 300), 10_000)
  const restoreList = matches.map((el) => {
    const htmlEl = el as HTMLElement
    const prevOutline = htmlEl.style.outline
    const prevOffset = htmlEl.style.outlineOffset
    htmlEl.style.outline = '2px solid #2563eb'
    htmlEl.style.outlineOffset = '2px'
    return () => {
      htmlEl.style.outline = prevOutline
      htmlEl.style.outlineOffset = prevOffset
    }
  })
  doc.defaultView?.setTimeout?.(() => {
    restoreList.forEach((fn) => fn())
  }, durationMs)
  return { ok: true, highlightedCount: matches.length, durationMs }
}

export function formSelect(doc: Document, input: { selector?: string; text?: string; value?: string; label?: string }) {
  const [el] = queryMatches(doc, { selector: input.selector, text: input.text, limit: 1 })
  if (!el) return { ok: false, error: 'not_found', message: 'No select element found.' }
  if (el.tagName.toLowerCase() === 'select') {
    const select = el as HTMLSelectElement
    const options = Array.from(select.options)
    const match = options.find(
      (opt) => (input.value !== undefined && opt.value === input.value) || (input.label !== undefined && opt.text.trim().toLowerCase() === input.label.trim().toLowerCase())
    )
    if (!match) return { ok: false, error: 'option_not_found', message: 'Requested option not found in <select>.' }
    select.value = match.value
    select.dispatchEvent(new Event('input', { bubbles: true }))
    select.dispatchEvent(new Event('change', { bubbles: true }))
    return { ok: true, selector: buildCompactSelector(el), selectedValue: match.value, selectedLabel: match.text }
  }
  return { ok: false, error: 'unsupported_control', message: 'Target element is not a native <select>; use click on the option instead.' }
}

export function keyboardPress(doc: Document, input: { key: string; selector?: string }) {
  const normalized = input.key === 'Space' ? ' ' : input.key
  if (!SAFE_KEYS.has(input.key) && !SAFE_KEYS.has(normalized)) {
    return { ok: false, error: 'key_not_allowed', message: `Key "${input.key}" is not in the safe navigation key allowlist.` }
  }
  const target = (input.selector ? doc.querySelector(input.selector) : doc.activeElement) ?? doc.body
  target.dispatchEvent(new KeyboardEvent('keydown', { key: normalized, bubbles: true, cancelable: true }))
  target.dispatchEvent(new KeyboardEvent('keyup', { key: normalized, bubbles: true, cancelable: true }))
  return { ok: true, key: input.key, targetSelector: target instanceof Element ? buildCompactSelector(target) : 'body' }
}

export async function clipboardCopy(doc: Document, input: { text: string }) {
  const masked = maskSensitiveTokens(input.text ?? '')
  if (masked !== (input.text ?? '')) {
    return { ok: false, error: 'secret_blocked', message: 'Refused to copy text containing potential secrets or tokens.' }
  }
  try {
    if (doc.defaultView?.navigator?.clipboard?.writeText) {
      await doc.defaultView.navigator.clipboard.writeText(masked)
      return { ok: true, length: masked.length }
    }
  } catch {
    // Fallback below
  }
  return { ok: false, error: 'clipboard_unavailable', message: 'Clipboard API is unavailable in this page context.' }
}

export async function domWaitFor(doc: Document, input: { selector?: string; text?: string; state?: 'visible' | 'hidden'; timeoutMs?: number }) {
  const desired = input.state === 'hidden' ? 'hidden' : 'visible'
  const timeoutMs = Math.min(Math.max(Number(input.timeoutMs) || 5000, 100), 10_000)
  const check = () => queryMatches(doc, { selector: input.selector, text: input.text, visibleOnly: true, limit: 1 }).length > 0
  const matchedNow = () => (desired === 'visible' ? check() : !check())
  if (matchedNow()) return { ok: true, state: desired, elapsedMs: 0 }

  const startedAt = Date.now()
  return await new Promise<{ ok: boolean; state: string; elapsedMs: number; error?: string }>((resolve) => {
    const win = doc.defaultView
    if (!win) {
      resolve({ ok: false, state: desired, elapsedMs: 0, error: 'no_window' })
      return
    }
    const timer = win.setTimeout(() => {
      observer?.disconnect()
      resolve({ ok: false, state: desired, elapsedMs: Date.now() - startedAt, error: 'timeout' })
    }, timeoutMs)
    const observer =
      typeof MutationObserver !== 'undefined'
        ? new MutationObserver(() => {
            if (matchedNow()) {
              win.clearTimeout(timer)
              observer?.disconnect()
              resolve({ ok: true, state: desired, elapsedMs: Date.now() - startedAt })
            }
          })
        : null
    observer?.observe(doc.documentElement, { childList: true, subtree: true, attributes: true })
  })
}

export function domExtractTable(doc: Document, input: { selector?: string; maxRows?: number }) {
  const table = input.selector ? doc.querySelector(input.selector) : doc.querySelector('table')
  if (!table) return { ok: false, error: 'not_found', message: 'No matching table element found.' }
  const maxRows = Math.min(Math.max(Number(input.maxRows) || 20, 1), MAX_TABLE_ROWS)
  const headerCells = Array.from(table.querySelectorAll('thead th, tr:first-child th')).slice(0, MAX_TABLE_COLS)
  const headers = headerCells.map((c) => compactText(c.textContent, 80))
  const rowEls = Array.from(table.querySelectorAll('tbody tr, tr'))
    .filter((r) => r.querySelectorAll('td').length > 0)
    .slice(0, maxRows)
  const rows = rowEls.map((r) =>
    Array.from(r.querySelectorAll('td'))
      .slice(0, MAX_TABLE_COLS)
      .map((td) => compactText(td.textContent, 160))
  )
  return { ok: true, selector: buildCompactSelector(table), headers, rowCount: rows.length, rows }
}

export function domHover(doc: Document, input: { selector?: string; text?: string }) {
  const [el] = queryMatches(doc, { selector: input.selector, text: input.text, limit: 1 })
  if (!el) return { ok: false, error: 'not_found', message: 'No matching element to hover.' }
  for (const type of ['pointerover', 'pointerenter', 'mouseover', 'mouseenter']) {
    el.dispatchEvent(new MouseEvent(type, { bubbles: type === 'pointerover' || type === 'mouseover', cancelable: true }))
  }
  return { ok: true, selector: buildCompactSelector(el) }
}

export function mediaControl(doc: Document, input: { action?: 'status' | 'play' | 'pause' | 'mute' | 'unmute' | 'seek'; seconds?: number; index?: number }) {
  const mediaList = Array.from(doc.querySelectorAll<HTMLMediaElement>('video,audio'))
  if (mediaList.length === 0) return { ok: false, error: 'no_media', message: 'No <video> or <audio> element found.' }
  const idx = Math.min(Math.max(Number(input.index) || 0, 0), mediaList.length - 1)
  const media = mediaList[idx]!
  const action = input.action ?? 'status'
  if (action === 'play') void media.play?.().catch(() => undefined)
  else if (action === 'pause') media.pause?.()
  else if (action === 'mute') media.muted = true
  else if (action === 'unmute') media.muted = false
  else if (action === 'seek' && typeof input.seconds === 'number' && Number.isFinite(input.seconds)) {
    media.currentTime = Math.max(0, Math.min(media.duration || input.seconds, input.seconds))
  }
  return {
    ok: true,
    count: mediaList.length,
    index: idx,
    tag: media.tagName.toLowerCase(),
    paused: media.paused,
    muted: media.muted,
    currentTime: Number((media.currentTime || 0).toFixed(2)),
    duration: Number.isFinite(media.duration) ? Number(media.duration.toFixed(2)) : null,
  }
}

export function pageStorageRead(doc: Document, input: { area?: 'local' | 'session'; prefix?: string }) {
  const win = doc.defaultView
  const storage = input.area === 'session' ? win?.sessionStorage : win?.localStorage
  if (!storage) return { ok: false, error: 'storage_unavailable', message: 'Web Storage is unavailable.' }
  const entries: Record<string, string> = {}
  const redactedKeys: string[] = []
  const prefix = input.prefix?.trim() || ''
  for (let i = 0; i < Math.min(storage.length, 50); i += 1) {
    const key = storage.key(i)
    if (!key || (prefix && !key.startsWith(prefix))) continue
    if (SENSITIVE_STORAGE_KEY_RE.test(key)) {
      redactedKeys.push(key)
      entries[key] = '[REDACTED]'
      continue
    }
    entries[key] = compactText(maskSensitiveTokens(storage.getItem(key) ?? ''), 200)
  }
  return { ok: true, area: input.area === 'session' ? 'session' : 'local', entries, redactedKeys }
}

export async function domBatchActions(
  doc: Document,
  input: {
    steps: Array<{
      action: 'wait' | 'click' | 'select' | 'press' | 'hover' | 'popup_dismiss'
      selector?: string
      text?: string
      value?: string
      label?: string
      key?: string
      timeoutMs?: number
    }>
  }
) {
  const steps = Array.isArray(input.steps) ? input.steps.slice(0, MAX_BATCH_STEPS) : []
  if (steps.length === 0) return { ok: false, error: 'empty_steps', message: 'Provide at least 1 step.' }
  const results: Array<{ step: number; action: string; ok: boolean; error?: string }> = []
  for (let i = 0; i < steps.length; i += 1) {
    const s = steps[i]!
    let res: { ok: boolean; error?: string }
    if (s.action === 'wait') res = await domWaitFor(doc, { selector: s.selector, text: s.text, timeoutMs: s.timeoutMs })
    else if (s.action === 'hover') res = domHover(doc, { selector: s.selector, text: s.text })
    else if (s.action === 'select') res = formSelect(doc, { selector: s.selector, text: s.text, value: s.value, label: s.label })
    else if (s.action === 'press') res = keyboardPress(doc, { key: s.key || 'Enter', selector: s.selector })
    else if (s.action === 'popup_dismiss') res = popupDismiss(doc, { label: s.label })
    else if (s.action === 'click') {
      const [el] = queryMatches(doc, { selector: s.selector, text: s.text, limit: 1 })
      if (!el) res = { ok: false, error: 'not_found' }
      else {
        ;(el as HTMLElement).click()
        res = { ok: true }
      }
    } else res = { ok: false, error: 'unsupported_action' }
    results.push({ step: i, action: s.action, ok: res.ok, ...(res.error ? { error: res.error } : {}) })
    if (!res.ok) return { ok: false, stoppedAtStep: i, results }
  }
  return { ok: true, results }
}

export function iframeProbe(doc: Document) {
  const frames = Array.from(doc.querySelectorAll('iframe')).slice(0, 20)
  const items = frames.map((frame, index) => {
    let accessible = false
    let hasVideo = false
    let title = frame.title || ''
    try {
      const inner = frame.contentDocument
      if (inner) {
        accessible = true
        hasVideo = inner.querySelector('video') !== null
        title = title || inner.title || ''
      }
    } catch {
      accessible = false
    }
    return {
      index,
      src: compactText(frame.getAttribute('src') || '', 200),
      title: compactText(title, 100),
      accessible,
      crossOriginBlocked: !accessible,
      hasVideo,
      rect: safeRect(frame),
    }
  })
  return { ok: true, count: items.length, frames: items }
}

export function consoleErrorWatch(doc: Document) {
  const win = doc.defaultView
  if (win && !consoleWatchInstalled) {
    consoleWatchInstalled = true
    win.addEventListener('error', (e) => {
      CONSOLE_ERROR_BUFFER.push({ t: Date.now(), type: 'error', message: compactText(maskSensitiveTokens(e.message || 'error'), 300) })
      if (CONSOLE_ERROR_BUFFER.length > MAX_CONSOLE_ERRORS) CONSOLE_ERROR_BUFFER.shift()
    })
    win.addEventListener('unhandledrejection', (e) => {
      const msg = e.reason instanceof Error ? e.reason.message : String(e.reason ?? 'rejection')
      CONSOLE_ERROR_BUFFER.push({ t: Date.now(), type: 'rejection', message: compactText(maskSensitiveTokens(msg), 300) })
      if (CONSOLE_ERROR_BUFFER.length > MAX_CONSOLE_ERRORS) CONSOLE_ERROR_BUFFER.shift()
    })
  }
  return { ok: true, installed: consoleWatchInstalled, count: CONSOLE_ERROR_BUFFER.length, errors: [...CONSOLE_ERROR_BUFFER] }
}

export function domMutationWatch(doc: Document, input: { action?: 'start' | 'poll' | 'stop'; selector?: string; text?: string; ttlMs?: number }) {
  const action = input.action ?? 'poll'
  if (action === 'stop') {
    WATCHER_STATE.observer?.disconnect()
    WATCHER_STATE.observer = null
    return { ok: true, active: false, events: [...WATCHER_STATE.events] }
  }
  if (action === 'start') {
    WATCHER_STATE.observer?.disconnect()
    WATCHER_STATE.events = []
    WATCHER_STATE.selector = input.selector
    WATCHER_STATE.text = input.text
    const ttlMs = Math.min(Math.max(Number(input.ttlMs) || 15_000, 1000), 30_000)
    WATCHER_STATE.expiresAt = Date.now() + ttlMs
    const observer = new MutationObserver((mutations) => {
      if (Date.now() > WATCHER_STATE.expiresAt) {
        observer.disconnect()
        WATCHER_STATE.observer = null
        return
      }
      for (const m of mutations) {
        for (const node of Array.from(m.addedNodes)) {
          if (!(node instanceof Element)) continue
          if (WATCHER_STATE.selector && !node.matches(WATCHER_STATE.selector) && !node.querySelector(WATCHER_STATE.selector)) continue
          const txt = compactText(node.textContent, 120)
          if (WATCHER_STATE.text && !txt.toLowerCase().includes(WATCHER_STATE.text.toLowerCase())) continue
          WATCHER_STATE.events.push({ t: Date.now(), tag: node.tagName.toLowerCase(), text: txt })
          if (WATCHER_STATE.events.length > MAX_MUTATION_EVENTS) WATCHER_STATE.events.shift()
        }
      }
    })
    observer.observe(doc.documentElement, { childList: true, subtree: true })
    WATCHER_STATE.observer = observer
    return { ok: true, active: true, ttlMs }
  }
  return { ok: true, active: Boolean(WATCHER_STATE.observer), count: WATCHER_STATE.events.length, events: [...WATCHER_STATE.events] }
}
