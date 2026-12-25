import {
  buildScriptModelCacheKey,
  extractAndValidateModelJson,
  type GME_ModelJsonSchema,
  isGlobalAllSitesPattern,
  isVisionCapableModel,
  normalizeScriptModelPolicy,
  normalizeUrlPathPatternForCache,
  sanitizeScriptModelRequestPayload,
  validateAskModelSchemaSpec,
} from '@shared/agent/small-model-judge'

const SAMPLE_SCHEMA: GME_ModelJsonSchema = {
  type: 'object',
  properties: {
    exists: { type: 'boolean' },
    candidateIndex: { type: 'integer', nullable: true },
    kind: { type: 'string', enum: ['thumb', 'heart', 'like', 'none'] },
    hint: { type: 'string' },
  },
  required: ['exists', 'candidateIndex', 'kind', 'hint'],
}

describe('small-model-judge contract and validators', () => {
  it('should normalize script model invocation policy with safe default fallback', () => {
    expect(normalizeScriptModelPolicy(undefined)).toBe('small_auto_large_confirm')
    expect(normalizeScriptModelPolicy('invalid')).toBe('small_auto_large_confirm')
    expect(normalizeScriptModelPolicy('auto_small_to_large')).toBe('auto_small_to_large')
    expect(normalizeScriptModelPolicy('confirm_or_manual')).toBe('confirm_or_manual')
  })

  it('should classify global all-sites wildcard patterns accurately', () => {
    expect(isGlobalAllSitesPattern('*://*/*')).toBe(true)
    expect(isGlobalAllSitesPattern('*:///*')).toBe(true)
    expect(isGlobalAllSitesPattern('https://*/*')).toBe(true)
    expect(isGlobalAllSitesPattern('*')).toBe(true)
    expect(isGlobalAllSitesPattern('https://www.bilibili.com/video/*')).toBe(false)
    expect(isGlobalAllSitesPattern('*://*.youtube.com/*')).toBe(false)
  })

  it('should detect multimodal vision-capable model identifiers while excluding on-device providers', () => {
    expect(isVisionCapableModel({ provider: 'magpie', model: 'cline/cline-free/nemotron-3.5-super-vl' })).toBe(true)
    expect(isVisionCapableModel({ provider: 'gemini', model: 'gemini-2.5-flash' })).toBe(true)
    expect(isVisionCapableModel({ provider: 'openai', model: 'gpt-4o-mini' })).toBe(true)
    expect(isVisionCapableModel({ provider: 'deepseek', model: 'deepseek-chat' })).toBe(false)
    expect(isVisionCapableModel({ provider: 'browser-ai', model: 'gemini-nano' })).toBe(false)
  })

  it('should normalize dynamic video IDs in URL path patterns without collapsing home feed and detail routes', () => {
    const home = normalizeUrlPathPatternForCache('https://www.bilibili.com/?spm_id_from=333.1007')
    const bv1 = normalizeUrlPathPatternForCache('https://www.bilibili.com/video/BV1L3UGzPEMa/?trackid=123')
    const bv2 = normalizeUrlPathPatternForCache('https://www.bilibili.com/video/BV1xx411c7mD/')
    expect(home).toBe('https://www.bilibili.com/')
    expect(bv1).toBe('https://www.bilibili.com/video/:vid')
    expect(bv2).toBe(bv1)
    expect(home).not.toBe(bv1)

    const keyHome = buildScriptModelCacheKey({
      scriptFile: 'probe.ts',
      pageUrl: 'https://www.bilibili.com/',
      prompt: 'find like',
      serializedInput: '[]',
      hasImage: false,
    })
    const keyDetail = buildScriptModelCacheKey({
      scriptFile: 'probe.ts',
      pageUrl: 'https://www.bilibili.com/video/BV1L3UGzPEMa/',
      prompt: 'find like',
      serializedInput: '[]',
      hasImage: false,
    })
    expect(keyHome).not.toBe(keyDetail)
  })

  it('should redact sensitive tokens and credentials from script-supplied prompt and input payloads', () => {
    const sanitized = sanitizeScriptModelRequestPayload('Check header Authorization: Bearer sk-abcdefghijklmnopqrstuvwxyz123456', {
      cookie: 'SESSDATA=secret_session_value',
      label: '点赞',
    })
    expect(sanitized.cleanPrompt).not.toContain('sk-abcdefghijklmnopqrstuvwxyz123456')
    expect(sanitized.serializedInput).not.toContain('secret_session_value')
    expect(sanitized.serializedInput).toContain('点赞')
  })

  it('should extract JSON across think tags and markdown fences while stripping undeclared properties', () => {
    const raw = `<think>Analyzing controls around video...</think>\n\`\`\`json\n{"exists":true,"candidateIndex":2,"kind":"heart","hint":"red heart svg button","extraNoise":"drop-me"}\n\`\`\``
    const res = extractAndValidateModelJson(raw, SAMPLE_SCHEMA)
    expect(res.ok).toBe(true)
    if (res.ok) {
      expect(res.data).toEqual({
        exists: true,
        candidateIndex: 2,
        kind: 'heart',
        hint: 'red heart svg button',
      })
    }
  })

  it('should reject malformed schema specs and JSON payloads violating enum or required fields', () => {
    expect(validateAskModelSchemaSpec({ type: 'object', properties: {} })).not.toBeNull()
    expect(validateAskModelSchemaSpec(SAMPLE_SCHEMA)).toBeNull()

    const badEnum = extractAndValidateModelJson('{"exists":true,"candidateIndex":null,"kind":"bookmark","hint":"wrong enum"}', SAMPLE_SCHEMA)
    expect(badEnum.ok).toBe(false)

    const missingField = extractAndValidateModelJson('{"exists":false,"candidateIndex":null,"kind":"none"}', SAMPLE_SCHEMA)
    expect(missingField.ok).toBe(false)
  })
})
