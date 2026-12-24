/**
 * Browser-safe outbound URL risk classifier (NO Node.js imports).
 *
 * Used by the Chrome extension `GM_XHR` bridge and permission modal to classify
 * target URLs as public, same-origin, private LAN, loopback, redirect-to-local,
 * or always-blocked (non-http(s), userinfo, cloud metadata, reserved IPs).
 */

export type OutboundUrlRiskKind = 'public' | 'same-origin' | 'private' | 'loopback' | 'redirect-local' | 'always-blocked'

export interface OutboundUrlRiskResult {
  kind: OutboundUrlRiskKind
  reason: string
  /** Normalized `hostname[:port]` (omits default ports 80/443). */
  targetHost: string
  /** True for `loopback`, `private`, or `redirect-local`. */
  isLocalOrPrivate: boolean
  /** True when `trust` auto-allow must be bypassed and user must confirm. */
  requiresStrictConfirm: boolean
  /** True when `Always` (persistent allow) and wildcard `*` grants are strictly forbidden. */
  blockPersistentAllow: boolean
  /** Source host when upgraded via HTTP redirect (`301`/`302`/`303`/`307`/`308`). */
  redirectFromHost?: string
}

export const MAX_GM_XHR_REDIRECTS = 3

export const REDIRECT_STATUS_CODES = new Set([301, 302, 303, 307, 308])

const ALWAYS_BLOCKED_HOSTNAMES = new Set(['metadata.google.internal', 'metadata.goog', 'metadata.azure.internal', 'metadata.tencentyun.com', 'metadata'])

const SENSITIVE_CROSS_ORIGIN_HEADERS = new Set(['authorization', 'proxy-authorization', 'cookie'])

function stripIpv6Brackets(hostname: string): string {
  return hostname.startsWith('[') && hostname.endsWith(']') ? hostname.slice(1, -1) : hostname
}

function isLoopbackHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase()
  return lower === 'localhost' || lower.endsWith('.localhost')
}

function formatNormalizedHost(parsed: URL): string {
  const hostname = stripIpv6Brackets(parsed.hostname).trim().toLowerCase()
  const hostDisplay = hostname.includes(':') ? `[${hostname}]` : hostname
  const port = parsed.port
  if (port && port !== '80' && port !== '443') {
    return `${hostDisplay}:${port}`
  }
  return hostDisplay
}

/**
 * Parse canonical or non-canonical IPv4 literals (decimal `2130706433`, hex `0x7f000001`, octal `0177.0.0.1`, shorthand `127.1`).
 */
export function parseIpv4Octets(rawHost: string): [number, number, number, number] | null {
  const host = stripIpv6Brackets(rawHost).trim()
  if (!host) return null

  const parts = host.split('.')
  if (parts.length < 1 || parts.length > 4) return null

  const nums: number[] = []
  for (const part of parts) {
    if (!part) return null
    let value: number
    if (/^0x[0-9a-f]+$/i.test(part)) {
      value = Number.parseInt(part, 16)
    } else if (/^0[0-7]+$/.test(part)) {
      value = Number.parseInt(part, 8)
    } else if (/^\d+$/.test(part)) {
      value = Number.parseInt(part, 10)
    } else {
      return null
    }
    if (!Number.isFinite(value) || value < 0) return null
    nums.push(value)
  }

  let ipInt: number
  if (nums.length === 1) {
    if (nums[0] > 0xffffffff) return null
    ipInt = nums[0]
  } else if (nums.length === 2) {
    if (nums[0] > 0xff || nums[1] > 0xffffff) return null
    ipInt = (nums[0] << 24) | nums[1]
  } else if (nums.length === 3) {
    if (nums[0] > 0xff || nums[1] > 0xff || nums[2] > 0xffff) return null
    ipInt = (nums[0] << 24) | (nums[1] << 16) | nums[2]
  } else {
    if (nums.some((n) => n > 0xff)) return null
    ipInt = (nums[0] << 24) | (nums[1] << 16) | (nums[2] << 8) | nums[3]
  }

  const unsigned = ipInt >>> 0
  return [(unsigned >>> 24) & 0xff, (unsigned >>> 16) & 0xff, (unsigned >>> 8) & 0xff, unsigned & 0xff]
}

function extractIpv4FromMappedIpv6(rawIp: string): [number, number, number, number] | null {
  const lower = stripIpv6Brackets(rawIp).toLowerCase()
  const dottedMatch = lower.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/)
  if (dottedMatch) {
    return parseIpv4Octets(dottedMatch[1])
  }
  const hexMatch = lower.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/)
  if (hexMatch) {
    const hi = Number.parseInt(hexMatch[1], 16)
    const lo = Number.parseInt(hexMatch[2], 16)
    return [(hi >>> 8) & 0xff, hi & 0xff, (lo >>> 8) & 0xff, lo & 0xff]
  }
  return null
}

function expandIpv6Check(clean: string): 'public' | 'loopback' | 'private' | 'always-blocked' | null {
  if (!clean.includes(':')) return null
  // Handle compressed forms used by loopback / unspecified / AWS IMDS / ULA / link-local / multicast
  const lower = clean.toLowerCase()
  if (lower === '::' || /^0(:0){1,7}$/.test(lower)) return 'always-blocked'
  if (lower === '::1' || /^0(:0){6}:0*1$/.test(lower)) return 'loopback'
  if (lower === 'fd00:ec2::254') return 'always-blocked'
  if (lower.startsWith('ff')) return 'always-blocked'
  if (lower.startsWith('fc') || lower.startsWith('fd')) return 'private'
  if (/^fe[89ab]/.test(lower)) return 'private'
  return 'public'
}

function classifyIpv4(octets: [number, number, number, number]): 'public' | 'loopback' | 'private' | 'always-blocked' {
  const [a, b] = octets
  if (a === 0) return 'always-blocked'
  if (a === 169 && b === 254) return 'always-blocked'
  if (a >= 224) return 'always-blocked'
  if (a === 127) return 'loopback'
  if (a === 10) return 'private'
  if (a === 172 && b >= 16 && b <= 31) return 'private'
  if (a === 192 && b === 168) return 'private'
  if (a === 100 && b >= 64 && b <= 127) return 'private'
  if (a === 198 && (b === 18 || b === 19)) return 'private'
  return 'public'
}

function classifyIpOrHostname(hostname: string): 'public' | 'loopback' | 'private' | 'always-blocked' {
  const lower = stripIpv6Brackets(hostname).trim().toLowerCase()
  if (ALWAYS_BLOCKED_HOSTNAMES.has(lower) || lower.endsWith('.metadata.google.internal')) {
    return 'always-blocked'
  }
  if (isLoopbackHostname(lower)) {
    return 'loopback'
  }
  const mappedV4 = extractIpv4FromMappedIpv6(lower)
  if (mappedV4) {
    return classifyIpv4(mappedV4)
  }
  const v4 = parseIpv4Octets(lower)
  if (v4) {
    return classifyIpv4(v4)
  }
  const v6 = expandIpv6Check(lower)
  if (v6) {
    return v6
  }
  return 'public'
}

function isSameHostAsTab(targetHost: string, tabUrl: string | undefined): boolean {
  if (!tabUrl) return false
  try {
    const tabParsed = new URL(tabUrl)
    if (tabParsed.protocol !== 'http:' && tabParsed.protocol !== 'https:') {
      return false
    }
    return formatNormalizedHost(tabParsed) === targetHost
  } catch {
    return false
  }
}

/**
 * Classify an extension `GM_XHR` outbound request URL.
 */
export function classifyExtensionOutboundUrl(
  rawUrl: string,
  options: {
    tabUrl?: string
    isRedirect?: boolean
    redirectFromHost?: string
  } = {}
): OutboundUrlRiskResult {
  let parsed: URL
  try {
    parsed = new URL(rawUrl)
  } catch {
    return {
      kind: 'always-blocked',
      reason: 'Invalid URL format.',
      targetHost: rawUrl.slice(0, 80),
      isLocalOrPrivate: false,
      requiresStrictConfirm: true,
      blockPersistentAllow: true,
    }
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return {
      kind: 'always-blocked',
      reason: `Protocol "${parsed.protocol}" is not allowed.`,
      targetHost: parsed.protocol,
      isLocalOrPrivate: false,
      requiresStrictConfirm: true,
      blockPersistentAllow: true,
    }
  }

  if (parsed.username || parsed.password) {
    return {
      kind: 'always-blocked',
      reason: 'URLs containing credentials (user:pass@host) are not allowed.',
      targetHost: formatNormalizedHost(parsed),
      isLocalOrPrivate: false,
      requiresStrictConfirm: true,
      blockPersistentAllow: true,
    }
  }

  const hostname = stripIpv6Brackets(parsed.hostname).trim().toLowerCase()
  const targetHost = formatNormalizedHost(parsed)
  if (!hostname) {
    return {
      kind: 'always-blocked',
      reason: 'URL hostname is required.',
      targetHost: '',
      isLocalOrPrivate: false,
      requiresStrictConfirm: true,
      blockPersistentAllow: true,
    }
  }

  const ipClass = classifyIpOrHostname(hostname)
  if (ipClass === 'always-blocked') {
    return {
      kind: 'always-blocked',
      reason: 'Forbidden metadata or reserved address.',
      targetHost,
      isLocalOrPrivate: false,
      requiresStrictConfirm: true,
      blockPersistentAllow: true,
    }
  }

  if (ipClass === 'loopback' || ipClass === 'private') {
    if (options.isRedirect) {
      return {
        kind: 'redirect-local',
        reason: `Redirected to ${ipClass === 'loopback' ? 'loopback' : 'private network'} address.`,
        targetHost,
        isLocalOrPrivate: true,
        requiresStrictConfirm: true,
        blockPersistentAllow: true,
        redirectFromHost: options.redirectFromHost,
      }
    }
    return {
      kind: ipClass,
      reason: ipClass === 'loopback' ? 'Targets local loopback service.' : 'Targets private LAN/intranet address.',
      targetHost,
      isLocalOrPrivate: true,
      requiresStrictConfirm: true,
      blockPersistentAllow: true,
    }
  }

  if (isSameHostAsTab(targetHost, options.tabUrl)) {
    return {
      kind: 'same-origin',
      reason: 'Targets the same host as the current page.',
      targetHost,
      isLocalOrPrivate: false,
      requiresStrictConfirm: true,
      blockPersistentAllow: false,
    }
  }

  return {
    kind: 'public',
    reason: 'External public host.',
    targetHost,
    isLocalOrPrivate: false,
    requiresStrictConfirm: false,
    blockPersistentAllow: false,
  }
}

/**
 * Minimal configured service descriptor used to validate internal Preset Runtime requests.
 */
export interface ConfiguredRuntimeServiceEndpoint {
  baseUrl: string
  scriptKey: string
  enabled?: boolean
  developMode?: boolean
}

/**
 * Return true when an extension-internal Preset Runtime `GM_XHR` (executed outside user-script
 * permission scope) targets a strictly allowlisted runtime endpoint (`/api/tampermonkey/<key>/rule`,
 * `/static/<key>/*`, or dev-mode `/tampermonkey/compile`) on an enabled user-configured Magky service.
 *
 * Never permits `/api/curl`, admin APIs, disabled services, or arbitrary localhost/LAN ports.
 */
export function isTrustedPresetRuntimeServiceUrl(rawUrl: string, method: string, services: readonly ConfiguredRuntimeServiceEndpoint[]): boolean {
  let parsedUrl: URL
  try {
    parsedUrl = new URL(rawUrl)
  } catch {
    return false
  }
  if ((parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') || parsedUrl.username || parsedUrl.password) {
    return false
  }

  const upperMethod = (method || 'GET').toUpperCase()
  const isReadMethod = upperMethod === 'GET' || upperMethod === 'HEAD'

  for (const service of services) {
    if (!service || service.enabled === false) {
      continue
    }
    const rawBase = service.baseUrl?.trim().replace(/\/+$/, '')
    const rawKey = service.scriptKey?.trim()
    if (!rawBase || !rawKey) {
      continue
    }
    let parsedBase: URL
    try {
      parsedBase = new URL(rawBase)
    } catch {
      continue
    }
    if (parsedUrl.origin !== parsedBase.origin) {
      continue
    }

    const basePath = parsedBase.pathname.replace(/\/+$/, '')
    if (basePath && !parsedUrl.pathname.startsWith(`${basePath}/`) && parsedUrl.pathname !== basePath) {
      continue
    }
    const relPath = parsedUrl.pathname.slice(basePath.length) || '/'
    const encodedKey = encodeURIComponent(rawKey)

    if (isReadMethod && (relPath === `/api/tampermonkey/${encodedKey}/rule` || relPath === `/api/tampermonkey/${rawKey}/rule`)) {
      return true
    }
    if (isReadMethod && (relPath.startsWith(`/static/${encodedKey}/`) || relPath.startsWith(`/static/${rawKey}/`))) {
      return true
    }
    if (upperMethod === 'POST' && service.developMode === true && relPath === '/tampermonkey/compile') {
      return true
    }
  }

  return false
}

/** Default Magky local dev server hosts (`:7272`) allowlisted automatically while Develop Mode is active. */
const DEV_MODE_DEFAULT_LOOPBACK_HOSTS: readonly string[] = ['localhost:7272', '127.0.0.1:7272', '[::1]:7272']

/**
 * Return true ONLY in local watch/dev extension builds (`options.isLocalDevBuild === true`) when
 * Develop Mode is active on at least one enabled Magky service AND `hostOrUrl` targets either the
 * default local dev server (`localhost:7272` / `127.0.0.1:7272` / `[::1]:7272`) or an enabled
 * `developMode: true` service's configured `baseUrl` host[:port].
 *
 * Production extension builds (`isLocalDevBuild: false`), non-dev ports (e.g. `:6379`, `:11434`),
 * wildcard `*`, userinfo URLs, and configs without an enabled `developMode` service always return `false`.
 */
export function isDevelopModeAllowlistedHost(hostOrUrl: string, services: readonly ConfiguredRuntimeServiceEndpoint[], options: { isLocalDevBuild: boolean }): boolean {
  if (!options.isLocalDevBuild) {
    return false
  }
  const raw = hostOrUrl?.trim()
  if (!raw || raw === '*') {
    return false
  }

  const activeDevServices = services.filter((s) => s && s.enabled !== false && s.developMode === true)
  if (activeDevServices.length === 0) {
    return false
  }

  let parsedTarget: URL
  try {
    parsedTarget = raw.includes('://') ? new URL(raw) : new URL(`http://${raw}`)
  } catch {
    return false
  }
  if ((parsedTarget.protocol !== 'http:' && parsedTarget.protocol !== 'https:') || parsedTarget.username || parsedTarget.password) {
    return false
  }

  const targetHost = formatNormalizedHost(parsedTarget)
  if (!targetHost) {
    return false
  }

  if (DEV_MODE_DEFAULT_LOOPBACK_HOSTS.includes(targetHost)) {
    return true
  }

  for (const service of activeDevServices) {
    const rawBase = service.baseUrl?.trim()
    if (!rawBase) {
      continue
    }
    try {
      const parsedBase = new URL(rawBase)
      if ((parsedBase.protocol === 'http:' || parsedBase.protocol === 'https:') && formatNormalizedHost(parsedBase) === targetHost) {
        return true
      }
    } catch {
      // Ignore malformed service URL
    }
  }

  return false
}

/**
 * Return a copy of request headers with sensitive auth/cookie headers removed when crossing origins.
 */
export function stripSensitiveHeadersForCrossOrigin(headers: Record<string, string> | undefined, fromUrl: string, toUrl: string): Record<string, string> | undefined {
  if (!headers) return undefined
  let sameOrigin = false
  try {
    sameOrigin = new URL(fromUrl).origin === new URL(toUrl).origin
  } catch {
    sameOrigin = false
  }
  if (sameOrigin) return headers
  const cleaned: Record<string, string> = {}
  for (const [k, v] of Object.entries(headers)) {
    if (!SENSITIVE_CROSS_ORIGIN_HEADERS.has(k.toLowerCase())) {
      cleaned[k] = v
    }
  }
  return cleaned
}
