import {
  extractHttpHostname,
  isCloudflareChallengeRtTkUrl,
  isShellEnabledForTabState,
  isUrlDisabledByDomainList,
  matchesDisabledDomainPattern,
  normalizeDisabledDomainPattern,
  normalizeDisabledDomainsList,
} from '@ext/shared/extension-storage/shell-master-switch-pure'

describe('shell master switch pure', () => {
  it('should treat missing global enable as off for all tabs', () => {
    expect(isShellEnabledForTabState(false, [], 1)).toBe(false)
    expect(isShellEnabledForTabState(false, [2], 1)).toBe(false)
  })

  it('should allow tabs when global is on and tab is not disabled', () => {
    expect(isShellEnabledForTabState(true, [], 42)).toBe(true)
    expect(isShellEnabledForTabState(true, [7, 8], 42)).toBe(true)
  })

  it('should block disabled tabs even when global is on', () => {
    expect(isShellEnabledForTabState(true, [42], 42)).toBe(false)
  })

  it('should block tabs whose url matches disabled domains list', () => {
    expect(isShellEnabledForTabState(true, [], 42, 'https://bank.com/login', ['bank.com'])).toBe(false)
    expect(isShellEnabledForTabState(true, [], 42, 'https://sub.bank.com/login', ['*.bank.com'])).toBe(false)
    expect(isShellEnabledForTabState(true, [], 42, 'https://docs.google.com/', ['mail.google.com'])).toBe(true)
  })

  it('should extract lowercase hostnames from http and https urls only', () => {
    expect(extractHttpHostname('https://Mail.Google.com:8443/mail/u/0/#inbox')).toBe('mail.google.com')
    expect(extractHttpHostname('http://localhost:7272/editor')).toBe('localhost')
    expect(extractHttpHostname('chrome://extensions')).toBeNull()
    expect(extractHttpHostname('not-a-url')).toBeNull()
  })

  it('should normalize domain patterns from hosts, wildcards, and full urls', () => {
    expect(normalizeDisabledDomainPattern('  Mail.Google.com. ')).toBe('mail.google.com')
    expect(normalizeDisabledDomainPattern('https://app.example.com:8080/path?x=1')).toBe('app.example.com')
    expect(normalizeDisabledDomainPattern('*.BANK.com/')).toBe('*.bank.com')
    expect(normalizeDisabledDomainPattern('example.com:3000/foo')).toBe('example.com')
    expect(normalizeDisabledDomainPattern('   ')).toBeNull()
    expect(normalizeDisabledDomainPattern('bad host name')).toBeNull()
  })

  it('should deduplicate and normalize delimited domain lists', () => {
    expect(normalizeDisabledDomainsList('Bank.com, *.example.com\nbank.com，https://foo.bar/baz')).toEqual(['bank.com', '*.example.com', 'foo.bar'])
    expect(normalizeDisabledDomainsList(['A.com', 'a.com', '', '*.B.com'])).toEqual(['a.com', '*.b.com'])
    expect(normalizeDisabledDomainsList(null)).toEqual([])
  })

  it('should match exact hosts strictly and wildcards across base and subdomains', () => {
    expect(matchesDisabledDomainPattern('mail.google.com', 'mail.google.com')).toBe(true)
    expect(matchesDisabledDomainPattern('docs.google.com', 'mail.google.com')).toBe(false)
    expect(matchesDisabledDomainPattern('sub.mail.google.com', 'mail.google.com')).toBe(false)
    expect(matchesDisabledDomainPattern('bank.com', '*.bank.com')).toBe(true)
    expect(matchesDisabledDomainPattern('online.bank.com', '*.bank.com')).toBe(true)
    expect(matchesDisabledDomainPattern('mybank.com', '*.bank.com')).toBe(false)
  })

  it('should evaluate excluded urls safely', () => {
    expect(isUrlDisabledByDomainList('https://online.bank.com/', ['*.bank.com'])).toBe(true)
    expect(isUrlDisabledByDomainList('https://example.com/', ['*.bank.com'])).toBe(false)
    expect(isUrlDisabledByDomainList('chrome://settings', ['*.bank.com'])).toBe(false)
    expect(isUrlDisabledByDomainList('https://bank.com/', [])).toBe(false)
  })

  it('should detect cloudflare challenge urls with __cf_chl_rt_tk', () => {
    expect(isCloudflareChallengeRtTkUrl('https://example.com/?__cf_chl_rt_tk=abc')).toBe(true)
    expect(isCloudflareChallengeRtTkUrl('https://example.com/path?foo=1&__cf_chl_rt_tk=xyz#hash')).toBe(true)
    expect(isCloudflareChallengeRtTkUrl('https://example.com/?__cf_chl_rt_tk')).toBe(true)
  })

  it('should ignore urls without __cf_chl_rt_tk', () => {
    expect(isCloudflareChallengeRtTkUrl('https://example.com/')).toBe(false)
    expect(isCloudflareChallengeRtTkUrl('https://example.com/?foo=__cf_chl_rt_tk')).toBe(false)
    expect(isCloudflareChallengeRtTkUrl('https://example.com/?__cf_chl_tk=tok')).toBe(false)
    expect(isCloudflareChallengeRtTkUrl('')).toBe(false)
  })
})
