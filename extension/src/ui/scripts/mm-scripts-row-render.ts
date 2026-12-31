import { setScriptEnabled, setScriptInstalled } from '@ext/shared/extension-storage'
import { setSkillEnabledFlag } from '@ext/shared/extension-storage/skills-cache'
import { navigateExtensionPage } from '@ext/shared/focus-or-open-tab'
import { getLocalWorkspaceCopy, isLocalWorkspaceScriptKey } from '@ext/shared/local-workspace'
import { sendShellMessage } from '@ext/shared/messages'
import { buildOfficialDemoGitHubFileUrl, getDemoWorkspaceCopy, isOfficialDemoEndpoint } from '@ext/shared/official-demo-workspace'
import { t } from '@shared/i18n'
import { showCustomConfirm } from '@shared/ui/confirm-dialog'

import { hydrateMmIcons } from '../mm-icons'
import { buildRulesPageScriptUrl } from '../rules/mm-rules-hash'
import { formatScriptUpdatedAt } from '../shared/mm-format-relative-time'
import { createMmScriptsSwitch } from '../shared/mm-scripts-switch'
import type { MmToast } from '../shared/mm-toast'
import { updateMmTooltip } from '../shared/mm-tooltip'
import { type ScriptRow, type SkillRow, STAGE_BADGE_CLASS } from './mm-scripts-types'
import { openCapabilitySourceViewer } from './mm-source-viewer-modal'

export interface MmScriptsRowRenderHost {
  scriptTogglesIncognito: boolean
  installToggleInProgress: boolean
  toast: MmToast
  enabledMapKey(scriptKey: string, file: string): string
  enabledByKey: Map<string, boolean>
  applyFilters(): void
  handleAcceptAlphaToggle(scriptKey: string, file: string, acceptAlpha: boolean): Promise<void>
  handleAutoUpgradeToggle(scriptKey: string, file: string, autoUpgrade: boolean): Promise<void>
  handleSkillToggle?(skill: SkillRow, enabled: boolean): Promise<void>
}

function wrapScriptTextCell(column: 'index' | 'name' | 'release' | 'file' | 'service', inner: HTMLElement): HTMLDivElement {
  const cell = document.createElement('div')
  cell.className = `mm-script-cell mm-script-cell--${column}`
  cell.append(inner)
  return cell
}

function formatCleanDisplayTitle(rawTitle: string): string {
  return rawTitle.replace(/\s*(?:[([（【]\s*Site\s+Adapter\s*[)\]）】]|[-–—·]\s*Site\s+Adapter)\s*$/i, '').trim() || rawTitle
}

function formatCompactSuiteFilename(filename: string, capabilityId?: string, role?: 'skill' | 'probe' | 'materialized' | 'standalone', site?: string): string {
  const lower = filename.toLowerCase()
  if (role === 'skill' || lower.endsWith('.skill.md')) {
    return 'skill.md'
  }
  const cap = capabilityId?.trim().toLowerCase() || ''
  if (cap) {
    const dynPrefix = `${cap}.dyn.`
    if (lower.startsWith(dynPrefix)) {
      return filename.slice(dynPrefix.length)
    }
    if (lower.startsWith(`${cap}.`)) {
      return filename.slice(cap.length + 1)
    }
    if (lower.startsWith(`${cap}-`)) {
      return filename.slice(cap.length + 1)
    }
  }
  const genericDynMatch = /^[^.]+\.dyn\.(.+)$/i.exec(filename)
  if (genericDynMatch?.[1]) {
    return genericDynMatch[1]
  }
  if (role === 'materialized' && site) {
    const ext = /\.(ts|js)$/i.exec(filename)?.[0] ?? '.ts'
    return `${site}${ext}`
  }
  return filename
}

function renderNameCell(item: ScriptRow): HTMLDivElement {
  const cell = document.createElement('div')
  cell.className = 'mm-script-cell mm-script-cell--name'

  const block = document.createElement('div')
  block.className = 'mm-script-name-block'

  const iconWrap = document.createElement('div')
  iconWrap.className = 'mm-script-name-icon'
  if (item.icon) {
    const img = document.createElement('img')
    img.className = 'mm-script-name-icon-img'
    img.src = item.icon
    img.alt = ''
    img.loading = 'lazy'
    img.decoding = 'async'
    iconWrap.append(img)
  } else if (item.role === 'probe') {
    iconWrap.classList.add('mm-script-name-icon--fallback', '!border-amber-500/25', '!bg-amber-500/10', '!text-amber-500')
    const slot = document.createElement('span')
    slot.className = 'mm-icon-slot'
    slot.setAttribute('data-icon', 'probe')
    iconWrap.append(slot)
  } else if (item.role === 'materialized') {
    iconWrap.classList.add('mm-script-name-icon--fallback', '!border-emerald-500/25', '!bg-emerald-500/10', '!text-emerald-600', 'dark:!text-emerald-400')
    const slot = document.createElement('span')
    slot.className = 'mm-icon-slot'
    slot.setAttribute('data-icon', 'network')
    iconWrap.append(slot)
  } else {
    iconWrap.classList.add('mm-script-name-icon--fallback')
    const slot = document.createElement('span')
    slot.className = 'mm-icon-slot'
    slot.setAttribute('data-icon', 'scripts')
    iconWrap.append(slot)
  }

  const text = document.createElement('div')
  text.className = 'mm-script-name-text'

  const rawNameText = item.label || item.file
  const nameText = item.role === 'materialized' ? formatCleanDisplayTitle(rawNameText) : rawNameText
  const titleLine = document.createElement('div')
  titleLine.className = 'mm-script-name-title flex items-center gap-1.5'

  const nameInner = document.createElement('span')
  nameInner.className = 'mm-script-name truncate'
  nameInner.textContent = nameText
  titleLine.append(nameInner)

  const authorText = item.author?.trim()
  if (authorText) {
    const authorInner = document.createElement('span')
    authorInner.className = 'mm-script-author-suffix'
    authorInner.textContent = ` @${authorText}`
    titleLine.append(authorInner)
  }
  const provenanceSuffix = item.source ? ` · source: ${item.source}` : ''
  const fullTitle = `${authorText ? `${nameText} @${authorText}` : nameText}${provenanceSuffix}`
  titleLine.setAttribute('data-mm-tooltip', fullTitle)
  applyScriptTooltipPlacement(titleLine)

  text.append(titleLine)

  const descriptionText = item.description?.trim()
  if (descriptionText) {
    const descriptionInner = document.createElement('span')
    descriptionInner.className = 'mm-script-description'
    descriptionInner.textContent = descriptionText
    descriptionInner.setAttribute('data-mm-tooltip', descriptionText)
    applyScriptTooltipPlacement(descriptionInner)
    text.append(descriptionInner)
  }

  block.append(iconWrap, text)
  cell.append(block)
  return cell
}

function renderReleaseCell(item: ScriptRow): HTMLDivElement {
  const cell = document.createElement('div')
  cell.className = 'mm-script-cell mm-script-cell--release'

  const inner = document.createElement('div')
  inner.className = 'mm-script-release-inner'

  const versionLine = document.createElement('div')
  versionLine.className = 'mm-script-version-line'

  const versionText = item.version?.trim() ?? ''
  const versionInner = document.createElement('span')
  versionInner.className = 'mm-script-version'
  versionInner.textContent = versionText || '—'
  versionLine.append(versionInner)

  const stageBadge = document.createElement('span')
  stageBadge.className = STAGE_BADGE_CLASS[item.ota.stage]
  stageBadge.textContent = item.ota.stage === 'alpha' ? 'ALP' : 'STB'
  versionLine.append(stageBadge)

  if (item.ota.autoUpgrade === false) {
    const autoBadge = document.createElement('span')
    autoBadge.className = 'mm-script-stage-badge mm-script-stage-badge--manual'
    autoBadge.textContent = 'MAN'
    autoBadge.title = 'Auto-upgrade disabled (server policy)'
    versionLine.append(autoBadge)
  }

  if (item.ota.lockedVersion) {
    const lockBadge = document.createElement('span')
    lockBadge.className = 'mm-script-lock-badge'
    lockBadge.textContent = `🔒 ${item.ota.lockedVersion}`
    lockBadge.title = `Fleet-locked to version ${item.ota.lockedVersion}`
    versionLine.append(lockBadge)
  }

  inner.append(versionLine)

  const updatedLabel = formatScriptUpdatedAt(item.updatedAt)
  const updatedInner = document.createElement('span')
  updatedInner.className = 'mm-script-updated'
  updatedInner.textContent = updatedLabel
  inner.append(updatedInner)

  cell.append(inner)
  return cell
}

function applyScriptTooltipPlacement(el: HTMLElement): void {
  el.setAttribute('data-mm-tooltip-placement', 'bottom')
  el.setAttribute('data-mm-tooltip-align', 'center')
  el.setAttribute('data-mm-tooltip-no-flip', '')
}

function setSwitchTooltip(root: HTMLLabelElement, input: HTMLInputElement, item: ScriptRow): void {
  const text = !item.groupActive
    ? t('scripts.serviceDisabledTip')
    : !item.installed
      ? t('scripts.installFirstTip')
      : input.checked
        ? t('scripts.disableScriptTip')
        : t('scripts.enableScriptTip')
  applyScriptTooltipPlacement(root)
  updateMmTooltip(root, text, 'bottom')
  input.setAttribute('aria-label', text)
}

function setOtaSwitchTooltip(root: HTMLLabelElement, input: HTMLInputElement, item: { groupActive: boolean }): void {
  const text = !item.groupActive ? t('scripts.serviceDisabledTip') : input.checked ? t('scripts.useStableTip') : t('scripts.useAlphaTip')
  applyScriptTooltipPlacement(root)
  updateMmTooltip(root, text, 'bottom')
  input.setAttribute('aria-label', text)
}

function setAutoUpgradeSwitchTooltip(root: HTMLLabelElement, input: HTMLInputElement, item: { groupActive: boolean }): void {
  const text = !item.groupActive ? t('scripts.serviceDisabledTip') : input.checked ? t('scripts.autoUpdateOnTip') : t('scripts.autoUpdateOffTip')
  applyScriptTooltipPlacement(root)
  updateMmTooltip(root, text, 'bottom')
  input.setAttribute('aria-label', text)
}

function renderAutoUpgradeCell(host: MmScriptsRowRenderHost, item: { scriptKey: string; file: string; autoUpgrade: boolean; groupActive: boolean }): HTMLDivElement {
  const cell = document.createElement('div')
  cell.className = 'mm-script-cell mm-script-cell--auto'

  const { root: switchRoot, input } = createMmScriptsSwitch({
    variant: 'on-off',
    checked: item.autoUpgrade,
    disabled: !item.groupActive,
  })
  setAutoUpgradeSwitchTooltip(switchRoot, input, item)
  if (item.groupActive) {
    input.addEventListener('change', () => {
      setAutoUpgradeSwitchTooltip(switchRoot, input, item)
      void host.handleAutoUpgradeToggle(item.scriptKey, item.file, input.checked)
    })
  }

  cell.append(switchRoot)
  return cell
}

function renderOtaCell(host: MmScriptsRowRenderHost, item: { scriptKey: string; file: string; acceptAlpha: boolean; groupActive: boolean }): HTMLDivElement {
  const cell = document.createElement('div')
  cell.className = 'mm-script-cell mm-script-cell--ota'

  const { root: switchRoot, input } = createMmScriptsSwitch({
    variant: 'stable-alpha',
    checked: item.acceptAlpha,
    disabled: !item.groupActive,
  })
  setOtaSwitchTooltip(switchRoot, input, item)
  if (item.groupActive) {
    input.addEventListener('change', () => {
      setOtaSwitchTooltip(switchRoot, input, item)
      void host.handleAcceptAlphaToggle(item.scriptKey, item.file, input.checked)
    })
  }

  cell.append(switchRoot)
  return cell
}

async function applyInstallToggle(host: MmScriptsRowRenderHost, item: ScriptRow, btn: HTMLButtonElement, icon: HTMLElement): Promise<void> {
  if (!item.groupActive) {
    return
  }

  const nextInstalled = !item.installed
  btn.disabled = true
  host.installToggleInProgress = true
  try {
    if (nextInstalled) {
      await setScriptInstalled(item.scriptKey, item.file, true)
      await setScriptEnabled(item.scriptKey, item.file, true, { incognito: host.scriptTogglesIncognito })
      item.installed = true
      item.enabled = true
    } else {
      await setScriptInstalled(item.scriptKey, item.file, false, item.contentHash)
      await setScriptEnabled(item.scriptKey, item.file, false, { incognito: host.scriptTogglesIncognito })
      item.installed = false
      item.enabled = false
    }
    host.enabledByKey.set(host.enabledMapKey(item.scriptKey, item.file), item.enabled)
    host.applyFilters()
    host.toast.show(nextInstalled ? `Installed ${item.file}` : `Uninstalled ${item.file}`, 'success')
  } finally {
    host.installToggleInProgress = false
    btn.disabled = false
    btn.classList.toggle('is-installed', item.installed)
    btn.classList.toggle('is-uninstalled', !item.installed)
    icon.setAttribute('data-icon', item.installed ? 'uninstall' : 'install')
    hydrateMmIcons(btn)
    if (item.installed) {
      btn.setAttribute('aria-label', t('scripts.uninstallScriptTip'))
      updateMmTooltip(btn, t('scripts.uninstallScriptTip'), 'bottom')
    } else {
      btn.setAttribute('aria-label', t('scripts.installScriptTip'))
      updateMmTooltip(btn, t('scripts.installScriptTip'), 'bottom')
    }
  }
}

function renderInstallButton(host: MmScriptsRowRenderHost, item: ScriptRow): HTMLButtonElement {
  const btn = document.createElement('button')
  btn.type = 'button'
  btn.className = `mm-script-install-btn mm-icon-btn-sm ${item.installed ? 'is-installed' : 'is-uninstalled'}`
  btn.disabled = !item.groupActive
  const icon = document.createElement('span')
  icon.className = 'mm-icon-slot'
  icon.setAttribute('data-icon', item.installed ? 'uninstall' : 'install')
  btn.append(icon)

  if (item.installed) {
    btn.setAttribute('aria-label', t('scripts.uninstallScriptTip'))
    btn.setAttribute('data-mm-tooltip', t('scripts.uninstallScriptTip'))
  } else {
    btn.setAttribute('aria-label', t('scripts.installScriptTip'))
    btn.setAttribute('data-mm-tooltip', t('scripts.installScriptTip'))
  }
  applyScriptTooltipPlacement(btn)

  btn.addEventListener('click', (event) => {
    event.stopPropagation()
    void applyInstallToggle(host, item, btn, icon)
  })

  return btn
}

function renderFileServiceCell(host: MmScriptsRowRenderHost, item: ScriptRow, options?: { suiteChild?: boolean }): HTMLDivElement {
  const cell = document.createElement('div')
  cell.className = 'mm-script-cell mm-script-cell--file'

  const inner = document.createElement('div')
  inner.className = 'mm-script-file-service-inner'
  const displayFile = options?.suiteChild ? formatCompactSuiteFilename(item.file, item.capabilityId, item.role, item.site) : item.file
  const demoCopy = getDemoWorkspaceCopy()
  const localCopy = getLocalWorkspaceCopy()
  const isLocalRow = isLocalWorkspaceScriptKey(item.scriptKey)

  const fileBtn = document.createElement('button')
  fileBtn.type = 'button'
  fileBtn.className = 'mm-script-file mm-script-file-link border-0 bg-transparent p-0 text-left cursor-pointer'
  fileBtn.textContent = displayFile
  fileBtn.setAttribute('data-mm-tooltip', `${item.file} — ${isLocalRow ? localCopy.editLocalTip : demoCopy.viewSourceTip}`)
  applyScriptTooltipPlacement(fileBtn)
  fileBtn.addEventListener('click', (event) => {
    event.stopPropagation()
    void openCapabilitySourceViewer({
      kind: 'script',
      file: item.file,
      title: item.label || item.file,
      scriptKey: item.scriptKey,
      version: item.version,
      serviceLabel: item.serviceLabel,
      serviceUrl: item.serviceUrl,
      toast: host.toast,
    })
  })
  inner.append(fileBtn)

  if (isLocalRow) {
    const localPill = document.createElement('span')
    localPill.className =
      'inline-flex w-fit items-center rounded border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[10px] font-medium leading-none text-emerald-600 dark:text-emerald-400'
    localPill.textContent = localCopy.serviceLabel
    inner.append(localPill)
  } else if (item.serviceUrl) {
    const serviceLink = document.createElement('a')
    serviceLink.className = 'mm-script-service mm-script-service-link'
    serviceLink.href = item.serviceUrl
    serviceLink.target = '_blank'
    serviceLink.rel = 'noopener noreferrer'
    const svcText = item.serviceLabel || item.serviceUrl
    serviceLink.textContent = svcText
    serviceLink.setAttribute('data-mm-tooltip', `${svcText} — ${t('scripts.openServiceNewTab')}`)
    applyScriptTooltipPlacement(serviceLink)
    serviceLink.addEventListener('click', (event) => {
      event.stopPropagation()
    })
    inner.append(serviceLink)
  } else if (item.serviceLabel) {
    const serviceInner = document.createElement('span')
    serviceInner.className = 'mm-script-service'
    serviceInner.textContent = item.serviceLabel
    serviceInner.setAttribute('data-mm-tooltip', item.serviceLabel)
    applyScriptTooltipPlacement(serviceInner)
    inner.append(serviceInner)
  }

  cell.append(inner)
  return cell
}

function renderRow(host: MmScriptsRowRenderHost, item: ScriptRow, index: number, options?: { suiteChild?: boolean }): HTMLElement {
  const row = document.createElement('div')
  row.className = 'mm-script-row'
  if (options?.suiteChild) {
    row.classList.add('mm-script-row--suite-child')
  }
  row.dataset.scriptKey = item.scriptKey
  row.dataset.scriptFile = item.file
  if (!item.groupActive) {
    row.classList.add('mm-script-row--inactive')
  }

  const indexInner = document.createElement('span')
  indexInner.className = 'mm-script-index'
  indexInner.textContent = String(index + 1)

  const installBtn = renderInstallButton(host, item)

  const rulesLink = document.createElement('button')
  rulesLink.type = 'button'
  rulesLink.className = 'mm-script-rules-link mm-icon-btn-sm'
  rulesLink.setAttribute('aria-label', t('scripts.manageLocalRulesAria'))
  rulesLink.setAttribute('data-mm-tooltip', t('scripts.manageLocalRules'))
  rulesLink.disabled = !item.groupActive || !item.installed
  applyScriptTooltipPlacement(rulesLink)
  const rulesIcon = document.createElement('span')
  rulesIcon.className = 'mm-icon-slot'
  rulesIcon.setAttribute('data-icon', 'rulesManage')
  rulesLink.append(rulesIcon)
  rulesLink.addEventListener('click', (event) => {
    event.stopPropagation()
    navigateExtensionPage(buildRulesPageScriptUrl(item.scriptKey, item.file))
  })

  const demoCopy = getDemoWorkspaceCopy()
  const localCopy = getLocalWorkspaceCopy()
  const isLocalRow = isLocalWorkspaceScriptKey(item.scriptKey)
  const viewBtn = document.createElement('button')
  viewBtn.type = 'button'
  viewBtn.className = 'mm-icon-btn-sm text-mm-text-muted hover:text-mm-accent'
  const viewTip = isLocalRow ? localCopy.editLocalTip : demoCopy.viewSourceTip
  viewBtn.setAttribute('aria-label', viewTip)
  viewBtn.setAttribute('data-mm-tooltip', viewTip)
  viewBtn.disabled = !item.groupActive
  applyScriptTooltipPlacement(viewBtn)
  const viewIcon = document.createElement('span')
  viewIcon.className = 'mm-icon-slot'
  viewIcon.setAttribute('data-icon', isLocalRow ? 'editor' : 'eye')
  viewBtn.append(viewIcon)
  viewBtn.addEventListener('click', (event) => {
    event.stopPropagation()
    void openCapabilitySourceViewer({
      kind: 'script',
      file: item.file,
      title: item.label || item.file,
      scriptKey: item.scriptKey,
      version: item.version,
      serviceLabel: item.serviceLabel,
      serviceUrl: item.serviceUrl,
      toast: host.toast,
    })
  })

  const actionsCell = document.createElement('div')
  actionsCell.className = 'mm-script-cell mm-script-cell--actions'
  if (isLocalRow) {
    const deleteBtn = document.createElement('button')
    deleteBtn.type = 'button'
    deleteBtn.className = 'mm-icon-btn-sm text-mm-text-muted hover:text-red-500'
    deleteBtn.setAttribute('aria-label', localCopy.deleteLocalTip)
    deleteBtn.setAttribute('data-mm-tooltip', localCopy.deleteLocalTip)
    applyScriptTooltipPlacement(deleteBtn)
    const delIcon = document.createElement('span')
    delIcon.className = 'mm-icon-slot'
    delIcon.setAttribute('data-icon', 'delete')
    deleteBtn.append(delIcon)
    deleteBtn.addEventListener('click', (event) => {
      event.stopPropagation()
      void (async () => {
        const confirmed = await showCustomConfirm({
          title: item.file,
          message: localCopy.deleteConfirmText,
          confirmLabel: t('common.delete'),
          cancelLabel: t('common.cancel'),
          danger: true,
        })
        if (!confirmed) return
        const res = await sendShellMessage({
          type: 'AGENT_SCRIPTS_DELETE',
          details: { scriptKey: item.scriptKey, file: item.file },
        })
        if (res.ok) {
          host.toast.show(localCopy.deletedToast, 'success')
        } else {
          host.toast.show(res.error, 'error')
        }
      })()
    })
    actionsCell.append(viewBtn, rulesLink, deleteBtn)
  } else {
    actionsCell.append(viewBtn, rulesLink, installBtn)
  }

  const emptyOtaCell = document.createElement('div')
  emptyOtaCell.className = 'mm-script-cell mm-script-cell--ota'
  const emptyAutoCell = document.createElement('div')
  emptyAutoCell.className = 'mm-script-cell mm-script-cell--auto'

  const rowChildren: HTMLElement[] = [
    wrapScriptTextCell('index', indexInner),
    renderNameCell(item),
    renderFileServiceCell(host, item, options),
    renderReleaseCell(item),
    isLocalRow ? emptyOtaCell : renderOtaCell(host, item),
    isLocalRow ? emptyAutoCell : renderAutoUpgradeCell(host, item),
  ]

  if (item.installed) {
    const switchDisabled = !item.groupActive
    const { root: switchRoot, input } = createMmScriptsSwitch({ variant: 'on-off', checked: item.enabled, disabled: switchDisabled })
    setSwitchTooltip(switchRoot, input, item)
    rowChildren.push(switchRoot)

    if (item.groupActive) {
      const applyToggle = (): void => {
        void (async () => {
          const enabled = input.checked
          await setScriptEnabled(item.scriptKey, item.file, enabled, { incognito: host.scriptTogglesIncognito })
          host.enabledByKey.set(host.enabledMapKey(item.scriptKey, item.file), enabled)
          item.enabled = enabled
          setSwitchTooltip(switchRoot, input, item)
          host.applyFilters()
          host.toast.show(enabled ? t('scripts.enabledFileToast', { file: item.file }) : t('scripts.disabledFileToast', { file: item.file }), 'success')
        })()
      }

      input.addEventListener('change', applyToggle)
    }
  } else {
    const emptySwitchCell = document.createElement('div')
    emptySwitchCell.className = 'mm-script-cell mm-script-cell--switch'
    rowChildren.push(emptySwitchCell)
  }

  rowChildren.push(actionsCell)

  row.append(...rowChildren)

  return row
}

/**
 * Render a `.skill.md` Skill file row inside a Capability Suite group or Standalone Skills section.
 * @param host Row interaction host
 * @param skill Skill row descriptor
 * @param index 0-based display index
 * @param options Optional visual modifiers (`suiteChild` adds left suite folder guide)
 * @returns Rendered 8-column `.mm-script-row` element
 */
export function renderSkillFileRow(host: MmScriptsRowRenderHost, skill: SkillRow, index: number, options?: { suiteChild?: boolean }): HTMLElement {
  const row = document.createElement('div')
  row.className = 'mm-script-row'
  if (options?.suiteChild) {
    row.classList.add('mm-script-row--suite-child')
  }
  row.dataset.scriptKey = skill.scriptKey
  row.dataset.scriptFile = skill.file
  if (!skill.groupActive) {
    row.classList.add('mm-script-row--inactive')
  }

  // Col 1: # index
  const indexInner = document.createElement('span')
  indexInner.className = 'mm-script-index'
  indexInner.textContent = String(index + 1)

  // Col 2: Purple Sparkle icon + Skill title + `skill` badge + description
  const nameCell = document.createElement('div')
  nameCell.className = 'mm-script-cell mm-script-cell--name'
  const block = document.createElement('div')
  block.className = 'mm-script-name-block'

  const iconWrap = document.createElement('div')
  iconWrap.className = 'mm-script-name-icon mm-script-name-icon--fallback !border-purple-500/25 !bg-purple-500/10 !text-purple-600 dark:!text-purple-400'
  const iconSlot = document.createElement('span')
  iconSlot.className = 'mm-icon-slot'
  iconSlot.setAttribute('data-icon', 'chatSparkle')
  iconWrap.append(iconSlot)

  const text = document.createElement('div')
  text.className = 'mm-script-name-text'
  const titleLine = document.createElement('div')
  titleLine.className = 'mm-script-name-title flex items-center gap-1.5'

  const nameInner = document.createElement('span')
  nameInner.className = 'mm-script-name truncate'
  nameInner.textContent = skill.label || skill.file

  titleLine.append(nameInner)
  titleLine.setAttribute('data-mm-tooltip', `${skill.label || skill.file} (${skill.file})`)
  applyScriptTooltipPlacement(titleLine)
  text.append(titleLine)

  const desc = skill.description?.trim()
  if (desc) {
    const descEl = document.createElement('span')
    descEl.className = 'mm-script-description'
    descEl.textContent = desc
    descEl.setAttribute('data-mm-tooltip', desc)
    applyScriptTooltipPlacement(descEl)
    text.append(descEl)
  }

  block.append(iconWrap, text)
  nameCell.append(block)

  // Col 3: Clickable `.skill.md` file link + service label
  const fileCell = document.createElement('div')
  fileCell.className = 'mm-script-cell mm-script-cell--file'
  const fileInner = document.createElement('div')
  fileInner.className = 'mm-script-file-service-inner'
  const displaySkillFile = options?.suiteChild ? formatCompactSuiteFilename(skill.file, undefined, 'skill') : skill.file
  const demoCopy = getDemoWorkspaceCopy()
  const localCopy = getLocalWorkspaceCopy()
  const isLocalSkill = isLocalWorkspaceScriptKey(skill.scriptKey) || skill.id.startsWith('local:')
  const skillFileBtn = document.createElement('button')
  skillFileBtn.type = 'button'
  skillFileBtn.className = 'mm-script-file mm-script-file-link border-0 bg-transparent p-0 text-left cursor-pointer'
  skillFileBtn.textContent = displaySkillFile
  skillFileBtn.setAttribute('data-mm-tooltip', `${skill.file} — ${isLocalSkill ? localCopy.editLocalTip : demoCopy.viewSourceTip}`)
  applyScriptTooltipPlacement(skillFileBtn)
  skillFileBtn.addEventListener('click', (e) => {
    e.stopPropagation()
    void openCapabilitySourceViewer({
      kind: 'skill',
      file: skill.file,
      title: skill.label || skill.file,
      scriptKey: skill.scriptKey,
      skillId: skill.id,
      version: skill.version,
      serviceLabel: skill.serviceLabel,
      serviceUrl: skill.serviceUrl,
      toast: host.toast,
    })
  })
  fileInner.append(skillFileBtn)

  if (isLocalSkill) {
    const localPill = document.createElement('span')
    localPill.className =
      'inline-flex w-fit items-center rounded border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[10px] font-medium leading-none text-emerald-600 dark:text-emerald-400'
    localPill.textContent = localCopy.serviceLabel
    fileInner.append(localPill)
  } else if (skill.serviceUrl) {
    const isDemoSvc = isOfficialDemoEndpoint({ baseUrl: skill.serviceUrl, scriptKey: skill.scriptKey })
    const svcLink = document.createElement('a')
    svcLink.className = 'mm-script-service mm-script-service-link'
    svcLink.href = isDemoSvc ? buildOfficialDemoGitHubFileUrl(skill.file) : skill.serviceUrl
    svcLink.target = '_blank'
    svcLink.rel = 'noopener noreferrer'
    const svcText = skill.serviceLabel || skill.serviceUrl
    svcLink.textContent = svcText
    svcLink.setAttribute('data-mm-tooltip', `${svcText} — ${isDemoSvc ? demoCopy.viewPublicRepoTip : t('scripts.openServiceNewTab')}`)
    applyScriptTooltipPlacement(svcLink)
    svcLink.addEventListener('click', (e) => e.stopPropagation())
    fileInner.append(svcLink)
  } else if (skill.serviceLabel) {
    const svcSpan = document.createElement('span')
    svcSpan.className = 'mm-script-service'
    svcSpan.textContent = skill.serviceLabel
    fileInner.append(svcSpan)
  }
  fileCell.append(fileInner)

  // Col 4: Version + OTA stage/lock badges + updated relative time (unified with script rows)
  const releaseCell = document.createElement('div')
  releaseCell.className = 'mm-script-cell mm-script-cell--release'
  const releaseInner = document.createElement('div')
  releaseInner.className = 'mm-script-release-inner'
  const versionLine = document.createElement('div')
  versionLine.className = 'mm-script-version-line'
  const versionSpan = document.createElement('span')
  versionSpan.className = 'mm-script-version'
  versionSpan.textContent = skill.version?.trim() || '1.0.0'
  versionLine.append(versionSpan)

  const stageBadge = document.createElement('span')
  stageBadge.className = STAGE_BADGE_CLASS[skill.ota.stage]
  stageBadge.textContent = skill.ota.stage === 'alpha' ? 'ALP' : 'STB'
  versionLine.append(stageBadge)

  if (skill.ota.autoUpgrade === false) {
    const autoBadge = document.createElement('span')
    autoBadge.className = 'mm-script-stage-badge mm-script-stage-badge--manual'
    autoBadge.textContent = 'MAN'
    autoBadge.title = 'Auto-upgrade disabled (server policy)'
    versionLine.append(autoBadge)
  }

  if (skill.ota.lockedVersion) {
    const lockBadge = document.createElement('span')
    lockBadge.className = 'mm-script-lock-badge'
    lockBadge.textContent = `🔒 ${skill.ota.lockedVersion}`
    lockBadge.title = `Fleet-locked to version ${skill.ota.lockedVersion}`
    versionLine.append(lockBadge)
  }

  releaseInner.append(versionLine)
  if (skill.updatedAt) {
    const updatedSpan = document.createElement('span')
    updatedSpan.className = 'mm-script-updated'
    updatedSpan.textContent = formatScriptUpdatedAt(skill.updatedAt)
    releaseInner.append(updatedSpan)
  }
  releaseCell.append(releaseInner)

  // Col 5 & Col 6: Unified OTA Track (`STB` / `ALP`) & Auto-upgrade (`ON` / `OFF`) switches (empty for browser-local skills)
  const emptySkillOta = document.createElement('div')
  emptySkillOta.className = 'mm-script-cell mm-script-cell--ota'
  const emptySkillAuto = document.createElement('div')
  emptySkillAuto.className = 'mm-script-cell mm-script-cell--auto'
  const otaCell = isLocalSkill ? emptySkillOta : renderOtaCell(host, skill)
  const autoCell = isLocalSkill ? emptySkillAuto : renderAutoUpgradeCell(host, skill)

  // Col 7: View/Edit Source button + external Web Editor / Public GitHub link + Install/Uninstall or Delete button
  const actionsCell = document.createElement('div')
  actionsCell.className = 'mm-script-cell mm-script-cell--actions'

  const viewSkillBtn = document.createElement('button')
  viewSkillBtn.type = 'button'
  viewSkillBtn.className = 'mm-icon-btn-sm text-mm-text-muted hover:text-mm-accent'
  const viewSkillTip = isLocalSkill ? localCopy.editLocalTip : demoCopy.viewSourceTip
  viewSkillBtn.setAttribute('aria-label', viewSkillTip)
  viewSkillBtn.setAttribute('data-mm-tooltip', viewSkillTip)
  viewSkillBtn.disabled = !skill.groupActive
  applyScriptTooltipPlacement(viewSkillBtn)
  const viewSkillIcon = document.createElement('span')
  viewSkillIcon.className = 'mm-icon-slot'
  viewSkillIcon.setAttribute('data-icon', isLocalSkill ? 'editor' : 'eye')
  viewSkillBtn.append(viewSkillIcon)
  viewSkillBtn.addEventListener('click', (e) => {
    e.stopPropagation()
    void openCapabilitySourceViewer({
      kind: 'skill',
      file: skill.file,
      title: skill.label || skill.file,
      scriptKey: skill.scriptKey,
      skillId: skill.id,
      version: skill.version,
      serviceLabel: skill.serviceLabel,
      serviceUrl: skill.serviceUrl,
      toast: host.toast,
    })
  })
  actionsCell.append(viewSkillBtn)

  if (!isLocalSkill && skill.serviceUrl) {
    const isDemoSvc = isOfficialDemoEndpoint({ baseUrl: skill.serviceUrl, scriptKey: skill.scriptKey })
    const editLink = document.createElement('a')
    editLink.href = isDemoSvc ? buildOfficialDemoGitHubFileUrl(skill.file) : `${skill.serviceUrl}/editor?file=${encodeURIComponent(skill.file)}`
    editLink.target = '_blank'
    editLink.rel = 'noopener noreferrer'
    editLink.className = 'mm-icon-btn-sm text-mm-text-muted hover:text-mm-accent no-underline'
    const editTip = isDemoSvc ? demoCopy.viewPublicRepoTip : t('scripts.editInWeb')
    editLink.setAttribute('aria-label', editTip)
    editLink.setAttribute('data-mm-tooltip', editTip)
    applyScriptTooltipPlacement(editLink)
    const editIcon = document.createElement('span')
    editIcon.className = 'mm-icon-slot'
    editIcon.setAttribute('data-icon', 'externalLink')
    editLink.append(editIcon)
    editLink.addEventListener('click', (e) => e.stopPropagation())
    actionsCell.append(editLink)
  }

  if (isLocalSkill) {
    const delSkillBtn = document.createElement('button')
    delSkillBtn.type = 'button'
    delSkillBtn.className = 'mm-icon-btn-sm text-mm-text-muted hover:text-red-500'
    delSkillBtn.setAttribute('aria-label', localCopy.deleteLocalTip)
    delSkillBtn.setAttribute('data-mm-tooltip', localCopy.deleteLocalTip)
    applyScriptTooltipPlacement(delSkillBtn)
    const delSkillIcon = document.createElement('span')
    delSkillIcon.className = 'mm-icon-slot'
    delSkillIcon.setAttribute('data-icon', 'delete')
    delSkillBtn.append(delSkillIcon)
    delSkillBtn.addEventListener('click', (event) => {
      event.stopPropagation()
      void (async () => {
        const confirmed = await showCustomConfirm({
          title: skill.file,
          message: localCopy.deleteConfirmText,
          confirmLabel: t('common.delete'),
          cancelLabel: t('common.cancel'),
          danger: true,
        })
        if (!confirmed) return
        const res = await sendShellMessage({
          type: 'AGENT_SKILLS_DELETE',
          details: { id: skill.id, filename: skill.file },
        })
        if (res.ok) {
          host.toast.show(localCopy.deletedToast, 'success')
        } else {
          host.toast.show(res.error, 'error')
        }
      })()
    })
    actionsCell.append(delSkillBtn)
  } else {
    const installBtn = document.createElement('button')
    installBtn.type = 'button'
    installBtn.className = `mm-script-install-btn mm-icon-btn-sm ${skill.installed ? 'is-installed' : 'is-uninstalled'}`
    installBtn.disabled = !skill.groupActive
    const installIcon = document.createElement('span')
    installIcon.className = 'mm-icon-slot'
    installIcon.setAttribute('data-icon', skill.installed ? 'uninstall' : 'install')
    installBtn.append(installIcon)
    const initInstallTip = skill.installed ? t('scripts.uninstallScriptTip') : t('scripts.installScriptTip')
    installBtn.setAttribute('aria-label', initInstallTip)
    installBtn.setAttribute('data-mm-tooltip', initInstallTip)
    applyScriptTooltipPlacement(installBtn)
    installBtn.addEventListener('click', (event) => {
      event.stopPropagation()
      if (!skill.groupActive) return
      void (async () => {
        const nextInstalled = !skill.installed
        installBtn.disabled = true
        host.installToggleInProgress = true
        try {
          await setScriptInstalled(skill.scriptKey, skill.file, nextInstalled, nextInstalled ? undefined : skill.contentHash)
          await setSkillEnabledFlag(skill.id, nextInstalled)
          skill.installed = nextInstalled
          skill.enabled = nextInstalled
          host.applyFilters()
          host.toast.show(nextInstalled ? `Installed ${skill.file}` : `Uninstalled ${skill.file}`, 'success')
        } finally {
          host.installToggleInProgress = false
          installBtn.disabled = false
          installBtn.classList.toggle('is-installed', skill.installed)
          installBtn.classList.toggle('is-uninstalled', !skill.installed)
          installIcon.setAttribute('data-icon', skill.installed ? 'uninstall' : 'install')
          hydrateMmIcons(installBtn)
          const nextTip = skill.installed ? t('scripts.uninstallScriptTip') : t('scripts.installScriptTip')
          installBtn.setAttribute('aria-label', nextTip)
          updateMmTooltip(installBtn, nextTip, 'bottom')
        }
      })()
    })
    actionsCell.append(installBtn)
  }

  const rowChildren: HTMLElement[] = [wrapScriptTextCell('index', indexInner), nameCell, fileCell, releaseCell, otaCell, autoCell]

  // Col 7: Skill enabled switch (adjacent to OTA & Auto switches; empty cell when uninstalled)
  if (skill.installed) {
    const { root: switchRoot, input } = createMmScriptsSwitch({
      variant: 'on-off',
      checked: skill.enabled,
      disabled: !skill.groupActive,
    })
    const switchTip = !skill.groupActive
      ? t('scripts.serviceDisabledTip')
      : input.checked
        ? t('scripts.disableFileTip', { file: skill.file })
        : t('scripts.enableFileTip', { file: skill.file })
    applyScriptTooltipPlacement(switchRoot)
    updateMmTooltip(switchRoot, switchTip, 'bottom')
    input.setAttribute('aria-label', switchTip)
    if (skill.groupActive) {
      input.addEventListener('change', () => {
        const next = input.checked
        skill.enabled = next
        updateMmTooltip(switchRoot, next ? t('scripts.disableFileTip', { file: skill.file }) : t('scripts.enableFileTip', { file: skill.file }), 'bottom')
        void host.handleSkillToggle?.(skill, next)
      })
    }
    rowChildren.push(switchRoot)
  } else {
    const emptySkillSwitch = document.createElement('div')
    emptySkillSwitch.className = 'mm-script-cell mm-script-cell--switch'
    rowChildren.push(emptySkillSwitch)
  }

  // Col 8: Actions (View/Edit, External link, Install/Delete) at the far right
  rowChildren.push(actionsCell)

  row.append(...rowChildren)
  return row
}

/**
 * Append script rows for a partition (installed, suite child, or uninstalled) into a document fragment.
 * @param host Row interaction host
 * @param rows Script rows to render
 * @param startIndex 0-based display index offset
 * @param options Optional visual modifiers (`suiteChild` adds left suite accent guide)
 * @returns Populated DocumentFragment of rendered script rows
 */
export function renderGroupRows(host: MmScriptsRowRenderHost, rows: ScriptRow[], startIndex: number, options?: { suiteChild?: boolean }): DocumentFragment {
  const fragment = document.createDocumentFragment()
  for (let offset = 0; offset < rows.length; offset++) {
    fragment.appendChild(renderRow(host, rows[offset], startIndex + offset, options))
  }
  return fragment
}
