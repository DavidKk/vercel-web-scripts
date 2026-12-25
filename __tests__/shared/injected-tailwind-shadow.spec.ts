/**
 * @jest-environment jsdom
 */

import fs from 'node:fs'
import path from 'node:path'

import { showPermissionModal } from '@ext/bridge/permission-modal'
import { showCustomConfirm } from '@shared/ui/confirm-dialog'

import { defineMagkyAgentPill, MAGKY_AGENT_PILL_TAG } from '@/preset/src/ui/agent-pill/agent-pill-element'
import { initAgentPill, openInjectedAgentDrawer, unmountMagkyAgentDrawer, unmountMagkyAgentPill } from '@/preset/src/ui/agent-pill/index'

describe('injected Shadow DOM Tailwind & <magky-*> branding invariants', () => {
  const generatedCssPath = path.resolve(process.cwd(), 'shared/styles/injected-tailwind.generated.css')

  afterEach(() => {
    document.getElementById('magky-confirm-host')?.remove()
    document.getElementById('magky-permission-modal-host')?.remove()
    document.querySelectorAll<HTMLElement>('magky-agent-pill').forEach((el) => {
      unmountMagkyAgentPill(el)
      el.remove()
    })
    document.querySelectorAll<HTMLElement>('magky-agent-drawer').forEach((el) => {
      unmountMagkyAgentDrawer(el)
      el.remove()
    })
  })

  it('should generate non-empty Shadow DOM Tailwind CSS with zero rem units for host font-size immunity', () => {
    expect(fs.existsSync(generatedCssPath)).toBe(true)
    const cssText = fs.readFileSync(generatedCssPath, 'utf8')
    expect(cssText.length).toBeGreaterThan(2000)

    // Strip CSS comments before checking for any `rem` unit token so host `html { font-size: 10px }` never distorts UI
    const withoutComments = cssText.replace(/\/\*[\s\S]*?\*\//g, '')
    const remMatches = withoutComments.match(/\b\d*\.?\d+rem\b/g)
    expect(remMatches).toBeNull()
  })

  it('should contain zero rem units across all Preset and shared Shadow DOM component CSS files', () => {
    const componentCssFiles = [
      'preset/src/ui/agent-pill/agent-pill.css',
      'shared/agent/sidebar-view/sidebar.css',
      'preset/src/ui/notification/index.css',
      'preset/src/ui/log-viewer/index.css',
      'preset/src/ui/corner-widget/index.css',
      'preset/src/ui/node-selector/index.css',
      'preset/src/ui/node-toolbar/index.css',
    ]

    for (const relPath of componentCssFiles) {
      const fullPath = path.resolve(process.cwd(), relPath)
      const cssText = fs.readFileSync(fullPath, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
      const remMatches = cssText.match(/\b\d*\.?\d+rem\b/g)
      expect({ file: relPath, remMatches }).toEqual({ file: relPath, remMatches: null })
    }
  })

  it('should mount <magky-agent-pill>, #magky-permission-modal-host, and #magky-confirm-host without legacy vws/vercel-web-script tags or inline modal styles', () => {
    defineMagkyAgentPill()
    const pill = document.createElement(MAGKY_AGENT_PILL_TAG)
    document.documentElement.appendChild(pill)

    expect(MAGKY_AGENT_PILL_TAG).toBe('magky-agent-pill')
    expect(document.querySelector('magky-agent-pill')?.shadowRoot).not.toBeNull()
    expect(document.querySelector('vws-agent-pill')).toBeNull()

    // Confirm modal mounts #magky-confirm-host with Tailwind utility classes
    void showCustomConfirm({
      title: 'Confirm Test',
      message: 'Verify Magky confirm host',
      danger: true,
    })
    const confirmHost = document.getElementById('magky-confirm-host')
    expect(confirmHost).not.toBeNull()
    expect(document.getElementById('vws-confirm-host')).toBeNull()
    expect(confirmHost?.shadowRoot?.querySelector('.panel')?.className).toContain('bg-mm-surface')
    expect(confirmHost?.shadowRoot?.querySelector('button.danger')?.className).toContain('bg-mm-danger')

    // Permission modal mounts #magky-permission-modal-host with Tailwind utility classes
    global.chrome = {
      runtime: { id: 'test-ext', sendMessage: jest.fn().mockResolvedValue({ ok: true }) },
    } as unknown as typeof chrome
    showPermissionModal({
      batchId: 'batch-magky-1',
      items: [
        {
          requestId: 'r1',
          scriptKey: 'k1',
          file: 'demo.ts',
          capability: 'network',
          resource: 'api.example.com',
          label: 'demo.ts — network',
        },
      ],
    })
    const permHost = document.getElementById('magky-permission-modal-host')
    expect(permHost).not.toBeNull()
    expect(document.getElementById('vws-permission-modal-host')).toBeNull()
    expect(permHost?.shadowRoot?.querySelector('.panel')?.className).toContain('bg-mm-surface')
    expect(permHost?.shadowRoot?.querySelector('button.primary')?.className).toContain('bg-mm-accent')
  })

  it('should mount <magky-agent-pill> and <magky-agent-drawer> cleanly when window.customElements is null (Chromium Isolated World)', () => {
    const origDesc = Object.getOwnPropertyDescriptor(window, 'customElements')
    Object.defineProperty(window, 'customElements', { configurable: true, value: null })

    try {
      expect(() =>
        initAgentPill({
          mountTarget: document.documentElement,
          ownerTag: 'extension',
          fromExtensionHost: true,
        })
      ).not.toThrow()

      const pill = document.querySelector('magky-agent-pill[data-magky-owner="extension"]') as HTMLElement | null
      expect(pill).not.toBeNull()
      expect(pill?.shadowRoot).not.toBeNull()
      expect(pill?.shadowRoot?.querySelector('.agent-pill-bar')).not.toBeNull()
      expect(pill?.shadowRoot?.querySelector('.vws-qmp-popup')).not.toBeNull()

      expect(() => openInjectedAgentDrawer('open')).not.toThrow()
      const drawer = document.querySelector('magky-agent-drawer') as HTMLElement | null
      expect(drawer).not.toBeNull()
      expect(drawer?.shadowRoot?.querySelector('.drawer')).not.toBeNull()
    } finally {
      if (origDesc) {
        Object.defineProperty(window, 'customElements', origDesc)
      }
    }
  })
})
