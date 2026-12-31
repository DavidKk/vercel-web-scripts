import { resolveRequestOrigin, shouldUseSecureCookie } from '@/services/auth/requestOrigin'

describe('requestOrigin', () => {
  it('should prefer Host header over Docker bind-all 0.0.0.0 listener URL', () => {
    const req = new Request('http://0.0.0.0:7272/api/auth/github/connect', {
      headers: { host: 'localhost:7272' },
    })

    expect(resolveRequestOrigin(req)).toBe('http://localhost:7272')
    expect(shouldUseSecureCookie(req)).toBe(false)
  })

  it('should rewrite 0.0.0.0 fallback to localhost when Host header is absent or bind-all', () => {
    const req = new Request('http://0.0.0.0:7272/api/auth/github/connect')

    expect(resolveRequestOrigin(req)).toBe('http://localhost:7272')
  })

  it('should prefer X-Forwarded-Host and X-Forwarded-Proto behind reverse proxies', () => {
    const req = new Request('http://0.0.0.0:7272/api/auth/github/connect', {
      headers: {
        host: '127.0.0.1:7272',
        'x-forwarded-host': 'magky.example.com, internal.proxy',
        'x-forwarded-proto': 'https, http',
      },
    })

    expect(resolveRequestOrigin(req)).toBe('https://magky.example.com')
    expect(shouldUseSecureCookie(req)).toBe(true)
  })

  it('should ignore malformed forwarded host values and fall back safely', () => {
    const req = new Request('http://0.0.0.0:7272/api/auth/github/connect', {
      headers: {
        'x-forwarded-host': 'evil.com/path?x=1',
        host: '192.168.1.50:7272',
      },
    })

    expect(resolveRequestOrigin(req)).toBe('http://192.168.1.50:7272')
    expect(shouldUseSecureCookie(req)).toBe(false)
  })
})
