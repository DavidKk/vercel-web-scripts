/**
 * Unit tests for generic "Script -> Wake Agent" contract and pure guards.
 */

import {
  appendProbeNoteBounded,
  DEFAULT_WAKE_COOLDOWN_MS,
  evaluateWakeCooldown,
  MAX_PROBE_NOTES,
  MAX_WAKE_COOLDOWN_MS,
  MIN_WAKE_COOLDOWN_MS,
  normalizeWakeCooldownMs,
  normalizeWakeKey,
  resolveWakeContextPayload,
  resolveWakeModelDecision,
  resolveWakeSkillRef,
  sanitizeWakePayload,
} from '@/shared/agent/agent-wake'

describe('shared/agent/agent-wake', () => {
  it('should resolve skillId/skillName and data/payload aliases when probe scripts pass LLM-generated fields', () => {
    expect(resolveWakeSkillRef({ skillId: 'video-auto-like-adapter' })).toBe('video-auto-like-adapter')
    expect(resolveWakeSkillRef({ skillName: 'video-auto-like.skill.md' })).toBe('video-auto-like.skill.md')
    expect(normalizeWakeKey({ skillId: 'video-auto-like-adapter' }, 'www.youtube.com')).toBe('video-auto-like-adapter:www.youtube.com')
    expect(resolveWakeContextPayload({ data: { videoDuration: 1200 } })).toEqual({ videoDuration: 1200 })
    expect(resolveWakeContextPayload({ payload: { hasLikeButton: true } })).toEqual({ hasLikeButton: true })
  })
  it('normalizes wake keys and clamps cooldown bounds', () => {
    expect(normalizeWakeKey({ skill: 'video-auto-like' }, 'YouTube.com')).toBe('video-auto-like:youtube.com')
    expect(normalizeWakeKey({ key: 'custom:1' }, 'example.com')).toBe('custom:1')
    expect(normalizeWakeCooldownMs(undefined)).toBe(DEFAULT_WAKE_COOLDOWN_MS)
    expect(normalizeWakeCooldownMs(100)).toBe(MIN_WAKE_COOLDOWN_MS)
    expect(normalizeWakeCooldownMs(999_999_999)).toBe(MAX_WAKE_COOLDOWN_MS)
  })

  it('evaluates cooldown windows accurately', () => {
    expect(evaluateWakeCooldown(undefined, 10_000, 5_000)).toEqual({ allowed: true, retryAfterMs: 0 })
    expect(evaluateWakeCooldown(8_000, 10_000, 5_000)).toEqual({ allowed: false, retryAfterMs: 3_000 })
    expect(evaluateWakeCooldown(5_000, 10_000, 5_000)).toEqual({ allowed: true, retryAfterMs: 0 })
  })

  it('redacts secrets and caps oversized wake payloads', () => {
    const clean = sanitizeWakePayload({
      hasCanvas: true,
      apiKey: 'sk-should-not-leak-123456',
      note: 'leaked Bearer supersecret_token_999',
    })
    expect(clean).toEqual({
      hasCanvas: true,
      apiKey: '[MASKED_CREDENTIAL]',
      note: 'leaked Bearer [MASKED_TOKEN]',
    })

    const huge = sanitizeWakePayload({ blob: 'x'.repeat(8000), a: 'y'.repeat(400), b: 'z'.repeat(400) })
    expect(huge).toBeDefined()
    expect(JSON.stringify(huge)).not.toContain('should-not-leak')
  })

  it('deduplicates rapid identical probe notes and enforces ring buffer cap', () => {
    const first = appendProbeNoteBounded([], { id: '1', host: 'example.com', reason: 'no_video_element', script: 'probe.ts', ts: 1000 })
    const dup = appendProbeNoteBounded(first, { id: '2', host: 'example.com', reason: 'no_video_element', script: 'probe.ts', ts: 5000 })
    expect(dup).toHaveLength(1)
    expect(dup[0].id).toBe('2')

    const different = appendProbeNoteBounded(dup, { id: '3', host: 'example.com', reason: 'canvas_detected', script: 'probe.ts', ts: 6000 })
    expect(different).toHaveLength(2)

    let many = different
    for (let i = 0; i < MAX_PROBE_NOTES + 15; i++) {
      many = appendProbeNoteBounded(many, { id: `n${i}`, host: `h${i}.com`, reason: 'no_video', ts: 100_000 + i })
    }
    expect(many).toHaveLength(MAX_PROBE_NOTES)
  })

  it('resolves model tier preference with large-first fallback and explicit notices', () => {
    expect(resolveWakeModelDecision({ requireLarge: true, largeModelLabel: 'DeepSeek · deepseek-chat' })).toEqual({
      allowed: true,
      requestedTier: 'large',
      actualTier: 'large',
      actualModel: 'DeepSeek · deepseek-chat',
      fallbackUsed: false,
    })

    const fallback = resolveWakeModelDecision({ requireLarge: true, largeModelLabel: null, smallModelLabel: 'Gemini Nano' })
    expect(fallback).toMatchObject({
      allowed: true,
      requestedTier: 'large',
      actualTier: 'small',
      actualModel: 'Gemini Nano',
      fallbackUsed: true,
    })
    expect(fallback.notice).toContain('fell back')

    const strict = resolveWakeModelDecision({ requireLarge: true, allowFallback: false, largeModelLabel: null })
    expect(strict.allowed).toBe(false)
    expect(strict.fallbackUsed).toBe(false)
  })
})
