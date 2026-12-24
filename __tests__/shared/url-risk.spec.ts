import { classifyExtensionOutboundUrl, isDevelopModeAllowlistedHost, isTrustedPresetRuntimeServiceUrl, stripSensitiveHeadersForCrossOrigin } from '@shared/security/url-risk'

describe('classifyExtensionOutboundUrl', () => {
  it('allows normal external public URLs', () => {
    const result = classifyExtensionOutboundUrl('https://api.example.com/v1/items', { tabUrl: 'https://app.other.com/page' })
    expect(result.kind).toBe('public')
    expect(result.isLocalOrPrivate).toBe(false)
    expect(result.requiresStrictConfirm).toBe(false)
    expect(result.blockPersistentAllow).toBe(false)
  })

  it('classifies same-origin requests relative to the active tab', () => {
    const result = classifyExtensionOutboundUrl('https://app.example.com/api/me', { tabUrl: 'https://app.example.com/dashboard' })
    expect(result.kind).toBe('same-origin')
    expect(result.requiresStrictConfirm).toBe(true)
    expect(result.blockPersistentAllow).toBe(false)
  })

  it('detects canonical and non-canonical loopback addresses', () => {
    const urls = [
      'http://localhost:3000/secret',
      'http://sub.localhost/api',
      'http://127.0.0.1:8080/health',
      'http://127.1/admin',
      'http://0x7f000001/status',
      'http://0177.0.0.1/status',
      'http://2130706433/status',
      'http://[::1]:7272/api',
      'http://[::ffff:127.0.0.1]:8080/api',
    ]
    for (const url of urls) {
      const result = classifyExtensionOutboundUrl(url)
      expect(result.kind).toBe('loopback')
      expect(result.isLocalOrPrivate).toBe(true)
      expect(result.requiresStrictConfirm).toBe(true)
      expect(result.blockPersistentAllow).toBe(true)
    }
  })

  it('detects private LAN and IPv6 ULA/link-local addresses', () => {
    const urls = [
      'http://10.0.0.5/internal',
      'http://172.16.1.20/api',
      'http://192.168.1.1/',
      'http://100.64.0.10/meta',
      'http://[fc00::1]/api',
      'http://[fd12:3456::1]/api',
      'http://[fe80::1]/api',
    ]
    for (const url of urls) {
      const result = classifyExtensionOutboundUrl(url)
      expect(result.kind).toBe('private')
      expect(result.isLocalOrPrivate).toBe(true)
      expect(result.blockPersistentAllow).toBe(true)
    }
  })

  it('upgrades redirected loopback/private targets to redirect-local', () => {
    const result = classifyExtensionOutboundUrl('http://127.0.0.1:9000/dump', {
      isRedirect: true,
      redirectFromHost: 'evil.example.com',
    })
    expect(result.kind).toBe('redirect-local')
    expect(result.redirectFromHost).toBe('evil.example.com')
    expect(result.isLocalOrPrivate).toBe(true)
    expect(result.blockPersistentAllow).toBe(true)
  })

  it('always blocks dangerous schemes, userinfo, and cloud metadata addresses', () => {
    const urls = [
      'file:///etc/passwd',
      'chrome://settings',
      'chrome-extension://abcdef/manifest.json',
      'data:text/html,<script>alert(1)</script>',
      'https://user:pass@api.example.com/data',
      'http://169.254.169.254/latest/meta-data/',
      'http://metadata.google.internal/computeMetadata/v1/',
      'http://0.0.0.0:8080/',
      'http://[fd00:ec2::254]/latest/meta-data/',
    ]
    for (const url of urls) {
      const result = classifyExtensionOutboundUrl(url)
      expect(result.kind).toBe('always-blocked')
    }
  })

  it('strips sensitive auth/cookie headers on cross-origin redirects only', () => {
    const headers = {
      Authorization: 'Bearer secret',
      Cookie: 'sid=123',
      'Proxy-Authorization': 'Basic abc',
      Accept: 'application/json',
    }
    expect(stripSensitiveHeadersForCrossOrigin(headers, 'https://a.example.com/1', 'https://a.example.com/2')).toEqual(headers)
    expect(stripSensitiveHeadersForCrossOrigin(headers, 'https://a.example.com/1', 'https://b.example.com/2')).toEqual({
      Accept: 'application/json',
    })
  })
})

describe('isTrustedPresetRuntimeServiceUrl', () => {
  const key = '701d358ddd5420fb9d99a1e7a439b3e6082cf21c61d3dd69b8afd1d15bb63b0c'
  const services = [
    {
      baseUrl: 'http://localhost:7272',
      scriptKey: key,
      enabled: true,
      developMode: true,
    },
    {
      baseUrl: 'http://192.168.1.20:7272/magky',
      scriptKey: 'lan-key',
      enabled: false,
      developMode: false,
    },
  ]

  it('allows rule, static bundle, optional UI, and dev compile endpoints on an enabled configured service', () => {
    expect(isTrustedPresetRuntimeServiceUrl(`http://localhost:7272/api/tampermonkey/${key}/rule`, 'GET', services)).toBe(true)
    expect(isTrustedPresetRuntimeServiceUrl(`http://localhost:7272/static/${key}/tampermonkey-remote.js`, 'GET', services)).toBe(true)
    expect(isTrustedPresetRuntimeServiceUrl(`http://localhost:7272/static/${key}/400be474bf840145c50aa4e11f382440ed891806/tampermonkey-remote.js`, 'GET', services)).toBe(true)
    expect(isTrustedPresetRuntimeServiceUrl(`http://localhost:7272/static/${key}/module-manifest.json`, 'GET', services)).toBe(true)
    expect(isTrustedPresetRuntimeServiceUrl(`http://localhost:7272/static/${key}/__pending__/preset-ui.js`, 'GET', services)).toBe(true)
    expect(isTrustedPresetRuntimeServiceUrl(`http://localhost:7272/static/${key}/tampermonkey.user.js`, 'HEAD', services)).toBe(true)
    expect(isTrustedPresetRuntimeServiceUrl('http://localhost:7272/tampermonkey/compile', 'POST', services)).toBe(true)
  })

  it('rejects non-runtime paths, mismatched script keys, disabled services, and other localhost ports', () => {
    expect(isTrustedPresetRuntimeServiceUrl('http://localhost:7272/api/curl', 'POST', services)).toBe(false)
    expect(isTrustedPresetRuntimeServiceUrl('http://localhost:7272/api/admin/models', 'GET', services)).toBe(false)
    expect(isTrustedPresetRuntimeServiceUrl('http://localhost:7272/api/tampermonkey/other-key/rule', 'GET', services)).toBe(false)
    expect(isTrustedPresetRuntimeServiceUrl(`http://localhost:7272/api/tampermonkey/${key}/rule`, 'POST', services)).toBe(false)
    expect(isTrustedPresetRuntimeServiceUrl('http://192.168.1.20:7272/magky/api/tampermonkey/lan-key/rule', 'GET', services)).toBe(false)
    expect(isTrustedPresetRuntimeServiceUrl(`http://localhost:11434/static/${key}/preset-ui.js`, 'GET', services)).toBe(false)
    expect(isTrustedPresetRuntimeServiceUrl(`http://user:pass@localhost:7272/static/${key}/preset-ui.js`, 'GET', services)).toBe(false)
  })
})

describe('isDevelopModeAllowlistedHost', () => {
  const devServices = [
    {
      baseUrl: 'http://localhost:7272',
      scriptKey: 'dev-key',
      enabled: true,
      developMode: true,
    },
    {
      baseUrl: 'http://127.0.0.1:7373',
      scriptKey: 'custom-dev-key',
      enabled: true,
      developMode: true,
    },
  ]

  it('allows :7272 loopback hosts and enabled developMode service hosts without prompting in local dev builds', () => {
    expect(isDevelopModeAllowlistedHost('localhost:7272', devServices, { isLocalDevBuild: true })).toBe(true)
    expect(isDevelopModeAllowlistedHost('127.0.0.1:7272', devServices, { isLocalDevBuild: true })).toBe(true)
    expect(isDevelopModeAllowlistedHost('[::1]:7272', devServices, { isLocalDevBuild: true })).toBe(true)
    expect(isDevelopModeAllowlistedHost('http://localhost:7272/api/curl', devServices, { isLocalDevBuild: true })).toBe(true)
    expect(isDevelopModeAllowlistedHost('127.0.0.1:7373', devServices, { isLocalDevBuild: true })).toBe(true)
  })

  it('always returns false in production builds even when developMode is enabled on :7272', () => {
    expect(isDevelopModeAllowlistedHost('localhost:7272', devServices, { isLocalDevBuild: false })).toBe(false)
    expect(isDevelopModeAllowlistedHost('127.0.0.1:7272', devServices, { isLocalDevBuild: false })).toBe(false)
    expect(isDevelopModeAllowlistedHost('http://localhost:7272/api/curl', devServices, { isLocalDevBuild: false })).toBe(false)
    expect(isDevelopModeAllowlistedHost('127.0.0.1:7373', devServices, { isLocalDevBuild: false })).toBe(false)
  })

  it('blocks non-dev ports, wildcards, userinfo URLs, and inactive developMode configs', () => {
    expect(isDevelopModeAllowlistedHost('localhost:6379', devServices, { isLocalDevBuild: true })).toBe(false)
    expect(isDevelopModeAllowlistedHost('localhost:11434', devServices, { isLocalDevBuild: true })).toBe(false)
    expect(isDevelopModeAllowlistedHost('*', devServices, { isLocalDevBuild: true })).toBe(false)
    expect(isDevelopModeAllowlistedHost('http://user:pass@localhost:7272/api', devServices, { isLocalDevBuild: true })).toBe(false)
    expect(
      isDevelopModeAllowlistedHost('localhost:7272', [{ baseUrl: 'http://localhost:7272', scriptKey: 'prod-key', enabled: true, developMode: false }], { isLocalDevBuild: true })
    ).toBe(false)
    expect(
      isDevelopModeAllowlistedHost('localhost:7272', [{ baseUrl: 'http://localhost:7272', scriptKey: 'disabled-dev', enabled: false, developMode: true }], {
        isLocalDevBuild: true,
      })
    ).toBe(false)
  })
})
