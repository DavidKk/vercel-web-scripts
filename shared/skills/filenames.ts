/**
 * Managed Skill filename helpers for Gist / server storage.
 * Using the `.skill.md` suffix keeps Skills in the same backing Gist as Web Scripts
 * while staying cleanly isolated from `.ts` / `.js` script bundling.
 */

export const SKILL_FILE_SUFFIX = '.skill.md'

/**
 * Whether a filename is a safe managed Skill markdown file (`*.skill.md`).
 * @param filename Candidate Gist filename
 */
export function isManagedSkillFilename(filename: string): boolean {
  if (!filename || typeof filename !== 'string') {
    return false
  }
  const trimmed = filename.trim()
  if (!trimmed || trimmed.includes('/') || trimmed.includes('\\') || trimmed.includes('..')) {
    return false
  }
  return trimmed.endsWith(SKILL_FILE_SUFFIX) && trimmed.length > SKILL_FILE_SUFFIX.length
}

/**
 * Normalize a Skill name into a safe Gist filename ending with `.skill.md`.
 * @param name Skill identifier or display name
 */
export function toManagedSkillFilename(name: string): string {
  const cleaned = name
    .trim()
    .toLowerCase()
    .replace(/\.skill\.md$/i, '')
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
  const stem = cleaned || `skill-${Date.now().toString(36)}`
  return `${stem}${SKILL_FILE_SUFFIX}`
}
