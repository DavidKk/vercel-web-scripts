/**
 * @jest-environment jsdom
 */

import type { ServiceProfile } from '@ext/types'
import { type MmOptionsListRenderHost, renderServiceList } from '@ext/ui/servers/mm-options-list-render'
import { setServersDebugOverrides } from '@ext/ui/servers/servers-debug-state'

function createHost(services: ServiceProfile[]): MmOptionsListRenderHost {
  return {
    services,
    createMode: false,
    activeServiceId: services[0]?.id ?? null,
    listDragRowId: null,
    dragServiceId: null,
    confirmDiscardDetailChanges: async () => true,
    selectService: async () => undefined,
    deselectService: async () => undefined,
  }
}

describe('Admin Servers list official demo card visibility and debug override', () => {
  beforeEach(() => {
    setServersDebugOverrides({ forceEmpty: false })
    document.body.innerHTML = `
      <div data-ref="list-scroll">
        <ul class="hidden" data-ref="service-list"></ul>
        <p data-ref="service-list-empty">No services</p>
        <div class="hidden" data-ref="connect-demo-card">
          <p data-ref="connect-demo-hint"></p>
          <button type="button" data-action="connect-official-demo">
            <span data-ref="connect-demo-label"></span>
          </button>
        </div>
      </div>
    `
  })

  afterEach(() => {
    setServersDebugOverrides({ forceEmpty: false })
  })

  it('should show connect-demo-card when no servers are configured', () => {
    const host = createHost([])
    renderServiceList(host, document.body)

    const demoCard = document.querySelector<HTMLElement>('[data-ref="connect-demo-card"]')
    const emptyEl = document.querySelector<HTMLElement>('[data-ref="service-list-empty"]')
    expect(demoCard?.classList.contains('hidden')).toBe(false)
    expect(emptyEl?.classList.contains('hidden')).toBe(false)
  })

  it('should hide connect-demo-card as soon as at least one server is configured', () => {
    const host = createHost([
      {
        id: 'svc-local',
        label: 'Local dev',
        baseUrl: 'http://localhost:7272',
        scriptKey: '701d358d701d358d701d358d701d358d701d358d701d358d701d358d701d358d',
        enabled: true,
        developMode: true,
        createdAt: 1,
        updatedAt: 1,
      },
    ])
    renderServiceList(host, document.body)

    const demoCard = document.querySelector<HTMLElement>('[data-ref="connect-demo-card"]')
    const emptyEl = document.querySelector<HTMLElement>('[data-ref="service-list-empty"]')
    expect(demoCard?.classList.contains('hidden')).toBe(true)
    expect(emptyEl?.classList.contains('hidden')).toBe(true)
  })

  it('should preview empty state and connect-demo-card when forceEmpty debug override is enabled', () => {
    const host = createHost([
      {
        id: 'svc-local',
        label: 'Local dev',
        baseUrl: 'http://localhost:7272',
        scriptKey: '701d358d701d358d701d358d701d358d701d358d701d358d701d358d701d358d',
        enabled: true,
        developMode: true,
        createdAt: 1,
        updatedAt: 1,
      },
    ])
    setServersDebugOverrides({ forceEmpty: true })
    renderServiceList(host, document.body)

    const demoCard = document.querySelector<HTMLElement>('[data-ref="connect-demo-card"]')
    const emptyEl = document.querySelector<HTMLElement>('[data-ref="service-list-empty"]')
    expect(demoCard?.classList.contains('hidden')).toBe(false)
    expect(emptyEl?.classList.contains('hidden')).toBe(false)
  })
})
