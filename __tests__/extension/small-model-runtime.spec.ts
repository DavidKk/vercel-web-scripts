import { evaluateSiteAdapterRulesForUrl } from '@ext/shell/site-adapter-check'
import { selectScriptJudgmentModel } from '@ext/shell/small-model-executor'
import type { ModelChannelStore } from '@shared/agent/types'

function buildStoreWithSingleLargeModel(): ModelChannelStore {
  return {
    activeProfileId: 'large-1',
    profiles: [
      {
        id: 'nano-default',
        name: 'Browser AI',
        config: {
          provider: 'browser-ai',
          model: 'gemini-nano',
        },
      },
      {
        id: 'large-1',
        name: 'Main Flagship',
        config: {
          provider: 'deepseek',
          model: 'deepseek-reasoner',
          apiKey: 'sk-test-key',
          isSmallModel: false,
        },
      },
    ],
  }
}

describe('small-model-runtime router and site-adapter rule check', () => {
  it('should prioritize explicitly tagged isSmallModel channels over active large models', () => {
    const base = buildStoreWithSingleLargeModel()
    const store: ModelChannelStore = {
      ...base,
      profiles: [
        ...base.profiles,
        {
          id: 'free-small',
          name: 'Free Small VL',
          config: {
            provider: 'magpie',
            model: 'cline/cline-free/nemotron-3.5-super-vl',
            baseUrl: 'http://127.0.0.1:3425/v1',
            isSmallModel: true,
          },
        },
      ],
    }

    const decision = selectScriptJudgmentModel({
      store,
      policy: 'small_auto_large_confirm',
      hasImage: true,
      onDeviceAiAvailable: false,
    })

    expect(decision.kind).toBe('selected')
    if (decision.kind === 'selected') {
      expect(decision.profile.id).toBe('free-small')
      expect(decision.usedTier).toBe('small')
    }
  })

  it('should skip precheck and request user confirmation when no small model is ready under small_auto_large_confirm', () => {
    const store = buildStoreWithSingleLargeModel()
    const decision = selectScriptJudgmentModel({
      store,
      policy: 'small_auto_large_confirm',
      hasImage: false,
      onDeviceAiAvailable: false,
    })

    expect(decision).toEqual({
      kind: 'skip_for_confirm',
      errorCode: 'CONFIRM_REQUIRED',
      reason: expect.any(String),
    })
  })

  it('should fall back from small to active large model when policy is auto_small_to_large', () => {
    const store = buildStoreWithSingleLargeModel()
    const decision = selectScriptJudgmentModel({
      store,
      policy: 'auto_small_to_large',
      hasImage: false,
      onDeviceAiAvailable: false,
    })

    expect(decision.kind).toBe('selected')
    if (decision.kind === 'selected') {
      expect(decision.profile.id).toBe('large-1')
      expect(decision.usedTier).toBe('large')
    }
  })

  it('should skip precheck for confirm when active model is a single cloud large model even if Chrome built-in Nano exists untagged', () => {
    const store = buildStoreWithSingleLargeModel()
    const decision = selectScriptJudgmentModel({
      store,
      policy: 'small_auto_large_confirm',
      hasImage: false,
      onDeviceAiAvailable: true,
    })

    expect(decision.kind).toBe('skip_for_confirm')
  })

  it('should use on-device Nano for text-only tasks when Nano is explicitly tagged isSmallModel or active and ready', () => {
    const base = buildStoreWithSingleLargeModel()
    const store: ModelChannelStore = {
      ...base,
      profiles: base.profiles.map((p) => (p.config.provider === 'browser-ai' ? { ...p, config: { ...p.config, isSmallModel: true } } : p)),
    }
    const decision = selectScriptJudgmentModel({
      store,
      policy: 'small_auto_large_confirm',
      hasImage: false,
      onDeviceAiAvailable: true,
    })

    expect(decision.kind).toBe('selected')
    if (decision.kind === 'selected') {
      expect(decision.profile.config.provider).toBe('browser-ai')
      expect(decision.usedTier).toBe('small')
    }
  })

  it('should always require confirmation when policy is confirm_or_manual even if a small model exists', () => {
    const store = buildStoreWithSingleLargeModel()
    const decision = selectScriptJudgmentModel({
      store,
      policy: 'confirm_or_manual',
      hasImage: false,
      onDeviceAiAvailable: true,
    })
    expect(decision.kind).toBe('skip_for_confirm')
  })

  it('should detect existing enabled site-specific scripts while ignoring global *://*/* probes and disabled scripts', () => {
    const rules = [
      { wildcard: '*://*/*', script: 'video-auto-like-probe.ts', enabled: true, targetType: 'script' as const },
      {
        wildcard: 'https://www.bilibili.com/video/*',
        script: 'bilibili-auto-like.ts',
        enabled: true,
        targetType: 'script' as const,
      },
      { wildcard: '*://*.youtube.com/*', script: 'youtube-auto-like.ts', enabled: true, targetType: 'script' as const },
      {
        wildcard: 'https://www.bilibili.com/video/*',
        script: 'video-auto-like.skill.md',
        enabled: true,
        targetType: 'skill' as const,
      },
    ]

    const adaptedOnBili = evaluateSiteAdapterRulesForUrl({
      tabUrl: 'https://www.bilibili.com/video/BV1L3UGzPEMa/?spm_id_from=333.1007',
      rules,
      isScriptEnabled: () => true,
      excludeFiles: ['video-auto-like-probe.ts'],
    })
    expect(adaptedOnBili).toEqual({ ok: true, adapted: true, matchedCount: 1 })

    const unadaptedWhenDisabled = evaluateSiteAdapterRulesForUrl({
      tabUrl: 'https://www.bilibili.com/video/BV1L3UGzPEMa/',
      rules,
      isScriptEnabled: (file) => file !== 'bilibili-auto-like.ts',
      excludeFiles: ['video-auto-like-probe.ts'],
    })
    expect(unadaptedWhenDisabled).toEqual({ ok: true, adapted: false, matchedCount: 0 })

    const unadaptedOnNewSite = evaluateSiteAdapterRulesForUrl({
      tabUrl: 'https://vimeo.com/123456789',
      rules,
      isScriptEnabled: () => true,
      excludeFiles: ['video-auto-like-probe.ts'],
    })
    expect(unadaptedOnNewSite).toEqual({ ok: true, adapted: false, matchedCount: 0 })

    // Unrelated scripts on the same domain (e.g. `bilibili-auto-full-screen.ts`) must NOT block `video-auto-like`
    const unrelatedRulesOnly = [
      {
        wildcard: 'https://www.bilibili.com/video/*',
        script: 'bilibili-auto-full-screen.ts',
        enabled: true,
        targetType: 'script' as const,
      },
    ]
    const notBlockedByUnrelatedScript = evaluateSiteAdapterRulesForUrl({
      tabUrl: 'https://www.bilibili.com/video/BV1L3UGzPEMa/',
      rules: unrelatedRulesOnly,
      isScriptEnabled: () => true,
      capabilityKey: 'video-auto-like',
    })
    expect(notBlockedByUnrelatedScript).toEqual({ ok: true, adapted: false, matchedCount: 0 })
  })
})
