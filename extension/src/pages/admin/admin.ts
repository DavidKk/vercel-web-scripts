import { installPermissionModalListener } from '@ext/bridge/permission-modal'
import { openAgentSidePanelFromUserGesture } from '@ext/shell/webmcp/webmcp-side-panel'
import { installAdminPageWebMcpHost } from '@ext/ui/admin/admin-webmcp-host'
import { initAdminRouter } from '@ext/ui/admin/mm-admin-router'
import { defineMmAdminTabs } from '@ext/ui/admin/mm-admin-tabs'
import { initAdminPageFocusRefresh } from '@ext/ui/admin/mm-admin-view-lifecycle'
import { defineMmInpageAgentConfig } from '@ext/ui/agent-config/mm-inpage-agent-config'
import { defineMmGeneralApp } from '@ext/ui/general/mm-general-app'
import { defineMmEmbeddingApp } from '@ext/ui/local-models/mm-embedding-app'
import { defineMmAgentLogsApp } from '@ext/ui/logs/mm-agent-logs-app'
import { MmLogsApp } from '@ext/ui/logs/mm-logs-app'
import { mountLogsDebugPanel } from '@ext/ui/logs/mm-logs-debug-panel'
import { defineMmFormComponents } from '@ext/ui/mm-form-components'
import { hydrateMmIcons } from '@ext/ui/mm-icons'
import { mountMmNotificationHost } from '@ext/ui/mm-notification'
import { defineMmModelsApp } from '@ext/ui/models/mm-models-app'
import { mountModelsDebugPanel } from '@ext/ui/models/mm-models-debug-panel'
import { MmPermissionsApp } from '@ext/ui/permissions/mm-permissions-app'
import { mountPermissionsDebugPanel } from '@ext/ui/permissions/mm-permissions-debug-panel'
import { MmRulesApp } from '@ext/ui/rules/mm-rules-app'
import { MmScriptsApp } from '@ext/ui/scripts/mm-scripts-app'
import { mountScriptsDebugPanel } from '@ext/ui/scripts/mm-scripts-debug-panel'
import { MmOptionsApp } from '@ext/ui/servers/mm-options-app'
import { mountServersDebugPanel } from '@ext/ui/servers/mm-servers-debug-panel'
import { defineMmSettingsGeneralApp } from '@ext/ui/settings/mm-settings-general-app'
import { defineMmTooltip, initMmTooltipDelegation } from '@ext/ui/shared/mm-tooltip'
import { defineMmVaultApp } from '@ext/ui/vault/mm-vault-app'
import { defineMmVaultSettingsApp } from '@ext/ui/vault/mm-vault-settings-app'
import { AGENT_INJECTED_DRAWER_STORAGE_KEY } from '@shared/agent/web-storage-client'
import { autoLocalize } from '@shared/i18n'
import { initTheme } from '@shared/theme'

import { initAgentPill } from '../../../../preset/src/ui/agent-pill/index'

initTheme()
defineMmFormComponents()
defineMmAdminTabs()
defineMmTooltip()
initMmTooltipDelegation(document.body)
hydrateMmIcons(document.body)
for (const sidebar of document.querySelectorAll<HTMLElement>('.mm-admin-subnav-sidebar')) {
  autoLocalize(sidebar)
}
defineMmModelsApp()
defineMmEmbeddingApp()
defineMmInpageAgentConfig()
defineMmSettingsGeneralApp()
defineMmGeneralApp()
defineMmAgentLogsApp()
defineMmVaultApp()
defineMmVaultSettingsApp()

if (!customElements.get('mm-options-app')) {
  customElements.define('mm-options-app', MmOptionsApp)
}
if (!customElements.get('mm-scripts-app')) {
  customElements.define('mm-scripts-app', MmScriptsApp)
}
if (!customElements.get('mm-permissions-app')) {
  customElements.define('mm-permissions-app', MmPermissionsApp)
}
if (!customElements.get('mm-rules-app')) {
  customElements.define('mm-rules-app', MmRulesApp)
}
if (!customElements.get('mm-logs-app')) {
  customElements.define('mm-logs-app', MmLogsApp)
}

mountServersDebugPanel()
mountScriptsDebugPanel()
mountLogsDebugPanel()
mountPermissionsDebugPanel()
mountModelsDebugPanel()
mountMmNotificationHost()
// Reuse the exact same `<magky-agent-pill>` used on Magky Server & injected pages
// (semi-transparent resting state, ⌘J / Ctrl+J opens the pill bar directly, hidden when Side Panel is open).
;(globalThis as Record<string, unknown>).GME_openAgentSidePanel = openAgentSidePanelFromUserGesture
const SIDEPANEL_OPEN_SESSION_KEY = 'magickmonkey.sidePanelOpen'
const syncAdminAgentPill = (sidePanelOpen: boolean): void => {
  if (sidePanelOpen) {
    document.querySelector('magky-agent-pill')?.remove()
  } else {
    initAgentPill({ force: true, ownerTag: 'admin' })
  }
}
void chrome.storage.session
  ?.get?.(SIDEPANEL_OPEN_SESSION_KEY)
  .then((data) => syncAdminAgentPill(Boolean(data?.[SIDEPANEL_OPEN_SESSION_KEY])))
  .catch(() => syncAdminAgentPill(false))
void chrome.storage.local
  ?.get?.(AGENT_INJECTED_DRAWER_STORAGE_KEY)
  .then((data) => {
    try {
      localStorage.setItem(AGENT_INJECTED_DRAWER_STORAGE_KEY, String(data?.[AGENT_INJECTED_DRAWER_STORAGE_KEY] === true))
    } catch {
      // ignore
    }
  })
  .catch(() => undefined)
chrome.storage?.onChanged?.addListener((changes, area) => {
  if (area === 'session' && changes[SIDEPANEL_OPEN_SESSION_KEY]) {
    syncAdminAgentPill(Boolean(changes[SIDEPANEL_OPEN_SESSION_KEY].newValue))
  }
  if (area === 'local' && changes[AGENT_INJECTED_DRAWER_STORAGE_KEY]) {
    try {
      localStorage.setItem(AGENT_INJECTED_DRAWER_STORAGE_KEY, String(changes[AGENT_INJECTED_DRAWER_STORAGE_KEY].newValue === true))
    } catch {
      // ignore
    }
  }
})
installPermissionModalListener()
installAdminPageWebMcpHost()
initAdminRouter()
initAdminPageFocusRefresh()
