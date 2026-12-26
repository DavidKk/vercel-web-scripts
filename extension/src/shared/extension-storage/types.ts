import type { ScriptKeyGroupMeta } from '../extension-multi-service-pure'

export interface UpsertServiceInput {
  label?: string
  baseUrl: string
  scriptKey: string
  enabled?: boolean
  developMode?: boolean
}

import type { MagkyScriptRole } from '@shared/capabilities/capability-metadata'
import type { ScriptOtaPolicy } from '@shared/script-ota-policy'

export interface ManagedScriptListEntry {
  file: string
  name: string
  /** Userscript @description when available */
  description?: string
  /** Userscript @icon URL when available */
  icon?: string
  /** Userscript @version when available */
  version?: string
  /** Userscript @author when available */
  author?: string
  /** SERVER OTA policy from script index */
  ota?: ScriptOtaPolicy
  /** Last content change time (epoch ms) when provided by the scripts API */
  updatedAt?: number
  /** SHA-256 from script index when available (used to confirm uninstall blacklist identity). */
  contentHash?: string
  /** Linked capability slug when part of a capability suite */
  capabilityId?: string
  /** Linked `.skill.md` filename when part of a capability suite */
  skillFile?: string
  /** Script role (`standalone`, `probe`, or `materialized`) */
  role?: MagkyScriptRole
  /** Creation provenance tag */
  source?: string
  /** Target domain for dynamically materialized site adapters */
  site?: string
}

/**
 * Lightweight `.skill.md` metadata entry returned by `/api/tampermonkey/:key/scripts`.
 */
export interface ManagedSkillListEntry {
  /** Managed `.skill.md` filename */
  file: string
  /** Display title from frontmatter `name` */
  name: string
  /** Optional summary from frontmatter `description` */
  description?: string
  /** Optional semantic version string */
  version?: string
  /** SERVER OTA policy from artifact index */
  ota?: ScriptOtaPolicy
  /** Last content change time (epoch ms) */
  updatedAt?: number
  /** SHA-1 content hash when available */
  contentHash?: string
}

export interface ScriptListCache {
  /** `${baseUrl}|${scriptKey}` — invalidates cache when Options change */
  scope: string
  gistUpdatedAt: number
  /** Bumped when list entry shape gains new display fields (description, version, etc.). */
  metaSchema?: number
  scripts: ManagedScriptListEntry[]
  skills?: ManagedSkillListEntry[]
}

export interface ExtensionRuleEntry {
  id: string
  wildcard: string
  script: string
  enabled: boolean
  mode?: 'include' | 'exclude' | 'script'
  /** Target kind from server (`script` | `skill`). Defaults to `'skill'` for `*.skill.md`. */
  targetType?: 'script' | 'skill'
}

export interface QuickAddRuleContextItem {
  scriptKey: string
  serviceLabels: string[]
  scripts: Array<ManagedScriptListEntry & { matchedOnActiveTab?: boolean }>
}

export interface ScriptKeyScriptsGroupView extends ScriptKeyGroupMeta {
  scripts: ManagedScriptListEntry[]
  skills?: ManagedSkillListEntry[]
}

import type { ScriptPermissionMode } from '@shared/script-permission'

export interface SaveOptionsServiceInput {
  serviceId: string
  label: string
  baseUrl: string
  scriptKey: string
  enabled: boolean
  developMode: boolean
  gmScope?: string
  permissionMode?: ScriptPermissionMode
}
