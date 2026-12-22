import {
  assertSafeOutboundUrl,
  assertStaticSafeUrl,
  createSafeFetch,
  readSafeResponseBuffer,
  sanitizeInternalRedirectPath,
  SsrfBlockedError,
} from '../../../services/security/ssrfGuard'

const publicDns = async () => [{ address: '93.184.216.34', family: 4 }]

describe('ssrfGuard', () => {
  beforeEach(() => {
    jest.spyOn(console, 'warn').mockImplementation(() => {})
  })
  afterEach(() => {
    jest.restoreAllMocks()
  })

  it('allows valid public http/https URLs', async () => {
    await expect(assertSafeOutboundUrl('https://example.com/v1/models', { dnsLookup: publicDns })).resolves.toBeInstanceOf(URL)
    await expect(assertSafeOutboundUrl('http://example.com/api', { dnsLookup: publicDns })).resolves.toBeInstanceOf(URL)
  })

  it('blocks non-http(s) protocols and URLs with userinfo', async () => {
    await expect(assertSafeOutboundUrl('file:///etc/passwd')).rejects.toThrow(SsrfBlockedError)
    await expect(assertSafeOutboundUrl('gopher://127.0.0.1:6379/_INFO')).rejects.toThrow(SsrfBlockedError)
    await expect(assertSafeOutboundUrl('ftp://example.com/file')).rejects.toThrow(SsrfBlockedError)
    await expect(assertSafeOutboundUrl('data:text/plain,hi')).rejects.toThrow(SsrfBlockedError)
    await expect(assertSafeOutboundUrl('http://127.0.0.1@example.com/')).rejects.toThrow(SsrfBlockedError)
    await expect(assertSafeOutboundUrl('https://user:pass@example.com/')).rejects.toThrow(SsrfBlockedError)
  })

  it('blocks cloud metadata endpoints even when allowlisted or allowPrivate is true', async () => {
    const permissivePolicy = {
      allowLoopback: true,
      allowPrivate: true,
      allowedHosts: ['169.254.169.254', 'metadata.google.internal'],
      dnsLookup: async () => [{ address: '169.254.169.254', family: 4 }],
    }
    await expect(assertSafeOutboundUrl('http://169.254.169.254/latest/meta-data/', permissivePolicy)).rejects.toThrow(SsrfBlockedError)
    await expect(assertSafeOutboundUrl('http://metadata.google.internal/computeMetadata/v1/', permissivePolicy)).rejects.toThrow(SsrfBlockedError)
    await expect(assertSafeOutboundUrl('http://[::ffff:169.254.169.254]/', permissivePolicy)).rejects.toThrow(SsrfBlockedError)
    await expect(assertSafeOutboundUrl('http://[fd00:ec2::254]/', permissivePolicy)).rejects.toThrow(SsrfBlockedError)
    await expect(assertSafeOutboundUrl('http://evil.example/', permissivePolicy)).rejects.toThrow(SsrfBlockedError)
  })

  it('blocks decimal, hex, octal, and IPv4-mapped IPv6 loopback/private literals', () => {
    expect(() => assertStaticSafeUrl('http://2130706433/')).toThrow(SsrfBlockedError)
    expect(() => assertStaticSafeUrl('http://0x7f000001/')).toThrow(SsrfBlockedError)
    expect(() => assertStaticSafeUrl('http://0177.0.0.1/')).toThrow(SsrfBlockedError)
    expect(() => assertStaticSafeUrl('http://[::ffff:127.0.0.1]/')).toThrow(SsrfBlockedError)
    expect(() => assertStaticSafeUrl('http://[::ffff:7f00:1]/')).toThrow(SsrfBlockedError)
    expect(() => assertStaticSafeUrl('http://[::1]:3425/v1')).toThrow(SsrfBlockedError)
    expect(() => assertStaticSafeUrl('http://10.0.0.5/')).toThrow(SsrfBlockedError)
    expect(() => assertStaticSafeUrl('http://172.16.1.2/')).toThrow(SsrfBlockedError)
    expect(() => assertStaticSafeUrl('http://192.168.1.10/')).toThrow(SsrfBlockedError)
    expect(() => assertStaticSafeUrl('http://[fc00::1]/')).toThrow(SsrfBlockedError)
    expect(() => assertStaticSafeUrl('http://[fe80::1]/')).toThrow(SsrfBlockedError)
  })

  it('allows loopback when allowLoopback is enabled (personal/local AI gateways)', async () => {
    await expect(assertSafeOutboundUrl('http://127.0.0.1:3425/v1/models', { allowLoopback: true })).resolves.toBeInstanceOf(URL)
    await expect(assertSafeOutboundUrl('http://localhost:11434/v1/models', { allowLoopback: true })).resolves.toBeInstanceOf(URL)
    expect(() => assertStaticSafeUrl('http://192.168.1.5:8000/v1', { allowLoopback: true, allowPrivate: false })).toThrow(SsrfBlockedError)
    expect(() => assertStaticSafeUrl('http://192.168.1.5:8000/v1', { allowPrivate: true })).not.toThrow()
  })

  it('blocks DNS responses containing any private record (mixed A/AAAA defense)', async () => {
    await expect(
      assertSafeOutboundUrl('https://mixed.example.com/', {
        dnsLookup: async () => [
          { address: '93.184.216.34', family: 4 },
          { address: '10.0.0.1', family: 4 },
        ],
      })
    ).rejects.toThrow(SsrfBlockedError)
  })

  it('re-validates redirects and enforces maxRedirects', async () => {
    const fetchRedirectToMetadata: typeof fetch = async () => new Response(null, { status: 302, headers: { location: 'http://169.254.169.254/latest/meta-data/' } })
    const safe1 = createSafeFetch({ dnsLookup: publicDns, fetchImpl: fetchRedirectToMetadata })
    await expect(safe1('https://example.com/start')).rejects.toThrow(SsrfBlockedError)

    const fetchLoop: typeof fetch = async () => new Response(null, { status: 302, headers: { location: 'https://example.com/next' } })
    const safe2 = createSafeFetch({ dnsLookup: publicDns, fetchImpl: fetchLoop, maxRedirects: 2 })
    await expect(safe2('https://example.com/start')).rejects.toMatchObject({ code: 'TOO_MANY_REDIRECTS' })
  })

  it('aborts reading responses larger than maxBytes', async () => {
    const bigChunk = new Uint8Array(64)
    const response = new Response(bigChunk, { status: 200, headers: { 'content-length': '64' } })
    await expect(readSafeResponseBuffer(response, 32)).rejects.toMatchObject({ code: 'RESPONSE_TOO_LARGE', status: 413 })
  })

  it('sanitizes internal redirect paths to prevent open redirects', () => {
    expect(sanitizeInternalRedirectPath('/settings/rules')).toBe('/settings/rules')
    expect(sanitizeInternalRedirectPath('/editor?file=a.ts')).toBe('/editor?file=a.ts')
    expect(sanitizeInternalRedirectPath('https://evil.com/phish')).toBe('/editor')
    expect(sanitizeInternalRedirectPath('//evil.com/phish')).toBe('/editor')
    expect(sanitizeInternalRedirectPath('/\\evil.com')).toBe('/editor')
    expect(sanitizeInternalRedirectPath('/ok\r\nSet-Cookie: bad=1')).toBe('/editor')
  })
})
