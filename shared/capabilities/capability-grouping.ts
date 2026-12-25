/**
 * Pure grouping builder that organizes flat Scripts and Skills into:
 * 1. Capability Suites (`Skill + Probe Listener + Dynamic Site Adapters`)
 * 2. Standalone Scripts (`role === 'standalone'`)
 * 3. Standalone Skills (prompt-only `.skill.md` without paired scripts)
 */

import { normalizeCapabilitySlug, resolveScriptProvenance, type ScriptProvenanceMeta } from './capability-metadata'

/**
 * Generic script descriptor annotated with resolved provenance metadata.
 */
export interface AnnotatedCapabilityScript<TScript> {
  /** Filename of the script */
  file: string
  /** Original caller script item */
  item: TScript
  /** Resolved provenance metadata */
  provenance: ScriptProvenanceMeta
}

/**
 * Cohesive Capability Suite combining a Skill, its Probe listener(s), and its dynamically materialized site adapters.
 */
export interface CapabilitySuiteGroup<TScript, TSkill> {
  /** Normalized capability slug (e.g. `"video-auto-like"`) */
  capabilityId: string
  /** Linked `.skill.md` item when present in the workspace */
  skill: { file: string; item: TSkill } | null
  /** Global listener/probe scripts (`role === 'probe'`) */
  probes: Array<AnnotatedCapabilityScript<TScript>>
  /** Dynamically materialized site-specific adapter scripts (`role === 'materialized'`) */
  adapters: Array<AnnotatedCapabilityScript<TScript>>
  /** Complete list of all script and skill filenames belonging to this suite (for 1-click delete/toggle) */
  allFiles: string[]
  /** List of script-only filenames belonging to this suite (for URL rule cleanup & script toggles) */
  scriptFiles: string[]
}

/**
 * Complete 3-bucket grouping output consumed by both Web `/editor` and Extension `Admin -> Scripts`.
 */
export interface CapabilityGroupingResult<TScript, TSkill> {
  /** Grouped capability suites sorted alphabetically by `capabilityId` */
  suites: Array<CapabilitySuiteGroup<TScript, TSkill>>
  /** User-defined standalone scripts sorted alphabetically by filename */
  standaloneScripts: Array<AnnotatedCapabilityScript<TScript>>
  /** Standalone prompt-only skills without any paired probe or adapter scripts */
  standaloneSkills: Array<{ file: string; capabilityId: string; item: TSkill }>
}

/**
 * Input adapter options for `buildCapabilitySuiteGroups`.
 */
export interface BuildCapabilitySuiteGroupsInput<TScript, TSkill> {
  /** Managed script items */
  scripts: readonly TScript[]
  /** Extract filename from a script item */
  getScriptFile: (script: TScript) => string
  /** Optional raw source content reader (available in `/editor`) */
  getScriptContent?: (script: TScript) => string | undefined
  /** Optional pre-parsed provenance metadata reader (available from server API / cache) */
  getScriptStoredMeta?: (script: TScript) => Partial<ScriptProvenanceMeta> | null | undefined
  /** Managed skill items (optional in views that only load scripts, though recommended) */
  skills?: readonly TSkill[]
  /** Extract filename from a skill item */
  getSkillFile?: (skill: TSkill) => string
}

/**
 * Partition flat scripts and skills into cohesive Capability Suites, Standalone Scripts, and Standalone Skills.
 * @param input Scripts, skills, and field accessors
 * @returns Deterministic 3-bucket grouping result
 */
export function buildCapabilitySuiteGroups<TScript, TSkill = never>(input: BuildCapabilitySuiteGroupsInput<TScript, TSkill>): CapabilityGroupingResult<TScript, TSkill> {
  const skillByCap = new Map<string, { file: string; item: TSkill }>()
  const knownSlugs = new Set<string>()

  if (input.skills && input.getSkillFile) {
    for (const skill of input.skills) {
      const file = input.getSkillFile(skill)
      const slug = normalizeCapabilitySlug(file)
      if (slug) {
        knownSlugs.add(slug)
        skillByCap.set(slug, { file, item: skill })
      }
    }
  }

  // First pass: discover capability slugs declared explicitly by scripts (even if `.skill.md` list wasn't passed)
  for (const script of input.scripts) {
    const file = input.getScriptFile(script)
    const content = input.getScriptContent?.(script)
    const storedMeta = input.getScriptStoredMeta?.(script)
    const preliminary = resolveScriptProvenance({ filename: file, content, storedMeta })
    if (preliminary.capabilityId) {
      knownSlugs.add(preliminary.capabilityId)
    }
  }

  const suiteMap = new Map<
    string,
    {
      probes: Array<AnnotatedCapabilityScript<TScript>>
      adapters: Array<AnnotatedCapabilityScript<TScript>>
    }
  >()
  const standaloneScripts: Array<AnnotatedCapabilityScript<TScript>> = []

  for (const script of input.scripts) {
    const file = input.getScriptFile(script)
    const content = input.getScriptContent?.(script)
    const storedMeta = input.getScriptStoredMeta?.(script)
    const provenance = resolveScriptProvenance({
      filename: file,
      content,
      storedMeta,
      knownCapabilitySlugs: knownSlugs,
    })

    const annotated: AnnotatedCapabilityScript<TScript> = {
      file,
      item: script,
      provenance,
    }

    if (provenance.capabilityId && provenance.role !== 'standalone') {
      let bucket = suiteMap.get(provenance.capabilityId)
      if (!bucket) {
        bucket = { probes: [], adapters: [] }
        suiteMap.set(provenance.capabilityId, bucket)
      }
      if (provenance.role === 'probe') {
        bucket.probes.push(annotated)
      } else {
        bucket.adapters.push(annotated)
      }
    } else {
      standaloneScripts.push(annotated)
    }
  }

  const pairedSkillSlugs = new Set<string>()
  const suites: Array<CapabilitySuiteGroup<TScript, TSkill>> = []

  const allSuiteIds = Array.from(suiteMap.keys()).sort((a, b) => a.localeCompare(b))
  for (const capabilityId of allSuiteIds) {
    const bucket = suiteMap.get(capabilityId)!
    bucket.probes.sort((a, b) => a.file.localeCompare(b.file))
    bucket.adapters.sort((a, b) => (a.provenance.site || a.file).localeCompare(b.provenance.site || b.file))

    const linkedSkill = skillByCap.get(capabilityId) ?? null
    if (linkedSkill) {
      pairedSkillSlugs.add(capabilityId)
    }

    const scriptFiles = [...bucket.probes.map((p) => p.file), ...bucket.adapters.map((a) => a.file)]
    const allFiles = [...(linkedSkill ? [linkedSkill.file] : []), ...scriptFiles]

    suites.push({
      capabilityId,
      skill: linkedSkill,
      probes: bucket.probes,
      adapters: bucket.adapters,
      allFiles,
      scriptFiles,
    })
  }

  standaloneScripts.sort((a, b) => a.file.localeCompare(b.file))

  const standaloneSkills: Array<{ file: string; capabilityId: string; item: TSkill }> = []
  for (const [slug, entry] of skillByCap.entries()) {
    if (!pairedSkillSlugs.has(slug)) {
      standaloneSkills.push({
        file: entry.file,
        capabilityId: slug,
        item: entry.item,
      })
    }
  }
  standaloneSkills.sort((a, b) => a.file.localeCompare(b.file))

  return {
    suites,
    standaloneScripts,
    standaloneSkills,
  }
}
