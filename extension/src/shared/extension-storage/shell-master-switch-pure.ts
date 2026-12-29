/**
 * Extract normalized lowercase hostname from an HTTP(S) URL.
 * @param url Absolute URL string
 * @returns Lowercase hostname without port, or `null` for non-HTTP(S) / invalid URLs
 */
export function extractHttpHostname(url: string | undefined): string | null {
  if (!url) {
    return null
  }
  const trimmed = url.trim()
  if (!trimmed.startsWith('http://') && !trimmed.startsWith('https://')) {
    return null
  }
  try {
    const parsed = new URL(trimmed)
    const host = parsed.hostname.toLowerCase().replace(/\.+$/, '')
    return host || null
  } catch {
    return null
  }
}

/**
 * Normalize a user-entered domain or URL into a canonical exclusion pattern.
 * Supports exact hosts (e.g. `mail.google.com`) and wildcard subdomains (e.g. `*.bank.com`).
 * @param raw Raw user input (hostname, wildcard pattern, or full URL)
 * @returns Normalized pattern, or `null` when empty or invalid
 */
export function normalizeDisabledDomainPattern(raw: string): string | null {
  let value = raw.trim().toLowerCase()
  if (!value) {
    return null
  }
  const hasWildcardPrefix = value.startsWith('*.')
  if (hasWildcardPrefix) {
    value = value.slice(2)
  }
  if (value.includes('://')) {
    try {
      value = new URL(value).hostname.toLowerCase()
    } catch {
      return null
    }
  } else {
    // Strip optional path/query/hash and port when pasting bare hosts like `example.com:8080/foo`.
    value = value.split(/[/?#]/, 1)[0] ?? ''
    if (!value.startsWith('[') && value.includes(':')) {
      value = value.split(':', 1)[0] ?? ''
    }
  }
  value = value.replace(/\.+$/, '')
  if (!value || /\s/.test(value)) {
    return null
  }
  if (value.startsWith('*.')) {
    value = value.slice(2)
    return value ? `*.${value}` : null
  }
  return hasWildcardPrefix ? `*.${value}` : value
}

/**
 * Normalize an unknown stored value (array or delimited string) into unique domain patterns.
 * @param raw Raw stored value from storage or form input
 * @returns Deduplicated normalized domain patterns preserving order
 */
export function normalizeDisabledDomainsList(raw: unknown): string[] {
  const parts = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(/[,，\s\n\r]+/) : []
  const seen = new Set<string>()
  const result: string[] = []
  for (const part of parts) {
    if (typeof part !== 'string') {
      continue
    }
    const normalized = normalizeDisabledDomainPattern(part)
    if (!normalized || seen.has(normalized)) {
      continue
    }
    seen.add(normalized)
    result.push(normalized)
  }
  return result
}

/**
 * Test whether a lowercase hostname matches a normalized disabled-domain pattern.
 * - Exact pattern `mail.google.com` matches only `mail.google.com`.
 * - Wildcard pattern `*.bank.com` matches `bank.com` and any subdomain `*.bank.com`.
 * @param hostname Lowercase hostname from an HTTP(S) URL
 * @param pattern Normalized domain pattern
 * @returns True when the hostname is excluded by the pattern
 */
export function matchesDisabledDomainPattern(hostname: string, pattern: string): boolean {
  const normalizedHost = hostname.trim().toLowerCase().replace(/\.+$/, '')
  const normalizedPattern = normalizeDisabledDomainPattern(pattern)
  if (!normalizedHost || !normalizedPattern) {
    return false
  }
  if (normalizedPattern.startsWith('*.')) {
    const baseDomain = normalizedPattern.slice(2)
    return normalizedHost === baseDomain || normalizedHost.endsWith(`.${baseDomain}`)
  }
  return normalizedHost === normalizedPattern
}

/**
 * Determine whether an HTTP(S) URL is excluded by the persistent disabled-domains list.
 * @param url Absolute page URL
 * @param disabledDomains Stored exclusion patterns
 * @returns True when the URL's host matches at least one exclusion pattern
 */
export function isUrlDisabledByDomainList(url: string | undefined, disabledDomains: readonly string[]): boolean {
  if (!url || disabledDomains.length === 0) {
    return false
  }
  const hostname = extractHttpHostname(url)
  if (!hostname) {
    return false
  }
  return disabledDomains.some((pattern) => matchesDisabledDomainPattern(hostname, pattern))
}

/**
 * Whether preset/scripts and Agent UI should run on a tab given master-switch state.
 * @param globalEnabled Global master switch state
 * @param disabledTabIds Session-scoped manually/auto disabled tab ids
 * @param tabId Chrome tab id
 * @param url Optional tab URL for persistent disabled-domain matching
 * @param disabledDomains Optional persistent disabled domain patterns
 * @returns True when the extension is enabled on this tab
 */
export function isShellEnabledForTabState(
  globalEnabled: boolean,
  disabledTabIds: readonly number[],
  tabId: number,
  url?: string,
  disabledDomains: readonly string[] = []
): boolean {
  if (!globalEnabled) {
    return false
  }
  if (disabledTabIds.includes(tabId)) {
    return false
  }
  if (url && disabledDomains.length > 0 && isUrlDisabledByDomainList(url, disabledDomains)) {
    return false
  }
  return true
}

/**
 * Whether the URL is a Cloudflare challenge redirect carrying `__cf_chl_rt_tk`.
 * @param url Absolute page URL
 * @returns True when MagickMonkey should apply the same disable as “This tab only”
 */
export function isCloudflareChallengeRtTkUrl(url: string): boolean {
  if (!url) {
    return false
  }
  try {
    return new URL(url).searchParams.has('__cf_chl_rt_tk')
  } catch {
    return /[?&]__cf_chl_rt_tk(?:=|&|$)/.test(url)
  }
}
