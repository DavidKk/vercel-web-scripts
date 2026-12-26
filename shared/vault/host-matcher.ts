/**
 * Host allowlist validation, canonicalization, and runtime URL matching for Secret Vault items.
 * Enforces explicit domain scoping (rejecting bare `*` or single-label TLD wildcards)
 * so Vault secrets are cryptographically bound to narrow origin scopes via AES-256-GCM AAD.
 */

const VAULT_KEY_PATTERN = /^[a-zA-Z0-9_.-]{1,64}$/
const HOST_LABEL_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/
const IPV4_PATTERN = /^(?:\d{1,3}\.){3}\d{1,3}$/

/**
 * Validate whether a string is a legal Secret Vault item key (`[a-zA-Z0-9_.-]{1,64}`).
 * @param raw Candidate vault key identifier
 * @returns True when valid
 */
export function isValidVaultSecretKey(raw: string): boolean {
  return typeof raw === 'string' && VAULT_KEY_PATTERN.test(raw.trim())
}

/**
 * Normalize a single allowed-host pattern (e.g. `*.MyShopline.com`, `https://gitlab.example.com:8443/`).
 * Rejects bare `*`, single-label TLD wildcards like `*.com`, or malformed hostnames.
 * @param raw Raw user-provided host pattern
 * @returns Canonical lowercase host pattern (`[*.]hostname[:port]`), or `null` when invalid
 */
export function normalizeVaultAllowedHostPattern(raw: string): string | null {
  if (typeof raw !== 'string') return null
  let trimmed = raw.trim().toLowerCase()
  if (!trimmed || trimmed === '*' || trimmed === '*.*' || trimmed === '<all_urls>') {
    return null
  }

  let wildcardSubdomain = false
  if (trimmed.startsWith('*.')) {
    wildcardSubdomain = true
    trimmed = trimmed.slice(2)
  } else if (trimmed.includes('://')) {
    try {
      const parsed = new URL(trimmed)
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        return null
      }
      if (parsed.username || parsed.password) {
        return null
      }
      trimmed = parsed.port && parsed.port !== '443' && parsed.port !== '80' ? `${parsed.hostname}:${parsed.port}` : parsed.hostname
    } catch {
      return null
    }
  } else {
    const slashIdx = trimmed.indexOf('/')
    if (slashIdx >= 0) {
      trimmed = trimmed.slice(0, slashIdx)
    }
  }

  if (!trimmed || trimmed.includes('*') || trimmed.includes('@') || trimmed.includes(' ')) {
    return null
  }

  let hostPart = trimmed
  let portPart = ''
  const colonIdx = trimmed.lastIndexOf(':')
  if (colonIdx > 0 && !trimmed.startsWith('[')) {
    hostPart = trimmed.slice(0, colonIdx)
    portPart = trimmed.slice(colonIdx + 1)
    if (!/^\d{1,5}$/.test(portPart)) {
      return null
    }
    const portNum = Number(portPart)
    if (portNum < 1 || portNum > 65535) {
      return null
    }
    if (portPart === '443' || portPart === '80') {
      portPart = ''
    }
  }

  if (hostPart === 'localhost') {
    if (wildcardSubdomain) {
      return null
    }
    return portPart ? `localhost:${portPart}` : 'localhost'
  }

  if (IPV4_PATTERN.test(hostPart)) {
    if (wildcardSubdomain) {
      return null
    }
    const octets = hostPart.split('.').map(Number)
    if (octets.some((o) => o < 0 || o > 255)) {
      return null
    }
    return portPart ? `${hostPart}:${portPart}` : hostPart
  }

  const labels = hostPart.split('.')
  if (labels.length < 2) {
    return null
  }
  if (!labels.every((label) => HOST_LABEL_PATTERN.test(label))) {
    return null
  }

  const canonicalHost = portPart ? `${hostPart}:${portPart}` : hostPart
  return wildcardSubdomain ? `*.${canonicalHost}` : canonicalHost
}

/**
 * Validate, deduplicate, and lexicographically sort an array of Vault allowed-host patterns.
 * Throws an actionable Error if the list is empty or contains any illegal pattern.
 * @param rawHosts Candidate list of host patterns
 * @returns Non-empty sorted array of canonical host patterns
 */
export function normalizeAndValidateVaultAllowedHosts(rawHosts: readonly string[]): string[] {
  if (!Array.isArray(rawHosts)) {
    throw new Error('allowedHosts must be a non-empty array of domain patterns.')
  }
  const normalizedSet = new Set<string>()
  for (const raw of rawHosts) {
    if (typeof raw !== 'string' || !raw.trim()) continue
    const canonical = normalizeVaultAllowedHostPattern(raw)
    if (!canonical) {
      throw new Error(`Invalid or overly broad allowedHost pattern: "${raw}". Specify an explicit domain such as "admin.example.com" or "*.example.com".`)
    }
    normalizedSet.add(canonical)
  }
  if (normalizedSet.size === 0) {
    throw new Error('At least one valid allowedHost domain is required for every Vault secret.')
  }
  return Array.from(normalizedSet).sort((a, b) => a.localeCompare(b))
}

function isLocalLoopbackHostname(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]'
}

/**
 * Check whether a runtime page or outbound XHR URL is authorized by a Vault secret's `allowedHosts`.
 * Enforces `https:` for public domains while permitting `http:` on loopback (`localhost` / `127.0.0.1`)
 * or explicit non-standard port test hosts.
 * @param rawUrl Page `sender.tab.url` or outbound XHR destination URL
 * @param allowedHosts Canonical or raw allowed-host patterns stored on the Vault item
 * @returns True when `rawUrl` is authorized to consume the Vault secret
 */
export function doesUrlMatchVaultAllowedHosts(rawUrl: string, allowedHosts: readonly string[]): boolean {
  if (typeof rawUrl !== 'string' || !rawUrl.trim() || !Array.isArray(allowedHosts) || allowedHosts.length === 0) {
    return false
  }

  let parsed: URL
  try {
    parsed = new URL(rawUrl.trim())
  } catch {
    return false
  }

  const hostname = parsed.hostname.toLowerCase()
  if (!hostname) {
    return false
  }
  const rawPort = parsed.port
  const effectivePort = rawPort && rawPort !== '443' && rawPort !== '80' ? rawPort : ''

  if (parsed.protocol !== 'https:') {
    if (parsed.protocol !== 'http:') {
      return false
    }
    // Plain HTTP is only permitted for loopback or explicit host:port entries
    if (!isLocalLoopbackHostname(hostname) && !effectivePort) {
      return false
    }
  }

  for (const rawPattern of allowedHosts) {
    const pattern = normalizeVaultAllowedHostPattern(rawPattern)
    if (!pattern) continue

    const isWildcard = pattern.startsWith('*.')
    const body = isWildcard ? pattern.slice(2) : pattern
    const colonIdx = body.lastIndexOf(':')
    const patternHost = colonIdx > 0 ? body.slice(0, colonIdx) : body
    const patternPort = colonIdx > 0 ? body.slice(colonIdx + 1) : ''

    if (patternPort !== effectivePort) {
      continue
    }

    if (!isWildcard) {
      if (hostname === patternHost) {
        return true
      }
    } else if (hostname === patternHost || hostname.endsWith(`.${patternHost}`)) {
      return true
    }
  }

  return false
}

/**
 * Derive all candidate canonical host patterns (`exact` and valid `*.ancestor` wildcards)
 * strictly from a trusted runtime URL (`sender.tab.url` or outbound `GM_xmlhttpRequest` URL),
 * without reading or trusting stored `allowedHosts` metadata.
 *
 * Used as the cryptographic domain salt input when unwrapping `VaultHostKeySlot`s at runtime.
 * @param rawUrl Trusted runtime page URL or outbound request URL
 * @returns Ordered array of canonical domain salt patterns derived solely from `rawUrl`
 */
export function deriveCandidateHostPatternsFromRuntimeUrl(rawUrl: string): string[] {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    return []
  }

  let parsed: URL
  try {
    parsed = new URL(rawUrl.trim())
  } catch {
    return []
  }

  const hostname = parsed.hostname.toLowerCase()
  if (!hostname) {
    return []
  }
  const rawPort = parsed.port
  const effectivePort = rawPort && rawPort !== '443' && rawPort !== '80' ? rawPort : ''

  if (parsed.protocol !== 'https:') {
    if (parsed.protocol !== 'http:') {
      return []
    }
    if (!isLocalLoopbackHostname(hostname) && !effectivePort) {
      return []
    }
  }

  const suffixPort = effectivePort ? `:${effectivePort}` : ''
  const candidates: string[] = []
  const pushIfValid = (candidate: string): void => {
    const normalized = normalizeVaultAllowedHostPattern(candidate)
    if (normalized && !candidates.includes(normalized)) {
      candidates.push(normalized)
    }
  }

  // 1. Exact host[:port]
  pushIfValid(`${hostname}${suffixPort}`)

  // 2. Wildcard matching the host itself (`*.example.com` also matches `https://example.com`)
  if (!isLocalLoopbackHostname(hostname) && !IPV4_PATTERN.test(hostname)) {
    pushIfValid(`*.${hostname}${suffixPort}`)

    // 3. Wildcard ancestor domains (`a.b.example.com` -> `*.b.example.com`, `*.example.com`)
    const labels = hostname.split('.')
    for (let i = 1; i <= labels.length - 2; i += 1) {
      const parentDomain = labels.slice(i).join('.')
      pushIfValid(`*.${parentDomain}${suffixPort}`)
    }
  }

  return candidates
}
