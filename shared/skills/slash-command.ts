/**
 * Shared slash-command (`/skill-xxx`) parser and matcher used across
 * `<magky-agent-pill>`, `<magky-agent-drawer>`, and Chrome Side Panel (`mm-sidepanel-app`).
 */

/**
 * Minimal Skill summary required for `/` slash completion and direct `/skill-name` resolution.
 */
export interface SlashSkillCandidate {
  /** Unique skill identifier (e.g. `remote:<key>:video-auto-like.skill.md` or `video-auto-like`). */
  id: string
  /** Canonical skill name from frontmatter (e.g. `video-auto-like`). */
  name: string
  /** Human-readable skill description. */
  description: string
  /** Source category (`builtin`, `remote`, or `local`). */
  sourceType?: string
  /** Whether manual `/` invocation is allowed (defaults to `true`). */
  allowManual?: boolean
  /** Whether the skill is currently enabled (defaults to `true`). */
  enabled?: boolean
  /** Optional trigger keywords. */
  keywords?: string[]
}

/**
 * Result of parsing user input that starts with `/`.
 */
export interface ParsedDirectSlashSkill<T extends SlashSkillCandidate = SlashSkillCandidate> {
  /** Matched skill candidate when the leading `/token` corresponds to an enabled manual skill. */
  skill: T
  /** Optional trailing user instructions typed after `/skill-name`. */
  trailingPrompt: string
}

function normalizeSkillSlug(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^remote:[^:]+:/, '')
    .replace(/^local:/, '')
    .replace(/\.skill\.md$/i, '')
    .replace(/\.md$/i, '')
}

/**
 * Filter enabled manual skills matching a `/` query prefix or substring.
 * Prioritizes custom/generated (`remote` and `local`) skills ahead of built-in meta skills.
 * @param skills Available skill candidates
 * @param query User filter text after `/`
 * @returns Filtered and sorted skill candidates
 */
export function filterSlashSkillCandidates<T extends SlashSkillCandidate>(skills: readonly T[], query: string): T[] {
  const q = query.trim().toLowerCase()
  return skills
    .filter((s) => {
      if (s.enabled === false) return false
      if (s.allowManual === false) return false
      if (!q) return true
      const slug = normalizeSkillSlug(s.id)
      return s.name.toLowerCase().includes(q) || slug.includes(q) || s.description.toLowerCase().includes(q) || (s.keywords ?? []).some((kw) => kw.toLowerCase().includes(q))
    })
    .sort((a, b) => {
      const aCustom = a.sourceType && a.sourceType !== 'builtin' ? 0 : 1
      const bCustom = b.sourceType && b.sourceType !== 'builtin' ? 0 : 1
      if (aCustom !== bCustom) return aCustom - bCustom
      const aPrefix = q && a.name.toLowerCase().startsWith(q) ? 0 : 1
      const bPrefix = q && b.name.toLowerCase().startsWith(q) ? 0 : 1
      if (aPrefix !== bPrefix) return aPrefix - bPrefix
      return a.name.localeCompare(b.name)
    })
}

/**
 * Parse a direct `/skill-name [optional instructions]` submission into a matched skill and trailing prompt.
 * Allows users to type `/video-auto-like` and press Enter directly without clicking a menu item.
 * @param rawInput Raw user input string from the prompt box
 * @param skills Available skill candidates
 * @returns Matched skill and trailing prompt, or `null` when input does not start with a known `/skill-name`
 */
export function resolveDirectSlashSkillSubmission<T extends SlashSkillCandidate>(rawInput: string, skills: readonly T[]): ParsedDirectSlashSkill<T> | null {
  const trimmed = rawInput.trim()
  if (!trimmed.startsWith('/')) return null
  const match = /^\/([^\s/]+)(?:\s+([\s\S]*))?$/.exec(trimmed)
  if (!match?.[1]) return null

  const token = match[1].trim().toLowerCase()
  const tokenSlug = normalizeSkillSlug(token)
  const trailingPrompt = (match[2] ?? '').trim()

  const eligible = skills.filter((s) => s.enabled !== false && s.allowManual !== false)
  const exact =
    eligible.find((s) => s.name.trim().toLowerCase() === token) ??
    eligible.find((s) => normalizeSkillSlug(s.name) === tokenSlug) ??
    eligible.find((s) => normalizeSkillSlug(s.id) === tokenSlug)

  if (!exact) return null
  return { skill: exact, trailingPrompt }
}

/**
 * Build the default prompt sent to the active model when a user invokes `/skill-xxx` manually on a web page.
 * @param skillName Invoked skill display name
 * @param trailingPrompt Optional extra instructions provided after `/skill-xxx`
 * @param pageUrl Active page URL
 * @param isZh Whether current UI locale is Chinese
 * @returns Effective user prompt text
 */
export function buildManualSlashSkillPrompt(skillName: string, trailingPrompt: string, pageUrl: string, isZh: boolean): string {
  if (trailingPrompt) {
    return isZh
      ? `[手动执行技能 /${skillName}] 当前页面：${pageUrl}\n用户补充要求：${trailingPrompt}`
      : `[Manual Skill /${skillName}] Current page: ${pageUrl}\nAdditional instructions: ${trailingPrompt}`
  }
  return isZh
    ? `在当前页面（${pageUrl}）执行技能「${skillName}」：若该技能为跨站点或当前站点自动化能力且当前域名尚无专属适配脚本，请直接检查当前页面实时 DOM、生成当前站点的专属确定性脚本并绑定对应 URL 规则；若已有专属脚本则检查其状态并按技能说明执行。`
    : `Execute skill "${skillName}" on the current page (${pageUrl}): if this skill defines a site automation capability and no site-specific adapter script exists for this host yet, inspect the live DOM directly, materialize a standalone deterministic script for this host, and bind its URL rule; otherwise verify its status and follow the skill instructions.`
}
