/**
 * Unit tests for YGGIT-aligned programmatic secret detection, masking, and content scanning.
 */

import { hasBlockingSecrets, isLikelyGitCommitHash, maskSensitiveTokens, redactSensitiveValue, scanContentForSecrets } from '@/shared/security/secret-rules'

describe('shared/security/secret-rules', () => {
  it('masks Magky tokens, AI/cloud keys, PATs, DB URIs, PEM keys, URL basic auth, and inline assignments', () => {
    const samples: Array<[string, string]> = [
      ['token mm_abcdefghijklmnopqrstuvwxyz1234', '[MASKED_MAGKY_TOKEN]'],
      ['refresh mmr_abcdefghijklmnopqrstuvwxyz1234', '[MASKED_MAGKY_REFRESH]'],
      ['code mmc_abcdefghijklmnopqrstuvwxyz1234', '[MASKED_MAGKY_CODE]'],
      ['key sk-ant-api03-1234567890abcdefghij', '[MASKED_ANTHROPIC_KEY]'],
      ['key sk-proj-1234567890abcdefghij', '[MASKED_API_KEY]'],
      ['gh ghp_1234567890abcdefghij1234567890', '[MASKED_GH_TOKEN]'],
      ['gl glpat-1234567890abcdefghij', '[MASKED_GL_TOKEN]'],
      ['aws AKIA1234567890ABCDEF', '[MASKED_AWS_KEY]'],
      ['google AIzaSyA1234567890abcdefghij', '[MASKED_GOOGLE_KEY]'],
      ['slack xoxb-1234567890-abcdef', '[MASKED_SLACK_TOKEN]'],
      ['db postgres://admin:supersecret@db.internal:5432/app', '[MASKED_DB_URI]'],
      ['url https://alice:s3cr3t@example.com/repo.git', 'https://alice:***@example.com/repo.git'],
      ['Authorization: Bearer abcdef1234567890', 'Authorization: Bearer [MASKED_TOKEN]'],
      ['apiKey = "very_secret_value_123"', 'apiKey = "[MASKED_TOKEN]"'],
      ['密钥 token 是 supersecret999', '密钥 token 是 [MASKED_TOKEN]'],
      ['-----BEGIN RSA PRIVATE KEY-----\nMIIE...\n-----END RSA PRIVATE KEY-----', '[MASKED_PRIVATE_KEY]'],
    ]

    for (const [input, expected] of samples) {
      expect(maskSensitiveTokens(input)).toContain(expected)
    }
  })

  it('does not mask lowercase snake_case mm_* WebMCP tool names or identifiers', () => {
    const names = ['mm_rules_open_create', 'mm_rule_editor_set_fields', 'mm_git_open_create_repo', 'mm_some_future_very_long_tool_name']
    for (const name of names) {
      expect(maskSensitiveTokens(`Call ${name} now`)).toBe(`Call ${name} now`)
    }
    expect(maskSensitiveTokens('mm_abcdefghijklmnopqrstuvwxyz1234')).toBe('[MASKED_MAGKY_TOKEN]')
  })

  it('is idempotent and preserves Git commit hashes and telemetry IDs', () => {
    const hash = 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0'
    expect(isLikelyGitCommitHash(hash)).toBe(true)
    expect(maskSensitiveTokens(`commit ${hash} tr_abc123 run_xyz789 sess_001`)).toBe(`commit ${hash} tr_abc123 run_xyz789 sess_001`)

    const once = maskSensitiveTokens('Authorization: Bearer sk-proj-1234567890abcdef')
    expect(maskSensitiveTokens(once)).toBe(once)
  })

  it('does not redact env references or template expressions', () => {
    const code = 'const apiKey = process.env.OPENAI_API_KEY;\nconst h = { Authorization: `Bearer ${token}` };'
    expect(maskSensitiveTokens(code)).toBe(code)
  })

  it('redacts sensitive object keys while preserving sessionId, runId, traceId, and hasApiKey', () => {
    const result = redactSensitiveValue({
      sessionId: 'sess_123',
      runId: 'run_456',
      traceId: 'tr_789',
      hasApiKey: true,
      apiKey: 'sk-1234567890abcdef',
      accessToken: 'raw-access',
      refreshToken: 'mmr_abcdefghijklmnopqrstuvwxyz1234',
      note: 'leaked mm_abcdefghijklmnopqrstuvwxyz1234',
    })

    expect(result).toEqual({
      sessionId: 'sess_123',
      runId: 'run_456',
      traceId: 'tr_789',
      hasApiKey: true,
      apiKey: '[MASKED_CREDENTIAL]',
      accessToken: '[MASKED_CREDENTIAL]',
      refreshToken: '[MASKED_CREDENTIAL]',
      note: 'leaked [MASKED_MAGKY_TOKEN]',
    })
  })

  it('scans content for blocking secrets without returning the secret value', () => {
    const secret = 'ghp_1234567890abcdefghij1234567890'
    const findings = scanContentForSecrets('helper.user.js', `const tok = "${secret}"\n`)
    expect(hasBlockingSecrets(findings)).toBe(true)
    expect(JSON.stringify(findings)).not.toContain(secret)

    const clean = scanContentForSecrets('helper.user.js', 'const apiKey = process.env.API_KEY;\nconst dummy = "example_value";\n')
    expect(hasBlockingSecrets(clean)).toBe(false)
    expect(clean).toHaveLength(0)
  })
})
