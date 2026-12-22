/**
 * Unified programmatic secret detection, masking, and content scanning helpers.
 * Modeled after YGGIT's deterministic security layers:
 *   1. Built-in rule registry (Magky tokens + standard API keys / PATs / PEM / DB URIs / JWTs)
 *   2. `maskSensitiveTokens()` for irreversible `[MASKED_*]` redaction in logs, traces, and Agent I/O
 *   3. `redactSensitiveValue()` for recursive object/array sanitization
 *   4. `scanContentForSecrets()` for blocking hardcoded credentials before saving scripts/skills
 *
 * Pure JS (zero Node built-ins) so it runs identically in Next.js server routes,
 * Chrome extension service worker, sidepanel, and in-page preset bundles.
 */

export interface SecretPatternRule {
  id: string
  name: string
  placeholderPrefix: string
  pattern: RegExp
  severity: 'blocking' | 'warning'
}

export interface SensitiveFinding {
  filePath: string
  reason: string
  severity: 'blocking' | 'warning'
}

/**
 * Built-in credential rules shared by logging, Agent I/O filtering, and content scanning.
 */
export const SECRET_PATTERN_RULES: ReadonlyArray<SecretPatternRule> = [
  // Magky platform tokens (`mm_${randomBytes(24).toString('base64url')}` => 32 base64url chars)
  {
    id: 'magky-api-token',
    name: 'Magky API Token',
    placeholderPrefix: 'MAGKY_TOKEN',
    pattern: /\bmm_[A-Za-z0-9_-]{24,}\b/g,
    severity: 'blocking',
  },
  {
    id: 'magky-refresh-token',
    name: 'Magky Refresh Token',
    placeholderPrefix: 'MAGKY_REFRESH',
    pattern: /\bmmr_[A-Za-z0-9_-]{16,}\b/g,
    severity: 'blocking',
  },
  {
    id: 'magky-auth-code',
    name: 'Magky Auth Code',
    placeholderPrefix: 'MAGKY_CODE',
    pattern: /\bmmc_[A-Za-z0-9_-]{16,}\b/g,
    severity: 'blocking',
  },
  // Private key blocks & standalone headers
  {
    id: 'private-key-block',
    name: 'Private Key Block',
    placeholderPrefix: 'PRIVATE_KEY',
    pattern: /-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----[\s\S]*?-----END (?:[A-Z0-9 ]+ )?PRIVATE KEY-----/g,
    severity: 'blocking',
  },
  {
    id: 'private-key-header',
    name: 'Private Key Header',
    placeholderPrefix: 'PRIVATE_KEY',
    pattern: /-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----/g,
    severity: 'blocking',
  },
  // AI & SaaS keys (order specific prefixes before generic `sk-`)
  {
    id: 'anthropic-key',
    name: 'Anthropic API Key',
    placeholderPrefix: 'ANTHROPIC_KEY',
    pattern: /\bsk-ant-[0-9A-Za-z_-]{20,}\b/g,
    severity: 'blocking',
  },
  {
    id: 'stripe-live-key',
    name: 'Stripe Live Secret Key',
    placeholderPrefix: 'STRIPE_KEY',
    pattern: /\b(?:sk|rk)_live_[0-9A-Za-z]{16,}\b/g,
    severity: 'blocking',
  },
  {
    id: 'openai-key',
    name: 'API Key (sk-*)',
    placeholderPrefix: 'API_KEY',
    pattern: /\bsk-[A-Za-z0-9_-]{12,}\b/g,
    severity: 'blocking',
  },
  {
    id: 'github-token',
    name: 'GitHub Token',
    placeholderPrefix: 'GH_TOKEN',
    pattern: /\b(?:ghp|gho|ghu|ghs|ghr|github_pat)_[A-Za-z0-9_]{20,}\b/g,
    severity: 'blocking',
  },
  {
    id: 'gitlab-token',
    name: 'GitLab Personal Token',
    placeholderPrefix: 'GL_TOKEN',
    pattern: /\bglpat-[A-Za-z0-9_-]{16,}\b/g,
    severity: 'blocking',
  },
  {
    id: 'aws-access-key',
    name: 'AWS Access Key ID',
    placeholderPrefix: 'AWS_KEY',
    pattern: /\bAKIA[0-9A-Z]{16}\b/g,
    severity: 'blocking',
  },
  {
    id: 'google-api-key',
    name: 'Google API Key',
    placeholderPrefix: 'GOOGLE_KEY',
    pattern: /\bAIza[0-9A-Za-z_-]{20,}\b/g,
    severity: 'blocking',
  },
  {
    id: 'npm-token',
    name: 'npm Access Token',
    placeholderPrefix: 'NPM_TOKEN',
    pattern: /\bnpm_[0-9A-Za-z]{30,}\b/g,
    severity: 'blocking',
  },
  {
    id: 'pypi-token',
    name: 'PyPI API Token',
    placeholderPrefix: 'PYPI_TOKEN',
    pattern: /\bpypi-[0-9A-Za-z_-]{40,}\b/g,
    severity: 'blocking',
  },
  {
    id: 'hf-token',
    name: 'HuggingFace Access Token',
    placeholderPrefix: 'HF_TOKEN',
    pattern: /\bhf_[0-9A-Za-z]{30,}\b/g,
    severity: 'blocking',
  },
  {
    id: 'slack-token',
    name: 'Slack Token',
    placeholderPrefix: 'SLACK_TOKEN',
    pattern: /\bxox[baprs]-[0-9A-Za-z-]{10,}\b/g,
    severity: 'blocking',
  },
  // Connection URIs & bot webhooks
  {
    id: 'db-connection-uri',
    name: 'Database Connection URI',
    placeholderPrefix: 'DB_URI',
    pattern: /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis|amqp):\/\/[^\s:@/]+:[^\s:@/]+@[^\s"'>\r\n]+/gi,
    severity: 'blocking',
  },
  {
    id: 'bot-webhook-url',
    name: 'Bot Webhook URL',
    placeholderPrefix: 'WEBHOOK_URL',
    pattern: new RegExp(
      [
        'https://(?:',
        'qyapi\\.weixin\\.qq\\.com/cgi-bin/webhook/send\\?key=',
        '|oapi\\.dingtalk\\.com/robot/send\\?access_token=',
        '|open\\.feishu\\.cn/open-apis/bot/v2/hook/',
        '|hooks\\.slack\\.com/services/',
        ')[^\\s\'"`)]+',
      ].join(''),
      'gi'
    ),
    severity: 'blocking',
  },
  // JWTs (Bearer JWT first, then standalone JWT)
  {
    id: 'bearer-jwt',
    name: 'Bearer JWT Token',
    placeholderPrefix: 'JWT_TOKEN',
    pattern: /\bBearer\s+eyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g,
    severity: 'blocking',
  },
  {
    id: 'raw-jwt',
    name: 'JWT Token',
    placeholderPrefix: 'JWT_TOKEN',
    pattern: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g,
    severity: 'blocking',
  },
]

const BEARER_OR_BASIC_RE = /\b(Bearer\s+|Basic\s+)(?!\[(?:MASKED|REDACTED|PROTECTED))([A-Za-z0-9._~+/=-]{8,})/gi
const URL_BASIC_AUTH_RE = /(https?:\/\/[^:\s/@]+:)([^@\s/]+)(@)/gi
const INLINE_ASSIGNMENT_RE = new RegExp(
  [
    '\\b((?:',
    'access[_-]?token|refresh[_-]?token|id[_-]?token|api[_-]?key|secret[_-]?key|',
    'auth[_-]?token|bot[_-]?token|personal[_-]?token|client[_-]?secret|private[_-]?key|',
    'db[_-]?password|password|passwd|token|script[_-]?key|code[_-]?verifier',
    ')["\'`]?\\s*(?:=|:|是|为|\\bis\\b)\\s*["\'`]?)([^\\s"\'`,;)}\\]]{8,})(["\'`]?)',
  ].join(''),
  'gi'
)

const CREDENTIAL_LITERAL_ASSIGNMENT_RE = new RegExp(
  [
    '\\b(?:',
    'api[_-]?key|apikey|secret[_-]?key|secretkey|access[_-]?token|accesstoken|',
    'refresh[_-]?token|refreshtoken|client[_-]?secret|clientsecret|private[_-]?key|',
    'privatekey|db[_-]?password|password|passwd',
    ')\\b\\s*[:=]\\s*([\'"`])([^\'"`\\r\\n]{8,})\\1',
  ].join(''),
  'i'
)

const PLACEHOLDER_LITERAL_RE = new RegExp(
  [
    '^(?:\\*+|x+|your[_-]?|<[^>]+>|\\$\\{[^}]+\\}|process\\.env\\.|import\\.meta\\.env\\.|',
    'change[_-]?me|example|sample|dummy|mock|test|placeholder|localhost|127\\.0\\.0\\.1|',
    '\\[(?:MASKED|REDACTED|PROTECTED))',
  ].join(''),
  'i'
)

const ALREADY_MASKED_RE = /^\[(?:MASKED|REDACTED|PROTECTED)[A-Z0-9_]*\]$/i
const TRACE_ID_RE = /^(?:tr|run|sess)_[a-z0-9_-]+$/i
/** Pure lowercase snake_case `mm_*` names (WebMCP tools, cookie keys) are identifiers, not random base64url tokens. */
const MAGKY_SNAKE_IDENTIFIER_RE = /^mm_[a-z]+(?:_[a-z]+)+$/

/**
 * Exact sensitive object key matcher — intentionally preserves telemetry IDs
 * (`sessionId`, `runId`, `traceId`) and boolean indicators (`hasApiKey`).
 */
export const SENSITIVE_OBJECT_KEY_RE = new RegExp(
  [
    '^(?:',
    'api[-_]?key|x[-_]?api[-_]?key|token|access[-_]?token|refresh[-_]?token|id[-_]?token|',
    'auth[-_]?token|bot[-_]?token|personal[-_]?token|session[-_]?token|secret|secret[-_]?key|',
    'client[-_]?secret|private[-_]?key|password|passwd|db[-_]?password|cookie|set[-_]?cookie|',
    'authorization|bearer|jwt|credential|credentials|code[-_]?verifier|sealed[-_]?api[-_]?key',
    ')$',
  ].join(''),
  'i'
)

/**
 * Check if a string looks like a standard Git commit hash (7–40 hex characters)
 * to avoid false-positive secret masking.
 */
export function isLikelyGitCommitHash(text: string): boolean {
  return /^[0-9a-fA-F]{7,40}$/.test(text.trim())
}

/**
 * Check whether an object key represents a secret/credential whose value must never be exposed.
 */
export function isSensitiveObjectKey(key: string): boolean {
  return SENSITIVE_OBJECT_KEY_RE.test(key.trim())
}

/**
 * Irreversibly mask API keys, Magky tokens, PATs, Bearer/Basic credentials, JWTs,
 * URL basic-auth passwords, private keys, DB URIs, and inline secret assignments.
 * Safe and idempotent across repeated calls.
 */
export function maskSensitiveTokens(text: string): string {
  if (!text || typeof text !== 'string') return ''
  let out = text

  for (const rule of SECRET_PATTERN_RULES) {
    rule.pattern.lastIndex = 0
    out = out.replace(rule.pattern, (match) => {
      if (isLikelyGitCommitHash(match) || MAGKY_SNAKE_IDENTIFIER_RE.test(match)) return match
      return `[MASKED_${rule.placeholderPrefix}]`
    })
  }

  BEARER_OR_BASIC_RE.lastIndex = 0
  out = out.replace(BEARER_OR_BASIC_RE, (_m, prefix: string, secret: string) => {
    if (ALREADY_MASKED_RE.test(secret)) return _m
    return `${prefix}[MASKED_TOKEN]`
  })

  URL_BASIC_AUTH_RE.lastIndex = 0
  out = out.replace(URL_BASIC_AUTH_RE, (_m, before: string, _secret: string, after: string) => `${before}***${after}`)

  INLINE_ASSIGNMENT_RE.lastIndex = 0
  out = out.replace(INLINE_ASSIGNMENT_RE, (match, prefix: string, secret: string, suffix: string) => {
    if (ALREADY_MASKED_RE.test(secret) || TRACE_ID_RE.test(secret) || PLACEHOLDER_LITERAL_RE.test(secret)) {
      return match
    }
    return `${prefix}[MASKED_TOKEN]${suffix}`
  })

  return out
}

export interface RedactValueOptions {
  maxDepth?: number
  maxArrayItems?: number
  maxStringChars?: number
  replacement?: string
}

function redactRecursive(value: unknown, depth: number, opts: Required<RedactValueOptions>): unknown {
  if (value === null || value === undefined) return value
  if (typeof value === 'string') {
    const masked = maskSensitiveTokens(value)
    return opts.maxStringChars > 0 && masked.length > opts.maxStringChars ? `${masked.slice(0, opts.maxStringChars)}…[truncated]` : masked
  }
  if (typeof value === 'number' || typeof value === 'boolean') return value
  if (depth >= opts.maxDepth) return '[max-depth]'

  if (Array.isArray(value)) {
    const slice = value.slice(0, opts.maxArrayItems).map((item) => redactRecursive(item, depth + 1, opts))
    if (value.length > opts.maxArrayItems) {
      slice.push(`…+${value.length - opts.maxArrayItems} items`)
    }
    return slice
  }

  if (typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (isSensitiveObjectKey(key)) {
        out[key] = opts.replacement
      } else {
        out[key] = redactRecursive(val, depth + 1, opts)
      }
    }
    return out
  }

  return maskSensitiveTokens(String(value))
}

/**
 * Recursively redact sensitive keys and string values inside arbitrary objects/arrays.
 */
export function redactSensitiveValue<T>(value: T, options?: RedactValueOptions): T {
  const opts: Required<RedactValueOptions> = {
    maxDepth: options?.maxDepth ?? 6,
    maxArrayItems: options?.maxArrayItems ?? 50,
    maxStringChars: options?.maxStringChars ?? 0,
    replacement: options?.replacement ?? '[MASKED_CREDENTIAL]',
  }
  return redactRecursive(value, 0, opts) as T
}

function detectSecretInLine(line: string): { reason: string; severity: 'blocking' | 'warning' } | null {
  if (!line || line.length > 4_000) return null

  for (const rule of SECRET_PATTERN_RULES) {
    const re = new RegExp(rule.pattern.source, rule.pattern.flags.replace('g', ''))
    const match = re.exec(line)
    if (!match) continue
    if (isLikelyGitCommitHash(match[0]) || MAGKY_SNAKE_IDENTIFIER_RE.test(match[0])) continue
    return { reason: `Detected potential ${rule.name}`, severity: rule.severity }
  }

  const assignmentMatch = CREDENTIAL_LITERAL_ASSIGNMENT_RE.exec(line)
  const val = assignmentMatch?.[2]?.trim() || ''
  if (val && !PLACEHOLDER_LITERAL_RE.test(val) && !/\s/.test(val)) {
    return { reason: 'Detected hardcoded credential literal', severity: 'warning' }
  }

  return null
}

/**
 * Deterministically scan script/skill/file content for hardcoded secrets without returning raw secret values.
 */
export function scanContentForSecrets(filePath: string, content: string): SensitiveFinding[] {
  if (!content || typeof content !== 'string') return []
  const findings: SensitiveFinding[] = []
  const seen = new Set<string>()

  for (const rawLine of content.split(/\r?\n/)) {
    const hit = detectSecretInLine(rawLine)
    if (!hit) continue
    const key = `${filePath}::${hit.reason}`
    if (seen.has(key)) continue
    seen.add(key)
    findings.push({ filePath, reason: hit.reason, severity: hit.severity })
  }

  return findings
}

/**
 * Return true when any finding should block persisting or uploading content.
 */
export function hasBlockingSecrets(findings: SensitiveFinding[]): boolean {
  return findings.some((f) => f.severity === 'blocking')
}

/**
 * Format findings into a concise error message without leaking any secret value.
 */
export function formatSecretFindings(findings: SensitiveFinding[]): string {
  return findings
    .slice(0, 6)
    .map((f) => `${f.filePath}: ${f.reason} (${f.severity})`)
    .join('\n')
}
