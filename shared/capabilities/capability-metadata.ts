/**
 * Shared provenance metadata, filename conventions, and Userscript header stamping
 * for Capability Suites (`Skill + Probe Listener + Dynamic Site Adapters`) vs Standalone Scripts.
 */

/**
 * Role of a managed userscript within Magky's artifact taxonomy:
 * - `standalone`: User-defined standalone script (hand-authored in `/editor` or requested via chat).
 * - `probe`: Global listener/probe script paired with a `.skill.md` capability.
 * - `materialized`: Dynamically generated site-specific adapter spawned for a concrete domain.
 */
export type MagkyScriptRole = 'standalone' | 'probe' | 'materialized'

/**
 * Normalized provenance metadata attached to a managed script.
 */
export interface ScriptProvenanceMeta {
  /** Normalized capability slug (e.g. `"video-auto-like"`), or `null` for standalone scripts */
  capabilityId: string | null
  /** Linked Skill filename when part of a capability suite (e.g. `"video-auto-like.skill.md"`) */
  skillFile: string | null
  /** Script role (`standalone`, `probe`, or `materialized`) */
  role: MagkyScriptRole
  /** Creation provenance tag (e.g. `"wake:video-auto-like.probe.ts"`, `"slash:/video-auto-like"`, `"chat:agent"`, `"manual:editor"`) */
  source?: string
  /** Target base domain for materialized site adapters (e.g. `"acfun.cn"`) */
  site?: string
}

/**
 * Options for stamping provenance tags into a Userscript header block.
 */
export interface StampProvenanceInput {
  /** Optional linked Skill filename or slug */
  skillFile?: string | null
  /** Script role */
  role: MagkyScriptRole
  /** Creation provenance tag */
  source?: string
  /** Target base domain for materialized site adapters */
  site?: string
}

/**
 * Normalize a Skill identifier, URI, or filename into a clean lowercase capability slug.
 * @param raw Raw skill ID, name, or filename (e.g. `"remote:abc:video-auto-like.skill.md"`)
 * @returns Clean capability slug (e.g. `"video-auto-like"`) or empty string
 */
export function normalizeCapabilitySlug(raw: string | null | undefined): string {
  if (!raw || typeof raw !== 'string') return ''
  return raw
    .trim()
    .replace(/^builtin:/i, '')
    .replace(/^remote:[^:]+:/i, '')
    .replace(/^local:/i, '')
    .replace(/^\//, '')
    .replace(/\.skill\.md$/i, '')
    .replace(/\.md$/i, '')
    .replace(/\.(probe|user)\.(ts|js)$/i, '')
    .replace(/-probe\.(ts|js)$/i, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase()
}

/**
 * Extract and normalize a clean base domain from a URL, wildcard, or hostname (stripping leading `www.`).
 * @param hostOrUrl URL, wildcard pattern, or hostname
 * @returns Normalized domain (e.g. `"acfun.cn"`) or empty string
 */
export function normalizeCapabilitySiteDomain(hostOrUrl: string | null | undefined): string {
  if (!hostOrUrl || typeof hostOrUrl !== 'string') return ''
  const trimmed = hostOrUrl.trim()
  if (!trimmed) return ''

  let host = trimmed
  const wildcardHost = /^(?:\*|https?):\/\/(?:\*\.)?([^/*:?#]+)/i.exec(trimmed)
  if (wildcardHost?.[1]) {
    host = wildcardHost[1]
  } else if (/^https?:\/\//i.test(trimmed)) {
    try {
      host = new URL(trimmed).hostname
    } catch {
      host = trimmed
    }
  }

  return host
    .trim()
    .toLowerCase()
    .replace(/^\*\./, '')
    .replace(/^www\./, '')
    .replace(/:\d+$/, '')
    .replace(/[^a-z0-9.-]+/g, '')
    .replace(/^\.+|\.+$/g, '')
}

/**
 * Build the canonical `.skill.md` filename for a capability slug.
 * @param capabilityId Capability slug or raw skill ref
 * @returns Canonical Skill filename (e.g. `"video-auto-like.skill.md"`)
 */
export function buildCapabilitySkillFilename(capabilityId: string): string {
  const slug = normalizeCapabilitySlug(capabilityId) || 'custom-skill'
  return `${slug}.skill.md`
}

/**
 * Build the canonical `.probe.ts` filename for a capability's global listener/probe script.
 * @param capabilityId Capability slug
 * @param ext Script extension (defaults to `".ts"`)
 * @returns Canonical probe script filename (e.g. `"video-auto-like.probe.ts"`)
 */
export function buildCapabilityProbeFilename(capabilityId: string, ext: '.ts' | '.js' = '.ts'): string {
  const slug = normalizeCapabilitySlug(capabilityId) || 'custom-skill'
  return `${slug}.probe${ext}`
}

/**
 * Build the canonical `.dyn.<site>.ts` filename for a dynamically materialized site adapter script.
 * @param capabilityId Capability slug
 * @param hostOrUrl Target site hostname or URL
 * @param ext Script extension (defaults to `".ts"`)
 * @returns Canonical materialized site adapter filename (e.g. `"video-auto-like.dyn.acfun.cn.ts"`)
 */
export function buildMaterializedAdapterFilename(capabilityId: string, hostOrUrl: string, ext: '.ts' | '.js' = '.ts'): string {
  const slug = normalizeCapabilitySlug(capabilityId) || 'site-adapter'
  const site = normalizeCapabilitySiteDomain(hostOrUrl) || 'site'
  return `${slug}.dyn.${site}${ext}`
}

/**
 * Parse provenance hints encoded directly in a script filename:
 * - `<capability>.probe.(ts|js)` or legacy `<capability>-probe.(ts|js)` -> `role: 'probe'`
 * - `<capability>.dyn.<site>.(ts|js)` -> `role: 'materialized'`, `site: '<site>'`
 * @param filename Managed script filename
 * @returns Partial provenance extracted from filename conventions
 */
export function parseFilenameProvenance(filename: string): Partial<ScriptProvenanceMeta> {
  const clean = filename.trim()
  const dynMatch = /^([a-zA-Z0-9_-]+)\.dyn\.([a-zA-Z0-9.-]+)\.(?:user\.)?(?:ts|js)$/i.exec(clean)
  if (dynMatch?.[1] && dynMatch[2]) {
    const capabilityId = normalizeCapabilitySlug(dynMatch[1])
    const site = normalizeCapabilitySiteDomain(dynMatch[2])
    return {
      capabilityId,
      skillFile: buildCapabilitySkillFilename(capabilityId),
      role: 'materialized',
      ...(site ? { site } : {}),
    }
  }

  const dotProbeMatch = /^([a-zA-Z0-9_-]+)\.probe\.(?:user\.)?(?:ts|js)$/i.exec(clean)
  if (dotProbeMatch?.[1]) {
    const capabilityId = normalizeCapabilitySlug(dotProbeMatch[1])
    return {
      capabilityId,
      skillFile: buildCapabilitySkillFilename(capabilityId),
      role: 'probe',
    }
  }

  const dashProbeMatch = /^([a-zA-Z0-9_-]+)-probe\.(?:user\.)?(?:ts|js)$/i.exec(clean)
  if (dashProbeMatch?.[1]) {
    const capabilityId = normalizeCapabilitySlug(dashProbeMatch[1])
    return {
      capabilityId,
      skillFile: buildCapabilitySkillFilename(capabilityId),
      role: 'probe',
    }
  }

  return {}
}

function isValidRole(value: unknown): value is MagkyScriptRole {
  return value === 'standalone' || value === 'probe' || value === 'materialized'
}

/**
 * Parse provenance metadata from Userscript `==UserScript==` headers (`@skill`, `@magky-role`,
 * `@magky-source`, `@magky-site`) and structural source cues.
 * @param content Userscript source code
 * @returns Partial provenance parsed from script content
 */
export function parseUserscriptProvenanceHeaders(content: string): Partial<ScriptProvenanceMeta> {
  if (!content || typeof content !== 'string') return {}

  const skillMatch = /^\s*\/\/\s*@skill\s+([^\r\n]+)/m.exec(content)
  const roleMatch = /^\s*\/\/\s*@magky-role\s+([^\r\n]+)/m.exec(content)
  const sourceMatch = /^\s*\/\/\s*@magky-source\s+([^\r\n]+)/m.exec(content)
  const siteMatch = /^\s*\/\/\s*@magky-site\s+([^\r\n]+)/m.exec(content)

  const rawSkill = skillMatch?.[1]?.trim() ?? ''
  const capabilityId = rawSkill ? normalizeCapabilitySlug(rawSkill) : undefined
  const rawRole = roleMatch?.[1]?.trim().toLowerCase() ?? ''
  const explicitRole: MagkyScriptRole | undefined = isValidRole(rawRole) ? rawRole : undefined
  const source = sourceMatch?.[1]?.trim() || undefined
  let site = siteMatch?.[1]?.trim() ? normalizeCapabilitySiteDomain(siteMatch[1]) : undefined

  if (!site) {
    const matches = Array.from(content.matchAll(/^\s*\/\/\s*@match\s+([^\r\n]+)/gm)).map((m) => m[1]?.trim() ?? '')
    const nonGlobal = matches.map((m) => normalizeCapabilitySiteDomain(m)).filter((d) => Boolean(d && d !== '*'))
    if (nonGlobal.length === 1) {
      site = nonGlobal[0]
    }
  }

  let inferredRole = explicitRole
  if (!inferredRole && capabilityId) {
    const callsWake = /\bGME_requestAgent\s*\(/.test(content)
    inferredRole = callsWake ? 'probe' : site ? 'materialized' : undefined
  }

  return {
    ...(capabilityId ? { capabilityId, skillFile: buildCapabilitySkillFilename(capabilityId) } : {}),
    ...(inferredRole ? { role: inferredRole } : {}),
    ...(source ? { source } : {}),
    ...(site ? { site } : {}),
  }
}

/**
 * Resolve complete provenance metadata for a script using strict deterministic precedence
 * (zero fuzzy filename suffix guessing so user-authored scripts like `douyin-auto-like.ts`
 * are never conflated with dynamically materialized capability adapters):
 * 1. Explicit Userscript headers (`@skill`, `@magky-role`, `@magky-source`, `@magky-site`) or stored DB metadata
 * 2. Canonical filename conventions (`.probe.ts` / `-probe.ts` / `.dyn.<site>.ts`)
 * @param input Resolution parameters
 * @returns Resolved `ScriptProvenanceMeta`
 */
export function resolveScriptProvenance(input: {
  filename: string
  content?: string
  storedMeta?: Partial<ScriptProvenanceMeta> | null
  knownCapabilitySlugs?: ReadonlySet<string>
}): ScriptProvenanceMeta {
  void input.knownCapabilitySlugs
  const fromHeaders = input.content ? parseUserscriptProvenanceHeaders(input.content) : {}
  const fromStored = input.storedMeta ?? {}
  const fromFilename = parseFilenameProvenance(input.filename)

  const rawCap = fromHeaders.capabilityId || fromStored.capabilityId || fromFilename.capabilityId || null
  const capabilityId = rawCap ? normalizeCapabilitySlug(rawCap) || null : null
  const role: MagkyScriptRole =
    (isValidRole(fromHeaders.role) ? fromHeaders.role : undefined) ?? (isValidRole(fromStored.role) ? fromStored.role : undefined) ?? fromFilename.role ?? 'standalone'

  const effectiveCapabilityId = role === 'standalone' && !capabilityId ? null : capabilityId
  const skillFile = effectiveCapabilityId ? buildCapabilitySkillFilename(effectiveCapabilityId) : null
  const source = fromHeaders.source || fromStored.source || undefined
  const site = fromHeaders.site || fromStored.site || fromFilename.site || undefined

  return {
    capabilityId: effectiveCapabilityId,
    skillFile,
    role: effectiveCapabilityId ? (role === 'standalone' ? (site ? 'materialized' : 'probe') : role) : 'standalone',
    ...(source ? { source } : {}),
    ...(site ? { site } : {}),
  }
}

function upsertSingleHeaderTag(block: string, tag: string, value: string | null | undefined): string {
  const lineRegex = new RegExp(`^\\s*\\/\\/\\s*@${tag}(?:\\s+|(?=(?:wake|chat|slash|manual):))[^\\r\\n]*\\r?\\n?`, 'gm')
  const stripped = block.replace(lineRegex, '')
  if (!value || !value.trim()) {
    return stripped
  }
  const paddedTag = `${`@${tag}`.padEnd(13, ' ')} `
  const newLine = `// ${paddedTag}${value.trim()}\n`
  if (/^\s*\/\/\s*==\/UserScript==/m.test(stripped)) {
    return stripped.replace(/^(\s*\/\/\s*==\/UserScript==)/m, `${newLine}$1`)
  }
  return `${stripped}\n${newLine}`
}

/**
 * Deterministically stamp or update `@skill`, `@magky-role`, `@magky-source`, and `@magky-site`
 * inside a Userscript's `==UserScript==` metablock so every file's source code is self-identifying.
 * @param content Raw userscript content
 * @param stamp Provenance values to stamp
 * @returns Updated userscript source code with clean provenance headers
 */
export function stampUserscriptProvenanceHeaders(content: string, stamp: StampProvenanceInput): string {
  let working = content
  if (!/^\s*\/\/\s*==\/UserScript==/m.test(working)) {
    const header = ['// ==UserScript==', '// @name         Magky Script', '// @version      0.1.0', '// ==/UserScript==', ''].join('\n')
    working = `${header}\n${working}`
  }

  const normalizedSkill = stamp.skillFile ? buildCapabilitySkillFilename(stamp.skillFile) : null
  const normalizedSite = stamp.site ? normalizeCapabilitySiteDomain(stamp.site) : null

  working = upsertSingleHeaderTag(working, 'skill', normalizedSkill)
  working = upsertSingleHeaderTag(working, 'magky-role', stamp.role)
  working = upsertSingleHeaderTag(working, 'magky-source', stamp.source ?? null)
  working = upsertSingleHeaderTag(working, 'magky-site', stamp.role === 'materialized' ? normalizedSite : null)
  return working
}
