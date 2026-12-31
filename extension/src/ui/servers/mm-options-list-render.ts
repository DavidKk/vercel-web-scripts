import { formatScriptKeyShort, resolveOtaEndpoint } from '@ext/shared/extension-services'
import { getDemoWorkspaceCopy } from '@ext/shared/official-demo-workspace'
import type { ServiceProfile } from '@ext/types'

import { hydrateMmIcons } from '../mm-icons'
import { getServersDebugOverrides } from './servers-debug-state'

export interface MmOptionsListRenderHost {
  services: ServiceProfile[]
  createMode: boolean
  activeServiceId: string | null
  listDragRowId: string | null
  dragServiceId: string | null
  confirmDiscardDetailChanges(): Promise<boolean>
  selectService(serviceId: string): Promise<void>
  deselectService(): Promise<void>
}

/** Render the service list rows and empty state. */
export function renderServiceList(host: MmOptionsListRenderHost, root: HTMLElement): void {
  const listEl = root.querySelector('[data-ref="service-list"]') as HTMLUListElement | null
  const emptyEl = root.querySelector('[data-ref="service-list-empty"]') as HTMLElement | null
  const scrollEl = root.querySelector('[data-ref="list-scroll"]') as HTMLElement | null
  if (!listEl || !emptyEl) {
    return
  }

  const visibleServices = getServersDebugOverrides().forceEmpty ? [] : host.services
  const hasServices = visibleServices.length > 0
  scrollEl?.classList.toggle('is-empty', !hasServices)
  listEl.classList.toggle('hidden', !hasServices)

  listEl.replaceChildren()
  const scriptKeyCounts = new Map<string, number>()
  for (const service of visibleServices) {
    const key = service.scriptKey.trim()
    scriptKeyCounts.set(key, (scriptKeyCounts.get(key) ?? 0) + 1)
  }

  for (const service of visibleServices) {
    const item = document.createElement('li')
    item.className = 'mm-options-service-row'
    item.dataset.serviceId = service.id
    item.draggable = true

    const dragHandle = document.createElement('span')
    dragHandle.className = 'mm-servers-drag-handle'
    dragHandle.dataset.action = 'drag-handle'
    dragHandle.setAttribute('data-mm-tooltip', 'Drag to reorder')
    dragHandle.setAttribute('data-mm-tooltip-placement', 'right')
    dragHandle.setAttribute('aria-label', 'Drag to reorder')
    dragHandle.addEventListener('mousedown', (event) => {
      if (event.button !== 0) {
        return
      }
      host.listDragRowId = service.id
      const releaseGate = (): void => {
        window.removeEventListener('mouseup', releaseGate)
        window.setTimeout(() => {
          if (!host.dragServiceId) {
            host.listDragRowId = null
          }
        }, 0)
      }
      window.addEventListener('mouseup', releaseGate, { once: true })
    })
    const dragIcon = document.createElement('span')
    dragIcon.className = 'mm-icon-slot'
    dragIcon.dataset.icon = 'drag'
    dragHandle.appendChild(dragIcon)

    const card = document.createElement('div')
    card.className = `mm-options-service-card${service.enabled ? '' : ' is-service-off'}`
    card.setAttribute('role', 'option')
    card.dataset.serviceId = service.id
    card.setAttribute('aria-selected', String(!host.createMode && service.id === host.activeServiceId))

    const body = document.createElement('button')
    body.type = 'button'
    body.className = 'mm-options-service-item-body'

    const label = document.createElement('span')
    label.className = 'mm-options-service-item-label'
    label.textContent = service.label || service.baseUrl

    const meta = document.createElement('span')
    meta.className = 'mm-options-service-item-meta'
    meta.textContent = `${service.baseUrl} · ${formatScriptKeyShort(service.scriptKey)}`

    const badges = document.createElement('span')
    badges.className = 'mm-options-service-item-badges'

    const badgeItems: Array<{ text: string; isShared?: boolean; tooltip?: string }> = []

    if (service.workspaceType === 'team') {
      badgeItems.push({
        text: 'Team',
        isShared: true,
        tooltip: 'Team workspace (read-only lock enabled by default; cannot be used as personal sync target)',
      })
    } else if (service.workspaceType === 'personal') {
      badgeItems.push({
        text: 'Personal',
        tooltip: 'Personal workspace (isolated instance eligible for settings sync)',
      })
    }

    if (service.syncRole === 'primary' && service.workspaceType !== 'team' && service.enabled) {
      badgeItems.push({
        text: 'Sync primary',
        tooltip: 'Primary target for cross-device personal settings sync',
      })
    }

    if ((scriptKeyCounts.get(service.scriptKey.trim()) ?? 0) > 1) {
      badgeItems.push({
        text: 'Same script key',
        isShared: true,
      })
    }

    if (service.developMode) {
      badgeItems.push({
        text: 'Auto-reload',
        tooltip: 'Extension auto-reload enabled for this service',
      })
    }

    const otaService = resolveOtaEndpoint(service.scriptKey, host.services)
    if (otaService?.id === service.id && service.enabled) {
      badgeItems.push({ text: 'OTA primary' })
    } else if (otaService && service.enabled) {
      const otaLabel = otaService.label.trim() || otaService.baseUrl
      badgeItems.push({
        text: `OTA: ${otaLabel}`,
        isShared: true,
        tooltip: 'Pages load scripts from this server (first enabled row for the script key). Reload tabs after changing order or enablement.',
      })
    }

    const MAX_VISIBLE_BADGES = 3
    const visibleBadges = badgeItems.slice(0, MAX_VISIBLE_BADGES)
    const overflowBadges = badgeItems.slice(MAX_VISIBLE_BADGES)

    for (const entry of visibleBadges) {
      const badgeEl = document.createElement('span')
      badgeEl.className = `mm-options-service-badge${entry.isShared ? ' is-shared' : ''}`
      badgeEl.textContent = entry.text
      if (entry.tooltip) {
        badgeEl.setAttribute('data-mm-tooltip', entry.tooltip)
      }
      badges.appendChild(badgeEl)
    }

    if (overflowBadges.length > 0) {
      const moreEl = document.createElement('span')
      moreEl.className = 'mm-options-service-badge'
      moreEl.textContent = `+${overflowBadges.length}`
      moreEl.setAttribute('data-mm-tooltip', overflowBadges.map((b) => b.text).join(' · '))
      badges.appendChild(moreEl)
    }

    body.append(label, meta, badges)
    body.addEventListener('click', () => {
      void (async () => {
        if (!host.createMode && host.activeServiceId === service.id) {
          if (!(await host.confirmDiscardDetailChanges())) {
            return
          }
          void host.deselectService()
          return
        }
        if (!(await host.confirmDiscardDetailChanges())) {
          return
        }
        void host.selectService(service.id)
      })()
    })

    const enableBtn = document.createElement('button')
    enableBtn.type = 'button'
    enableBtn.className = `mm-servers-item-action${service.enabled ? ' is-service-on' : ' is-service-off'}`
    enableBtn.dataset.action = 'toggle-service-enabled'
    enableBtn.dataset.serviceId = service.id
    enableBtn.setAttribute('aria-pressed', String(service.enabled))
    enableBtn.setAttribute('data-mm-tooltip', service.enabled ? 'Disable service (skipped for OTA)' : 'Enable service')
    enableBtn.setAttribute('aria-label', service.enabled ? 'Disable service' : 'Enable service')
    const enableIcon = document.createElement('span')
    enableIcon.className = 'mm-icon-slot'
    enableIcon.dataset.icon = service.enabled ? 'serviceOn' : 'serviceOff'
    enableBtn.appendChild(enableIcon)

    const testBtn = document.createElement('button')
    testBtn.type = 'button'
    testBtn.className = 'mm-servers-item-action'
    testBtn.dataset.action = 'test-service'
    testBtn.dataset.serviceId = service.id
    testBtn.setAttribute('data-mm-tooltip', 'Test connection')
    testBtn.setAttribute('aria-label', 'Test connection')
    const testIcon = document.createElement('span')
    testIcon.className = 'mm-icon-slot'
    testIcon.dataset.icon = 'test'
    testBtn.appendChild(testIcon)

    const deleteBtn = document.createElement('button')
    deleteBtn.type = 'button'
    deleteBtn.className = 'mm-servers-item-action'
    deleteBtn.dataset.action = 'delete-service-item'
    deleteBtn.dataset.serviceId = service.id
    deleteBtn.setAttribute('data-mm-tooltip', 'Delete service')
    deleteBtn.setAttribute('aria-label', 'Delete service')
    const deleteIcon = document.createElement('span')
    deleteIcon.className = 'mm-icon-slot'
    deleteIcon.dataset.icon = 'delete'
    deleteBtn.appendChild(deleteIcon)

    card.append(dragHandle, body, enableBtn, testBtn, deleteBtn)
    item.append(card)
    listEl.appendChild(item)
  }

  hydrateMmIcons(listEl)

  emptyEl.classList.toggle('hidden', hasServices)
  const demoCard = root.querySelector<HTMLElement>('[data-ref="connect-demo-card"]')
  if (demoCard) {
    const showDemoCard = !hasServices
    demoCard.classList.toggle('hidden', !showDemoCard)
    const copy = getDemoWorkspaceCopy()
    const hintEl = demoCard.querySelector<HTMLElement>('[data-ref="connect-demo-hint"]')
    const labelEl = demoCard.querySelector<HTMLElement>('[data-ref="connect-demo-label"]')
    if (hintEl) hintEl.textContent = copy.connectDemoHint
    if (labelEl) labelEl.textContent = copy.connectDemoBtn
    hydrateMmIcons(demoCard)
  }
}
