import {
  clearLocalLogs,
  getLocalLogRetention,
  getLocalLogStats,
  matchesLogQuery,
  pruneLocalLogs,
  queryLocalLogs,
  recordLocalLog,
  setLocalLogRetention,
} from '@/shared/logging/localLogStore'
import { redactLogMeta, redactLogString } from '@/shared/logging/redact'
import { DAY_MS, DEFAULT_SERVICE_LOG_RETENTION, normalizeLogRetentionConfig, type UnifiedLogEntry } from '@/shared/logging/types'

describe('shared/logging', () => {
  beforeEach(async () => {
    await clearLocalLogs()
    await setLocalLogRetention({ ...DEFAULT_SERVICE_LOG_RETENTION })
  })

  describe('redactLogString & redactLogMeta', () => {
    it('redacts Bearer tokens, sk-* keys, and truncates long strings', () => {
      expect(redactLogString('Authorization: Bearer supersecret_token_value')).toBe('Authorization: Bearer [MASKED_TOKEN]')
      expect(redactLogString('leak sk-abc1234567890xyz end')).toBe('leak [MASKED_API_KEY] end')
      const long = 'x'.repeat(600)
      expect(redactLogString(long)).toContain('…[truncated]')
    })

    it('redacts sensitive object keys and caps meta size', () => {
      const redacted = redactLogMeta({
        apiKey: 'secret-1',
        nested: { authorization: 'Bearer abcdefghij', ok: 'visible' },
      })
      expect(redacted).toEqual({
        apiKey: '[MASKED_CREDENTIAL]',
        nested: { authorization: '[MASKED_CREDENTIAL]', ok: 'visible' },
      })

      const largeMeta: Record<string, string> = {}
      for (let i = 0; i < 12; i++) {
        largeMeta[`field_${i}`] = 'a'.repeat(450)
      }
      const oversized = redactLogMeta(largeMeta)
      expect(oversized?.truncated).toBe(true)
    })
  })

  describe('normalizeLogRetentionConfig', () => {
    it('clamps out-of-range values and keeps 0 as unlimited maxAgeMs', () => {
      expect(normalizeLogRetentionConfig({ maxAgeMs: 0, maxEntries: 50 })).toMatchObject({ maxAgeMs: 0, maxEntries: 100 })
      expect(normalizeLogRetentionConfig({ maxAgeMs: 365 * DAY_MS, maxEntries: 999999 })).toMatchObject({ maxAgeMs: 90 * DAY_MS, maxEntries: 20_000 })
      expect(normalizeLogRetentionConfig(undefined)).toEqual(DEFAULT_SERVICE_LOG_RETENTION)
    })
  })

  describe('matchesLogQuery', () => {
    const sample: UnifiedLogEntry = {
      id: 'log_1',
      domain: 'service',
      level: 'warn',
      module: 'agent-drawer',
      message: 'Tool call timed out',
      createdAt: Date.now(),
      sessionId: 'sess_abc',
      runId: 'run_123',
      traceId: 'trace_xyz',
      meta: { tool: 'mm_nav_goto' },
    }

    it('filters by domain, level, correlation IDs, and keyword', () => {
      expect(matchesLogQuery(sample, { domain: 'service', sessionId: 'sess_abc', runId: 'run_123', traceId: 'trace_xyz', query: 'timed out' })).toBe(true)
      expect(matchesLogQuery(sample, { domain: 'extension' })).toBe(false)
      expect(matchesLogQuery(sample, { levels: ['error'] })).toBe(false)
      expect(matchesLogQuery(sample, { query: 'mm_nav_goto' })).toBe(true)
      expect(matchesLogQuery(sample, { runId: 'run_other' })).toBe(false)
    })
  })

  describe('localLogStore memory fallback', () => {
    it('records, redacts, queries, reports stats, and clears entries', async () => {
      recordLocalLog({
        domain: 'service',
        level: 'info',
        module: 'agent-drawer',
        message: 'Using Bearer my_secret_token_1234',
        sessionId: 'sess_1',
        runId: 'run_1',
        traceId: 'trace_1',
        meta: { apiKey: 'should-hide', action: 'chat' },
      })
      await new Promise((r) => setTimeout(r, 10))

      const rows = await queryLocalLogs({ traceId: 'trace_1' })
      expect(rows).toHaveLength(1)
      expect(rows[0].message).toBe('Using Bearer [MASKED_TOKEN]')
      expect(rows[0].meta).toEqual({ apiKey: '[MASKED_CREDENTIAL]', action: 'chat' })

      const stats = await getLocalLogStats()
      expect(stats.count).toBe(1)

      await clearLocalLogs()
      expect((await getLocalLogStats()).count).toBe(0)
    })

    it('prunes expired entries by maxAgeMs and excess entries by maxEntries', async () => {
      const now = Date.now()
      recordLocalLog({ domain: 'service', level: 'info', module: 'm', message: 'old', createdAt: now - 5 * DAY_MS })
      for (let i = 0; i < 105; i++) {
        recordLocalLog({ domain: 'service', level: 'info', module: 'm', message: `recent-${i}`, createdAt: now - (200 - i) * 10 })
      }
      await new Promise((r) => setTimeout(r, 20))

      const updated = await setLocalLogRetention({ maxAgeMs: 1 * DAY_MS, maxEntries: 500 })
      expect(updated.pruneResult.deletedCount).toBe(1)
      expect(updated.pruneResult.remainingCount).toBe(105)
      expect(await getLocalLogRetention()).toMatchObject({ maxAgeMs: 1 * DAY_MS, maxEntries: 500 })

      const manual = await pruneLocalLogs({ maxAgeMs: 0, maxEntries: 100 })
      expect(manual.deletedCount).toBe(5)
      expect(manual.remainingCount).toBe(100)
      const remaining = await queryLocalLogs()
      expect(remaining[0].message).toBe('recent-104')
    })
  })
})
