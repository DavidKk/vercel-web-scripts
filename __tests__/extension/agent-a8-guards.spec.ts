/**
 * @jest-environment jsdom
 */

import { handleAgentRulesUpsert, normalizeAgentRuleWildcard, validateAgentUserscriptContent } from '@/extension/src/shell/agent-extension-tools'
import { ensureSkillMarkdownFrontmatter } from '@/extension/src/shell/agent-skill-tools'
import { domFind, domGetText } from '@/extension/src/shell/webmcp/page-tools/page-tools-dom'
import { parseModelProfiles, serializeModelProfiles } from '@/shared/agent/model-profiles'
import { detectPrunedL2CapabilityBoundary, hasProfileCredentials, suggestUpgradeByToolTierBoundary } from '@/shared/agent/task-complexity'
import { applySyncedLocale, currentLocale, setLocale } from '@/shared/i18n'
import { filterScriptModulesByUrl } from '@/shared/runtime-script-modules'
import { parseSkillMarkdown } from '@/shared/skills/parser'

describe('Agent Pattern 3 & A8 deterministic runtime guards', () => {
  afterEach(() => {
    localStorage.clear()
    setLocale('auto')
  })

  it('should normalize three-slash URL wildcard typos into valid all-host wildcards', () => {
    expect(normalizeAgentRuleWildcard('*:///*')).toBe('*://*/*')
    expect(normalizeAgentRuleWildcard('https:///*')).toBe('https://*/*')
    expect(normalizeAgentRuleWildcard('http:///watch*')).toBe('http://*/watch*')
    expect(normalizeAgentRuleWildcard('*://*.youtube.com/*')).toBe('*://*.youtube.com/*')
  })

  it('should reject binding a global all-sites wildcard directly to a skill markdown target', async () => {
    const res = await handleAgentRulesUpsert({
      wildcard: '*:///*',
      script: 'video-auto-like-all.skill.md',
    })
    expect(res.ok).toBe(false)
    if (!res.ok) {
      expect(res.error).toContain('Cannot bind a global all-sites wildcard')
      expect(res.error).toContain('ext_scripts_upsert')
    }
  })

  it('should reject non-standard jQuery :contains selectors in generated userscripts', () => {
    const broken = [
      '// ==UserScript==',
      '// @name         Bad Selector',
      '// @version      0.1.0',
      '// @match        *://*/*',
      '// ==/UserScript==',
      'const btns = document.querySelectorAll(\'button:contains("Like")\');',
    ].join('\n')

    const err = validateAgentUserscriptContent(broken)
    expect(err).not.toBeNull()
    expect(err).toContain(':contains')
  })

  it('should reject probe copy-paste calling GME_requestAgent inside a single-domain materialized script while allowing global probes', () => {
    const globalProbe = [
      '// ==UserScript==',
      '// @name         Global Video Probe',
      '// @version      1.0.0',
      '// @match        *://*/*',
      '// ==/UserScript==',
      'if (window.GME_requestAgent) { window.GME_requestAgent({ skill: "video-auto-like", reason: "unadapted" }); }',
    ].join('\n')
    expect(validateAgentUserscriptContent(globalProbe)).toBeNull()

    const copiedIntoSiteAdapter = [
      '// ==UserScript==',
      '// @name         YouTube Auto-Like',
      '// @version      1.0.0',
      '// @match        *://*.youtube.com/*',
      '// ==/UserScript==',
      'if (window.GME_requestAgent) { window.GME_requestAgent({ skillId: "video-auto-like", reason: "unadapted" }); }',
    ].join('\n')
    const err = validateAgentUserscriptContent(copiedIntoSiteAdapter)
    expect(err).not.toBeNull()
    expect(err).toContain('MUST NOT call GME_requestAgent')

    const explicitPattern4 = [
      '// ==UserScript==',
      '// @name         Live Semantic Helper',
      '// @version      1.0.0',
      '// @match        *://*.youtube.com/*',
      '// ==/UserScript==',
      'window.GME_requestAgent({ skill: "semantic-judge", reason: "evaluate", mode: "always_agent" });',
    ].join('\n')
    expect(validateAgentUserscriptContent(explicitPattern4)).toBeNull()
  })

  it('should synthesize valid YAML frontmatter with autoRun ask when skill markdown omits frontmatter', () => {
    const raw = '# Video Auto-Like All Sites Skill\n\nAutomatically materialize 15-minute auto-like adapters on video sites.\n'
    const normalized = ensureSkillMarkdownFrontmatter(raw, 'video-auto-like-all.skill.md')
    expect(normalized.startsWith('---\n')).toBe(true)

    const parsed = parseSkillMarkdown(normalized)
    expect(parsed.name).toBe('video-auto-like-all')
    expect(parsed.description).toContain('Automatically materialize')
    expect(parsed.triggers?.autoRun).toBe('ask')
  })

  it('should expose ariaLabel, ariaPressed, ancestors, and scoped custom-element selectors in domFind and domGetText', () => {
    document.body.innerHTML = `
      <div id="above-the-fold">
        <segmented-like-dislike-button-view-model>
          <like-button-view-model>
            <button aria-label="like this video along with 1,530 other people" aria-pressed="false">1.5K</button>
          </like-button-view-model>
        </segmented-like-dislike-button-view-model>
      </div>
      <div id="comments">
        <ytd-comment-engagement-bar>
          <button id="like-button" aria-label="Like this comment" aria-pressed="false">12</button>
        </ytd-comment-engagement-bar>
        <ytd-comment-engagement-bar>
          <button id="like-button" aria-label="Like this reply" aria-pressed="false">3</button>
        </ytd-comment-engagement-bar>
      </div>
    `

    const found = domFind(document, { text: 'like', visibleOnly: false })
    expect(found.ok).toBe(true)
    expect(found.count).toBe(3)

    const mainBtn = found.matches[0]!
    expect(mainBtn.text).toBe('1.5K')
    expect(mainBtn.ariaLabel).toContain('like this video')
    expect(mainBtn.ariaPressed).toBe('false')
    expect(mainBtn.ancestors).toContain('segmented-like-dislike-button-view-model')
    expect(mainBtn.selector).toBe('segmented-like-dislike-button-view-model like-button-view-model button')

    const commentBtn = found.matches[1]!
    expect(commentBtn.ancestors).toContain('div#comments')
    expect(commentBtn.selector).not.toBe('#like-button')

    const detail = domGetText(document, { selector: mainBtn.selector })
    expect(detail.ok).toBe(true)
    if ('attributes' in detail && detail.attributes) {
      expect(detail.attributes['aria-pressed']).toBe('false')
    }
  })

  it('should apply extension-synced locale in memory without writing to page localStorage', () => {
    localStorage.removeItem('vws.localePref')
    applySyncedLocale('zh')
    expect(currentLocale()).toBe('zh')
    expect(localStorage.getItem('vws.localePref')).toBeNull()
  })

  it('should reject hyphenated HTMLElement.dataset keys that throw DOMStringMap SyntaxError at runtime', () => {
    const directHyphen = 'document.documentElement.dataset["video-auto-like-probed"] = "1";'
    expect(validateAgentUserscriptContent(directHyphen)).toContain('camelCase')

    const constHyphen = 'const MARKER = "video-auto-like-probed";\ndocument.documentElement.dataset[MARKER] = "1";'
    expect(validateAgentUserscriptContent(constHyphen)).toContain('camelCase')
  })

  it('should order domain-specific script modules ahead of global all-sites probe modules regardless of filename sort order', () => {
    const catalog = [
      {
        file: 'video-auto-like-probe.ts',
        match: ['*://*/*'],
        track: 'stable' as const,
        url: '/static/probe.js',
        hash: { algorithm: 'sha1' as const, value: 'aaa' },
      },
      {
        file: 'youtube-auto-like.ts',
        match: ['*://*.youtube.com/*'],
        track: 'stable' as const,
        url: '/static/yt.js',
        hash: { algorithm: 'sha1' as const, value: 'bbb' },
      },
    ]
    const rules = [
      { script: 'video-auto-like-probe.ts', wildcard: '*://*/*', targetType: 'script' as const },
      { script: 'youtube-auto-like.ts', wildcard: '*://*.youtube.com/*', targetType: 'script' as const },
    ]
    const ordered = filterScriptModulesByUrl(catalog, 'https://www.youtube.com/watch?v=dxgZuw1qMIY', rules)
    expect(ordered.map((m) => m.file)).toEqual(['youtube-auto-like.ts', 'video-auto-like-probe.ts'])
  })

  it('should suggest L1-to-L2 model upgrade only when BM25 capability retrieval ranks an L2-only tool at #1', () => {
    const candidates = [
      { id: 'nano', provider: 'browser-ai', model: 'gemini-nano', label: 'Browser AI · Gemini Nano', hasCredentials: true },
      { id: 'free', provider: 'openai', model: 'nemotron-3.5-super-vl', label: 'Free · nemotron-3.5-super-vl', hasCredentials: true },
    ]

    // Complex A8 script + skill authoring hits L2 tools (ext_scripts_upsert / ext_skills_upsert / ext_rules_upsert)
    const a8Prompt = '生成全局播放监听探针脚本 + 配套 Skill + 站点专属脚本，并绑定规则'
    expect(detectPrunedL2CapabilityBoundary(a8Prompt).length).toBeGreaterThan(0)
    const upgrade = suggestUpgradeByToolTierBoundary({
      prompt: a8Prompt,
      currentProvider: 'browser-ai',
      candidates,
    })
    expect(upgrade).not.toBeNull()
    expect(upgrade?.targetModel.id).toBe('free')
    expect(upgrade?.assessment.level).toBe('complex')

    // Already on L2 model -> no upgrade prompt
    expect(
      suggestUpgradeByToolTierBoundary({
        prompt: a8Prompt,
        currentProvider: 'openai',
        candidates,
      })
    ).toBeNull()

    // L1 baseline prompts (theme switch, list scripts, open rules page) rank L1 tools at #1 -> no upgrade prompt
    expect(suggestUpgradeByToolTierBoundary({ prompt: '切换到深色模式', currentProvider: 'browser-ai', candidates })).toBeNull()
    expect(suggestUpgradeByToolTierBoundary({ prompt: '列出我现在的脚本', currentProvider: 'browser-ai', candidates })).toBeNull()
    expect(suggestUpgradeByToolTierBoundary({ prompt: '打开规则页面', currentProvider: 'browser-ai', candidates })).toBeNull()
  })

  it('should preserve vault-sanitized hasApiKey flag across parseModelProfiles and serializeModelProfiles', () => {
    const sanitizedJson = JSON.stringify({
      activeProfileId: 'nano',
      profiles: [
        { id: 'nano', name: 'Browser AI', config: { provider: 'browser-ai', model: 'gemini-nano' } },
        { id: 'free', name: 'Free', config: { provider: 'gpt', model: 'nemotron-3.5-super-vl', hasApiKey: true } },
      ],
    })
    const parsed = parseModelProfiles(sanitizedJson)
    const freeProfile = parsed.profiles.find((p) => p.id === 'free')
    expect(freeProfile?.config.hasApiKey).toBe(true)
    expect(hasProfileCredentials(freeProfile?.config)).toBe(true)

    const roundTripped = parseModelProfiles(serializeModelProfiles(parsed))
    expect(roundTripped.profiles.find((p) => p.id === 'free')?.config.hasApiKey).toBe(true)
  })
})
