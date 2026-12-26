import type { ScriptKeyScriptsGroupView } from '@ext/shared/extension-storage'
import type { MagkyScriptRole } from '@shared/capabilities/capability-metadata'
import type { ScriptOtaPolicy } from '@shared/script-ota-policy'

export const STAGE_BADGE_CLASS: Record<'stable' | 'alpha', string> = {
  stable: 'mm-script-stage-badge mm-script-stage-badge--stable',
  alpha: 'mm-script-stage-badge mm-script-stage-badge--alpha',
}

export type ScriptRow = {
  scriptKey: string
  file: string
  label: string
  description?: string
  icon?: string
  version?: string
  author?: string
  contentHash?: string
  updatedAt?: number
  capabilityId?: string
  skillFile?: string
  role?: MagkyScriptRole
  source?: string
  site?: string
  /** SERVER OTA policy (resolved defaults when omitted in index). */
  ota: ScriptOtaPolicy
  /** Per scriptKey: subscribe to alpha bundle artifacts. */
  acceptAlpha: boolean
  /** Per scriptKey+file: auto-upgrade on OTA updates (default true; false locks version). */
  autoUpgrade: boolean
  serviceLabel: string
  serviceUrl: string
  installed: boolean
  enabled: boolean
  groupActive: boolean
  /** Stable server list order within scriptKey group. */
  sortIndex: number
}

/**
 * Skill file row displayed inside a Capability Suite group (or Standalone Skills group) on `Admin -> Scripts`.
 */
export interface SkillRow {
  /** Internal extension skill ID (e.g. `remote:<scriptKey>:<filename>`) */
  id: string
  /** Owning service scriptKey */
  scriptKey: string
  /** Managed `.skill.md` filename */
  file: string
  /** Display title from YAML frontmatter `name` */
  label: string
  /** Optional summary from YAML frontmatter `description` */
  description?: string
  /** Optional semantic version string */
  version?: string
  /** SHA-1 content hash when available */
  contentHash?: string
  /** Last synced/updated epoch timestamp in ms */
  updatedAt?: number
  /** SERVER OTA policy (resolved defaults when omitted in index) */
  ota: ScriptOtaPolicy
  /** Per scriptKey+file: subscribe to alpha track (`ALP`) vs stable track (`STB`) */
  acceptAlpha: boolean
  /** Per scriptKey+file: auto-upgrade on OTA updates (default true; false freezes cached version) */
  autoUpgrade: boolean
  /** Human-readable service profile label */
  serviceLabel: string
  /** Base URL of the service hosting Web `/editor` */
  serviceUrl: string
  /** Device-local installed state on this browser */
  installed: boolean
  /** Device-local enabled toggle state */
  enabled: boolean
  /** Whether the owning service group is active */
  groupActive: boolean
}

export type ScriptKeyGroupView = Omit<ScriptKeyScriptsGroupView, 'skills'> & {
  rows: ScriptRow[]
  skills?: SkillRow[]
}
