import { t } from '@shared/i18n'

/**
 * Parse a comma/whitespace/newline-separated string into deduplicated tag values.
 */
export function parseTagValues(raw: string): string[] {
  const seen = new Set<string>()
  const tags: string[] = []
  for (const part of raw.split(/[,，\s\n]+/)) {
    const cleaned = part.trim()
    if (!cleaned) continue
    const key = cleaned.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    tags.push(cleaned)
  }
  return tags
}

/**
 * Sync rendered `.mm-tag-pill` elements from the hidden input inside `[data-tag-input="<refName>"]`.
 */
export function syncTagInputFromHidden(root: ParentNode, refName: string): void {
  const container = root.querySelector<HTMLElement>(`[data-tag-input="${refName}"]`)
  const hidden = container?.querySelector<HTMLInputElement>(`[data-ref="${refName}"]`)
  const list = container?.querySelector<HTMLElement>('[data-ref="tag-list"]')
  if (!container || !hidden || !list) {
    return
  }
  const tags = parseTagValues(hidden.value)
  hidden.value = tags.join(', ')
  list.replaceChildren()
  for (const tag of tags) {
    const pill = document.createElement('span')
    pill.className = 'mm-tag-pill'
    const text = document.createElement('span')
    text.className = 'mm-tag-pill-text'
    text.textContent = tag
    const remove = document.createElement('button')
    remove.type = 'button'
    remove.className = 'mm-tag-pill-remove'
    remove.setAttribute('aria-label', `${t('common.delete')} ${tag}`)
    remove.textContent = '×'
    remove.addEventListener('click', (event) => {
      event.stopPropagation()
      const next = parseTagValues(hidden.value).filter((item) => item.toLowerCase() !== tag.toLowerCase())
      hidden.value = next.join(', ')
      syncTagInputFromHidden(root, refName)
      hidden.dispatchEvent(new Event('change', { bubbles: true }))
    })
    pill.append(text, remove)
    list.appendChild(pill)
  }
}

/**
 * Commit any pending text in `[data-ref="tag-entry"]` into the hidden input and re-render pills.
 */
export function commitTagEntry(root: ParentNode, refName: string): void {
  const container = root.querySelector<HTMLElement>(`[data-tag-input="${refName}"]`)
  const hidden = container?.querySelector<HTMLInputElement>(`[data-ref="${refName}"]`)
  const entry = container?.querySelector<HTMLInputElement>('[data-ref="tag-entry"]')
  if (!hidden || !entry) {
    return
  }
  const raw = entry.value.trim()
  if (!raw) {
    return
  }
  const merged = parseTagValues(`${hidden.value}, ${raw}`)
  hidden.value = merged.join(', ')
  entry.value = ''
  syncTagInputFromHidden(root, refName)
  hidden.dispatchEvent(new Event('change', { bubbles: true }))
}

/**
 * Attach Enter / comma / Backspace / multi-value paste / blur handlers to a `.mm-tag-input` widget.
 */
export function bindTagInput(root: ParentNode, refName: string): void {
  const container = root.querySelector<HTMLElement>(`[data-tag-input="${refName}"]`)
  const hidden = container?.querySelector<HTMLInputElement>(`[data-ref="${refName}"]`)
  const entry = container?.querySelector<HTMLInputElement>('[data-ref="tag-entry"]')
  if (!container || !hidden || !entry) {
    return
  }
  container.addEventListener('click', (event) => {
    if ((event.target as HTMLElement).closest('button')) return
    entry.focus()
  })
  entry.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ',' || event.key === '，') {
      event.preventDefault()
      commitTagEntry(root, refName)
      return
    }
    if (event.key === 'Backspace' && !entry.value) {
      const current = parseTagValues(hidden.value)
      if (current.length > 0) {
        current.pop()
        hidden.value = current.join(', ')
        syncTagInputFromHidden(root, refName)
        hidden.dispatchEvent(new Event('change', { bubbles: true }))
      }
    }
  })
  entry.addEventListener('paste', (event) => {
    const text = event.clipboardData?.getData('text') ?? ''
    if (/[,，\n\r]/.test(text)) {
      event.preventDefault()
      const merged = parseTagValues(`${hidden.value}, ${entry.value}, ${text}`)
      hidden.value = merged.join(', ')
      entry.value = ''
      syncTagInputFromHidden(root, refName)
      hidden.dispatchEvent(new Event('change', { bubbles: true }))
    }
  })
  entry.addEventListener('blur', () => {
    commitTagEntry(root, refName)
  })
}
