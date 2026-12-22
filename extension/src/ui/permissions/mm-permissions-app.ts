import { loadScriptKeyScriptsGroupsFromCache } from '@ext/shared/extension-storage/script-list-cache'
import { navigateExtensionPage } from '@ext/shared/focus-or-open-tab'
import { sendShellMessage } from '@ext/shared/messages'
import { PERMISSION_REGISTRY_CHANGED_MESSAGE_TYPE } from '@ext/shell/permission-manager'
import { autoLocalize, subscribeLocale, t } from '@shared/i18n'
import { type ScriptPermissionCapability, type ScriptPermissionRequest } from '@shared/script-permission'
import { showCustomConfirm } from '@shared/ui/confirm-dialog'

import { subscribeAdminViewActivated } from '../admin/mm-admin-view-lifecycle'
import { bindScrollIndicator } from '../mm-form-components/scroll-indicator'
import type { mmPopupIcons } from '../mm-icons'
import { hydrateMmIcons, setIconSlotKey } from '../mm-icons'
import { buildScriptsPageScriptUrl } from '../scripts/mm-scripts-hash'
import { formatScriptUpdatedAt } from '../shared/mm-format-relative-time'
import { MmToast } from '../shared/mm-toast'
import {
  buildPermissionDisplayRows,
  groupPermissionRowsByScript,
  isDebugPermissionScriptFile,
  type PermissionDisplayRow,
  type PermissionPolicy,
  type PermissionScriptGroup,
  resolvePermissionPolicy,
} from './permission-display-rows'
import { reconcileRowsAfterAdminPolicyPatch } from './permission-policy-patch'
import { createMockPermissionRows, getPermissionsDebugOverrides, subscribePermissionsDebug } from './permissions-debug-state'

type PermissionRow = PermissionDisplayRow

interface PermissionsReloadOptions {
  /** Skip loading placeholder; keep current list visible while refreshing. */
  silent?: boolean
  /** Restore `.mm-permissions-body` scroll after re-render. */
  preserveScroll?: boolean
}

/**
 * Admin permissions tab — view and edit script permission entries.
 */
export class MmPermissionsApp extends HTMLElement {
  private bound = false
  private allRows: PermissionRow[] = []
  private scriptNameByKey = new Map<string, string>()
  private loading = false
  private savingRowId: string | null = null
  private savingGroupKey: string | null = null
  private registryReloadSuppressCount = 0
  private unsubscribeAdminView: (() => void) | undefined
  private unsubscribeDebug: (() => void) | undefined
  private registryListener: ((message: unknown) => void) | undefined
  private unsubscribeAutoLocalize: (() => void) | undefined
  private unsubscribeLocale: (() => void) | undefined
  private readonly toast = new MmToast(document)

  connectedCallback(): void {
    if (this.bound) {
      return
    }
    this.bound = true
    this.unsubscribeAutoLocalize = autoLocalize(this)
    this.unsubscribeLocale = subscribeLocale(() => {
      this.syncFilterSelectLabel()
      this.renderTable({ preserveScroll: true })
    })
    this.bindEvents()
    hydrateMmIcons(this)
    const bodyScroll = this.querySelector<HTMLElement>('[data-ref="body"]')
    if (bodyScroll) bindScrollIndicator(bodyScroll)
    this.registryListener = (message: unknown): void => {
      if (!message || typeof message !== 'object') {
        return
      }
      const typed = message as { type?: unknown }
      if (typed.type === PERMISSION_REGISTRY_CHANGED_MESSAGE_TYPE) {
        if (this.isRegistryReloadSuppressed()) {
          return
        }
        void this.reload(this.shouldPreserveScrollOnReload())
      }
    }
    chrome.runtime.onMessage.addListener(this.registryListener)
    this.unsubscribeDebug = subscribePermissionsDebug(() => {
      void this.reload()
    })
    void this.reload()
    this.unsubscribeAdminView = subscribeAdminViewActivated('permissions', () => {
      void this.reload()
    })
  }

  disconnectedCallback(): void {
    if (this.registryListener) {
      chrome.runtime.onMessage.removeListener(this.registryListener)
      this.registryListener = undefined
    }
    this.unsubscribeAdminView?.()
    this.unsubscribeAdminView = undefined
    this.unsubscribeDebug?.()
    this.unsubscribeDebug = undefined
    this.unsubscribeAutoLocalize?.()
    this.unsubscribeAutoLocalize = undefined
    this.unsubscribeLocale?.()
    this.unsubscribeLocale = undefined
  }

  private bindEvents(): void {
    this.addEventListener('click', (event) => {
      const scriptLink = (event.target as HTMLElement).closest<HTMLButtonElement>('button[data-action="open-script"]')
      if (scriptLink) {
        const scriptKey = scriptLink.dataset.scriptKey
        const file = scriptLink.dataset.scriptFile
        if (scriptKey && file) {
          event.preventDefault()
          navigateExtensionPage(buildScriptsPageScriptUrl(scriptKey, file))
        }
      }
    })
    this.addEventListener('change', (event) => {
      const target = event.target as HTMLElement
      const input = target.closest<HTMLInputElement | HTMLSelectElement>('[data-permission-field]')
      if (input) {
        const field = input.dataset.permissionField
        if (field === 'group-policy') {
          const groupKey = input.dataset.groupKey
          const policy = input.value as PermissionPolicy
          syncPermissionSelectIcon(input)
          if (groupKey && (policy === 'allow' || policy === 'ask' || policy === 'deny')) {
            void this.applyGroupUpdate(groupKey, policy)
          }
          return
        }
        if (field === 'policy') {
          const rowId = input.dataset.rowId
          syncPermissionSelectIcon(input)
          if (!rowId) {
            return
          }
          void this.applyRowUpdate(rowId, input.value as PermissionPolicy)
        }
        return
      }
      const filter = target.closest<HTMLInputElement>('[data-ref="policy-filter"]')
      if (filter) {
        this.syncClearFiltersButton()
        this.renderTable({ preserveScroll: true })
      }
    })
    this.querySelector('[data-ref="search"]')?.addEventListener('input', () => {
      this.syncClearFiltersButton()
      this.renderTable({ preserveScroll: true })
    })
    this.querySelector('[data-action="clear-filters"]')?.addEventListener('click', () => {
      this.clearFilters()
    })
    this.querySelector('[data-action="clear-all"]')?.addEventListener('click', () => {
      void this.clearAllPermissions()
    })
    this.syncClearFiltersButton()
  }

  private isRegistryReloadSuppressed(): boolean {
    return this.registryReloadSuppressCount > 0
  }

  private acquireRegistryReloadSuppress(): void {
    this.registryReloadSuppressCount += 1
  }

  private releaseRegistryReloadSuppress(): void {
    this.registryReloadSuppressCount = Math.max(0, this.registryReloadSuppressCount - 1)
  }

  private shouldPreserveScrollOnReload(): PermissionsReloadOptions {
    const body = this.querySelector<HTMLElement>('[data-ref="body"]')
    const hasList = body?.querySelector('.mm-permissions-list-shell') !== null
    return hasList ? { silent: true, preserveScroll: true } : {}
  }

  private capturePermissionsScrollTop(): number {
    return this.querySelector<HTMLElement>('[data-ref="body"]')?.scrollTop ?? 0
  }

  private restorePermissionsScrollTop(scrollTop: number): void {
    if (scrollTop <= 0) {
      return
    }
    const body = this.querySelector<HTMLElement>('[data-ref="body"]')
    if (!body) {
      return
    }
    const apply = (): void => {
      body.scrollTop = scrollTop
    }
    requestAnimationFrame(() => {
      apply()
      requestAnimationFrame(apply)
    })
  }

  private applyAdminPolicyPatch(registryKeys: readonly string[], policy: PermissionPolicy): void {
    const updatedAt = Date.now()
    this.allRows = reconcileRowsAfterAdminPolicyPatch(this.allRows, registryKeys, policy, updatedAt)
  }

  private syncRowPolicyInDom(row: PermissionRow): void {
    const input = this.querySelector<HTMLInputElement>(`input[data-registry-key="${CSS.escape(row.registryKey)}"][data-permission-field="policy"]`)
    if (input) {
      input.dataset.rowId = row.rowId
      input.value = row.policy
      const selectComp = input.closest('mm-select')
      if (selectComp) {
        const valEl = selectComp.querySelector('[data-ref="select-value"]')
        if (valEl) valEl.textContent = buildPolicyLabel(row.policy)
        syncPermissionSelectIcon(input)
        hydrateMmIcons(selectComp)
        const opts = selectComp.querySelectorAll<HTMLElement>('.mm-select-option')
        for (const opt of opts) {
          opt.setAttribute('aria-selected', String(opt.dataset.value === row.policy))
        }
      }
    }
    const legacySelect = this.querySelector<HTMLSelectElement>(`select[data-registry-key="${CSS.escape(row.registryKey)}"][data-permission-field="policy"]`)
    if (legacySelect) {
      legacySelect.dataset.rowId = row.rowId
      legacySelect.value = row.policy
      syncPermissionSelectIcon(legacySelect)
    }
    const item = (input || legacySelect)?.closest('.mm-permissions-item')
    const updated = item?.querySelector('.mm-permissions-item-updated')
    if (updated) {
      updated.textContent = formatScriptUpdatedAt(row.updatedAt)
    }
  }

  private syncGroupPolicyInDom(groupKey: string, policy: PermissionPolicy): void {
    for (const row of this.allRows) {
      if (`${row.scriptKey}:${row.file}` !== groupKey || !row.editable) {
        continue
      }
      this.syncRowPolicyInDom(row)
    }
    const groupInput = this.querySelector<HTMLInputElement>(`input[data-permission-field="group-policy"][data-group-key="${CSS.escape(groupKey)}"]`)
    if (groupInput) {
      groupInput.value = policy
      const selectComp = groupInput.closest('mm-select')
      if (selectComp) {
        const valEl = selectComp.querySelector('[data-ref="select-value"]')
        if (valEl) valEl.textContent = buildPolicyLabel(policy)
        syncPermissionSelectIcon(groupInput)
        hydrateMmIcons(selectComp)
        const opts = selectComp.querySelectorAll<HTMLElement>('.mm-select-option')
        for (const opt of opts) {
          opt.setAttribute('aria-selected', String(opt.dataset.value === policy))
        }
      }
    }
    const groupSelect = this.querySelector<HTMLSelectElement>(`select[data-group-key="${CSS.escape(groupKey)}"]`)
    if (groupSelect) {
      groupSelect.value = policy
      syncPermissionSelectIcon(groupSelect)
    }
  }

  private getFilterState(): { search: string; policy: 'all' | PermissionPolicy } {
    const search = ((this.querySelector('[data-ref="search"]') as HTMLInputElement | null)?.value ?? '').trim().toLowerCase()
    const policyRaw = (this.querySelector('[data-ref="policy-filter"]') as HTMLInputElement | null)?.value ?? 'all'
    const policy = policyRaw === 'allow' || policyRaw === 'ask' || policyRaw === 'deny' ? policyRaw : 'all'
    return { search, policy }
  }

  private syncClearFiltersButton(): void {
    const btn = this.querySelector<HTMLButtonElement>('[data-action="clear-filters"]')
    if (!btn) {
      return
    }
    const { search, policy } = this.getFilterState()
    btn.disabled = !search && policy === 'all'
  }

  private clearFilters(): void {
    const searchInput = this.querySelector<HTMLInputElement>('[data-ref="search"]')
    if (searchInput) {
      searchInput.value = ''
    }
    const filterInput = this.querySelector<HTMLInputElement>('[data-ref="policy-filter"]')
    if (filterInput) {
      filterInput.value = 'all'
      const selectComp = filterInput.closest('mm-select')
      if (selectComp) {
        const leading = selectComp.querySelector<HTMLElement>('[data-ref="select-leading"]')
        if (leading) {
          setIconSlotKey(leading, 'permissionMixed')
        }
        const opts = selectComp.querySelectorAll<HTMLElement>('.mm-select-option')
        for (const opt of opts) {
          opt.setAttribute('aria-selected', String(opt.dataset.value === 'all'))
        }
        hydrateMmIcons(selectComp)
      }
    }
    this.syncFilterSelectLabel()
    this.syncClearFiltersButton()
    this.renderTable({ preserveScroll: true })
  }

  private syncFilterSelectLabel(): void {
    const filter = this.querySelector<HTMLInputElement>('[data-ref="policy-filter"]')
    const selectComp = filter?.closest('mm-select')
    const valEl = selectComp?.querySelector('[data-ref="select-value"]')
    if (!filter || !valEl) {
      return
    }
    const val = filter.value
    if (val === 'allow' || val === 'ask' || val === 'deny') {
      valEl.textContent = buildPolicyLabel(val)
      return
    }
    valEl.textContent = t('permissions.allPolicies')
  }

  private getFilteredRows(): PermissionRow[] {
    const { search, policy } = this.getFilterState()
    return this.allRows.filter((row) => {
      if (policy !== 'all' && row.policy !== policy) {
        return false
      }
      if (!search) {
        return true
      }
      const localizedCapability = formatLocalizedCapabilityLabel(row.request.capability, row.capability)
      const haystack = [
        row.scriptKey,
        row.file,
        this.resolveScriptName(row.scriptKey, row.file),
        row.capability,
        localizedCapability,
        row.resource,
        row.policy,
        buildPolicyLabel(row.policy),
      ]
        .join(' ')
        .toLowerCase()
      return haystack.includes(search)
    })
  }

  private async reload(options: PermissionsReloadOptions = {}): Promise<void> {
    const { silent = false, preserveScroll = false } = options
    const debug = getPermissionsDebugOverrides()

    if (debug.forceLoading) {
      this.loading = true
      this.render({ preserveScroll })
      return
    }

    if (!silent) {
      this.loading = true
      this.render({ preserveScroll })
    }

    if (debug.forceError !== null) {
      this.loading = false
      this.allRows = []
      this.render({ preserveScroll })
      return
    }

    if (debug.mockSampleRows) {
      this.loading = false
      this.allRows = createMockPermissionRows().map((row) => {
        const scope = row.scope === 'Always' ? 'persistent' : row.scope === 'This tab' ? 'session' : 'once'
        const decision = row.decision === 'Allow' ? 'allow' : 'deny'
        const request: ScriptPermissionRequest = {
          scriptKey: row.scriptKey,
          file: row.file,
          capability: 'network',
          resource: row.resource,
        }
        return {
          rowId: row.key,
          registryKey: row.key,
          request,
          scriptKey: row.scriptKey,
          file: row.file,
          capability: row.capability,
          resource: row.resource,
          decision,
          scope,
          updatedAt: row.updatedAt,
          policy: resolvePermissionPolicy(scope, decision),
          revocable: row.revocable,
          editable: true,
        }
      })
      this.render({ preserveScroll })
      return
    }

    if (debug.forceEmpty) {
      this.loading = false
      this.allRows = []
      this.render({ preserveScroll })
      return
    }

    try {
      await this.loadScriptNameLookup()
      const response = await sendShellMessage({ type: 'GET_SCRIPT_PERMISSION_REGISTRY' })
      if (!response.ok || !('scriptPermissionEntries' in response)) {
        throw new Error(response.ok === false ? response.error : t('permissions.loadFailed'))
      }
      const registryEntries = response.scriptPermissionEntries ?? []
      const sessionEntries = (response.sessionPermissionEntries ?? []).filter((row) => row.request)
      const historyRows = response.permissionHistoryEntries ?? []
      this.allRows = buildPermissionDisplayRows({
        registryEntries,
        sessionEntries,
        historyEntries: historyRows.map((row) => ({
          id: row.id,
          tabId: row.tabId,
          key: row.key,
          request: row.request,
          decision: row.decision,
          remember: row.remember,
          decidedAt: row.decidedAt,
        })),
      })
    } catch (error) {
      this.toast.show(error instanceof Error ? error.message : String(error), 'error')
      this.allRows = []
    } finally {
      this.loading = false
      this.render({ preserveScroll })
    }
  }

  private async loadScriptNameLookup(): Promise<void> {
    try {
      const groups = await loadScriptKeyScriptsGroupsFromCache()
      const next = new Map<string, string>()
      for (const group of groups) {
        for (const script of group.scripts) {
          const name = script.name?.trim() || script.file
          next.set(`${group.scriptKey}:${script.file}`, name)
        }
      }
      this.scriptNameByKey = next
    } catch {
      this.scriptNameByKey = new Map()
    }
  }

  private resolveScriptName(scriptKey: string, file: string): string {
    return this.scriptNameByKey.get(`${scriptKey}:${file}`) ?? file
  }

  private async applyGroupUpdate(groupKey: string, policy: PermissionPolicy): Promise<void> {
    if (this.savingGroupKey === groupKey) {
      return
    }
    const rows = this.allRows.filter((entry) => `${entry.scriptKey}:${entry.file}` === groupKey && entry.editable && entry.policy !== policy)
    if (rows.length === 0) {
      return
    }

    this.savingGroupKey = groupKey
    this.acquireRegistryReloadSuppress()
    try {
      const response = await sendShellMessage({
        type: 'UPDATE_SCRIPT_PERMISSION_ENTRIES',
        updates: rows.map((row) => ({
          registryKey: row.registryKey,
          request: row.request,
          scope: 'persistent' as const,
          decision: policy === 'deny' ? 'deny' : 'allow',
          policy,
        })),
      })
      if (!response.ok) {
        throw new Error(response.error)
      }
      const message = policy === 'ask' ? t('permissions.toastGroupAsk') : t('permissions.toastGroupUpdated', { policy: buildPolicyLabel(policy) })
      const registryKeys = rows.map((row) => row.registryKey)
      this.applyAdminPolicyPatch(registryKeys, policy)
      this.syncGroupPolicyInDom(groupKey, policy)
      this.toast.show(message, 'success')
    } catch (error) {
      this.toast.show(error instanceof Error ? error.message : String(error), 'error')
      this.renderTable({ preserveScroll: true })
    } finally {
      this.savingGroupKey = null
      this.releaseRegistryReloadSuppress()
    }
  }

  private async applyRowUpdate(rowId: string, policy: PermissionPolicy): Promise<void> {
    if (this.savingRowId === rowId) {
      return
    }
    const row = this.allRows.find((entry) => entry.rowId === rowId)
    if (!row || !row.editable) {
      return
    }
    if (row.policy === policy) {
      return
    }

    this.savingRowId = rowId
    this.acquireRegistryReloadSuppress()
    try {
      const response = await sendShellMessage({
        type: 'UPDATE_SCRIPT_PERMISSION_ENTRY',
        registryKey: row.registryKey,
        request: row.request,
        scope: 'persistent',
        decision: policy === 'deny' ? 'deny' : 'allow',
        policy,
      })
      if (!response.ok) {
        throw new Error(response.error)
      }
      const message = policy === 'ask' ? t('permissions.toastRowAsk') : t('permissions.toastRowUpdated')
      this.applyAdminPolicyPatch([row.registryKey], policy)
      const patchedRow = this.allRows.find((entry) => entry.registryKey === row.registryKey)
      if (patchedRow) {
        this.syncRowPolicyInDom(patchedRow)
      }
      this.toast.show(message, 'success')
    } catch (error) {
      this.toast.show(error instanceof Error ? error.message : String(error), 'error')
      this.renderTable({ preserveScroll: true })
    } finally {
      this.savingRowId = null
      this.releaseRegistryReloadSuppress()
    }
  }

  private async confirmClearAllPermissions(): Promise<boolean> {
    return showCustomConfirm({
      title: t('permissions.clearAll'),
      message: t('permissions.clearConfirm'),
      confirmLabel: t('common.confirm'),
      cancelLabel: t('common.cancel'),
      danger: true,
    })
  }

  private async clearAllPermissions(): Promise<void> {
    if (!(await this.confirmClearAllPermissions())) {
      return
    }
    try {
      const response = await sendShellMessage({ type: 'CLEAR_ALL_SCRIPT_PERMISSIONS' })
      if (!response.ok) {
        throw new Error(response.error)
      }
      this.toast.show(t('permissions.toastCleared'), 'success')
      await this.reload()
    } catch (error) {
      this.toast.show(error instanceof Error ? error.message : String(error), 'error')
    }
  }

  private render(options: { preserveScroll?: boolean } = {}): void {
    this.renderTable(options)
  }

  private renderTable(options: { preserveScroll?: boolean } = {}): void {
    const body = this.querySelector<HTMLElement>('[data-ref="body"]')
    const footer = this.querySelector<HTMLElement>('[data-ref="footer"]')
    if (!body) {
      return
    }
    const previousScrollTop = this.capturePermissionsScrollTop()
    const hadList = body.querySelector('.mm-permissions-list-shell') !== null
    const restoreScroll = options.preserveScroll === true && hadList
    const debug = getPermissionsDebugOverrides()
    const setFooter = (text: string | null): void => {
      if (!footer) {
        return
      }
      if (!text) {
        footer.textContent = ''
        footer.classList.add('hidden')
        return
      }
      footer.textContent = text
      footer.classList.remove('hidden')
    }
    if (debug.forceError !== null) {
      body.innerHTML = `<p class="mm-permissions-empty">${escapeHtml(debug.forceError || debug.errorMessage)}</p>`
      setFooter(null)
      return
    }
    if (this.loading) {
      body.innerHTML = `<p class="mm-permissions-empty">${escapeHtml(t('permissions.loading'))}</p>`
      setFooter(null)
      return
    }
    if (this.allRows.length === 0) {
      body.innerHTML = `<p class="mm-permissions-empty">${escapeHtml(t('permissions.emptyNoHistory'))}</p>`
      setFooter(t('permissions.footerEmpty'))
      return
    }
    const visibleRows = this.getFilteredRows()
    if (visibleRows.length === 0) {
      body.innerHTML = `<p class="mm-permissions-empty">${escapeHtml(t('permissions.emptyNoMatch'))}</p>`
      setFooter(t('permissions.footerFiltered', { total: this.allRows.length }))
      return
    }
    const scriptGroups = groupPermissionRowsByScript(visibleRows, this.scriptNameByKey)
    const list = document.createElement('div')
    list.className = 'mm-permissions-cards'
    list.setAttribute('role', 'list')
    for (const group of scriptGroups) {
      list.append(buildPermissionCard(group))
    }
    const shell = document.createElement('div')
    shell.className = 'mm-permissions-list-shell'
    shell.appendChild(list)
    body.replaceChildren(shell)
    hydrateMmIcons(body)
    setFooter(t('permissions.footerSummary', { count: visibleRows.length, scripts: scriptGroups.length }))
    if (restoreScroll) {
      this.restorePermissionsScrollTop(previousScrollTop)
    }
  }
}

function buildPermissionCard(group: PermissionScriptGroup): HTMLElement {
  const article = document.createElement('article')
  article.className = 'mm-permissions-card'
  article.setAttribute('role', 'listitem')
  if (isDebugPermissionScriptFile(group.file)) {
    article.classList.add('mm-permissions-card--debug')
  }

  const header = document.createElement('header')
  header.className = 'mm-permissions-card-head'
  const groupPolicy = buildGroupPolicySelect(group)
  header.innerHTML = `
    <div class="mm-permissions-card-head-main">
      <span class="mm-permissions-index" aria-hidden="true">${group.index}</span>
      ${buildScriptCell(group)}
    </div>
    ${
      groupPolicy
        ? `<div class="mm-permissions-card-head-policy">
            ${groupPolicy}
          </div>`
        : ''
    }
  `

  const items = document.createElement('div')
  items.className = 'mm-permissions-card-items'
  items.innerHTML = `
    <div class="mm-permissions-item-head" aria-hidden="true">
      <span class="mm-permissions-item-capability">${escapeHtml(t('permissions.colCapability'))}</span>
      <span class="mm-permissions-item-resource">${escapeHtml(t('permissions.colResource'))}</span>
      <span class="mm-permissions-item-updated">${escapeHtml(t('permissions.colUpdated'))}</span>
      <span class="mm-permissions-item-policy">${escapeHtml(t('permissions.colPolicy'))}</span>
    </div>
  `
  for (const row of group.rows) {
    const permRow = document.createElement('div')
    permRow.className = 'mm-permissions-item'
    permRow.innerHTML = `
      <span class="mm-permissions-item-capability">${escapeHtml(formatLocalizedCapabilityLabel(row.request.capability, row.capability))}</span>
      <span class="mm-permissions-item-resource"><code class="mm-permissions-resource">${escapeHtml(row.resource)}</code></span>
      <span class="mm-permissions-item-updated">${escapeHtml(formatScriptUpdatedAt(row.updatedAt))}</span>
      <span class="mm-permissions-item-policy">${buildPolicyCell(row)}</span>
    `
    items.appendChild(permRow)
  }

  article.append(header, items)
  return article
}

function buildScriptCell(group: PermissionScriptGroup): string {
  const showSeparateFile = group.scriptName.trim().toLowerCase() !== group.file.trim().toLowerCase()
  const debugBadge = isDebugPermissionScriptFile(group.file) ? `<span class="mm-permissions-debug-badge">${escapeHtml(t('permissions.debugBadge'))}</span>` : ''
  if (!showSeparateFile) {
    return `<div class="mm-permissions-script-cell"><div class="mm-permissions-script-copy">${buildScriptFileLink(group.scriptKey, group.file, group.scriptName)}${debugBadge}</div></div>`
  }
  const nameRow = `<div class="mm-permissions-script-name-row"><span class="mm-permissions-script-name">${escapeHtml(group.scriptName)}</span>${debugBadge}</div>`
  const fileHtml = buildScriptFileLink(group.scriptKey, group.file)
  return `<div class="mm-permissions-script-cell"><div class="mm-permissions-script-copy mm-permissions-script-copy--stacked">${nameRow}${fileHtml}</div></div>`
}

function buildScriptFileLink(scriptKey: string, file: string, label = file): string {
  const className = `mm-permissions-script-file${label === file ? '' : ' mm-permissions-script-file--primary'}`
  if (isDebugPermissionScriptFile(file)) {
    return `<span class="${className} mm-permissions-script-file--static">${escapeHtml(label)}</span>`
  }
  return `<button type="button" class="${className}" data-action="open-script" data-script-key="${escapeAttr(scriptKey)}" data-script-file="${escapeAttr(file)}" title="${escapeAttr(t('permissions.openInScripts'))}">${escapeHtml(label)}</button>`
}

function buildGroupPolicySelect(group: PermissionScriptGroup): string {
  const editableRows = group.rows.filter((row) => row.editable)
  if (editableRows.length === 0) {
    return ''
  }
  const policies = new Set(editableRows.map((row) => row.policy))
  const sharedPolicy = policies.size === 1 ? editableRows[0]?.policy : null
  const displayLabel = sharedPolicy ? buildPolicyLabel(sharedPolicy) : t('permissions.mixed')
  const displayPolicy = sharedPolicy ?? 'mixed'
  const allowLabel = buildPolicyLabel('allow')
  const askLabel = buildPolicyLabel('ask')
  const denyLabel = buildPolicyLabel('deny')
  return `<mm-select class="mm-permissions-select mm-permissions-select--group" data-policy="${escapeAttr(displayPolicy)}">
    <input type="hidden" data-permission-field="group-policy" data-group-key="${escapeAttr(group.groupKey)}" value="${escapeAttr(sharedPolicy ?? '')}" />
    <button type="button" class="mm-select-trigger mm-permissions-select-trigger" data-ref="select-trigger" aria-haspopup="listbox" aria-expanded="false" aria-label="${escapeAttr(t('permissions.setAllAria', { name: group.scriptName }))}">
      <span class="mm-select-leading mm-icon-slot" data-ref="select-leading" data-icon="${policyIconKey(sharedPolicy)}" aria-hidden="true"></span>
      <span class="mm-select-value" data-ref="select-value">${escapeHtml(displayLabel)}</span>
      <span class="mm-select-chevron" aria-hidden="true"><svg viewBox="0 0 20 20" fill="none"><path d="m6 8 4 4 4-4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" /></svg></span>
    </button>
    <div class="mm-select-menu" role="listbox">
      <button type="button" class="mm-select-option" data-value="allow" data-label="${escapeAttr(allowLabel)}" data-icon="permissionAllow" aria-selected="${sharedPolicy === 'allow'}">
        <span class="mm-select-option-icon mm-icon-slot" data-icon="permissionAllow" aria-hidden="true"></span>
        <span class="mm-select-option-label">${escapeHtml(allowLabel)}</span>
      </button>
      <button type="button" class="mm-select-option" data-value="ask" data-label="${escapeAttr(askLabel)}" data-icon="permissionAsk" aria-selected="${sharedPolicy === 'ask'}">
        <span class="mm-select-option-icon mm-icon-slot" data-icon="permissionAsk" aria-hidden="true"></span>
        <span class="mm-select-option-label">${escapeHtml(askLabel)}</span>
      </button>
      <button type="button" class="mm-select-option" data-value="deny" data-label="${escapeAttr(denyLabel)}" data-icon="permissionDeny" aria-selected="${sharedPolicy === 'deny'}">
        <span class="mm-select-option-icon mm-icon-slot" data-icon="permissionDeny" aria-hidden="true"></span>
        <span class="mm-select-option-label">${escapeHtml(denyLabel)}</span>
      </button>
    </div>
  </mm-select>`
}

function buildPolicyCell(row: PermissionRow): string {
  if (!row.editable) {
    return `<span class="mm-permissions-policy-label">${escapeHtml(buildPolicyLabel(row.policy))}</span>`
  }
  return buildPolicySelect(row)
}

function buildPolicySelect(row: PermissionRow): string {
  const policy = row.policy
  const allowLabel = buildPolicyLabel('allow')
  const askLabel = buildPolicyLabel('ask')
  const denyLabel = buildPolicyLabel('deny')
  return `<mm-select class="mm-permissions-select mm-permissions-select--policy" data-policy="${escapeAttr(policy)}">
    <input type="hidden" data-permission-field="policy" data-row-id="${escapeAttr(row.rowId)}" data-registry-key="${escapeAttr(row.registryKey)}" value="${escapeAttr(policy)}" />
    <button type="button" class="mm-select-trigger mm-permissions-select-trigger" data-ref="select-trigger" aria-haspopup="listbox" aria-expanded="false" aria-label="${escapeAttr(t('permissions.policyAria'))}">
      <span class="mm-select-leading mm-icon-slot" data-ref="select-leading" data-icon="${policyIconKey(policy)}" aria-hidden="true"></span>
      <span class="mm-select-value" data-ref="select-value">${escapeHtml(buildPolicyLabel(policy))}</span>
      <span class="mm-select-chevron" aria-hidden="true"><svg viewBox="0 0 20 20" fill="none"><path d="m6 8 4 4 4-4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" /></svg></span>
    </button>
    <div class="mm-select-menu" role="listbox">
      <button type="button" class="mm-select-option" data-value="allow" data-label="${escapeAttr(allowLabel)}" data-icon="permissionAllow" aria-selected="${policy === 'allow'}">
        <span class="mm-select-option-icon mm-icon-slot" data-icon="permissionAllow" aria-hidden="true"></span>
        <span class="mm-select-option-label">${escapeHtml(allowLabel)}</span>
      </button>
      <button type="button" class="mm-select-option" data-value="ask" data-label="${escapeAttr(askLabel)}" data-icon="permissionAsk" aria-selected="${policy === 'ask'}">
        <span class="mm-select-option-icon mm-icon-slot" data-icon="permissionAsk" aria-hidden="true"></span>
        <span class="mm-select-option-label">${escapeHtml(askLabel)}</span>
      </button>
      <button type="button" class="mm-select-option" data-value="deny" data-label="${escapeAttr(denyLabel)}" data-icon="permissionDeny" aria-selected="${policy === 'deny'}">
        <span class="mm-select-option-icon mm-icon-slot" data-icon="permissionDeny" aria-hidden="true"></span>
        <span class="mm-select-option-label">${escapeHtml(denyLabel)}</span>
      </button>
    </div>
  </mm-select>`
}

type PermissionIconKey = keyof typeof mmPopupIcons

function policyIconKey(policy: PermissionPolicy | null): PermissionIconKey {
  if (policy === 'allow') {
    return 'permissionAllow'
  }
  if (policy === 'deny') {
    return 'permissionDeny'
  }
  if (policy === 'ask') {
    return 'permissionAsk'
  }
  return 'permissionMixed'
}

function syncPermissionSelectIcon(el: HTMLElement): void {
  const selectComp = el.closest('mm-select') ?? el.closest('.mm-permissions-select-wrap')
  if (!selectComp) return
  const icon = selectComp.querySelector<HTMLElement>('[data-ref="select-leading"]') ?? selectComp.querySelector<HTMLElement>('.mm-permissions-select-icon')
  const input = selectComp.querySelector<HTMLInputElement>('input[data-permission-field]')
  const val = (input?.value ?? (el as HTMLSelectElement).value) as PermissionPolicy | ''
  if (val === 'allow' || val === 'ask' || val === 'deny') {
    if (icon) setIconSlotKey(icon, policyIconKey(val))
    selectComp.setAttribute('data-policy', val)
    return
  }
  if (icon) setIconSlotKey(icon, 'permissionMixed')
  selectComp.setAttribute('data-policy', 'mixed')
}

function buildPolicyLabel(policy: PermissionPolicy): string {
  if (policy === 'allow') {
    return t('permissions.allow')
  }
  if (policy === 'deny') {
    return t('permissions.deny')
  }
  return t('permissions.ask')
}

function formatLocalizedCapabilityLabel(capability: ScriptPermissionCapability, fallback: string): string {
  switch (capability) {
    case 'network':
      return t('permissions.capNetwork')
    case 'clipboard-write':
      return t('permissions.capClipboardWrite')
    case 'open-tab':
      return t('permissions.capOpenTab')
    case 'download':
      return t('permissions.capDownload')
    case 'capture-screenshot':
      return t('permissions.capCaptureScreenshot')
    case 'unsafe-window':
      return t('permissions.capUnsafeWindow')
    default:
      return fallback
  }
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

function escapeAttr(value: string): string {
  return escapeHtml(value).replace(/'/g, '&#39;')
}
