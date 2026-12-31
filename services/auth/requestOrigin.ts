/**
 * Helpers for resolving the public-facing request origin behind Docker bind-all
 * listeners (`0.0.0.0` / `[::]`) and reverse proxies (`X-Forwarded-Host` / `X-Forwarded-Proto`).
 */

const SAFE_HOST_PATTERN = /^(?:\[[0-9a-fA-F:]+\]|[a-zA-Z0-9.-]+)(?::\d{1,5})?$/

function firstHeaderValue(value: string | null): string {
  if (!value) {
    return ''
  }
  return value.split(',')[0]?.trim() ?? ''
}

function normalizeHost(rawHost: string, fallbackPort: string): string {
  const cleaned = rawHost.trim()
  if (!cleaned || !SAFE_HOST_PATTERN.test(cleaned)) {
    return ''
  }
  const matchBindAll = cleaned.match(/^(?:0\.0\.0\.0|\[::\]|::)(?::(\d{1,5}))?$/i)
  if (matchBindAll) {
    const port = matchBindAll[1] || fallbackPort
    return port ? `localhost:${port}` : 'localhost'
  }
  return cleaned
}

function normalizeProtocol(rawProto: string): 'http' | 'https' | '' {
  const lower = rawProto.trim().replace(/:$/, '').toLowerCase()
  if (lower === 'https' || lower === 'http') {
    return lower
  }
  return ''
}

/**
 * Resolve the external origin (`scheme://host[:port]`) for an incoming HTTP request.
 * Handles Next.js standalone/Docker listeners bound to `0.0.0.0` as well as reverse proxies.
 * @param request Incoming Fetch API Request
 * @returns Normalized origin string without trailing slash (e.g. `http://localhost:7272`)
 */
export function resolveRequestOrigin(request: Request): string {
  const fallbackUrl = new URL(request.url)
  const proto = normalizeProtocol(firstHeaderValue(request.headers.get('x-forwarded-proto'))) || normalizeProtocol(fallbackUrl.protocol) || 'http'
  const candidateHost =
    normalizeHost(firstHeaderValue(request.headers.get('x-forwarded-host')), fallbackUrl.port) ||
    normalizeHost(firstHeaderValue(request.headers.get('host')), fallbackUrl.port) ||
    normalizeHost(fallbackUrl.host, fallbackUrl.port) ||
    (fallbackUrl.port ? `localhost:${fallbackUrl.port}` : 'localhost')
  return `${proto}://${candidateHost}`
}

/**
 * Determine whether cookies issued for a request should set the `Secure` attribute.
 * Avoids dropping OAuth/session cookies on plain HTTP self-hosted Docker/LAN deployments
 * running with `NODE_ENV=production`.
 * @param request Incoming Fetch API Request
 * @returns True when the resolved request origin uses HTTPS
 */
export function shouldUseSecureCookie(request: Request): boolean {
  return resolveRequestOrigin(request).startsWith('https://')
}
