import { gmStorageKey } from '@ext/shared/extension-storage'

/**
 * Read scoped GM value with legacy fallback from chrome.storage.local.
 */
export async function readScopedGmValue(scopedKey: string, legacyKey: string, defaultValue: unknown, gmScope?: string): Promise<unknown> {
  const keys = [gmStorageKey(scopedKey), gmStorageKey(legacyKey)]
  if (gmScope?.trim()) {
    const p = `${gmScope.trim()}_`
    keys.unshift(gmStorageKey(`${p}${scopedKey}`), gmStorageKey(`${p}${legacyKey}`))
  }
  const result = await chrome.storage.local.get(keys)
  for (const k of keys) {
    const v = result[k]
    if (v !== null && v !== undefined && v !== '') {
      return v
    }
  }
  return defaultValue
}

/**
 * Write scoped GM value and legacy mirror key (plus `{gmScope}_` namespace mirror when provided).
 */
export async function writeScopedGmValue(scopedKey: string, legacyKey: string, value: unknown, gmScope?: string): Promise<void> {
  const payload: Record<string, unknown> = {
    [gmStorageKey(scopedKey)]: value,
    [gmStorageKey(legacyKey)]: value,
  }
  if (gmScope?.trim()) {
    const p = `${gmScope.trim()}_`
    payload[gmStorageKey(`${p}${scopedKey}`)] = value
    payload[gmStorageKey(`${p}${legacyKey}`)] = value
  }
  await chrome.storage.local.set(payload)
}

/**
 * Normalize ETag header value.
 */
export function normalizeEtag(etag: string | null | undefined): string {
  if (!etag || typeof etag !== 'string') {
    return ''
  }
  return etag.trim().replace(/^W\//i, '').replace(/^"|"$/g, '')
}

/**
 * Extract response header from GM_XHR-style header block.
 */
export function getResponseHeader(responseHeaders: string | undefined, name: string): string | null {
  const h = responseHeaders ?? ''
  const lines = h.split(/\r?\n/)
  const n = name.toLowerCase()
  for (const line of lines) {
    if (line.toLowerCase().startsWith(`${n}:`)) {
      return line.slice(line.indexOf(':') + 1).trim()
    }
  }
  return null
}
