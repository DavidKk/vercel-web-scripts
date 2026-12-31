import { clearServiceAuth, type PublicExtensionServiceAuthSession } from '@ext/shared/extension-auth'
import { defaultDevelopModeForBaseUrl, formatScriptKeyShort, isValidScriptKeyFormat } from '@ext/shared/extension-services'
import {
  clearActiveServiceId,
  createServiceFromOptions,
  loadOptionsPanelDetail,
  removeService,
  reorderService,
  saveActiveServiceFromOptions,
  setActiveServiceId,
  setPrimarySyncService,
  setServiceEnabled,
  setServiceWorkspaceMeta,
} from '@ext/shared/extension-storage'
import { sendShellMessage } from '@ext/shared/messages'
import { connectOfficialDemoWorkspace, getDemoWorkspaceCopy } from '@ext/shared/official-demo-workspace'
import { loadExtensionSyncMeta, probeWorkspaceMeta, pullAndMergeExtensionSettings } from '@ext/shared/sync/extension-sync-client'
import { type ScriptKeyMeta, type ServiceProfile, SERVICES_STORAGE_KEY } from '@ext/types'
import { autoLocalize, subscribeLocale, t } from '@shared/i18n'
import { showCustomConfirm } from '@shared/ui/confirm-dialog'

import { buildAdminHash, parseAdminHash } from '../admin/mm-admin-hash'
import { subscribeAdminViewActivated } from '../admin/mm-admin-view-lifecycle'
import { bindScrollIndicator } from '../mm-form-components/scroll-indicator'
import { hydrateMmIcons } from '../mm-icons'
import { showMmNotification } from '../mm-notification'
import { initMmTooltipDelegation } from '../shared/mm-tooltip'
import {
  clearBatchTestDismissTimer,
  clearDetailTestTimerOnDisconnect,
  runAllServiceTests,
  runDetailConnectionTest,
  runServiceTestById,
  setDetailTestState as applyDetailTestState,
} from './mm-options-connection-test'
import {
  applyDraftDetail,
  applyServiceDetail,
  clearAllFieldErrors,
  clearFieldError,
  clearOtaHint,
  confirmDiscardDetailChanges as confirmDiscardDetailChangesForm,
  currentDetailModeForHost,
  readFormInput,
  setDetailMode,
  setPermissionModeValue,
  syncScriptKeyFieldOnInput,
  updateAuthSectionState,
  updateScriptKeyHint,
  updateSelfHostGuideBanner,
  updateSuggestedServiceFields,
  updateSyncSectionState,
  validateFormInput,
} from './mm-options-detail-form'
import { bindListDragReorder } from './mm-options-drag-reorder'
import { renderServiceList } from './mm-options-list-render'
import type { DetailFormBaseline, ServiceTestState } from './mm-options-types'
import { getServersDebugOverrides, setServersDebugOverrides, subscribeServersDebug } from './servers-debug-state'

/**
 * Options page controller — multi-service list + detail panel.
 */
export class MmOptionsApp extends HTMLElement {
  private bound = false
  createMode = false
  activeServiceId: string | null = null
  services: ServiceProfile[] = []
  private storageListener: ((changes: Record<string, chrome.storage.StorageChange>, area: string) => void) | undefined
  private runtimeMessageListener: ((message: unknown) => void) | undefined
  private activeAuthSession: PublicExtensionServiceAuthSession | null = null
  testAllRunning = false
  serviceTestTimers = new Map<string, ReturnType<typeof setTimeout>>()
  batchTestDismissTimer: ReturnType<typeof setTimeout> | undefined
  detailTestTimer: ReturnType<typeof setTimeout> | undefined
  dragServiceId: string | null = null
  /** Set on drag-handle mousedown; cleared on mouseup/dragend. Gates row dragstart. */
  listDragRowId: string | null = null
  dropPlaceholderEl: HTMLElement | null = null
  scriptKeyRefCount = 0
  scriptKeyStored = ''
  scriptKeyRevealed = true
  scriptKeyMeta: ScriptKeyMeta[] = []
  gmScopeTouched = false
  permissionModeTouched = false
  labelTouched = false
  developModeTouched = false
  listDragBound = false
  detailFormBaseline: DetailFormBaseline | null = null
  private unsubscribeAdminView: (() => void) | undefined
  private unsubscribeAutoLocalize: (() => void) | undefined
  private unsubscribeLocale: (() => void) | undefined
  private unsubscribeServersDebug: (() => void) | undefined

  connectedCallback(): void {
    if (this.bound) {
      return
    }
    this.bound = true
    this.unsubscribeAutoLocalize = autoLocalize(this)
    this.unsubscribeLocale = subscribeLocale(() => {
      this.refreshLocaleSensitiveUi()
    })
    this.unsubscribeServersDebug = subscribeServersDebug(() => {
      void this.reload({ preserveDraft: this.createMode })
    })
    hydrateMmIcons(this)
    initMmTooltipDelegation(this)
    updateSelfHostGuideBanner(this, { mode: 'empty' })
    this.bindEvents()
    const listScroll = this.querySelector<HTMLElement>('[data-ref="list-scroll"]')
    if (listScroll) bindScrollIndicator(listScroll)
    const detailScroll = this.querySelector<HTMLElement>('.mm-servers-detail-scroll')
    if (detailScroll) bindScrollIndicator(detailScroll)
    this.unsubscribeAdminView = subscribeAdminViewActivated('servers', (route) => {
      void this.reload({ preserveDraft: this.createMode, routeServiceId: route.serviceId })
    })

    this.storageListener = (changes, area) => {
      if (area === 'local' && changes[SERVICES_STORAGE_KEY]) {
        void this.reload({ preserveDraft: this.createMode })
      }
    }
    chrome.storage.onChanged.addListener(this.storageListener)

    this.runtimeMessageListener = (message: unknown) => {
      const msg = message as { type?: string; serviceId?: string; authenticated?: boolean; error?: string } | null
      if (msg?.type !== 'EXT_AUTH_CHANGED') {
        return
      }
      if (msg.error) {
        showMmNotification(t('servers.authFailedToast', { error: msg.error }), 'error')
      } else if (msg.authenticated === true) {
        showMmNotification(t('servers.authSignedInToast'), 'success')
      }
      if (msg.serviceId && msg.serviceId === this.activeServiceId) {
        const active = this.services.find((s) => s.id === this.activeServiceId) ?? null
        void this.refreshActiveAuthStatus(active)
      }
    }
    chrome.runtime.onMessage.addListener(this.runtimeMessageListener)
  }

  disconnectedCallback(): void {
    for (const timer of this.serviceTestTimers.values()) {
      clearTimeout(timer)
    }
    this.serviceTestTimers.clear()
    clearBatchTestDismissTimer(this)
    clearDetailTestTimerOnDisconnect(this)
    if (this.storageListener) {
      chrome.storage.onChanged.removeListener(this.storageListener)
      this.storageListener = undefined
    }
    if (this.runtimeMessageListener) {
      chrome.runtime.onMessage.removeListener(this.runtimeMessageListener)
      this.runtimeMessageListener = undefined
    }
    this.unsubscribeServersDebug?.()
    this.unsubscribeServersDebug = undefined
    this.unsubscribeAdminView?.()
    this.unsubscribeAdminView = undefined
    this.unsubscribeLocale?.()
    this.unsubscribeLocale = undefined
    this.unsubscribeAutoLocalize?.()
    this.unsubscribeAutoLocalize = undefined
  }

  private bindEvents(): void {
    this.querySelector('[data-action="save"]')?.addEventListener('click', () => {
      void this.save()
    })
    this.querySelector('[data-action="reset"]')?.addEventListener('click', () => {
      void this.resetDetailForm()
    })
    this.querySelector('[data-action="test-all"]')?.addEventListener('click', () => {
      void runAllServiceTests(this, this)
    })
    this.querySelector('[data-action="connect-official-demo"]')?.addEventListener('click', () => {
      void this.connectOfficialDemo()
    })
    this.querySelector('[data-action="add-service"]')?.addEventListener('click', () => {
      void (async () => {
        if (!(await this.confirmDiscardDetailChanges())) {
          return
        }
        this.enterCreateMode()
      })()
    })
    this.querySelector('[data-ref="service-list"]')?.addEventListener('click', (event) => {
      const el = event.target as HTMLElement
      const testBtn = el.closest<HTMLElement>('[data-action="test-service"]')
      if (testBtn?.dataset.serviceId) {
        event.preventDefault()
        event.stopPropagation()
        void runServiceTestById(this, this, testBtn.dataset.serviceId)
        return
      }
      const deleteBtn = el.closest<HTMLElement>('[data-action="delete-service-item"]')
      if (deleteBtn?.dataset.serviceId) {
        event.preventDefault()
        event.stopPropagation()
        void this.deleteServiceById(deleteBtn.dataset.serviceId)
        return
      }
      const enableBtn = el.closest<HTMLElement>('[data-action="toggle-service-enabled"]')
      if (enableBtn?.dataset.serviceId) {
        event.preventDefault()
        event.stopPropagation()
        const service = this.services.find((s) => s.id === enableBtn.dataset.serviceId)
        if (service) {
          void this.setServiceEnabledFromList(service.id, !service.enabled)
        }
      }
    })
    this.querySelector('[data-action="delete-service"]')?.addEventListener('click', () => {
      void this.deleteActive()
    })
    this.querySelector('[data-action="test-connection"]')?.addEventListener('click', () => {
      void runDetailConnectionTest(this, this)
    })

    const listEl = this.querySelector('[data-ref="service-list"]') as HTMLUListElement | null
    if (listEl) {
      bindListDragReorder(this, listEl)
    }

    this.querySelector('[data-ref="script-key"]')?.addEventListener('change', () => {
      clearFieldError(this, 'script-key')
      syncScriptKeyFieldOnInput(this, this)
      updateScriptKeyHint(this, this)
      updateSuggestedServiceFields(this, this)
    })
    this.querySelector('[data-ref="base-url"]')?.addEventListener('input', () => {
      clearFieldError(this, 'base-url')
      updateSuggestedServiceFields(this, this)
    })
    this.querySelector('[data-ref="label"]')?.addEventListener('input', () => {
      this.labelTouched = true
      updateSuggestedServiceFields(this, this)
    })
    this.querySelector('[data-ref="gm-scope"]')?.addEventListener('input', () => {
      this.gmScopeTouched = true
    })
    this.querySelector('[data-ref="permission-mode"]')
      ?.closest('mm-select')
      ?.addEventListener('mm-select-change', () => {
        this.permissionModeTouched = true
      })
    this.querySelector('[data-ref="develop-mode"]')?.addEventListener('change', () => {
      this.developModeTouched = true
    })
    this.querySelector('[data-ref="sync-primary"]')?.addEventListener('change', (event) => {
      const input = event.target as HTMLInputElement
      void this.handleTogglePrimarySync(input.checked)
    })
    this.querySelector('[data-action="sync-now"]')?.addEventListener('click', () => {
      void this.handleSyncNow()
    })
    this.querySelector('[data-action="auth-sign-in"]')?.addEventListener('click', () => {
      void this.handleAuthSignIn()
    })
    this.querySelector('[data-action="auth-sign-out"]')?.addEventListener('click', () => {
      void this.handleAuthSignOut()
    })
  }

  private refreshLocaleSensitiveUi(): void {
    renderServiceList(this, this)
    const active = this.services.find((s) => s.id === this.activeServiceId) ?? null
    updateSelfHostGuideBanner(this, { mode: this.createMode ? 'create' : active ? 'service' : 'empty', service: active })
    const modeInput = this.querySelector<HTMLInputElement>('[data-ref="permission-mode"]')
    if (modeInput) {
      setPermissionModeValue(this, modeInput.value === 'trust' ? 'trust' : 'ask')
    }
    updateScriptKeyHint(this, this)
    if (!this.createMode) {
      updateAuthSectionState(this, active, this.activeAuthSession)
      void loadExtensionSyncMeta().then((syncMeta) => {
        updateSyncSectionState(this, active, syncMeta)
      })
    }
  }

  private syncHashRoute(serviceId: string | null): void {
    if (parseAdminHash(location.hash).tab !== 'servers') {
      return
    }
    const nextHash = buildAdminHash(serviceId ? { tab: 'servers', serviceId } : { tab: 'servers' })
    if (location.hash === nextHash) {
      return
    }
    history.replaceState(null, '', nextHash)
  }

  private async reload(options?: { preserveDraft?: boolean; routeServiceId?: string }): Promise<void> {
    let detail = await loadOptionsPanelDetail()
    if (options?.routeServiceId) {
      const target = detail.state.services.find((s) => s.id === options.routeServiceId) ?? detail.state.services.find((s) => s.label === options.routeServiceId)
      if (target) {
        if (detail.service?.id !== target.id) {
          await setActiveServiceId(target.id)
          detail = await loadOptionsPanelDetail()
        }
        this.createMode = false
      }
    }
    this.services = detail.state.services
    this.scriptKeyMeta = detail.state.scriptKeyMeta
    if (!options?.preserveDraft) {
      this.createMode = false
      this.activeServiceId = detail.service?.id ?? null
    } else if (!this.createMode) {
      this.activeServiceId = detail.service?.id ?? null
    }
    this.renderServiceList()
    if (getServersDebugOverrides().forceEmpty) {
      clearOtaHint(this)
      setDetailMode(this, this, 'empty')
      return
    }
    if (this.createMode) {
      setDetailMode(this, this, 'create')
      this.syncHashRoute(null)
      return
    }
    if (this.activeServiceId && detail.service) {
      applyServiceDetail(this, this, detail.service, detail.gmScope, detail.scriptKeyRefCount)
      const syncMeta = await loadExtensionSyncMeta()
      updateSyncSectionState(this, detail.service, syncMeta)
      void this.refreshActiveAuthStatus(detail.service)
      setDetailMode(this, this, 'edit')
      this.syncHashRoute(this.activeServiceId)
      return
    }
    this.activeAuthSession = null
    this.activeServiceId = null
    clearOtaHint(this)
    setDetailMode(this, this, 'empty')
    this.syncHashRoute(null)
  }

  private renderServiceList(): void {
    renderServiceList(this, this)
  }

  async applyServiceReorder(serviceId: string, insertAt: number): Promise<void> {
    const fromIndex = this.services.findIndex((s) => s.id === serviceId)
    if (fromIndex < 0) {
      return
    }
    const clamped = Math.max(0, Math.min(insertAt, this.services.length - 1))
    if (fromIndex === clamped) {
      return
    }
    await reorderService(serviceId, clamped)
    const detail = await loadOptionsPanelDetail()
    this.services = detail.state.services
    this.renderServiceList()
    showMmNotification(t('servers.orderUpdatedToast'), 'success')
  }

  private async setServiceEnabledFromList(serviceId: string, enabled: boolean): Promise<void> {
    const previous = this.services.find((s) => s.id === serviceId)?.enabled
    if (previous === enabled) {
      return
    }
    await setServiceEnabled(serviceId, enabled)
    const detail = await loadOptionsPanelDetail()
    this.services = detail.state.services
    if (!this.createMode && this.activeServiceId === serviceId && detail.service) {
      applyServiceDetail(this, this, detail.service, detail.gmScope, detail.scriptKeyRefCount, { preserveTestUi: true })
    }
    this.renderServiceList()
    showMmNotification(t(enabled ? 'servers.serviceEnabledToast' : 'servers.serviceDisabledToast'), enabled ? 'success' : 'info')
  }

  async selectService(serviceId: string): Promise<void> {
    this.createMode = false
    this.activeServiceId = serviceId
    await setActiveServiceId(serviceId)
    await this.reload()
  }

  async deselectService(): Promise<void> {
    this.createMode = false
    this.activeServiceId = null
    await clearActiveServiceId()
    this.renderServiceList()
    clearOtaHint(this)
    setDetailMode(this, this, 'empty')
    this.syncHashRoute(null)
  }

  private enterCreateMode(): void {
    this.createMode = true
    this.activeServiceId = null
    this.renderServiceList()
    applyDraftDetail(this, this)
    setDetailMode(this, this, 'create')
    this.syncHashRoute(null)
  }

  /** Prompt when leaving Servers detail with unsaved edits (admin tab router). */
  confirmDiscardDetailChanges(): Promise<boolean> {
    return confirmDiscardDetailChangesForm(this, this)
  }

  setDetailTestState(state: ServiceTestState): void {
    applyDetailTestState(this, this, state)
  }

  private async save(): Promise<void> {
    const input = readFormInput(this, this)
    if (!validateFormInput(this, this, input)) {
      return
    }

    try {
      if (this.createMode) {
        const existingScriptKey = this.services.some((s) => s.scriptKey.trim() === input.scriptKey)
        const created = await createServiceFromOptions({
          label: input.label,
          baseUrl: input.baseUrl,
          scriptKey: input.scriptKey,
          enabled: input.enabled,
          developMode: input.developMode,
          gmScope: input.gmScope,
          permissionMode: input.permissionMode,
        })
        void this.probeAndPersistWorkspaceMeta(created.id, created.baseUrl)
        showMmNotification(t(existingScriptKey ? 'servers.serviceCreatedSharedToast' : 'servers.serviceCreatedToast'), 'success')
        if (!isValidScriptKeyFormat(input.scriptKey)) {
          showMmNotification(t('servers.scriptKeyUnusualToast'), 'warn')
        }
        this.createMode = false
        await this.reload()
        return
      }

      if (!this.activeServiceId) {
        showMmNotification(t('servers.selectServiceToSaveToast'), 'error')
        return
      }

      await saveActiveServiceFromOptions({
        serviceId: this.activeServiceId,
        ...input,
        developMode: this.developModeTouched ? input.developMode : defaultDevelopModeForBaseUrl(input.baseUrl),
      })
      void this.probeAndPersistWorkspaceMeta(this.activeServiceId, input.baseUrl)
      showMmNotification(t('servers.savedToast'), 'success')
      if (!isValidScriptKeyFormat(input.scriptKey)) {
        showMmNotification(t('servers.scriptKeyUnusualToast'), 'warn')
      }
      await this.reload()
    } catch (error) {
      showMmNotification(error instanceof Error ? error.message : t('servers.saveFailedToast'), 'error')
    }
  }

  private async confirmResetDetailForm(): Promise<boolean> {
    if (this.createMode) {
      return showCustomConfirm({
        title: t('common.reset'),
        message: t('servers.resetCreateConfirm'),
        danger: true,
      })
    }
    const service = this.activeServiceId ? this.services.find((entry) => entry.id === this.activeServiceId) : undefined
    const name = service?.label.trim() || service?.baseUrl || 'this service'
    return showCustomConfirm({
      title: t('common.reset'),
      message: t('servers.resetSavedConfirm', { name }),
      danger: true,
    })
  }

  private async resetDetailForm(): Promise<void> {
    const mode = currentDetailModeForHost(this, this)
    if (mode === 'empty') {
      return
    }
    if (!(await this.confirmResetDetailForm())) {
      return
    }

    clearAllFieldErrors(this)
    applyDetailTestState(this, this, 'idle')

    if (this.createMode) {
      applyDraftDetail(this, this)
      setDetailMode(this, this, 'create')
      showMmNotification(t('servers.formResetToast'), 'info')
      return
    }

    if (!this.activeServiceId) {
      return
    }

    await this.reload()
    showMmNotification(t('servers.formResetSavedToast'), 'success')
  }

  private async confirmDeleteService(service: ServiceProfile): Promise<boolean> {
    const name = service.label.trim() || service.baseUrl
    return showCustomConfirm({
      title: t('common.delete'),
      message: t('servers.deleteConfirmDetail', { name, url: service.baseUrl, key: formatScriptKeyShort(service.scriptKey) }),
      confirmLabel: t('common.delete'),
      cancelLabel: t('common.cancel'),
      danger: true,
    })
  }

  private async deleteServiceById(serviceId: string): Promise<void> {
    const service = this.services.find((entry) => entry.id === serviceId)
    if (!service) {
      return
    }
    if (!(await this.confirmDeleteService(service))) {
      return
    }
    if (this.activeServiceId === serviceId) {
      this.activeServiceId = null
      this.createMode = false
    }
    await clearServiceAuth(serviceId)
    await removeService(serviceId)
    await this.reload()
    showMmNotification(t('servers.serviceDeletedToast'), 'success')
  }

  private async probeAndPersistWorkspaceMeta(serviceId: string, baseUrl: string): Promise<void> {
    const probed = await probeWorkspaceMeta(baseUrl)
    if (probed.ok && probed.workspaceType) {
      await setServiceWorkspaceMeta(serviceId, probed.workspaceType)
      await this.reload({ preserveDraft: this.createMode })
    }
  }

  private async handleTogglePrimarySync(checked: boolean): Promise<void> {
    if (!this.activeServiceId) {
      return
    }
    try {
      const target = this.services.find((s) => s.id === this.activeServiceId)
      if (checked && target && !target.workspaceType) {
        const probed = await probeWorkspaceMeta(target.baseUrl)
        if (probed.ok && probed.workspaceType) {
          await setServiceWorkspaceMeta(target.id, probed.workspaceType)
          if (probed.workspaceType === 'team') {
            showMmNotification(t('servers.syncTeamForbiddenToast'), 'warn')
            await this.reload()
            return
          }
        }
      }
      await setPrimarySyncService(checked ? this.activeServiceId : null)
      showMmNotification(t(checked ? 'servers.syncPrimaryEnabledToast' : 'servers.syncPrimaryClearedToast'), 'success')
      await this.reload()
    } catch (error) {
      showMmNotification(error instanceof Error ? error.message : t('servers.syncUpdateFailedToast'), 'error')
      await this.reload()
    }
  }

  private async handleSyncNow(): Promise<void> {
    if (!this.activeServiceId) {
      return
    }
    const target = this.services.find((s) => s.id === this.activeServiceId)
    if (!target) {
      return
    }
    const probed = await probeWorkspaceMeta(target.baseUrl)
    if (probed.ok && probed.workspaceType) {
      await setServiceWorkspaceMeta(target.id, probed.workspaceType)
      if (probed.workspaceType === 'team') {
        showMmNotification(t('servers.syncTeamDisabledToast'), 'warn')
        await this.reload()
        return
      }
    }
    const result = await pullAndMergeExtensionSettings({ service: { ...target, workspaceType: probed.workspaceType ?? target.workspaceType } })
    if (result.status === 'synced') {
      showMmNotification(t('servers.syncDoneToast', { pulled: result.appliedKeys.length, pushed: result.pushedKeys.length }), 'success')
    } else if (result.status === 'conflict') {
      showMmNotification(t('servers.syncConflictToast', { keys: result.conflicts.map((c) => c.key).join(', ') }), 'warn')
    } else if (result.status === 'error') {
      showMmNotification(t('servers.syncFailedToast', { error: result.error || 'Unknown error' }), 'error')
    }
    await this.reload()
  }

  private async refreshActiveAuthStatus(service: ServiceProfile | null): Promise<void> {
    if (!service) {
      this.activeAuthSession = null
      updateAuthSectionState(this, null, null)
      return
    }
    const res = await sendShellMessage({ type: 'EXT_AUTH_STATUS', serviceId: service.id }).catch(() => null)
    const session = res && res.ok && 'extAuthSession' in res ? (res.extAuthSession ?? null) : null
    if (this.activeServiceId !== service.id) {
      return
    }
    this.activeAuthSession = session
    updateAuthSectionState(this, service, session)
  }

  private async handleAuthSignIn(): Promise<void> {
    if (!this.activeServiceId) {
      return
    }
    const target = this.services.find((s) => s.id === this.activeServiceId)
    if (!target) {
      return
    }
    const res = await sendShellMessage({
      type: 'EXT_AUTH_LOGIN',
      serviceId: target.id,
      baseUrl: target.baseUrl,
      label: target.label,
    }).catch((err: unknown) => ({ ok: false as const, error: err instanceof Error ? err.message : 'Failed to start sign-in.' }))
    if (!res.ok) {
      showMmNotification(t('servers.authFailedToast', { error: res.error }), 'error')
      return
    }
    showMmNotification(t('servers.authOpeningTab'), 'info')
  }

  private async handleAuthSignOut(): Promise<void> {
    if (!this.activeServiceId) {
      return
    }
    const target = this.services.find((s) => s.id === this.activeServiceId)
    if (!target) {
      return
    }
    await sendShellMessage({
      type: 'EXT_AUTH_LOGOUT',
      serviceId: target.id,
      baseUrl: target.baseUrl,
    }).catch(() => undefined)
    this.activeAuthSession = null
    updateAuthSectionState(this, target, null)
    showMmNotification(t('servers.authSignedOutToast'), 'success')
  }

  private async deleteActive(): Promise<void> {
    if (!this.activeServiceId) {
      return
    }
    await this.deleteServiceById(this.activeServiceId)
  }

  /**
   * Connect (or re-select) the Official Demo Workspace and reload the Servers view.
   * @returns Promise resolving after connection and reload complete
   */
  async connectOfficialDemo(): Promise<void> {
    const btn = this.querySelector<HTMLButtonElement>('[data-action="connect-official-demo"]')
    const labelEl = this.querySelector<HTMLElement>('[data-ref="connect-demo-label"]')
    const copy = getDemoWorkspaceCopy()
    if (btn) btn.disabled = true
    if (labelEl) labelEl.textContent = copy.connectingDemoBtn
    try {
      const { service } = await connectOfficialDemoWorkspace()
      if (getServersDebugOverrides().forceEmpty) {
        setServersDebugOverrides({ forceEmpty: false })
      }
      this.createMode = false
      await setActiveServiceId(service.id)
      await this.reload()
      showMmNotification(copy.connectedDemoToast, 'success')
    } catch (err) {
      showMmNotification(err instanceof Error ? err.message : String(err), 'error')
    } finally {
      if (btn) btn.disabled = false
      if (labelEl) labelEl.textContent = getDemoWorkspaceCopy().connectDemoBtn
    }
  }
}
