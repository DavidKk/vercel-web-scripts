/**
 * Server-side SSRF defense guard (Node.js runtime only).
 *
 * Provides static URL validation, DNS resolution verification, manual redirect re-validation,
 * request timeout enforcement, streaming response byte limits, and internal redirect path sanitization.
 * Do NOT import this module from browser-bundled `shared/*` files.
 */

import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'

import type { WorkspaceType } from '@/shared/sync/extension-settings'

export type SsrfErrorCode = 'SSRF_BLOCKED' | 'TOO_MANY_REDIRECTS' | 'RESPONSE_TOO_LARGE'

export class SsrfBlockedError extends Error {
  readonly code: SsrfErrorCode
  readonly reason: string
  readonly status: number

  constructor(reason: string, code: SsrfErrorCode = 'SSRF_BLOCKED', status = code === 'RESPONSE_TOO_LARGE' ? 413 : 400) {
    super(`Blocked outbound request: ${reason}`)
    this.name = 'SsrfBlockedError'
    this.code = code
    this.reason = reason
    this.status = status
  }
}

export interface SsrfPolicy {
  /** Allow loopback targets (`127.0.0.0/8`, `::1`, `localhost`). */
  allowLoopback?: boolean
  /** Allow RFC1918 / CGNAT / link-local / ULA private addresses (never allows cloud metadata). */
  allowPrivate?: boolean
  /** Restrict protocol to `https:` only (defaults to allowing `http:` and `https:`). */
  httpsOnly?: boolean
  /** Maximum redirect hops to follow manually (default: 3). */
  maxRedirects?: number
  /** Request timeout in milliseconds (default: 15000). */
  timeoutMs?: number
  /** Explicit host or `host:port` allowlist (defaults to `process.env.SSRF_ALLOWED_HOSTS`). Never bypasses metadata blocks. */
  allowedHosts?: string[]
  /** Context label recorded in sanitized warn logs. */
  context?: string
  /** Optional custom DNS lookup function (primarily for unit testing). */
  dnsLookup?: (hostname: string) => Promise<Array<{ address: string; family: number }>>
  /** Optional underlying fetch implementation (primarily for unit testing). */
  fetchImpl?: typeof fetch
}

const ALWAYS_BLOCKED_HOSTNAMES = new Set(['metadata.google.internal', 'metadata.goog', 'metadata.azure.internal', 'metadata.tencentyun.com', 'metadata'])

const REDIRECT_STATUS_CODES = new Set([301, 302, 303, 307, 308])
const DEFAULT_MAX_REDIRECTS = 3
const DEFAULT_TIMEOUT_MS = 15_000
export const DEFAULT_MAX_PROXY_RESPONSE_BYTES = 5 * 1024 * 1024

function logSsrfBlock(context: string | undefined, host: string, reason: string): void {
  const safeHost = host.slice(0, 120)
  // eslint-disable-next-line no-console -- security audit warning for blocked outbound requests
  console.warn(`[SSRF][${context || 'outbound'}] blocked host="${safeHost}" reason="${reason}"`)
}

function parseAllowedHostsEnv(raw: string | undefined): string[] {
  if (!raw) return []
  return raw
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean)
}

function stripIpv6Brackets(hostname: string): string {
  return hostname.startsWith('[') && hostname.endsWith(']') ? hostname.slice(1, -1) : hostname
}

function isLoopbackHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase()
  return lower === 'localhost' || lower.endsWith('.localhost')
}

function isHostAllowlisted(parsed: URL, allowedHosts: string[]): boolean {
  if (allowedHosts.length === 0) return false
  const hostname = stripIpv6Brackets(parsed.hostname).toLowerCase()
  const port = parsed.port || (parsed.protocol === 'https:' ? '443' : '80')
  const hostWithPort = `${hostname}:${port}`
  return allowedHosts.some((entry) => entry === hostname || entry === hostWithPort)
}

/**
 * Parse non-canonical IPv4 literals (decimal integer `2130706433`, hex `0x7f000001`, octal `0177.0.0.1`, shorthand `127.1`).
 * Returns normalized 4-octet array or `null` if not an IPv4-shaped literal.
 */
function parseIpv4Octets(rawHost: string): [number, number, number, number] | null {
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

/**
 * Extract an embedded IPv4 address from IPv4-mapped IPv6 literals (`::ffff:127.0.0.1` or `::ffff:7f00:1`).
 */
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

type IpClassification = 'public' | 'loopback' | 'private' | 'always_blocked'

function classifyIpv4(octets: [number, number, number, number]): IpClassification {
  const [a, b] = octets
  // Unspecified (0.0.0.0/8), link-local / cloud IMDS (169.254.0.0/16), multicast (224.0.0.0/4), reserved (240.0.0.0/4)
  if (a === 0) return 'always_blocked'
  if (a === 169 && b === 254) return 'always_blocked'
  if (a >= 224) return 'always_blocked'

  // Loopback (127.0.0.0/8)
  if (a === 127) return 'loopback'

  // RFC1918 private + CGNAT (100.64.0.0/10) + benchmarking (198.18.0.0/15)
  if (a === 10) return 'private'
  if (a === 172 && b >= 16 && b <= 31) return 'private'
  if (a === 192 && b === 168) return 'private'
  if (a === 100 && b >= 64 && b <= 127) return 'private'
  if (a === 198 && (b === 18 || b === 19)) return 'private'

  return 'public'
}

function classifyIpAddress(rawIp: string): IpClassification {
  const clean = stripIpv6Brackets(rawIp).toLowerCase()
  const mappedV4 = extractIpv4FromMappedIpv6(clean)
  if (mappedV4) {
    return classifyIpv4(mappedV4)
  }

  const v4 = parseIpv4Octets(clean)
  if (v4) {
    return classifyIpv4(v4)
  }

  if (isIP(clean) === 6) {
    if (clean === '::' || clean === '0:0:0:0:0:0:0:0') return 'always_blocked'
    if (clean === 'fd00:ec2::254') return 'always_blocked'
    if (clean.startsWith('ff')) return 'always_blocked'
    if (clean === '::1' || clean === '0:0:0:0:0:0:0:1') return 'loopback'
    // Unique local (fc00::/7) and link-local (fe80::/10)
    if (clean.startsWith('fc') || clean.startsWith('fd')) return 'private'
    if (/^fe[89ab]/.test(clean)) return 'private'
    return 'public'
  }

  return 'public'
}

function checkClassificationAllowed(kind: IpClassification, policy: SsrfPolicy, allowlisted: boolean, targetLabel: string): void {
  if (kind === 'always_blocked') {
    logSsrfBlock(policy.context, targetLabel, 'reserved/metadata address is always forbidden')
    throw new SsrfBlockedError('Target resolves to a forbidden metadata or reserved address.')
  }
  if (kind === 'loopback' && !policy.allowLoopback && !allowlisted) {
    logSsrfBlock(policy.context, targetLabel, 'loopback address blocked')
    throw new SsrfBlockedError('Loopback targets are not allowed.')
  }
  if (kind === 'private' && !policy.allowPrivate && !allowlisted) {
    logSsrfBlock(policy.context, targetLabel, 'private network address blocked')
    throw new SsrfBlockedError('Private network targets are not allowed.')
  }
}

function parseAndValidateUrlSyntax(rawUrl: string, policy: SsrfPolicy): { parsed: URL; hostname: string; allowlisted: boolean } {
  let parsed: URL
  try {
    parsed = new URL(rawUrl)
  } catch {
    throw new SsrfBlockedError('Invalid URL format.')
  }

  const allowedProtocols = policy.httpsOnly ? ['https:'] : ['http:', 'https:']
  if (!allowedProtocols.includes(parsed.protocol)) {
    logSsrfBlock(policy.context, rawUrl, `disallowed protocol ${parsed.protocol}`)
    throw new SsrfBlockedError(`Protocol "${parsed.protocol}" is not allowed.`)
  }

  if (parsed.username || parsed.password) {
    logSsrfBlock(policy.context, parsed.hostname, 'userinfo in URL is forbidden')
    throw new SsrfBlockedError('URLs containing credentials (user:pass@host) are not allowed.')
  }

  const hostname = stripIpv6Brackets(parsed.hostname).trim().toLowerCase()
  if (!hostname) {
    throw new SsrfBlockedError('URL hostname is required.')
  }

  if (ALWAYS_BLOCKED_HOSTNAMES.has(hostname) || hostname.endsWith('.metadata.google.internal')) {
    logSsrfBlock(policy.context, hostname, 'cloud metadata hostname forbidden')
    throw new SsrfBlockedError('Cloud metadata hostnames are not allowed.')
  }

  const allowedHosts = policy.allowedHosts ?? parseAllowedHostsEnv(process.env.SSRF_ALLOWED_HOSTS)
  const allowlisted = isHostAllowlisted(parsed, allowedHosts)
  return { parsed, hostname, allowlisted }
}

/**
 * Static URL check (no DNS lookup) suitable for save-time form validation (e.g. saving AI channel URLs).
 * Rejects disallowed schemes, userinfo, cloud metadata hostnames, and forbidden IP literals.
 */
export function assertStaticSafeUrl(rawUrl: string, policy: SsrfPolicy = {}): URL {
  const { parsed, hostname, allowlisted } = parseAndValidateUrlSyntax(rawUrl, policy)

  if (isLoopbackHostname(hostname)) {
    checkClassificationAllowed('loopback', policy, allowlisted, hostname)
    return parsed
  }

  const literalV4 = parseIpv4Octets(hostname)
  if (literalV4) {
    checkClassificationAllowed(classifyIpv4(literalV4), policy, allowlisted, hostname)
    return parsed
  }

  if (isIP(hostname) === 6) {
    checkClassificationAllowed(classifyIpAddress(hostname), policy, allowlisted, hostname)
  }

  return parsed
}

/**
 * Full runtime SSRF check including DNS resolution of all A/AAAA records.
 * Rejects if ANY resolved address falls into a blocked range.
 */
export async function assertSafeOutboundUrl(rawUrl: string, policy: SsrfPolicy = {}): Promise<URL> {
  const parsed = assertStaticSafeUrl(rawUrl, policy)
  const hostname = stripIpv6Brackets(parsed.hostname).trim().toLowerCase()
  const allowedHosts = policy.allowedHosts ?? parseAllowedHostsEnv(process.env.SSRF_ALLOWED_HOSTS)
  const allowlisted = isHostAllowlisted(parsed, allowedHosts)

  // Skip DNS lookup for literal IPs (already classified above).
  if (parseIpv4Octets(hostname) || isIP(hostname) === 6) {
    return parsed
  }

  const dnsLookup = policy.dnsLookup ?? ((host: string) => lookup(host, { all: true, verbatim: true }))
  let records: Array<{ address: string; family: number }>
  try {
    records = await dnsLookup(hostname)
  } catch {
    throw new SsrfBlockedError(`Could not resolve hostname "${hostname}".`)
  }

  if (!records || records.length === 0) {
    throw new SsrfBlockedError(`Hostname "${hostname}" resolved to no addresses.`)
  }

  for (const rec of records) {
    const kind = classifyIpAddress(rec.address)
    checkClassificationAllowed(kind, policy, allowlisted, `${hostname} -> ${rec.address}`)
  }

  return parsed
}

/**
 * Compute the SSRF outbound policy for server-side AI model channels.
 * - `personal` workspace or local dev allows loopback (`127.0.0.1` / `localhost`) for CPA/Ollama.
 * - `ALLOW_PRIVATE_MODEL_ENDPOINTS=true` additionally enables RFC1918 LAN model servers.
 * - Cloud metadata (`169.254.0.0/16`, IMDS hostnames) is ALWAYS blocked everywhere.
 */
export function resolveModelOutboundPolicy(workspaceType: WorkspaceType = 'personal', context = 'ai-model'): SsrfPolicy {
  const isDev = process.env.NODE_ENV === 'development'
  const allowPrivateEnv = process.env.ALLOW_PRIVATE_MODEL_ENDPOINTS === 'true'
  return {
    allowLoopback: workspaceType === 'personal' || isDev || allowPrivateEnv,
    allowPrivate: allowPrivateEnv,
    timeoutMs: 30_000,
    maxRedirects: DEFAULT_MAX_REDIRECTS,
    context,
  }
}

/**
 * Create a `fetch`-compatible wrapper enforcing SSRF checks, manual redirect validation, and timeout.
 */
export function createSafeFetch(policy: SsrfPolicy = {}): typeof fetch {
  const baseFetch = policy.fetchImpl ?? fetch
  const maxRedirects = policy.maxRedirects ?? DEFAULT_MAX_REDIRECTS
  const timeoutMs = policy.timeoutMs ?? DEFAULT_TIMEOUT_MS

  return async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    let currentUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
    let currentMethod = init?.method ?? (input instanceof Request ? input.method : 'GET')
    let currentBody = init?.body
    const currentHeaders = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined))

    const timeoutController = new AbortController()
    const timeoutId = setTimeout(() => timeoutController.abort(), timeoutMs)
    const outerSignal = init?.signal ?? (input instanceof Request ? input.signal : undefined)
    const onOuterAbort = () => timeoutController.abort()
    if (outerSignal) {
      if (outerSignal.aborted) {
        clearTimeout(timeoutId)
        throw new DOMException('The operation was aborted.', 'AbortError')
      }
      outerSignal.addEventListener('abort', onOuterAbort, { once: true })
    }

    try {
      for (let hop = 0; hop <= maxRedirects; hop += 1) {
        const validated = await assertSafeOutboundUrl(currentUrl, policy)
        const response = await baseFetch(validated.toString(), {
          ...init,
          method: currentMethod,
          headers: currentHeaders,
          body: currentBody,
          redirect: 'manual',
          signal: timeoutController.signal,
        })

        if (!REDIRECT_STATUS_CODES.has(response.status)) {
          return response
        }

        const location = response.headers.get('location')
        if (!location) {
          return response
        }

        if (hop >= maxRedirects) {
          logSsrfBlock(policy.context, validated.hostname, `exceeded max redirects (${maxRedirects})`)
          throw new SsrfBlockedError(`Exceeded maximum redirect hops (${maxRedirects}).`, 'TOO_MANY_REDIRECTS', 400)
        }

        const nextUrl = new URL(location, validated).toString()
        // Drop Authorization when redirecting to a different origin to prevent credential leakage.
        if (new URL(nextUrl).origin !== validated.origin) {
          currentHeaders.delete('authorization')
          currentHeaders.delete('cookie')
        }
        if (response.status === 303 || ((response.status === 301 || response.status === 302) && currentMethod === 'POST')) {
          currentMethod = 'GET'
          currentBody = undefined
        }
        currentUrl = nextUrl
      }

      throw new SsrfBlockedError('Redirect loop detected.', 'TOO_MANY_REDIRECTS', 400)
    } finally {
      clearTimeout(timeoutId)
      if (outerSignal) {
        outerSignal.removeEventListener('abort', onOuterAbort)
      }
    }
  }
}

/**
 * Convenience outbound fetch protected by `createSafeFetch`.
 */
export async function safeFetch(input: RequestInfo | URL, init?: RequestInit, policy: SsrfPolicy = {}): Promise<Response> {
  return createSafeFetch(policy)(input, init)
}

/**
 * Stream a `Response` body into an `ArrayBuffer` while strictly enforcing a maximum byte size.
 */
export async function readSafeResponseBuffer(response: Response, maxBytes = DEFAULT_MAX_PROXY_RESPONSE_BYTES, context = 'proxy'): Promise<ArrayBuffer> {
  const contentLength = Number(response.headers.get('content-length') || '')
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    logSsrfBlock(context, response.url || '(unknown)', `content-length ${contentLength} exceeds ${maxBytes}`)
    throw new SsrfBlockedError(`Response size exceeds limit (${maxBytes} bytes).`, 'RESPONSE_TOO_LARGE', 413)
  }

  if (!response.body) {
    const buf = await response.arrayBuffer()
    if (buf.byteLength > maxBytes) {
      throw new SsrfBlockedError(`Response size exceeds limit (${maxBytes} bytes).`, 'RESPONSE_TOO_LARGE', 413)
    }
    return buf
  }

  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0

  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value) continue
      total += value.byteLength
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined)
        logSsrfBlock(context, response.url || '(unknown)', `streamed bytes exceeded ${maxBytes}`)
        throw new SsrfBlockedError(`Response size exceeds limit (${maxBytes} bytes).`, 'RESPONSE_TOO_LARGE', 413)
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }

  const merged = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    merged.set(chunk, offset)
    offset += chunk.byteLength
  }
  return merged.buffer
}

/**
 * Sanitize user-supplied redirect paths so they can only target same-origin relative routes.
 * Rejects absolute URLs, protocol-relative URLs (`//evil.com`), and backslash tricks (`/\evil.com`).
 */
export function sanitizeInternalRedirectPath(raw: string | null | undefined, fallback = '/editor'): string {
  if (!raw || typeof raw !== 'string') return fallback
  const trimmed = raw.trim()
  if (!trimmed.startsWith('/')) return fallback
  if (trimmed.startsWith('//') || trimmed.startsWith('/\\')) return fallback
  if (/[\r\n]/.test(trimmed)) return fallback
  return trimmed
}
