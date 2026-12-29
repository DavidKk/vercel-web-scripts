/** Extension options persisted in chrome.storage.local */
export interface ExtensionConfig {
  /** MagickMonkey origin, e.g. https://your-app.vercel.app */
  baseUrl: string
  /** Script key from Gist / editor (same as tampermonkey route key) */
  scriptKey: string
  /** Extension-only: watch build auto-reload (see dev-extension-reload.ts). Not passed to preset as __IS_DEVELOP_MODE__. */
  developMode: boolean
}

declare const __EXTENSION_IS_STORE_BUILD__: boolean | undefined
const IS_STORE_BUILD = typeof __EXTENSION_IS_STORE_BUILD__ === 'boolean' && __EXTENSION_IS_STORE_BUILD__ === true

export const DEFAULT_CONFIG: ExtensionConfig = {
  baseUrl: IS_STORE_BUILD ? '' : 'http://localhost:7272',
  scriptKey: '',
  developMode: !IS_STORE_BUILD,
}

/** Empty legacy config when no enabled service is available (avoids falling back to localhost). */
export const UNCONFIGURED_CONFIG: ExtensionConfig = {
  baseUrl: '',
  scriptKey: '',
  developMode: false,
}

/** @deprecated Legacy single-service config; migrated to {@link SERVICES_STORAGE_KEY}. */
export const CONFIG_STORAGE_KEY = 'vws_extension_config'

import type { ScriptPermissionMode } from '@shared/script-permission'
import type { ExtensionSyncKey, WorkspaceType } from '@shared/sync/extension-settings'

/** Multi-service connection entry (Options list row). */
export interface ServiceProfile {
  id: string
  label: string
  baseUrl: string
  scriptKey: string
  enabled: boolean
  /** Dev flag: first enabled row with developMode drives SSE reload (see multi-service-tasks §10.2). */
  developMode?: boolean
  /** Server-reported workspace identity from GET /api/workspace/meta. */
  workspaceType?: WorkspaceType
  /** Read-only protection lock (defaults to true for `team` instances). */
  readOnly?: boolean
  /** At most one enabled `personal` service may act as the primary settings sync target. */
  syncRole?: 'primary' | null
  createdAt: number
  updatedAt: number
}

/** Local-only sync bookkeeping stored under `vws_extension_sync_meta` (never uploaded). */
export interface ExtensionSyncMeta {
  serviceId: string | null
  revisions: Partial<Record<ExtensionSyncKey, number>>
  dirtyKeys: ExtensionSyncKey[]
  lastSyncedAt: number | null
  lastError: string | null
}

export const EXTENSION_SYNC_META_STORAGE_KEY = 'vws_extension_sync_meta'

/** Per scriptKey metadata shared by all Services with the same scriptKey. */
export interface ScriptKeyMeta {
  scriptKey: string
  /** GM namespace prefix; unique across the extension. */
  gmScope: string
  /** Full trust auto-allows gated APIs; ask prompts (default). */
  permissionMode?: ScriptPermissionMode
}

/** Persisted multi-service state. */
export interface ExtensionServicesState {
  services: ServiceProfile[]
  scriptKeyMeta: ScriptKeyMeta[]
  /** Options UI: currently selected serviceId */
  activeServiceId?: string
}

export const SERVICES_STORAGE_KEY = 'vws_extension_services'

export const SERVICES_MIGRATION_FLAG_KEY = 'vws_extension_services_migrated_v1'

/** Injected on page before launcher runs */
export interface ScriptKeyBootstrapEntry {
  scriptKey: string
  /** OTA representative baseUrl for this scriptKey. */
  baseUrl: string
  /** GM namespace prefix for `{gmScope}_{key}` storage. */
  gmScope: string
  /** Extension develop flag on the OTA representative Service row. */
  developMode: boolean
  /** Per-file enable toggles (`vws_script_enabled:{scriptKey}:{file}`). */
  enabledScripts: Record<string, boolean>
  /** Per-file alpha bundle subscription (`vws_accept_alpha:{scriptKey}:{file}`). */
  acceptAlphaByFile?: Record<string, boolean>
  /** Per-file client auto-upgrade toggle (`vws_auto_upgrade:{scriptKey}:{file}`, default true). */
  autoUpgradeByFile?: Record<string, boolean>
  /** @deprecated Use {@link acceptAlphaByFile}. */
  acceptAlpha?: boolean
  /** Content hashes for permission registry invalidation. */
  contentHashByFile?: Record<string, string>
}

/** Injected on page before launcher runs */
export interface PageBootstrapConfig {
  extensionVersion: string
  /** Whether the host tab is incognito (for GM_info and debug log routing). */
  incognito?: boolean
  /** One entry per enabled unique scriptKey (deduped). */
  scriptKeys: ScriptKeyBootstrapEntry[]
  /** Script keys with Servers → Permission mode = Full trust (page-world sync seed). */
  permissionTrustScriptKeys?: string[]
  /** @deprecated Legacy single-service mirror of the first scriptKey entry. */
  baseUrl?: string
  scriptKey?: string
  developMode?: boolean
}
