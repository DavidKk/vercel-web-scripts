import type { PublicExtensionServiceAuthSession } from '@ext/shared/extension-auth'
import {
  defaultDevelopModeForBaseUrl,
  defaultLabelFromBaseUrl,
  getGmScopeForScriptKey,
  getPermissionModeForScriptKey,
  isValidScriptKeyFormat,
  resolveOtaEndpoint,
} from '@ext/shared/extension-services'
import { getDemoWorkspaceCopy, MAGKY_SELF_HOST_DEPLOY_URL, MAGKY_SOURCE_GITHUB_URL } from '@ext/shared/official-demo-workspace'
import { DEFAULT_CONFIG, type ExtensionSyncMeta, type ScriptKeyMeta, type ServiceProfile } from '@ext/types'
import { t } from '@shared/i18n'
import type { ScriptPermissionMode } from '@shared/script-permission'
import { showCustomConfirm } from '@shared/ui/confirm-dialog'

import type { MmSecretInput } from '../mm-form-components/mm-secret-input'
import { setIconSlotKey } from '../mm-icons'
import { updateMmTooltip } from '../shared/mm-tooltip'
import { type DetailFieldRef, type DetailFormBaseline, type DetailFormInput, type DetailMode, type ServiceTestState } from './mm-options-types'

export interface MmOptionsDetailFormHost {
  createMode: boolean
  activeServiceId: string | null
  services: ServiceProfile[]
  scriptKeyMeta: ScriptKeyMeta[]
  scriptKeyRefCount: number
  scriptKeyStored: string
  scriptKeyRevealed: boolean
  labelTouched: boolean
  gmScopeTouched: boolean
  permissionModeTouched: boolean
  developModeTouched: boolean
  detailFormBaseline: DetailFormBaseline | null
  testAllRunning: boolean
  setDetailTestState(state: ServiceTestState): void
}

export function applyDraftDetail(host: MmOptionsDetailFormHost, root: HTMLElement): void {
  clearAllFieldErrors(root)
  host.setDetailTestState('idle')
  host.labelTouched = false
  host.gmScopeTouched = false
  host.permissionModeTouched = false
  host.developModeTouched = false
  ;(root.querySelector('[data-ref="label"]') as HTMLInputElement).value = ''
  ;(root.querySelector('[data-ref="base-url"]') as HTMLInputElement).value = DEFAULT_CONFIG.baseUrl
  host.scriptKeyStored = ''
  host.scriptKeyRevealed = true
  ;(root.querySelector('[data-ref="enabled"]') as HTMLInputElement).checked = true
  ;(root.querySelector('[data-ref="develop-mode"]') as HTMLInputElement).checked = defaultDevelopModeForBaseUrl(DEFAULT_CONFIG.baseUrl)
  setScriptKeyBadge(host, root, 0)
  updateSuggestedServiceFields(host, root)
  setPermissionModeValue(root, 'ask')
  syncScriptKeyFieldDisplay(host, root)
  updateScriptKeyHint(host, root)
  clearOtaHint(root)
  updateAuthSectionState(root, null, null)
  updateSyncSectionState(root, null, null)
  updateSelfHostGuideBanner(root, { mode: 'create' })
  captureDetailFormBaseline(host, root)
}

export function applyServiceDetail(
  host: MmOptionsDetailFormHost,
  root: HTMLElement,
  service: ServiceProfile,
  gmScope: string,
  scriptKeyRefCount: number,
  options?: { preserveTestUi?: boolean }
): void {
  clearAllFieldErrors(root)
  if (!options?.preserveTestUi) {
    host.setDetailTestState('idle')
  }
  host.labelTouched = false
  host.gmScopeTouched = false
  host.permissionModeTouched = false
  host.developModeTouched = false
  ;(root.querySelector('[data-ref="label"]') as HTMLInputElement).value = service.label
  ;(root.querySelector('[data-ref="base-url"]') as HTMLInputElement).value = service.baseUrl
  host.scriptKeyStored = service.scriptKey
  host.scriptKeyRevealed = false
  ;(root.querySelector('[data-ref="gm-scope"]') as HTMLInputElement).value = gmScope
  setPermissionModeValue(root, getPermissionModeForScriptKey(service.scriptKey, host.scriptKeyMeta))
  ;(root.querySelector('[data-ref="enabled"]') as HTMLInputElement).checked = service.enabled
  ;(root.querySelector('[data-ref="develop-mode"]') as HTMLInputElement).checked = service.developMode === true
  setScriptKeyBadge(host, root, scriptKeyRefCount)
  syncScriptKeyFieldDisplay(host, root)
  updateScriptKeyHint(host, root)
  updateOtaHint(host, root, service)
  updateAuthSectionState(root, service, null)
  updateSyncSectionState(root, service, null)
  updateSelfHostGuideBanner(root, { mode: 'service', service })
  captureDetailFormBaseline(host, root)
}

/**
 * Sync localized self-hosting deployment hints in both the empty right pane and the Add / Read-only Service form.
 * @param root Servers options panel root element
 * @param context Current detail view state (`empty`, `create`, or active `service`)
 */
export function updateSelfHostGuideBanner(root: HTMLElement, context: { mode: 'empty' | 'create' | 'service'; service?: ServiceProfile | null }): void {
  const copy = getDemoWorkspaceCopy()

  // 1. Empty state card (always kept localized so switching back to empty state shows current locale)
  const emptyTitle = root.querySelector<HTMLElement>('[data-ref="empty-self-host-title"]')
  const emptyDesc = root.querySelector<HTMLElement>('[data-ref="empty-self-host-desc"]')
  const emptyDeploy = root.querySelector<HTMLAnchorElement>('[data-ref="empty-self-host-deploy-label"]')
  const emptyGithub = root.querySelector<HTMLAnchorElement>('[data-ref="empty-self-host-github-label"]')
  if (emptyTitle) emptyTitle.textContent = copy.selfHostTitle
  if (emptyDesc) emptyDesc.textContent = copy.selfHostCreateDesc
  if (emptyDeploy) {
    emptyDeploy.textContent = copy.selfHostDeployBtn
    const anchor = emptyDeploy.closest('a')
    if (anchor) anchor.href = MAGKY_SELF_HOST_DEPLOY_URL
  }
  if (emptyGithub) {
    emptyGithub.textContent = copy.selfHostGithubBtn
    const anchor = emptyGithub.closest('a')
    if (anchor) anchor.href = MAGKY_SOURCE_GITHUB_URL
  }

  // 2. Top-of-form helper banner (shown when adding a new server via `+`, or when viewing a read-only Team/Demo server)
  const formCard = root.querySelector<HTMLElement>('[data-ref="form-self-host-card"]')
  if (!formCard) return
  const isReadOnlyService = context.mode === 'service' && Boolean(context.service && (context.service.workspaceType === 'team' || context.service.readOnly))
  const showFormBanner = context.mode === 'create' || isReadOnlyService
  formCard.classList.toggle('hidden', !showFormBanner)

  const formTitle = formCard.querySelector<HTMLElement>('[data-ref="form-self-host-title"]')
  const formDesc = formCard.querySelector<HTMLElement>('[data-ref="form-self-host-desc"]')
  const formDeploy = formCard.querySelector<HTMLElement>('[data-ref="form-self-host-deploy-label"]')
  const formGithub = formCard.querySelector<HTMLElement>('[data-ref="form-self-host-github-label"]')
  if (formTitle) formTitle.textContent = copy.selfHostTitle
  if (formDesc) formDesc.textContent = isReadOnlyService ? copy.selfHostReadOnlyDesc : copy.selfHostCreateDesc
  if (formDeploy) {
    formDeploy.textContent = copy.selfHostDeployBtn
    const anchor = formDeploy.closest('a')
    if (anchor) anchor.href = MAGKY_SELF_HOST_DEPLOY_URL
  }
  if (formGithub) {
    formGithub.textContent = copy.selfHostGithubBtn
    const anchor = formGithub.closest('a')
    if (anchor) anchor.href = MAGKY_SOURCE_GITHUB_URL
  }
}

/**
 * Update the per-service Account session status and Sign in / Sign out buttons.
 */
export function updateAuthSectionState(root: HTMLElement, service: ServiceProfile | null, authSession: PublicExtensionServiceAuthSession | null): void {
  const statusEl = root.querySelector('[data-ref="auth-status"]') as HTMLElement | null
  const signInWrap = root.querySelector('[data-ref="auth-sign-in-wrap"]') as HTMLElement | null
  const signInBtn = root.querySelector('[data-action="auth-sign-in"]') as HTMLButtonElement | null
  const signOutWrap = root.querySelector('[data-ref="auth-sign-out-wrap"]') as HTMLElement | null
  const signOutBtn = root.querySelector('[data-action="auth-sign-out"]') as HTMLButtonElement | null

  if (!service) {
    if (statusEl) statusEl.textContent = t('servers.authSaveFirst')
    signInWrap?.classList.remove('hidden')
    if (signInBtn) signInBtn.disabled = true
    signOutWrap?.classList.add('hidden')
    if (signOutBtn) signOutBtn.disabled = true
    return
  }

  const isSignedIn = Boolean(authSession?.user?.username)
  if (statusEl) {
    statusEl.textContent = isSignedIn ? t('servers.authSignedInAs', { username: authSession!.user.username }) : t('servers.authNotSignedIn')
  }
  signInWrap?.classList.toggle('hidden', isSignedIn)
  if (signInBtn) signInBtn.disabled = isSignedIn
  signOutWrap?.classList.toggle('hidden', !isSignedIn)
  if (signOutBtn) signOutBtn.disabled = !isSignedIn
}

/**
 * Update the Settings Sync section badges, primary toggle availability/tooltip, and last sync status.
 */
export function updateSyncSectionState(root: HTMLElement, service: ServiceProfile | null, syncMeta: ExtensionSyncMeta | null): void {
  const badge = root.querySelector('[data-ref="workspace-type-badge"]') as HTMLElement | null
  const primaryInput = root.querySelector('[data-ref="sync-primary"]') as HTMLInputElement | null
  const primaryWrap = root.querySelector('[data-ref="sync-primary-switch-wrap"]') as HTMLElement | null
  const statusEl = root.querySelector('[data-ref="sync-status"]') as HTMLElement | null
  const syncBtn = root.querySelector('[data-action="sync-now"]') as HTMLButtonElement | null

  if (!service) {
    if (badge) badge.textContent = 'Pending save'
    if (primaryInput) {
      primaryInput.checked = false
      primaryInput.disabled = true
    }
    if (primaryWrap) primaryWrap.setAttribute('data-mm-tooltip', t('servers.syncSaveFirst'))
    if (syncBtn) {
      syncBtn.disabled = true
      syncBtn.setAttribute('data-mm-tooltip', t('servers.syncSaveFirstTip'))
    }
    if (statusEl) statusEl.textContent = t('servers.syncSaveToDetect')
    return
  }

  const wsLabel =
    service.workspaceType === 'team'
      ? t('servers.syncWorkspaceTeam')
      : service.workspaceType === 'personal'
        ? t('servers.syncWorkspacePersonal')
        : t('servers.syncWorkspaceUnprobed')
  if (badge) badge.textContent = wsLabel

  const isTeam = service.workspaceType === 'team'
  const canSetPrimary = service.enabled && !isTeam
  const disabledReason = isTeam ? t('servers.syncTeamDisabledTip') : !service.enabled ? t('servers.syncEnableFirstTip') : ''

  if (primaryInput) {
    primaryInput.checked = service.syncRole === 'primary' && !isTeam
    primaryInput.disabled = !canSetPrimary
  }
  if (primaryWrap) {
    if (disabledReason) {
      primaryWrap.setAttribute('data-mm-tooltip', disabledReason)
      updateMmTooltip(primaryWrap, disabledReason)
    } else {
      primaryWrap.removeAttribute('data-mm-tooltip')
      updateMmTooltip(primaryWrap, '')
    }
  }

  const isPrimary = service.syncRole === 'primary' && !isTeam && service.enabled
  if (syncBtn) {
    syncBtn.disabled = !isPrimary
    const syncTip = isPrimary ? t('servers.syncNowTip') : isTeam ? t('servers.syncTeamDisabledTip') : t('servers.syncEnablePrimaryFirstTip')
    syncBtn.setAttribute('data-mm-tooltip', syncTip)
    updateMmTooltip(syncBtn, syncTip)
  }

  if (statusEl) {
    if (isTeam) {
      statusEl.textContent = t('servers.syncTeamStatus')
    } else if (!isPrimary) {
      statusEl.textContent = t('servers.syncTurnOnStatus')
    } else if (syncMeta?.serviceId === service.id && syncMeta.lastError) {
      statusEl.textContent = `Last sync error: ${syncMeta.lastError}`
    } else if (syncMeta?.serviceId === service.id && syncMeta.lastSyncedAt) {
      const dirtySuffix = syncMeta.dirtyKeys.length > 0 ? ` (${syncMeta.dirtyKeys.length} pending)` : ''
      statusEl.textContent = `Last synced: ${new Date(syncMeta.lastSyncedAt).toLocaleString()}${dirtySuffix}`
    } else {
      statusEl.textContent = t('servers.syncReadyStatus')
    }
  }
}

export function clearOtaHint(root: HTMLElement): void {
  const hint = root.querySelector('[data-ref="ota-hint"]') as HTMLElement | null
  if (!hint) {
    return
  }
  hint.hidden = true
  hint.removeAttribute('data-mm-tooltip')
  hint.removeAttribute('aria-label')
  updateMmTooltip(hint, '')
}

/** Explain when the selected row is not the OTA representative for its script key. */
export function updateOtaHint(host: MmOptionsDetailFormHost, root: HTMLElement, service: ServiceProfile): void {
  const hint = root.querySelector('[data-ref="ota-hint"]') as HTMLElement | null
  if (!hint) {
    return
  }
  const ota = resolveOtaEndpoint(service.scriptKey, host.services)
  if (!service.enabled) {
    hint.hidden = false
    const text = 'This server is disabled and is not used for OTA. Enable it or pick another row.'
    hint.setAttribute('data-mm-tooltip', text)
    hint.setAttribute('aria-label', text)
    updateMmTooltip(hint, text)
    return
  }
  if (ota && ota.id !== service.id) {
    hint.hidden = false
    const otaLabel = ota.label.trim() || ota.baseUrl
    const text = `OTA for this script key uses “${otaLabel}”. Open shop tabs load that server until you reload them.`
    hint.setAttribute('data-mm-tooltip', text)
    hint.setAttribute('aria-label', text)
    updateMmTooltip(hint, text)
    return
  }
  clearOtaHint(root)
}

export function updateSuggestedServiceFields(host: MmOptionsDetailFormHost, root: HTMLElement): void {
  const labelEl = root.querySelector('[data-ref="label"]') as HTMLInputElement | null
  const baseUrlEl = root.querySelector('[data-ref="base-url"]') as HTMLInputElement | null
  const gmScopeEl = root.querySelector('[data-ref="gm-scope"]') as HTMLInputElement | null
  if (!labelEl || !baseUrlEl || !gmScopeEl) {
    return
  }

  const baseUrl = baseUrlEl.value.trim().replace(/\/$/, '')
  if (!host.labelTouched && !labelEl.value.trim() && baseUrl) {
    labelEl.value = defaultLabelFromBaseUrl(baseUrl)
  }

  const scriptKey = readScriptKeyValue(host, root)
  if (!host.permissionModeTouched && scriptKey) {
    setPermissionModeValue(root, getPermissionModeForScriptKey(scriptKey, host.scriptKeyMeta))
  }

  if (host.gmScopeTouched) {
    return
  }

  if (!scriptKey) {
    gmScopeEl.value = ''
    return
  }

  gmScopeEl.value = getGmScopeForScriptKey(scriptKey, host.scriptKeyMeta, labelEl.value, baseUrl)
  syncDevelopModeDefaultFromBaseUrl(host, root)
}

export function setPermissionModeValue(root: HTMLElement, value: ScriptPermissionMode): void {
  const modeInput = root.querySelector('[data-ref="permission-mode"]') as HTMLInputElement | null
  const modeSelect = modeInput?.closest('mm-select') as HTMLElement | null
  if (!modeInput || !modeSelect) {
    return
  }
  modeInput.value = value
  const valueEl = modeSelect.querySelector('[data-ref="select-value"]') as HTMLElement | null
  if (valueEl) {
    valueEl.textContent = value === 'trust' ? t('servers.permissionTrust') : t('servers.permissionAsk')
  }
  const leadingEl = modeSelect.querySelector('[data-ref="select-leading"]') as HTMLElement | null
  if (leadingEl) {
    setIconSlotKey(leadingEl, value === 'trust' ? 'permissionAllow' : 'permissionAsk')
  }
  modeSelect.querySelectorAll<HTMLElement>('.mm-select-menu [data-value]').forEach((option) => {
    const selected = option.dataset.value === value
    option.setAttribute('aria-selected', String(selected))
    option.removeAttribute('hidden')
  })
}

function readPermissionModeValue(root: HTMLElement): ScriptPermissionMode {
  const input = root.querySelector('[data-ref="permission-mode"]') as HTMLInputElement | null
  return input?.value === 'trust' ? 'trust' : 'ask'
}

/** Keep Extension auto-reload aligned with the service Server URL until the user toggles it. */
function syncDevelopModeDefaultFromBaseUrl(host: MmOptionsDetailFormHost, root: HTMLElement): void {
  if (host.developModeTouched) {
    return
  }
  const baseUrlEl = root.querySelector('[data-ref="base-url"]') as HTMLInputElement | null
  const developEl = root.querySelector('[data-ref="develop-mode"]') as HTMLInputElement | null
  if (!baseUrlEl || !developEl) {
    return
  }
  const baseUrl = baseUrlEl.value.trim().replace(/\/$/, '')
  developEl.checked = baseUrl ? defaultDevelopModeForBaseUrl(baseUrl) : false
}

function setScriptKeyBadge(host: MmOptionsDetailFormHost, root: HTMLElement, refCount: number): void {
  host.scriptKeyRefCount = refCount
  updateScriptKeyHint(host, root)
}

export function setDetailMode(host: MmOptionsDetailFormHost, root: HTMLElement, mode: DetailMode): void {
  const emptyEl = root.querySelector('[data-ref="detail-empty"]') as HTMLElement | null
  const formEl = root.querySelector('[data-ref="detail-form"]') as HTMLElement | null
  const bodyEl = root.querySelector('[data-ref="detail-body"]') as HTMLElement | null
  emptyEl?.classList.toggle('hidden', mode !== 'empty')
  formEl?.classList.toggle('hidden', mode === 'empty')
  bodyEl?.classList.toggle('is-empty', mode === 'empty')
  const canDelete = mode === 'edit' && Boolean(host.activeServiceId)
  const deleteBtn = root.querySelector('[data-action="delete-service"]') as HTMLButtonElement | null
  if (deleteBtn) {
    deleteBtn.disabled = !canDelete
  }
  if (mode === 'empty') {
    host.setDetailTestState('idle')
    host.detailFormBaseline = null
    clearAllFieldErrors(root)
  }
  const testConnBtn = root.querySelector('[data-action="test-connection"]') as HTMLButtonElement | null
  if (testConnBtn) {
    testConnBtn.disabled = mode === 'empty' || host.testAllRunning
  }
  if (mode === 'create') {
    host.scriptKeyRevealed = true
  } else if (mode === 'empty') {
    host.scriptKeyStored = ''
    host.scriptKeyRevealed = false
  }
  syncScriptKeyFieldDisplay(host, root)
  if (mode !== 'empty') {
    captureDetailFormBaseline(host, root)
  }
}

function getScriptKeySecret(root: HTMLElement): MmSecretInput | null {
  return root.querySelector('[data-ref="script-key"]') as MmSecretInput | null
}

function syncScriptKeyFieldDisplay(host: MmOptionsDetailFormHost, root: HTMLElement): void {
  const secret = getScriptKeySecret(root)
  if (!secret) {
    return
  }
  secret.reset(!host.createMode && Boolean(host.scriptKeyStored.trim()))
}

function readScriptKeyValue(host: MmOptionsDetailFormHost, root: HTMLElement): string {
  const secret = getScriptKeySecret(root)
  if (!secret) {
    return host.scriptKeyStored.trim()
  }
  const pending = secret.getPendingValue()
  if (pending) {
    return pending
  }
  if (secret.isCleared()) {
    return ''
  }
  return host.createMode ? '' : host.scriptKeyStored.trim()
}

export function readFormInput(host: MmOptionsDetailFormHost, root: HTMLElement): DetailFormInput {
  return {
    label: (root.querySelector('[data-ref="label"]') as HTMLInputElement).value.trim(),
    baseUrl: (root.querySelector('[data-ref="base-url"]') as HTMLInputElement).value.trim().replace(/\/$/, ''),
    scriptKey: readScriptKeyValue(host, root),
    gmScope: (root.querySelector('[data-ref="gm-scope"]') as HTMLInputElement).value.trim(),
    permissionMode: readPermissionModeValue(root),
    enabled: (root.querySelector('[data-ref="enabled"]') as HTMLInputElement).checked,
    developMode: (root.querySelector('[data-ref="develop-mode"]') as HTMLInputElement).checked,
  }
}

export function validateFormInput(host: MmOptionsDetailFormHost, root: HTMLElement, input: DetailFormInput): boolean {
  return validateRequiredDetailFields(host, root, input)
}

function getDetailFieldControl(root: HTMLElement, ref: DetailFieldRef): HTMLInputElement | null {
  return root.querySelector(`[data-ref="${ref}"]`) as HTMLInputElement | null
}

function getDetailFieldRoot(root: HTMLElement, ref: DetailFieldRef): HTMLElement | null {
  const input = getDetailFieldControl(root, ref)
  if (!input) {
    return null
  }
  return input.closest('mm-field')
}

export function clearFieldError(root: HTMLElement, ref: DetailFieldRef): void {
  const fieldRoot = getDetailFieldRoot(root, ref)
  fieldRoot?.classList.remove('is-invalid')
  const errorEl = root.querySelector(`[data-ref="${ref}-error"]`) as HTMLElement | null
  if (errorEl) {
    errorEl.textContent = ''
    errorEl.hidden = true
  }
  if (ref === 'script-key') {
    const hintEl = root.querySelector('[data-ref="script-key-hint"]') as HTMLElement | null
    if (hintEl) {
      hintEl.hidden = false
    }
  }
  const input = getDetailFieldControl(root, ref)
  input?.removeAttribute('aria-invalid')
}

export function clearAllFieldErrors(root: HTMLElement): void {
  for (const ref of ['base-url', 'script-key'] as const) {
    clearFieldError(root, ref)
  }
}

function setFieldError(root: HTMLElement, ref: DetailFieldRef, message: string): void {
  const fieldRoot = getDetailFieldRoot(root, ref)
  const errorEl = root.querySelector(`[data-ref="${ref}-error"]`) as HTMLElement | null
  const input = getDetailFieldControl(root, ref)
  fieldRoot?.classList.add('is-invalid')
  if (ref === 'script-key') {
    const hintEl = root.querySelector('[data-ref="script-key-hint"]') as HTMLElement | null
    if (hintEl) {
      hintEl.hidden = true
    }
  }
  if (errorEl) {
    errorEl.textContent = message
    errorEl.hidden = false
  }
  input?.setAttribute('aria-invalid', 'true')
}

function focusDetailField(_host: MmOptionsDetailFormHost, root: HTMLElement, ref: DetailFieldRef): void {
  const control = getDetailFieldControl(root, ref)
  if (!control) {
    return
  }
  const input = (control.tagName.toLowerCase() === 'mm-secret-input' ? control.querySelector('input') : control) as HTMLInputElement | null
  if (!input) {
    return
  }
  input.focus()
  if (typeof input.select === 'function') {
    input.select()
  }
  getDetailFieldRoot(root, ref)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
}

export function validateRequiredDetailFields(host: MmOptionsDetailFormHost, root: HTMLElement, input: DetailFormInput): boolean {
  clearAllFieldErrors(root)
  const errors: Array<{ ref: DetailFieldRef; message: string }> = []
  if (!input.baseUrl) {
    errors.push({ ref: 'base-url', message: 'Please enter Server URL.' })
  }
  if (!input.scriptKey) {
    errors.push({ ref: 'script-key', message: 'Please enter Script Key.' })
  }
  for (const error of errors) {
    setFieldError(root, error.ref, error.message)
  }
  if (errors.length > 0) {
    focusDetailField(host, root, errors[0].ref)
    return false
  }
  return true
}

function currentDetailMode(host: MmOptionsDetailFormHost, root: HTMLElement): DetailMode {
  const emptyEl = root.querySelector('[data-ref="detail-empty"]') as HTMLElement | null
  if (emptyEl && !emptyEl.classList.contains('hidden')) {
    return 'empty'
  }
  return host.createMode ? 'create' : 'edit'
}

export function captureDetailFormBaseline(host: MmOptionsDetailFormHost, root: HTMLElement): void {
  const mode = currentDetailMode(host, root)
  if (mode === 'empty') {
    host.detailFormBaseline = null
    return
  }
  const input = readFormInput(host, root)
  host.detailFormBaseline = {
    mode,
    serviceId: host.activeServiceId,
    ...input,
  }
}

export function hasUnsavedDetailChanges(host: MmOptionsDetailFormHost, root: HTMLElement): boolean {
  const mode = currentDetailMode(host, root)
  if (mode === 'empty') {
    return false
  }
  if (!host.detailFormBaseline) {
    return mode === 'create'
  }
  if (host.detailFormBaseline.mode !== mode || host.detailFormBaseline.serviceId !== host.activeServiceId) {
    return true
  }
  const input = readFormInput(host, root)
  return (
    input.label !== host.detailFormBaseline.label ||
    input.baseUrl !== host.detailFormBaseline.baseUrl ||
    input.scriptKey !== host.detailFormBaseline.scriptKey ||
    input.gmScope !== host.detailFormBaseline.gmScope ||
    input.permissionMode !== host.detailFormBaseline.permissionMode ||
    input.enabled !== host.detailFormBaseline.enabled ||
    input.developMode !== host.detailFormBaseline.developMode
  )
}

/** Prompt when leaving Servers detail with unsaved edits (admin tab router). */
export async function confirmDiscardDetailChanges(host: MmOptionsDetailFormHost, root: HTMLElement): Promise<boolean> {
  if (!hasUnsavedDetailChanges(host, root)) {
    return true
  }
  return showCustomConfirm({
    title: t('common.confirm'),
    message: t('servers.discardChangesConfirm'),
    danger: true,
  })
}

export function updateScriptKeyHint(host: MmOptionsDetailFormHost, root: HTMLElement): void {
  const hint = root.querySelector('[data-ref="script-key-hint"]') as HTMLElement | null
  const scriptKey = readScriptKeyValue(host, root)
  if (!hint) {
    return
  }
  if (!host.createMode && host.scriptKeyRefCount > 1) {
    hint.textContent = t('servers.scriptKeyHintShared')
    return
  }
  if (!scriptKey) {
    hint.textContent = 'Matches /static/[key]/'
    return
  }
  hint.textContent = isValidScriptKeyFormat(scriptKey) ? t('servers.scriptKeyHintValid') : t('servers.scriptKeyHintInvalid')
}

export function currentDetailModeForHost(host: MmOptionsDetailFormHost, root: HTMLElement): DetailMode {
  return currentDetailMode(host, root)
}

export function syncScriptKeyFieldOnInput(host: MmOptionsDetailFormHost, root: HTMLElement): void {
  const secret = getScriptKeySecret(root)
  if (!secret) return
  if (secret.isCleared()) {
    host.scriptKeyStored = ''
    return
  }
  const pending = secret.getPendingValue()
  if (pending) {
    host.scriptKeyStored = pending
  }
}
