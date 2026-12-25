import {
  buildCapabilityProbeFilename,
  buildCapabilitySkillFilename,
  buildMaterializedAdapterFilename,
  normalizeCapabilitySiteDomain,
  normalizeCapabilitySlug,
  parseFilenameProvenance,
  parseUserscriptProvenanceHeaders,
  resolveScriptProvenance,
  stampUserscriptProvenanceHeaders,
} from '@shared/capabilities/capability-metadata'

describe('capability-metadata provenance parsing and stamping', () => {
  it('should normalize capability slugs and site domains consistently', () => {
    expect(normalizeCapabilitySlug('remote:abc:video-auto-like.skill.md')).toBe('video-auto-like')
    expect(normalizeCapabilitySlug('/video-auto-like')).toBe('video-auto-like')
    expect(normalizeCapabilitySiteDomain('https://www.acfun.cn/v/ac48655326')).toBe('acfun.cn')
    expect(normalizeCapabilitySiteDomain('*://*.youtube.com/*')).toBe('youtube.com')
  })

  it('should generate canonical filenames for skills, probes, and dynamic site adapters', () => {
    expect(buildCapabilitySkillFilename('video-auto-like')).toBe('video-auto-like.skill.md')
    expect(buildCapabilityProbeFilename('video-auto-like')).toBe('video-auto-like.probe.ts')
    expect(buildMaterializedAdapterFilename('video-auto-like', 'https://www.acfun.cn/v/1')).toBe('video-auto-like.dyn.acfun.cn.ts')
  })

  it('should extract provenance from canonical filenames while keeping user standalone scripts independent', () => {
    expect(parseFilenameProvenance('video-auto-like.probe.ts')).toEqual({
      capabilityId: 'video-auto-like',
      skillFile: 'video-auto-like.skill.md',
      role: 'probe',
    })
    expect(parseFilenameProvenance('video-auto-like.dyn.acfun.cn.ts')).toEqual({
      capabilityId: 'video-auto-like',
      skillFile: 'video-auto-like.skill.md',
      role: 'materialized',
      site: 'acfun.cn',
    })
    // User-authored standalone scripts like `douyin-auto-like.ts` must never be misclassified as dynamic
    expect(
      resolveScriptProvenance({
        filename: 'douyin-auto-like.ts',
        knownCapabilitySlugs: new Set(['video-auto-like']),
      })
    ).toEqual({
      capabilityId: null,
      skillFile: null,
      role: 'standalone',
    })
  })

  it('should deterministically stamp and re-parse provenance headers inside Userscript blocks', () => {
    const raw = [
      '// ==UserScript==',
      '// @name         AcFun Auto Like',
      '// @version      1.0.0',
      '// @match        *://*.acfun.cn/*',
      '// ==/UserScript==',
      '',
      'console.log("ok")',
    ].join('\n')

    const stamped = stampUserscriptProvenanceHeaders(raw, {
      skillFile: 'video-auto-like',
      role: 'materialized',
      source: 'wake:video-auto-like.probe.ts',
      site: 'www.acfun.cn',
    })

    expect(stamped).toContain('// @skill        video-auto-like.skill.md')
    expect(stamped).toContain('// @magky-role   materialized')
    expect(stamped).toContain('// @magky-source wake:video-auto-like.probe.ts')
    expect(stamped).toContain('// @magky-site   acfun.cn')

    const parsed = parseUserscriptProvenanceHeaders(stamped)
    expect(parsed).toEqual({
      capabilityId: 'video-auto-like',
      skillFile: 'video-auto-like.skill.md',
      role: 'materialized',
      source: 'wake:video-auto-like.probe.ts',
      site: 'acfun.cn',
    })
  })
})
