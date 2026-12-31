import { isDebugLogViewerIncognito } from '@ext/shared/debug-log-utils'
import { ACCEPT_ALPHA_PREFIX, AUTO_UPGRADE_PREFIX } from '@ext/shared/extension-multi-service-pure'
import {
  INCOGNITO_SCRIPT_ENABLED_PREFIX,
  parseScriptEnabledStorageKey,
  parseScriptInstalledStorageKey,
  SCRIPT_ENABLED_PREFIX,
  SCRIPT_INSTALLED_PREFIX,
  SCRIPTKEY_LIST_CACHE_PREFIX,
  setScriptEnabled,
} from '@ext/shared/extension-storage'
import { parseAcceptAlphaStorageKey, setAcceptAlphaForScript } from '@ext/shared/extension-storage/accept-alpha'
import { parseAutoUpgradeStorageKey, setAutoUpgradeForScript } from '@ext/shared/extension-storage/auto-upgrade'
import { SKILLS_CACHE_STORAGE_PREFIX, SKILLS_ENABLED_STORAGE_KEY, SKILLS_LOCAL_STORAGE_KEY } from '@ext/shared/extension-storage/skills-cache'
import { getLocalWorkspaceCopy, LOCAL_SCRIPTS_STORAGE_KEY } from '@ext/shared/local-workspace'
import { sendShellMessage } from '@ext/shared/messages'
import { buildOfficialDemoGitHubFileUrl, getDemoWorkspaceCopy, isOfficialDemoEndpoint } from '@ext/shared/official-demo-workspace'
import { SERVICES_STORAGE_KEY } from '@ext/types'
import { buildCapabilitySuiteGroups } from '@shared/capabilities/capability-grouping'
import { buildCapabilitySkillFilename } from '@shared/capabilities/capability-metadata'
import { autoLocalize, subscribeLocale, t } from '@shared/i18n'

import { type AdminRoute, buildAdminHash, parseAdminHash } from '../admin/mm-admin-hash'
import { subscribeAdminViewActivated } from '../admin/mm-admin-view-lifecycle'
import type { MmSearchSelect } from '../mm-form-components/mm-search-select'
import { hydrateMmIcons } from '../mm-icons'
import { createMmScriptsSwitch } from '../shared/mm-scripts-switch'
import { MmToast } from '../shared/mm-toast'
import { initMmTooltipDelegation, updateMmTooltip } from '../shared/mm-tooltip'
import { computeScriptsFooterStats, formatScriptsFooterText } from './mm-scripts-footer'
import { reloadList } from './mm-scripts-list-data'
import { renderGroupRows, renderSkillFileRow } from './mm-scripts-row-render'
import { bindScrollIndicator, updateScrollIndicator } from './mm-scripts-scroll'
import type { ScriptKeyGroupView, ScriptRow, SkillRow } from './mm-scripts-types'
import { closeCapabilitySourceViewer, openCreateLocalCapabilityModal } from './mm-source-viewer-modal'
import { subscribeScriptsDebug } from './scripts-debug-state'

/**
 * Scripts page — scriptKey-grouped scroll list.
 */
export class MmScriptsApp extends HTMLElement {
  private bound = false
  private storageListener: ((changes: Record<string, chrome.storage.StorageChange>, area: string) => void) | undefined
  enabledByKey = new Map<string, boolean>()
  groups: ScriptKeyGroupView[] = []
  private unsubscribeDebug: (() => void) | undefined
  scrollResizeObserver: ResizeObserver | undefined
  reloadToken = 0
  private pendingScriptFocus: { scriptKey: string; file: string } | null = null
  private focusFilterClearedOnce = false
  private focusDomRetried = false
  private unsubscribeAdminView: (() => void) | undefined
  private masterSwitchInput: HTMLInputElement | null = null
  private masterSwitchRoot: HTMLLabelElement | null = null
  private bulkToggleInProgress = false
  installToggleInProgress = false
  readonly acceptAlphaByFile = new Map<string, boolean>()
  readonly autoUpgradeByFile = new Map<string, boolean>()
  private readonly sectionOpenOverrides = new Map<string, boolean>()
  private readonly collapsedSuites = new Set<string>()
  private readonly collapsedDynamicLists = new Set<string>()
  private visibilityListener: (() => void) | undefined
  readonly scriptTogglesIncognito = isDebugLogViewerIncognito()
  readonly handleListScroll = (): void => updateScrollIndicator(this)
  readonly toast = new MmToast(document)
  private unsubscribeAutoLocalize: (() => void) | undefined
  private unsubscribeLocale: (() => void) | undefined

  connectedCallback(): void {
    if (this.bound) {
      return
    }
    this.bound = true
    this.unsubscribeAutoLocalize = autoLocalize(this)
    this.syncLocalCreateButtonLabels()
    this.unsubscribeLocale = subscribeLocale(() => {
      this.syncLocalCreateButtonLabels()
      this.syncServiceFilterOptions()
      this.applyFilters()
    })
    initMmTooltipDelegation(this)
    this.prepareInitialLoadingShell()
    this.bindEvents()
    this.syncServiceFilterOptions()
    bindScrollIndicator(this, this)
    this.unsubscribeAdminView = subscribeAdminViewActivated('scripts', (route) => {
      closeCapabilitySourceViewer()
      this.captureScriptFocusFromRoute(route)
      void reloadList(this, this, { showShell: true })
    })

    this.unsubscribeDebug = subscribeScriptsDebug(() => {
      void reloadList(this, this, { showShell: true })
    })

    this.visibilityListener = () => {
      if (document.visibilityState === 'visible' && !this.hidden && parseAdminHash(location.hash).tab === 'scripts') {
        void reloadList(this, this)
      }
    }
    document.addEventListener('visibilitychange', this.visibilityListener)

    this.storageListener = (changes, area) => {
      if (area !== 'local') {
        return
      }
      const keys = Object.keys(changes)
      if (keys.length === 0) {
        return
      }
      const onlyScriptToggleKeys = keys.every((key) => this.isScriptEnabledStorageKey(key) || key.startsWith(SCRIPT_INSTALLED_PREFIX))
      const onlyAcceptAlphaKeys = keys.every((key) => key.startsWith(ACCEPT_ALPHA_PREFIX))
      const onlyAutoUpgradeKeys = keys.every((key) => key.startsWith(AUTO_UPGRADE_PREFIX))
      if (onlyAutoUpgradeKeys) {
        for (const key of keys) {
          const parsed = parseAutoUpgradeStorageKey(key)
          if (!parsed) {
            continue
          }
          const autoUpgrade = changes[key].newValue !== false
          const mapKey = this.autoUpgradeMapKey(parsed.scriptKey, parsed.file)
          this.autoUpgradeByFile.set(mapKey, autoUpgrade)
          for (const group of this.groups) {
            if (group.scriptKey !== parsed.scriptKey) {
              continue
            }
            const row = group.rows.find((r) => r.file === parsed.file)
            if (row) {
              row.autoUpgrade = autoUpgrade
            }
            const skill = group.skills?.find((sk) => sk.file === parsed.file)
            if (skill) {
              skill.autoUpgrade = autoUpgrade
            }
          }
        }
        if (!this.bulkToggleInProgress) {
          this.applyFilters()
        }
        return
      }
      if (onlyAcceptAlphaKeys) {
        for (const key of keys) {
          const parsed = parseAcceptAlphaStorageKey(key)
          if (!parsed) {
            continue
          }
          const acceptAlpha = changes[key].newValue === true
          const mapKey = this.acceptAlphaMapKey(parsed.scriptKey, parsed.file)
          this.acceptAlphaByFile.set(mapKey, acceptAlpha)
          for (const group of this.groups) {
            if (group.scriptKey !== parsed.scriptKey) {
              continue
            }
            const row = group.rows.find((r) => r.file === parsed.file)
            if (row) {
              row.acceptAlpha = acceptAlpha
            }
            const skill = group.skills?.find((sk) => sk.file === parsed.file)
            if (skill) {
              skill.acceptAlpha = acceptAlpha
            }
          }
        }
        if (!this.bulkToggleInProgress) {
          this.applyFilters()
        }
        return
      }
      if (onlyScriptToggleKeys) {
        for (const key of keys) {
          if (this.isScriptEnabledStorageKey(key)) {
            const parsed = parseScriptEnabledStorageKey(key)
            if (!parsed || parsed.incognito !== this.scriptTogglesIncognito) {
              continue
            }
            const enabled = changes[key].newValue !== false
            const mapKey = parsed.scriptKey ? `${parsed.scriptKey}:${parsed.file}` : parsed.file
            this.enabledByKey.set(mapKey, enabled)
            for (const group of this.groups) {
              if (parsed.scriptKey && group.scriptKey !== parsed.scriptKey) {
                continue
              }
              const row = group.rows.find((r) => r.file === parsed.file)
              if (row) {
                row.enabled = enabled
              }
            }
            continue
          }

          const parsed = parseScriptInstalledStorageKey(key)
          if (!parsed) {
            continue
          }
          if (typeof changes[key].newValue !== 'boolean') {
            if (!this.bulkToggleInProgress) {
              void reloadList(this, this)
            }
            return
          }
          const installed = changes[key].newValue
          for (const group of this.groups) {
            if (group.scriptKey !== parsed.scriptKey) {
              continue
            }
            const row = group.rows.find((r) => r.file === parsed.file)
            if (row) {
              row.installed = installed
              if (installed) {
                row.enabled = true
              } else {
                row.enabled = false
              }
            }
            const skill = group.skills?.find((sk) => sk.file === parsed.file)
            if (skill) {
              skill.installed = installed
              skill.enabled = installed
            }
          }
        }
        if (!this.bulkToggleInProgress && !this.installToggleInProgress) {
          this.applyFilters()
        }
        return
      }
      if (
        keys.some(
          (k) =>
            k.startsWith(SCRIPTKEY_LIST_CACHE_PREFIX) ||
            k.startsWith(SKILLS_CACHE_STORAGE_PREFIX) ||
            k === SKILLS_ENABLED_STORAGE_KEY ||
            k === SKILLS_LOCAL_STORAGE_KEY ||
            k === LOCAL_SCRIPTS_STORAGE_KEY ||
            k === SERVICES_STORAGE_KEY
        )
      ) {
        if (!this.bulkToggleInProgress) {
          void reloadList(this, this)
        }
      }
    }
    chrome.storage.onChanged.addListener(this.storageListener)
  }

  disconnectedCallback(): void {
    closeCapabilitySourceViewer()
    if (this.storageListener) {
      chrome.storage.onChanged.removeListener(this.storageListener)
    }
    if (this.visibilityListener) {
      document.removeEventListener('visibilitychange', this.visibilityListener)
      this.visibilityListener = undefined
    }
    this.unsubscribeDebug?.()
    this.unsubscribeAdminView?.()
    this.unsubscribeAdminView = undefined
    this.unsubscribeAutoLocalize?.()
    this.unsubscribeAutoLocalize = undefined
    this.unsubscribeLocale?.()
    this.unsubscribeLocale = undefined
    const scroller = this.querySelector('[data-ref="scroller"]') as HTMLElement | null
    scroller?.removeEventListener('scroll', this.handleListScroll)
    this.scrollResizeObserver?.disconnect()
  }

  enabledMapKey(scriptKey: string, file: string): string {
    return `${scriptKey}:${file}`
  }

  private isScriptEnabledStorageKey(key: string): boolean {
    if (this.scriptTogglesIncognito) {
      return key.startsWith(INCOGNITO_SCRIPT_ENABLED_PREFIX)
    }
    return key.startsWith(SCRIPT_ENABLED_PREFIX)
  }

  acceptAlphaMapKey(scriptKey: string, file: string): string {
    return `${scriptKey}:${file}`
  }

  autoUpgradeMapKey(scriptKey: string, file: string): string {
    return `${scriptKey}:${file}`
  }

  async handleAutoUpgradeToggle(scriptKey: string, file: string, autoUpgrade: boolean): Promise<void> {
    await setAutoUpgradeForScript(scriptKey, file, autoUpgrade)
    const mapKey = this.autoUpgradeMapKey(scriptKey, file)
    this.autoUpgradeByFile.set(mapKey, autoUpgrade)
    for (const group of this.groups) {
      const row = group.rows.find((r) => r.scriptKey === scriptKey && r.file === file)
      if (row) {
        row.autoUpgrade = autoUpgrade
      }
      const skill = group.skills?.find((sk) => sk.scriptKey === scriptKey && sk.file === file)
      if (skill) {
        skill.autoUpgrade = autoUpgrade
      }
    }
    this.toast.show(autoUpgrade ? t('scripts.autoUpdateEnabledToast', { file }) : t('scripts.autoUpdateLockedToast', { file }), 'success')
    this.applyFilters()
  }

  async handleAcceptAlphaToggle(scriptKey: string, file: string, acceptAlpha: boolean): Promise<void> {
    await setAcceptAlphaForScript(scriptKey, file, acceptAlpha)
    const mapKey = this.acceptAlphaMapKey(scriptKey, file)
    this.acceptAlphaByFile.set(mapKey, acceptAlpha)
    let isSkillTarget = false
    for (const group of this.groups) {
      const row = group.rows.find((r) => r.scriptKey === scriptKey && r.file === file)
      if (row) {
        row.acceptAlpha = acceptAlpha
      }
      const skill = group.skills?.find((sk) => sk.scriptKey === scriptKey && sk.file === file)
      if (skill) {
        skill.acceptAlpha = acceptAlpha
        isSkillTarget = true
      }
    }
    if (isSkillTarget) {
      this.toast.show(acceptAlpha ? `${file}: OTA track ALP` : `${file}: OTA track STB`)
    } else {
      this.toast.show(acceptAlpha ? `${file}: OTA track ALP — reload tabs to apply` : `${file}: OTA track STB`)
    }
    this.applyFilters()
  }

  private mountMasterSwitch(): void {
    const slot = this.querySelector('[data-ref="list-head"] [data-ref="master-switch"]') as HTMLElement | null
    if (!slot || slot.querySelector('.mm-scripts-switch')) {
      return
    }

    const { root, input } = createMmScriptsSwitch({ variant: 'on-off', checked: true, disabled: true })
    root.classList.add('mm-scripts-master-switch')
    slot.append(root)
    this.masterSwitchRoot = root
    this.masterSwitchInput = input
    this.applyMasterSwitchTooltipPlacement(root)

    input.addEventListener('change', () => {
      void this.applyBulkScriptToggle(input.checked)
    })
  }

  private applyMasterSwitchTooltipPlacement(root: HTMLLabelElement): void {
    root.setAttribute('data-mm-tooltip-placement', 'bottom')
    root.setAttribute('data-mm-tooltip-align', 'center')
    root.setAttribute('data-mm-tooltip-no-flip', '')
  }

  private getActiveScriptRows(): ScriptRow[] {
    return this.groups.flatMap((group) => group.rows.filter((row) => row.groupActive && row.installed))
  }

  private getActiveSkillRows(): SkillRow[] {
    return this.groups.flatMap((group) => (group.skills ?? []).filter((sk) => sk.groupActive && sk.installed))
  }

  private syncMasterSwitchState(): void {
    const input = this.masterSwitchInput
    const root = this.masterSwitchRoot
    if (!input || !root) {
      return
    }

    const rows = this.getActiveScriptRows()
    const skills = this.getActiveSkillRows()
    const totalCount = rows.length + skills.length
    const enabledCount = rows.filter((row) => row.enabled).length + skills.filter((sk) => sk.enabled).length

    if (totalCount === 0) {
      input.checked = false
      input.indeterminate = false
      input.disabled = true
      this.setMasterSwitchTooltip(root, input, t('scripts.masterNone'))
      return
    }

    input.disabled = false
    if (enabledCount === 0) {
      input.checked = false
      input.indeterminate = false
      this.setMasterSwitchTooltip(root, input, t('scripts.masterEnableAll'))
    } else if (enabledCount === totalCount) {
      input.checked = true
      input.indeterminate = false
      this.setMasterSwitchTooltip(root, input, t('scripts.masterDisableAll'))
    } else {
      input.checked = false
      input.indeterminate = true
      this.setMasterSwitchTooltip(root, input, t('scripts.masterPartial'))
    }
  }

  private setMasterSwitchTooltip(root: HTMLLabelElement, input: HTMLInputElement, text: string): void {
    updateMmTooltip(root, text, 'bottom')
    input.setAttribute('aria-label', text)
  }

  private async applyBulkScriptToggle(enabled: boolean): Promise<void> {
    if (this.bulkToggleInProgress) {
      return
    }

    const rows = this.getActiveScriptRows()
    const skills = this.getActiveSkillRows()
    if (rows.length === 0 && skills.length === 0) {
      return
    }

    this.bulkToggleInProgress = true
    try {
      await Promise.all([
        ...rows.map((row) => setScriptEnabled(row.scriptKey, row.file, enabled, { incognito: this.scriptTogglesIncognito })),
        ...skills.map((sk) => sendShellMessage({ type: 'AGENT_SKILLS_TOGGLE', details: { id: sk.id, enabled } }).catch(() => undefined)),
      ])
      for (const row of rows) {
        row.enabled = enabled
        this.enabledByKey.set(this.enabledMapKey(row.scriptKey, row.file), enabled)
      }
      for (const sk of skills) {
        sk.enabled = enabled
      }
      this.applyFilters()
      this.toast.show(enabled ? t('scripts.enableAllToast') : t('scripts.disableAllToast'), 'success')
    } finally {
      this.bulkToggleInProgress = false
    }
  }

  private bindEvents(): void {
    this.mountMasterSwitch()
    this.querySelector('[data-ref="search"]')?.addEventListener('input', () => {
      this.applyFilters()
    })
    this.querySelector('[data-ref="filter"]')?.addEventListener('change', () => {
      this.applyFilters()
    })
    this.querySelector('[data-ref="service-select"]')?.addEventListener('mm-search-select-change', () => {
      this.applyFilters()
    })
    this.querySelector('[data-action="new-local-script"]')?.addEventListener('click', () => {
      void openCreateLocalCapabilityModal({
        kind: 'script',
        toast: this.toast,
        onSaved: () => void reloadList(this, this),
      })
    })
    this.querySelector('[data-action="new-local-skill"]')?.addEventListener('click', () => {
      void openCreateLocalCapabilityModal({
        kind: 'skill',
        toast: this.toast,
        onSaved: () => void reloadList(this, this),
      })
    })
  }

  private syncLocalCreateButtonLabels(): void {
    const localCopy = getLocalWorkspaceCopy()
    const cleanScriptTip = localCopy.newScriptBtn.replace(/^\+\s*/, '')
    const cleanSkillTip = localCopy.newSkillBtn.replace(/^\+\s*/, '')
    const newScriptBtn = this.querySelector<HTMLButtonElement>('[data-ref="new-local-script-btn"]')
    const newSkillBtn = this.querySelector<HTMLButtonElement>('[data-ref="new-local-skill-btn"]')
    if (newScriptBtn) {
      newScriptBtn.setAttribute('aria-label', cleanScriptTip)
      updateMmTooltip(newScriptBtn, cleanScriptTip, 'bottom')
    }
    if (newSkillBtn) {
      newSkillBtn.setAttribute('aria-label', cleanSkillTip)
      updateMmTooltip(newSkillBtn, cleanSkillTip, 'bottom')
    }
  }

  private getServiceSelect(): MmSearchSelect | null {
    return this.querySelector('[data-ref="service-select"]') as MmSearchSelect | null
  }

  syncServiceFilterOptions(): void {
    const select = this.getServiceSelect()
    if (!select) {
      return
    }

    const labels = [
      ...new Set(this.groups.flatMap((group) => [...group.rows.map((row) => row.serviceLabel), ...(group.skills ?? []).map((sk) => sk.serviceLabel)].filter(Boolean))),
    ].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }))

    const current = select.getValue() || 'all'
    const next = current !== 'all' && !labels.includes(current) ? 'all' : current

    const allLabel = t('scripts.allServices')
    const searchInput = select.querySelector<HTMLInputElement>('[data-ref="search"]')
    if (searchInput) {
      searchInput.placeholder = t('scripts.searchServices')
    }
    select.setAttribute('placeholder', allLabel)
    select.setAttribute('search-placeholder', t('scripts.searchServices'))
    select.setOptions([{ value: 'all', label: allLabel }, ...labels.map((label) => ({ value: label, label }))])
    select.setValue(next)
  }

  setLoading(loading: boolean): void {
    if (loading) {
      this.setAttribute('data-loading', '')
    } else {
      this.removeAttribute('data-loading')
    }
    const skeleton = this.querySelector('[data-ref="skeleton"]') as HTMLElement | null
    skeleton?.setAttribute('aria-busy', loading ? 'true' : 'false')
    this.syncScriptsFooterVisibility(loading)
  }

  private syncScriptsFooterVisibility(loading = this.hasAttribute('data-loading')): void {
    const footer = this.querySelector('[data-ref="footer"]') as HTMLElement | null
    if (!footer) {
      return
    }
    footer.classList.toggle('hidden', loading)
  }

  private syncScriptsFooter(options?: { visibleCount?: number; filtered?: boolean }): void {
    const footer = this.querySelector('[data-ref="footer"]') as HTMLElement | null
    if (!footer || this.hasAttribute('data-loading')) {
      return
    }

    const allRows = this.groups.flatMap((group) => group.rows)
    const allSkills = this.groups.flatMap((group) => group.skills ?? [])
    const stats = computeScriptsFooterStats(allRows)
    footer.textContent = formatScriptsFooterText({
      ...stats,
      ...(allSkills.length > 0 ? { skillTotal: allSkills.length } : {}),
      visibleCount: options?.visibleCount,
      filtered: options?.filtered,
    })
    footer.classList.remove('hidden')
  }

  /** HTML already has data-loading; avoid toggling attributes before first paint. */
  private prepareInitialLoadingShell(): void {
    const emptyEl = this.querySelector('[data-ref="empty"]') as HTMLElement | null
    this.setListVisible(false)
    emptyEl?.classList.add('hidden')
    if (!this.hasAttribute('data-loading')) {
      this.setLoading(true)
    }
  }

  /** Show skeleton and hide list before any async storage/API work. */
  showLoadingShell(): void {
    const emptyEl = this.querySelector('[data-ref="empty"]') as HTMLElement | null
    const errorEl = this.querySelector('[data-ref="error"]') as HTMLElement | null
    this.setLoading(true)
    this.setListVisible(false)
    emptyEl?.classList.add('hidden')
    errorEl?.classList.add('hidden')
  }

  presentError(message: string): void {
    const emptyEl = this.querySelector('[data-ref="empty"]') as HTMLElement | null
    const errorEl = this.querySelector('[data-ref="error"]') as HTMLElement | null
    this.groups = []
    this.syncServiceFilterOptions()
    this.setLoading(false)
    emptyEl?.classList.add('hidden')
    this.setListVisible(false)
    this.renderGroups([])
    this.syncScriptsFooter()
    if (errorEl) {
      errorEl.textContent = message
      errorEl.classList.remove('hidden')
    }
  }

  presentEmpty(html: string): void {
    const emptyEl = this.querySelector('[data-ref="empty"]') as HTMLElement | null
    const errorEl = this.querySelector('[data-ref="error"]') as HTMLElement | null
    this.groups = []
    this.syncServiceFilterOptions()
    this.setLoading(false)
    errorEl?.classList.add('hidden')
    this.setListVisible(false)
    this.renderGroups([])
    if (emptyEl) {
      emptyEl.innerHTML = html
      emptyEl.classList.remove('hidden')
    }
    this.syncScriptsFooter()
  }

  setListVisible(visible: boolean): void {
    const listHead = this.querySelector('[data-ref="list-head"]') as HTMLElement | null
    const scrollShell = this.querySelector('[data-ref="scroll-shell"]') as HTMLElement | null
    if (listHead) {
      listHead.classList.toggle('hidden', !visible)
      listHead.setAttribute('aria-hidden', visible ? 'false' : 'true')
    }
    scrollShell?.classList.toggle('hidden', !visible)
    updateScrollIndicator(this)
  }

  applyFilters(): void {
    const search = ((this.querySelector('[data-ref="search"]') as HTMLInputElement | null)?.value ?? '').trim().toLowerCase()
    const filter = ((this.querySelector('[data-ref="filter"]') as HTMLInputElement | null)?.value ?? 'all') as 'all' | 'installed' | 'uninstalled'
    const serviceFilter = this.getServiceSelect()?.getValue() || 'all'

    const filteredGroups: Array<{ group: ScriptKeyGroupView; rows: ScriptRow[]; skills: SkillRow[] }> = []
    let totalRows = 0
    let visibleRows = 0

    for (const group of this.groups) {
      totalRows += group.rows.length + (group.skills?.length ?? 0)
      const rows = group.rows.filter((row) => {
        if (serviceFilter !== 'all' && row.serviceLabel !== serviceFilter) {
          return false
        }
        if (
          search &&
          !row.file.toLowerCase().includes(search) &&
          !row.label.toLowerCase().includes(search) &&
          !(row.capabilityId?.toLowerCase().includes(search) ?? false) &&
          !(row.skillFile?.toLowerCase().includes(search) ?? false) &&
          !(row.site?.toLowerCase().includes(search) ?? false) &&
          !(row.description?.toLowerCase().includes(search) ?? false) &&
          !(row.version?.toLowerCase().includes(search) ?? false) &&
          !(row.author?.toLowerCase().includes(search) ?? false)
        ) {
          return false
        }
        if (filter === 'installed') {
          return row.installed
        }
        if (filter === 'uninstalled') {
          return !row.installed
        }
        return true
      })
      const skills = (group.skills ?? []).filter((sk) => {
        if (serviceFilter !== 'all' && sk.serviceLabel !== serviceFilter) {
          return false
        }
        if (
          search &&
          !sk.file.toLowerCase().includes(search) &&
          !sk.label.toLowerCase().includes(search) &&
          !(sk.description?.toLowerCase().includes(search) ?? false) &&
          !(sk.version?.toLowerCase().includes(search) ?? false)
        ) {
          return false
        }
        if (filter === 'installed') {
          return sk.installed
        }
        if (filter === 'uninstalled') {
          return !sk.installed
        }
        return true
      })
      visibleRows += rows.length + skills.length
      if (rows.length > 0 || skills.length > 0) {
        filteredGroups.push({ group, rows, skills })
      }
    }

    const emptyEl = this.querySelector('[data-ref="empty"]') as HTMLElement | null
    const errorEl = this.querySelector('[data-ref="error"]') as HTMLElement | null
    if (visibleRows === 0 && totalRows > 0 && emptyEl) {
      errorEl?.classList.add('hidden')
      emptyEl.classList.remove('hidden')
      emptyEl.textContent = t('scripts.noScriptsMatch')
      this.setListVisible(false)
    } else if (totalRows > 0 && emptyEl) {
      emptyEl.classList.add('hidden')
      errorEl?.classList.add('hidden')
      this.setListVisible(true)
    }

    this.renderGroups(filteredGroups)
    this.syncMasterSwitchState()
    const hasActiveFilters = Boolean(((this.querySelector('[data-ref="search"]') as HTMLInputElement | null)?.value ?? '').trim()) || filter !== 'all' || serviceFilter !== 'all'
    this.syncScriptsFooter({ visibleCount: visibleRows, filtered: hasActiveFilters })
    this.revealAndFocusPendingScriptRow(hasActiveFilters)
  }

  private captureScriptFocusFromRoute(route: AdminRoute): void {
    if (route.tab !== 'scripts' || route.scripts.kind !== 'script') {
      return
    }
    this.pendingScriptFocus = { scriptKey: route.scripts.scriptKey, file: route.scripts.file }
    this.focusFilterClearedOnce = false
    this.focusDomRetried = false
  }

  private scriptRowExists(scriptKey: string, file: string): boolean {
    return this.groups.some(
      (group) => group.rows.some((row) => row.scriptKey === scriptKey && row.file === file) || Boolean(group.skills?.some((sk) => sk.scriptKey === scriptKey && sk.file === file))
    )
  }

  private clearListFilters(): void {
    const searchInput = this.querySelector('[data-ref="search"]') as HTMLInputElement | null
    const filterInput = this.querySelector('[data-ref="filter"]') as HTMLInputElement | null
    if (searchInput) {
      searchInput.value = ''
    }
    if (filterInput) {
      filterInput.value = 'all'
    }
    this.getServiceSelect()?.setValue('all')
  }

  private findScriptRowElement(scriptKey: string, file: string): HTMLElement | null {
    const content = this.querySelector('[data-ref="content"]') as HTMLElement | null
    if (!content) {
      return null
    }
    for (const row of content.querySelectorAll<HTMLElement>('.mm-script-row')) {
      if (row.dataset.scriptKey === scriptKey && row.dataset.scriptFile === file) {
        return row
      }
    }
    return null
  }

  private clearScriptsHashFocus(): void {
    const route = parseAdminHash(location.hash)
    if (route.tab === 'scripts' && route.scripts.kind === 'script') {
      history.replaceState(null, '', buildAdminHash({ tab: 'scripts', scripts: { kind: 'empty' } }))
    }
  }

  private playScriptRowFocusAnimation(row: HTMLElement): void {
    row.scrollIntoView({ block: 'center', behavior: 'smooth' })
    row.classList.remove('mm-script-row--focus')
    void row.offsetWidth
    row.classList.add('mm-script-row--focus')
    row.addEventListener(
      'animationend',
      () => {
        row.classList.remove('mm-script-row--focus')
      },
      { once: true }
    )
  }

  private revealAndFocusPendingScriptRow(hasActiveFilters: boolean): void {
    const target = this.pendingScriptFocus
    if (!target) {
      return
    }

    if (!this.scriptRowExists(target.scriptKey, target.file)) {
      this.pendingScriptFocus = null
      this.focusFilterClearedOnce = false
      this.focusDomRetried = false
      this.clearScriptsHashFocus()
      this.toast.show(t('scripts.scriptNotFound'), 'error')
      return
    }

    if (hasActiveFilters && !this.focusFilterClearedOnce) {
      this.focusFilterClearedOnce = true
      this.clearListFilters()
      this.applyFilters()
      return
    }

    const rowEl = this.findScriptRowElement(target.scriptKey, target.file)
    if (!rowEl) {
      if (!this.focusDomRetried) {
        this.focusDomRetried = true
        requestAnimationFrame(() => this.revealAndFocusPendingScriptRow(false))
        return
      }
      this.pendingScriptFocus = null
      this.focusFilterClearedOnce = false
      this.focusDomRetried = false
      this.clearScriptsHashFocus()
      return
    }

    this.pendingScriptFocus = null
    this.focusFilterClearedOnce = false
    this.focusDomRetried = false
    this.clearScriptsHashFocus()
    this.playScriptRowFocusAnimation(rowEl)
  }

  private renderSectionGroupBar(options: {
    sectionKey: string
    icon: 'capabilities' | 'scripts' | 'chatSparkle'
    label: string
    count: number
    pillTone: 'emerald' | 'blue' | 'purple'
    hasSearch: boolean
    forceOpen?: boolean
    defaultOpen?: boolean
  }): { bar: HTMLButtonElement; isOpen: boolean } {
    const baseOpen = options.defaultOpen ?? options.count > 0
    const isOpen = Boolean(options.forceOpen) || options.hasSearch || (this.sectionOpenOverrides.get(options.sectionKey) ?? baseOpen)
    const bar = document.createElement('button')
    bar.type = 'button'
    bar.className = 'mm-script-section-bar'
    bar.setAttribute('aria-expanded', String(isOpen))

    const chevronWrap = document.createElement('span')
    chevronWrap.className = `flex w-6 shrink-0 items-center justify-center text-mm-text-muted transition-transform duration-150 ${isOpen ? '' : '-rotate-90'}`
    const chevronSlot = document.createElement('span')
    chevronSlot.className = 'mm-icon-slot !h-3.5 !w-3.5'
    chevronSlot.setAttribute('data-icon', 'chevronDown')
    chevronWrap.append(chevronSlot)

    const titleWrap = document.createElement('span')
    titleWrap.className = 'flex min-w-0 items-center gap-1.5'

    const leadIcon = document.createElement('span')
    leadIcon.className = 'mm-icon-slot !h-3.5 !w-3.5 text-mm-text-muted'
    leadIcon.setAttribute('data-icon', options.icon)

    const labelSpan = document.createElement('span')
    labelSpan.textContent = options.label

    const pillClasses =
      options.pillTone === 'emerald'
        ? 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400'
        : options.pillTone === 'purple'
          ? 'bg-purple-500/12 text-purple-600 dark:text-purple-400'
          : 'bg-mm-accent/12 text-mm-accent'
    const countSpan = document.createElement('span')
    countSpan.className = `inline-flex h-4 min-w-[1.125rem] items-center justify-center rounded-full px-1.5 font-mono text-[10px] font-semibold leading-none ${pillClasses}`
    countSpan.textContent = String(options.count)

    titleWrap.append(leadIcon, labelSpan, countSpan)
    bar.append(chevronWrap, titleWrap)
    bar.addEventListener('click', () => {
      const current = this.sectionOpenOverrides.get(options.sectionKey) ?? baseOpen
      this.sectionOpenOverrides.set(options.sectionKey, !current)
      this.applyFilters()
    })

    return { bar, isOpen }
  }

  renderGroups(filtered: Array<{ group: ScriptKeyGroupView; rows: ScriptRow[]; skills?: SkillRow[] }>): void {
    const content = this.querySelector('[data-ref="content"]') as HTMLElement | null
    if (!content) {
      return
    }
    const filterMode = ((this.querySelector('[data-ref="filter"]') as HTMLInputElement | null)?.value ?? 'all') as 'all' | 'installed' | 'uninstalled'
    const allFilteredScripts = filtered.flatMap(({ rows: groupRows }) => groupRows)
    const allSkills = filtered.flatMap(({ skills, group }) => skills ?? group.skills ?? [])
    // Lookup full unfiltered skill map so a suite opened via script search still displays its paired `.skill.md` file row
    const allKnownSkillsByFile = new Map<string, SkillRow>()
    for (const g of this.groups) {
      for (const sk of g.skills ?? []) {
        allKnownSkillsByFile.set(`${sk.scriptKey}:${sk.file}`, sk)
      }
    }

    const sortInstalledFirst = (rows: ScriptRow[]): ScriptRow[] =>
      [...rows].sort((a, b) => Number(b.installed) - Number(a.installed) || a.sortIndex - b.sortIndex || a.file.localeCompare(b.file))

    const fragment = document.createDocumentFragment()
    let index = 0
    const hasSearch = Boolean(((this.querySelector('[data-ref="search"]') as HTMLInputElement | null)?.value ?? '').trim())

    if (allFilteredScripts.length > 0 || allSkills.length > 0) {
      const grouped = buildCapabilitySuiteGroups({
        scripts: allFilteredScripts,
        getScriptFile: (row) => row.file,
        getScriptStoredMeta: (row) => ({
          capabilityId: row.capabilityId ?? null,
          skillFile: row.skillFile ?? null,
          role: row.role,
          source: row.source,
          site: row.site,
        }),
        skills: allSkills,
        getSkillFile: (sk) => sk.file,
      })

      // 1. Top-level Section Group: CAPABILITIES / 能力套件
      if (grouped.suites.length > 0) {
        const capSection = this.renderSectionGroupBar({
          sectionKey: 'capabilities',
          icon: 'capabilities',
          label: t('scripts.sectionCapabilities'),
          count: grouped.suites.length,
          pillTone: 'emerald',
          hasSearch,
          forceOpen: Boolean(this.pendingScriptFocus),
        })
        fragment.appendChild(capSection.bar)

        for (const suite of grouped.suites) {
          const suiteRows = [...suite.probes.map((p) => p.item), ...suite.adapters.map((a) => a.item)]
          const primaryRow = suiteRows[0]
          if (!primaryRow) continue
          const suiteKey = `${primaryRow.scriptKey}:${suite.capabilityId}`
          const skillFile = suite.skill?.file ?? buildCapabilitySkillFilename(suite.capabilityId)
          const focusTargetsSuite = Boolean(
            this.pendingScriptFocus &&
            this.pendingScriptFocus.scriptKey === primaryRow.scriptKey &&
            (this.pendingScriptFocus.file === skillFile || suiteRows.some((r) => r.file === this.pendingScriptFocus?.file))
          )
          const isSuiteOpen = hasSearch || focusTargetsSuite || !this.collapsedSuites.has(suiteKey)
          const focusTargetsAdapter = Boolean(
            this.pendingScriptFocus && suite.adapters.some((a) => a.item.scriptKey === this.pendingScriptFocus?.scriptKey && a.file === this.pendingScriptFocus?.file)
          )
          const isDynOpen = hasSearch || focusTargetsAdapter || !this.collapsedDynamicLists.has(suiteKey)
          const effectiveSkillRow: SkillRow = suite.skill?.item ??
            allKnownSkillsByFile.get(`${primaryRow.scriptKey}:${skillFile}`) ?? {
              id: `remote:${primaryRow.scriptKey}:${skillFile}`,
              scriptKey: primaryRow.scriptKey,
              file: skillFile,
              label: suite.capabilityId,
              ota: primaryRow.ota,
              acceptAlpha: this.acceptAlphaByFile.get(this.acceptAlphaMapKey(primaryRow.scriptKey, skillFile)) === true,
              autoUpgrade: this.autoUpgradeByFile.get(this.autoUpgradeMapKey(primaryRow.scriptKey, skillFile)) !== false,
              serviceLabel: primaryRow.serviceLabel,
              serviceUrl: primaryRow.serviceUrl,
              installed: true,
              enabled: true,
              groupActive: primaryRow.groupActive,
            }

          const suiteItemCount = 1 + suiteRows.length

          if (!capSection.isOpen) {
            index += suiteItemCount
            continue
          }

          const toggleSuiteOpen = (): void => {
            if (this.collapsedSuites.has(suiteKey)) {
              this.collapsedSuites.delete(suiteKey)
            } else {
              this.collapsedSuites.add(suiteKey)
            }
            this.applyFilters()
          }

          // Folder Group Row (`📁 video-auto-like` — pure group header, NOT a file row)
          const header = document.createElement('div')
          header.className = 'mm-script-suite-head'
          if (!primaryRow.groupActive) {
            header.classList.add('mm-script-row--inactive')
          }
          header.addEventListener('click', () => {
            toggleSuiteOpen()
          })

          // Col 1: Chevron aligned with # index column
          const indexCell = document.createElement('div')
          indexCell.className = 'mm-script-cell mm-script-cell--index'
          const chevronBtn = document.createElement('button')
          chevronBtn.type = 'button'
          chevronBtn.className = `mm-icon-btn-sm text-mm-text-muted hover:text-mm-ink transition-transform duration-150 ${isSuiteOpen ? '' : '-rotate-90'}`
          chevronBtn.setAttribute('aria-expanded', String(isSuiteOpen))
          chevronBtn.setAttribute('aria-label', isSuiteOpen ? 'Collapse capability group' : 'Expand capability group')
          const chevronIcon = document.createElement('span')
          chevronIcon.className = 'mm-icon-slot !h-3.5 !w-3.5'
          chevronIcon.setAttribute('data-icon', 'chevronDown')
          chevronBtn.append(chevronIcon)
          chevronBtn.addEventListener('click', (e) => {
            e.stopPropagation()
            toggleSuiteOpen()
          })
          indexCell.append(chevronBtn)

          // Col 2: Folder icon + capabilityId (pure folder group, matching Web `/editor`)
          const nameCell = document.createElement('div')
          nameCell.className = 'mm-script-cell mm-script-cell--name'
          const nameBlock = document.createElement('div')
          nameBlock.className = 'flex min-w-0 items-center gap-2'

          const folderSlot = document.createElement('span')
          folderSlot.className = 'mm-icon-slot !h-4 !w-4 shrink-0 text-mm-accent'
          folderSlot.setAttribute('data-icon', isSuiteOpen ? 'folderOpen' : 'folder')

          const titleSpan = document.createElement('span')
          titleSpan.className = 'truncate text-xs font-semibold text-mm-ink'
          titleSpan.textContent = suite.capabilityId

          nameBlock.append(folderSlot, titleSpan)
          nameCell.append(nameBlock)

          // Col 3-6: Empty group cells (Skill is rendered as its own child file row below!)
          const fileCell = document.createElement('div')
          fileCell.className = 'mm-script-cell mm-script-cell--file'
          const releaseCell = document.createElement('div')
          releaseCell.className = 'mm-script-cell mm-script-cell--release'
          const otaCell = document.createElement('div')
          otaCell.className = 'mm-script-cell mm-script-cell--ota'
          const autoCell = document.createElement('div')
          autoCell.className = 'mm-script-cell mm-script-cell--auto'

          // Col 7: Open suite in Web Editor (management lives exclusively on Web Server)
          const actionsCell = document.createElement('div')
          actionsCell.className = 'mm-script-cell mm-script-cell--actions'
          if (primaryRow.serviceUrl && !primaryRow.serviceUrl.startsWith('local://')) {
            const isDemoSuite = isOfficialDemoEndpoint({ baseUrl: primaryRow.serviceUrl, scriptKey: primaryRow.scriptKey })
            const openWebLink = document.createElement('a')
            openWebLink.href = isDemoSuite ? buildOfficialDemoGitHubFileUrl(skillFile) : `${primaryRow.serviceUrl}/editor?file=${encodeURIComponent(skillFile)}`
            openWebLink.target = '_blank'
            openWebLink.rel = 'noopener noreferrer'
            openWebLink.className = 'mm-icon-btn-sm text-mm-text-muted hover:text-mm-accent no-underline'
            const openTip = isDemoSuite ? getDemoWorkspaceCopy().viewPublicRepoTip : t('scripts.editInWeb')
            openWebLink.setAttribute('aria-label', openTip)
            updateMmTooltip(openWebLink, openTip, 'bottom')
            const openIcon = document.createElement('span')
            openIcon.className = 'mm-icon-slot'
            openIcon.setAttribute('data-icon', 'externalLink')
            openWebLink.append(openIcon)
            openWebLink.addEventListener('click', (e) => {
              e.stopPropagation()
            })
            actionsCell.append(openWebLink)
          }

          // Col 8: Suite master switch (aggregates installed Skill + installed Probe & Site Adapters)
          const installedSuiteRows = suiteRows.filter((r) => r.installed)
          const totalInSuite = (effectiveSkillRow.installed ? 1 : 0) + installedSuiteRows.length
          const enabledInSuite = (effectiveSkillRow.installed && effectiveSkillRow.enabled ? 1 : 0) + installedSuiteRows.filter((r) => r.enabled).length
          const allSuiteEnabled = totalInSuite > 0 && enabledInSuite === totalInSuite
          const { root: suiteSwitchRoot, input: suiteSwitchInput } = createMmScriptsSwitch({
            variant: 'on-off',
            checked: allSuiteEnabled,
            disabled: !primaryRow.groupActive || totalInSuite === 0,
          })
          suiteSwitchRoot.addEventListener('click', (e) => {
            e.stopPropagation()
          })
          if (enabledInSuite > 0 && enabledInSuite < totalInSuite) {
            suiteSwitchInput.checked = false
            suiteSwitchInput.indeterminate = true
          }
          updateMmTooltip(suiteSwitchRoot, t('scripts.suiteMasterToggleTip'), 'bottom')
          if (primaryRow.groupActive) {
            suiteSwitchInput.addEventListener('change', () => {
              const nextEnabled = suiteSwitchInput.checked
              void this.handleToggleCapabilitySuite(suite.capabilityId, effectiveSkillRow, installedSuiteRows, nextEnabled)
            })
          }

          header.append(indexCell, nameCell, fileCell, releaseCell, otaCell, autoCell, suiteSwitchRoot, actionsCell)
          fragment.appendChild(header)

          if (isSuiteOpen) {
            // Child File Row 1: SKILL file (`*.skill.md`)
            fragment.appendChild(renderSkillFileRow(this, effectiveSkillRow, index, { suiteChild: true }))
            index += 1

            // Child File Row 2+: Probe script(s) (`*.probe.ts`)
            if (suite.probes.length > 0) {
              const probeRows = sortInstalledFirst(suite.probes.map((p) => p.item))
              fragment.appendChild(renderGroupRows(this, probeRows, index, { suiteChild: true }))
              index += probeRows.length
            }

            // Sub-folder Group (`📁 adapters`) + Dynamic Site Adapter file rows (`*.dyn.<domain>.ts`)
            if (suite.adapters.length > 0) {
              const dynHeader = document.createElement('button')
              dynHeader.type = 'button'
              dynHeader.className = 'mm-script-suite-adapters-bar'
              dynHeader.setAttribute('aria-expanded', String(isDynOpen))

              const dynChevronWrap = document.createElement('span')
              dynChevronWrap.className = `flex w-6 shrink-0 items-center justify-center text-mm-text-muted transition-transform duration-150 ${isDynOpen ? '' : '-rotate-90'}`
              const dynChevron = document.createElement('span')
              dynChevron.className = 'mm-icon-slot !h-3.5 !w-3.5'
              dynChevron.setAttribute('data-icon', 'chevronDown')
              dynChevronWrap.append(dynChevron)

              const dynLabelWrap = document.createElement('span')
              dynLabelWrap.className = 'flex min-w-0 items-center gap-1.5'
              const dynFolderIcon = document.createElement('span')
              dynFolderIcon.className = 'mm-icon-slot !h-3.5 !w-3.5 text-mm-accent'
              dynFolderIcon.setAttribute('data-icon', isDynOpen ? 'folderOpen' : 'folder')
              const dynText = document.createElement('span')
              dynText.className = 'font-mono text-[11px] font-medium text-mm-secondary'
              dynText.textContent = 'adapters'
              const dynCount = document.createElement('span')
              dynCount.className =
                'inline-flex h-4 min-w-[1.125rem] items-center justify-center rounded-full bg-mm-accent/12 px-1.5 font-mono text-[10px] font-semibold leading-none text-mm-accent'
              dynCount.textContent = String(suite.adapters.length)
              dynLabelWrap.append(dynFolderIcon, dynText, dynCount)

              dynHeader.append(dynChevronWrap, dynLabelWrap)
              dynHeader.addEventListener('click', () => {
                if (this.collapsedDynamicLists.has(suiteKey)) {
                  this.collapsedDynamicLists.delete(suiteKey)
                } else {
                  this.collapsedDynamicLists.add(suiteKey)
                }
                this.applyFilters()
              })
              fragment.appendChild(dynHeader)

              if (isDynOpen) {
                const adapterRows = sortInstalledFirst(suite.adapters.map((a) => a.item))
                fragment.appendChild(renderGroupRows(this, adapterRows, index, { suiteChild: true }))
                index += adapterRows.length
              } else {
                index += suite.adapters.length
              }
            }
          } else {
            index += suiteItemCount
          }
        }
      }

      // 2. Top-level Section Group: MY SCRIPTS / 独立脚本 (installed first, uninstalled at bottom of group)
      if (grouped.standaloneScripts.length > 0 || !hasSearch) {
        const standaloneRows = sortInstalledFirst(grouped.standaloneScripts.map((s) => s.item))
        const scriptsSection = this.renderSectionGroupBar({
          sectionKey: 'standalone-scripts',
          icon: 'scripts',
          label: t('scripts.sectionMyScripts'),
          count: standaloneRows.length,
          pillTone: 'blue',
          hasSearch,
          forceOpen: Boolean(this.pendingScriptFocus),
        })
        fragment.appendChild(scriptsSection.bar)
        if (scriptsSection.isOpen) {
          if (standaloneRows.length > 0) {
            fragment.appendChild(renderGroupRows(this, standaloneRows, index))
          } else {
            fragment.appendChild(this.createSectionEmptyState(t('editor.noScriptsYet')))
          }
        }
        index += standaloneRows.length
      }

      // 3. Top-level Section Group: STANDALONE SKILLS / 独立技能 (installed first, uninstalled at bottom of group)
      if (grouped.standaloneSkills.length > 0 || (!hasSearch && filterMode !== 'uninstalled')) {
        const sortedStandaloneSkills = [...grouped.standaloneSkills].sort((a, b) => Number(b.item.installed) - Number(a.item.installed) || a.file.localeCompare(b.file))
        const skillsSection = this.renderSectionGroupBar({
          sectionKey: 'standalone-skills',
          icon: 'chatSparkle',
          label: t('scripts.sectionStandaloneSkills'),
          count: sortedStandaloneSkills.length,
          pillTone: 'purple',
          hasSearch,
          forceOpen: Boolean(this.pendingScriptFocus),
        })
        fragment.appendChild(skillsSection.bar)
        if (skillsSection.isOpen) {
          if (sortedStandaloneSkills.length > 0) {
            for (const entry of sortedStandaloneSkills) {
              fragment.appendChild(renderSkillFileRow(this, entry.item, index))
              index += 1
            }
          } else {
            fragment.appendChild(this.createSectionEmptyState(t('editor.noSkillsYet')))
          }
        } else {
          index += sortedStandaloneSkills.length
        }
      }
    }

    content.replaceChildren(fragment)
    hydrateMmIcons(content)
    updateScrollIndicator(this)
  }

  private createSectionEmptyState(title: string): HTMLElement {
    const wrap = document.createElement('div')
    wrap.className = 'mm-nodata !flex-none !py-6 border-0 border-b border-solid border-mm-border-light/40'

    const icon = document.createElement('span')
    icon.className = 'mm-nodata-icon'
    icon.setAttribute('data-icon', 'nodata')
    icon.setAttribute('aria-hidden', 'true')

    const titleEl = document.createElement('p')
    titleEl.className = 'mm-nodata-title'
    titleEl.textContent = title

    wrap.append(icon, titleEl)
    return wrap
  }

  async handleSkillToggle(skill: SkillRow, enabled: boolean): Promise<void> {
    const res = await sendShellMessage({
      type: 'AGENT_SKILLS_TOGGLE',
      details: { id: skill.id, enabled },
    })
    if (!res.ok) {
      this.toast.show(res.error || t('agents.skillToggleFailedToast'), 'error')
      return
    }
    for (const group of this.groups) {
      const target = group.skills?.find((sk) => sk.id === skill.id || (sk.scriptKey === skill.scriptKey && sk.file === skill.file))
      if (target) {
        target.enabled = enabled
      }
    }
    this.applyFilters()
    this.toast.show(enabled ? t('scripts.enabledFileToast', { file: skill.file }) : t('scripts.disabledFileToast', { file: skill.file }), 'success')
  }

  private async handleToggleCapabilitySuite(capabilityId: string, skill: SkillRow, rows: ScriptRow[], enabled: boolean): Promise<void> {
    if (this.bulkToggleInProgress) return
    this.bulkToggleInProgress = true
    try {
      await Promise.all([
        ...rows.map((row) => setScriptEnabled(row.scriptKey, row.file, enabled, { incognito: this.scriptTogglesIncognito })),
        ...(skill.installed ? [sendShellMessage({ type: 'AGENT_SKILLS_TOGGLE', details: { id: skill.id, enabled } }).catch(() => undefined)] : []),
      ])
      if (skill.installed) {
        skill.enabled = enabled
        for (const group of this.groups) {
          const targetSkill = group.skills?.find((sk) => sk.id === skill.id || (sk.scriptKey === skill.scriptKey && sk.file === skill.file))
          if (targetSkill) {
            targetSkill.enabled = enabled
          }
        }
      }
      for (const row of rows) {
        row.enabled = enabled
        this.enabledByKey.set(this.enabledMapKey(row.scriptKey, row.file), enabled)
      }
      this.applyFilters()
      const totalItems = (skill.installed ? 1 : 0) + rows.length
      this.toast.show(
        enabled ? t('scripts.suiteEnabledToast', { name: capabilityId, count: totalItems }) : t('scripts.suitePausedToast', { name: capabilityId, count: totalItems }),
        'success'
      )
    } finally {
      this.bulkToggleInProgress = false
    }
  }
}
