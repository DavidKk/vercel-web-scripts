import {
  deriveCandidateHostPatternsFromRuntimeUrl,
  doesUrlMatchVaultAllowedHosts,
  isValidVaultSecretKey,
  normalizeAndValidateVaultAllowedHosts,
  normalizeVaultAllowedHostPattern,
} from '@/shared/vault/host-matcher'

describe('Vault Host Matcher & Key Validator', () => {
  it('should validate legal vault secret keys and reject unsafe keys', () => {
    expect(isValidVaultSecretKey('shopline_test_admin')).toBe(true)
    expect(isValidVaultSecretKey('github.pat-2026')).toBe(true)
    expect(isValidVaultSecretKey('')).toBe(false)
    expect(isValidVaultSecretKey('bad key with spaces')).toBe(false)
    expect(isValidVaultSecretKey('../traversal')).toBe(false)
    expect(isValidVaultSecretKey('a'.repeat(65))).toBe(false)
  })

  it('should normalize valid host patterns and reject overly broad wildcards', () => {
    expect(normalizeVaultAllowedHostPattern('*.MyShopline.com')).toBe('*.myshopline.com')
    expect(normalizeVaultAllowedHostPattern('https://gitlab.inshopline.com/users/sign_in')).toBe('gitlab.inshopline.com')
    expect(normalizeVaultAllowedHostPattern('localhost:7272')).toBe('localhost:7272')
    expect(normalizeVaultAllowedHostPattern('*')).toBeNull()
    expect(normalizeVaultAllowedHostPattern('*.com')).toBeNull()
    expect(normalizeVaultAllowedHostPattern('*.localhost')).toBeNull()
    expect(normalizeVaultAllowedHostPattern('*.127.0.0.1')).toBeNull()
  })

  it('should deduplicate and sort allowedHosts while throwing on empty or wildcard arrays', () => {
    expect(normalizeAndValidateVaultAllowedHosts(['gitlab.example.com', '*.myshopline.com', 'GITLAB.example.com'])).toEqual(['*.myshopline.com', 'gitlab.example.com'])
    expect(() => normalizeAndValidateVaultAllowedHosts([])).toThrow()
    expect(() => normalizeAndValidateVaultAllowedHosts(['*'])).toThrow()
  })

  it('should match authorized HTTPS domains and block cross-domain or plain-HTTP public URLs', () => {
    const allowed = ['*.myshopline.com', 'api.internal.example.com', 'localhost:7272']

    expect(doesUrlMatchVaultAllowedHosts('https://admin.myshopline.com/login', allowed)).toBe(true)
    expect(doesUrlMatchVaultAllowedHosts('https://myshopline.com/admin', allowed)).toBe(true)
    expect(doesUrlMatchVaultAllowedHosts('https://api.internal.example.com/v1/orders', allowed)).toBe(true)
    expect(doesUrlMatchVaultAllowedHosts('http://localhost:7272/api/test', allowed)).toBe(true)

    // Block lookalike domains, plain HTTP on public domain, wrong ports, and attacker domains
    expect(doesUrlMatchVaultAllowedHosts('https://evilmyshopline.com/login', allowed)).toBe(false)
    expect(doesUrlMatchVaultAllowedHosts('http://admin.myshopline.com/login', allowed)).toBe(false)
    expect(doesUrlMatchVaultAllowedHosts('http://localhost:8080/api/test', allowed)).toBe(false)
    expect(doesUrlMatchVaultAllowedHosts('https://attacker.com/collect', allowed)).toBe(false)
  })

  it('should derive candidate domain salts strictly from runtime URL without broad TLD wildcards', () => {
    expect(deriveCandidateHostPatternsFromRuntimeUrl('https://admin.myshop.shopline.com/orders')).toEqual([
      'admin.myshop.shopline.com',
      '*.admin.myshop.shopline.com',
      '*.myshop.shopline.com',
      '*.shopline.com',
    ])
    expect(deriveCandidateHostPatternsFromRuntimeUrl('http://localhost:7272/editor')).toEqual(['localhost:7272'])
    // Plain HTTP on public domain yields zero candidate salts
    expect(deriveCandidateHostPatternsFromRuntimeUrl('http://admin.shopline.com/orders')).toEqual([])
  })
})
