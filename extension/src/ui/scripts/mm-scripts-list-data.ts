import {
  forceSyncScriptKeyScriptsList,
  loadScriptEnabledMapForScriptKey,
  loadScriptInstalledMapForScriptKey,
  loadScriptKeyScriptsGroupsFromCache,
  type ScriptKeyScriptsGroupView,
} from '@ext/shared/extension-storage'
import { readAcceptAlphaMapForScriptKey } from '@ext/shared/extension-storage/accept-alpha'
import { readAutoUpgradeMapForScriptKey } from '@ext/shared/extension-storage/auto-upgrade'
import { loadCachedRemoteSkills, loadLocalSkillDrafts, readSkillEnabledMap, syncRemoteSkillsForEnabledServices } from '@ext/shared/extension-storage/skills-cache'
import { LEGACY_SCRIPT_OTA_DEFAULTS } from '@shared/script-ota-policy'
import type { SkillDescriptor } from '@shared/skills/types'

import type { ScriptKeyGroupView, ScriptRow, SkillRow } from './mm-scripts-types'
import { createMockScriptKeyScriptsGroups, getScriptsDebugOverrides } from './scripts-debug-state'

export interface MmScriptsListDataHost {
  reloadToken: number
  groups: ScriptKeyGroupView[]
  enabledByKey: Map<string, boolean>
  acceptAlphaByFile: Map<string, boolean>
  autoUpgradeByFile: Map<string, boolean>
  scriptTogglesIncognito: boolean
  enabledMapKey(scriptKey: string, file: string): string
  acceptAlphaMapKey(scriptKey: string, file: string): string
  autoUpgradeMapKey(scriptKey: string, file: string): string
  syncServiceFilterOptions(): void
  setLoading(loading: boolean): void
  showLoadingShell(): void
  presentError(message: string): void
  presentEmpty(html: string): void
  setListVisible(visible: boolean): void
  renderGroups(filtered: Array<{ group: ScriptKeyGroupView; rows: ScriptRow[] }>): void
  applyFilters(): void
}

async function applyScriptGroups(
  host: MmScriptsListDataHost,
  root: HTMLElement,
  groups: ScriptKeyScriptsGroupView[],
  emptyEl: HTMLElement,
  remoteSkills: SkillDescriptor[] = []
): Promise<void> {
  const debug = getScriptsDebugOverrides()
  const totalScripts = groups.reduce((sum, g) => sum + g.scripts.length + (g.skills?.length ?? 0), 0)
  if (totalScripts === 0 && remoteSkills.length === 0) {
    host.groups = []
    host.syncServiceFilterOptions()
    host.setListVisible(false)
    host.renderGroups([])
    return
  }

  emptyEl.classList.add('hidden')
  const errorEl = root.querySelector('[data-ref="error"]') as HTMLElement | null
  errorEl?.classList.add('hidden')

  const skillEnabledMap = await readSkillEnabledMap()
  const nextGroups: ScriptKeyGroupView[] = []
  let globalSortIndex = 0
  for (const group of groups) {
    const groupActive = group.active && !debug.forceInactiveGroups
    const enabledByName = await loadScriptEnabledMapForScriptKey(
      group.scriptKey,
      group.scripts.map((s) => s.file),
      { incognito: host.scriptTogglesIncognito }
    )
    const allGroupOtaFiles = [
      ...group.scripts.map((s) => s.file),
      ...(group.skills ?? []).map((sk) => sk.file),
      ...remoteSkills.filter((sk) => sk.source.scriptKey === group.scriptKey && sk.source.filename).map((sk) => sk.source.filename!),
    ]
    const contentHashMap = new Map<string, string | undefined>([
      ...group.scripts.map((s) => [s.file, s.contentHash] as const),
      ...(group.skills ?? []).map((sk) => [sk.file, sk.contentHash] as const),
    ])
    const installedByName = await loadScriptInstalledMapForScriptKey(group.scriptKey, allGroupOtaFiles, contentHashMap)
    const serviceLabel = group.primaryServiceLabel
    const serviceUrl = group.editorBaseUrl.trim().replace(/\/+$/, '')
    const acceptAlphaMap = await readAcceptAlphaMapForScriptKey(group.scriptKey, allGroupOtaFiles)
    const autoUpgradeMap = await readAutoUpgradeMapForScriptKey(group.scriptKey, allGroupOtaFiles)
    const rows: ScriptRow[] = group.scripts.map((s) => {
      const installed = installedByName.get(s.file) !== false
      const enabled = installed && enabledByName.get(s.file) !== false
      host.enabledByKey.set(host.enabledMapKey(group.scriptKey, s.file), enabled)
      const ota = s.ota ?? LEGACY_SCRIPT_OTA_DEFAULTS
      const acceptAlpha = acceptAlphaMap.get(s.file) === true
      host.acceptAlphaByFile.set(host.acceptAlphaMapKey(group.scriptKey, s.file), acceptAlpha)
      const autoUpgrade = autoUpgradeMap.get(s.file) !== false
      host.autoUpgradeByFile.set(host.autoUpgradeMapKey(group.scriptKey, s.file), autoUpgrade)
      return {
        scriptKey: group.scriptKey,
        file: s.file,
        label: s.name,
        description: s.description,
        icon: s.icon,
        version: s.version,
        author: s.author,
        contentHash: s.contentHash,
        updatedAt: s.updatedAt,
        capabilityId: s.capabilityId,
        skillFile: s.skillFile,
        role: s.role,
        source: s.source,
        site: s.site,
        ota,
        acceptAlpha,
        autoUpgrade,
        serviceLabel,
        serviceUrl,
        installed,
        enabled,
        groupActive,
        sortIndex: globalSortIndex++,
      }
    })
    const skillsByFile = new Map<string, SkillRow>()
    for (const metaSkill of group.skills ?? []) {
      const id = `remote:${group.scriptKey}:${metaSkill.file}`
      const installed = installedByName.get(metaSkill.file) !== false
      const ota = metaSkill.ota ?? LEGACY_SCRIPT_OTA_DEFAULTS
      const acceptAlpha = acceptAlphaMap.get(metaSkill.file) === true
      host.acceptAlphaByFile.set(host.acceptAlphaMapKey(group.scriptKey, metaSkill.file), acceptAlpha)
      const autoUpgrade = autoUpgradeMap.get(metaSkill.file) !== false
      host.autoUpgradeByFile.set(host.autoUpgradeMapKey(group.scriptKey, metaSkill.file), autoUpgrade)
      skillsByFile.set(metaSkill.file, {
        id,
        scriptKey: group.scriptKey,
        file: metaSkill.file,
        label: metaSkill.name || metaSkill.file,
        ...(metaSkill.description ? { description: metaSkill.description } : {}),
        ...(metaSkill.version ? { version: metaSkill.version } : {}),
        ...(metaSkill.contentHash ? { contentHash: metaSkill.contentHash } : {}),
        ...(metaSkill.updatedAt ? { updatedAt: metaSkill.updatedAt } : {}),
        ota,
        acceptAlpha,
        autoUpgrade,
        serviceLabel,
        serviceUrl,
        installed,
        enabled: installed && skillEnabledMap[id] !== false,
        groupActive,
      })
    }
    for (const sk of remoteSkills) {
      if (sk.source.scriptKey !== group.scriptKey || !sk.source.filename) continue
      const file = sk.source.filename
      const existing = skillsByFile.get(file)
      const installed = existing?.installed ?? installedByName.get(file) !== false
      const ota = existing?.ota ?? LEGACY_SCRIPT_OTA_DEFAULTS
      const acceptAlpha = existing?.acceptAlpha ?? acceptAlphaMap.get(file) === true
      host.acceptAlphaByFile.set(host.acceptAlphaMapKey(group.scriptKey, file), acceptAlpha)
      const autoUpgrade = existing?.autoUpgrade ?? autoUpgradeMap.get(file) !== false
      host.autoUpgradeByFile.set(host.autoUpgradeMapKey(group.scriptKey, file), autoUpgrade)
      skillsByFile.set(file, {
        id: sk.id,
        scriptKey: group.scriptKey,
        file,
        label: sk.name || existing?.label || file,
        ...(sk.description || existing?.description ? { description: sk.description || existing?.description } : {}),
        ...(sk.version || existing?.version ? { version: sk.version || existing?.version } : {}),
        ...(existing?.contentHash ? { contentHash: existing.contentHash } : {}),
        ...(existing?.updatedAt || sk.updatedAt ? { updatedAt: existing?.updatedAt || sk.updatedAt } : {}),
        ota,
        acceptAlpha,
        autoUpgrade,
        serviceLabel,
        serviceUrl,
        installed,
        enabled: installed && sk.enabled !== false,
        groupActive,
      })
    }
    const skills = Array.from(skillsByFile.values()).sort((a, b) => a.file.localeCompare(b.file))
    nextGroups.push({ ...group, rows, skills })
  }

  host.groups = nextGroups
  host.syncServiceFilterOptions()
  host.setListVisible(true)
  host.applyFilters()
}

/**
 * Load script groups from local cache first, then revalidate from active servers in the background.
 * @param host Scripts list state host
 * @param root Root element containing empty/error placeholders
 * @param options Optional display flags (`showShell` shows skeleton only when local cache is empty)
 * @returns Promise resolved after cache render and background revalidation complete
 */
export async function reloadList(host: MmScriptsListDataHost, root: HTMLElement, options?: { showShell?: boolean }): Promise<void> {
  const token = ++host.reloadToken
  const emptyEl = root.querySelector('[data-ref="empty"]') as HTMLElement | null

  if (!emptyEl) {
    return
  }

  const debug = getScriptsDebugOverrides()

  if (debug.forceLoading) {
    host.showLoadingShell()
    return
  }

  if (token !== host.reloadToken) {
    return
  }

  if (debug.forceError !== null) {
    host.presentError(debug.forceError || debug.errorMessage)
    return
  }

  if (debug.mockSampleRows) {
    await applyScriptGroups(host, root, createMockScriptKeyScriptsGroups(), emptyEl)
    host.setLoading(false)
    return
  }

  let [workingGroups, remoteSkillsOnly, localSkillsOnly] = await Promise.all([
    loadScriptKeyScriptsGroupsFromCache(),
    loadCachedRemoteSkills({ includeUninstalled: true }).catch(() => []),
    loadLocalSkillDrafts().catch(() => []),
  ])
  let cachedSkills = [...localSkillsOnly, ...remoteSkillsOnly]
  if (token !== host.reloadToken) {
    return
  }

  if (debug.forceEmpty) {
    const hasServices = workingGroups.length > 0
    const hint = hasServices
      ? 'No script files on the server. Add <code class="font-mono text-[11px]">.js</code> / <code class="font-mono text-[11px]">.ts</code> files in the editor (rules JSON is not listed here).'
      : 'Configure <strong class="font-medium text-mm-secondary">Servers</strong> (server URL and script key), then reload this page.'
    host.presentEmpty(hint)
    return
  }

  let hasAnyItems = workingGroups.some((g) => g.scripts.length > 0 || (g.skills?.length ?? 0) > 0) || cachedSkills.length > 0
  if (workingGroups.length > 0 && hasAnyItems) {
    await applyScriptGroups(host, root, workingGroups, emptyEl, cachedSkills)
    host.setLoading(false)
  } else if (options?.showShell) {
    host.showLoadingShell()
  }

  const skillsSyncPromise = syncRemoteSkillsForEnabledServices()
    .then(async () => {
      const [freshRemote, freshLocal] = await Promise.all([loadCachedRemoteSkills({ includeUninstalled: true }), loadLocalSkillDrafts().catch(() => [])])
      return [...freshLocal, ...freshRemote]
    })
    .catch(() => null)

  for (const group of workingGroups) {
    if (!group.active) {
      continue
    }
    const fresh = await forceSyncScriptKeyScriptsList(group.scriptKey)
    if (token !== host.reloadToken) {
      return
    }
    if (fresh !== null) {
      const refreshedGroups = await loadScriptKeyScriptsGroupsFromCache()
      workingGroups = workingGroups.map((g) => {
        if (g.scriptKey !== group.scriptKey) return g
        const updatedCacheGroup = refreshedGroups.find((rg) => rg.scriptKey === group.scriptKey)
        return { ...g, scripts: fresh, skills: updatedCacheGroup?.skills ?? g.skills }
      })
      hasAnyItems = workingGroups.some((g) => g.scripts.length > 0 || (g.skills?.length ?? 0) > 0) || cachedSkills.length > 0
      if (hasAnyItems) {
        await applyScriptGroups(host, root, workingGroups, emptyEl, cachedSkills)
        host.setLoading(false)
      }
    }
  }

  const freshSkills = await skillsSyncPromise
  if (token !== host.reloadToken) {
    return
  }
  if (freshSkills !== null) {
    cachedSkills = freshSkills
    hasAnyItems = workingGroups.some((g) => g.scripts.length > 0 || (g.skills?.length ?? 0) > 0) || cachedSkills.length > 0
    if (workingGroups.length > 0 && hasAnyItems) {
      await applyScriptGroups(host, root, workingGroups, emptyEl, cachedSkills)
      host.setLoading(false)
    }
  }

  if (workingGroups.length === 0) {
    host.presentEmpty('Configure <strong class="font-medium text-mm-secondary">Servers</strong> (server URL and script key), then reload this page.')
    return
  }

  if (!hasAnyItems) {
    host.setLoading(false)
    host.presentEmpty(
      'Click <strong class="font-medium text-mm-secondary">+ Local Script</strong> or <strong class="font-medium text-mm-secondary">+ Local Skill</strong> above to author capabilities right in this browser, or connect a workspace in <strong class="font-medium text-mm-secondary">Servers</strong>.'
    )
  }
}
