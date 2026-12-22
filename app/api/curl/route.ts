import { NextResponse } from 'next/server'

import { getCurrentSessionUser } from '@/services/auth/session'
import { executeCurlAsFetch } from '@/services/curl'
import { createSafeFetch, DEFAULT_MAX_PROXY_RESPONSE_BYTES, readSafeResponseBuffer, SsrfBlockedError } from '@/services/security/ssrfGuard'

export const dynamic = 'force-dynamic'

/**
 * POST /api/curl — authenticated outbound HTTP proxy protected by strict public-only SSRF rules.
 * Blocks loopback, private RFC1918/IPv6 ranges, cloud metadata endpoints, unsafe redirects, and oversized responses.
 */
export async function POST(request: Request) {
  const session = await getCurrentSessionUser()
  if (!session) {
    return NextResponse.json({ code: 401, message: 'Authentication required.', data: null }, { status: 401 })
  }

  const body = (await request.json().catch(() => null)) as { content?: unknown } | null
  const content = body?.content
  if (typeof content !== 'string' || !content.trim()) {
    return NextResponse.json({ code: 400, message: 'No curl command provided.', data: null }, { status: 400 })
  }

  try {
    const safeCurlFetch = createSafeFetch({
      allowLoopback: false,
      allowPrivate: false,
      maxRedirects: 3,
      timeoutMs: 15_000,
      context: 'api-curl',
    })
    const response = await executeCurlAsFetch(content, { fetchImpl: safeCurlFetch })
    if (!response.ok) {
      return NextResponse.json({ code: 502, message: `Upstream request failed (HTTP ${response.status}).`, data: null }, { status: 502 })
    }
    const payload = await readSafeResponseBuffer(response, DEFAULT_MAX_PROXY_RESPONSE_BYTES, 'api-curl')
    return new NextResponse(payload, {
      status: 200,
      headers: {
        'Content-Type': response.headers.get('content-type') || 'application/octet-stream',
      },
    })
  } catch (err) {
    if (err instanceof SsrfBlockedError) {
      return NextResponse.json({ code: err.status, message: err.message, data: { reason: err.code } }, { status: err.status })
    }
    const message = err instanceof Error ? err.message : 'Failed to execute curl command.'
    return NextResponse.json({ code: 400, message, data: null }, { status: 400 })
  }
}
