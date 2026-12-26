import { defineMmFormComponents } from '@ext/ui/mm-form-components'
import { mountMmNotificationHost } from '@ext/ui/mm-notification'
import { initMmTooltipDelegation } from '@ext/ui/shared/mm-tooltip'
import { initTheme } from '@shared/theme'

import { MmSidepanelApp } from './mm-sidepanel-app'
import { mountSidepanelDebugPanel } from './mm-sidepanel-debug-panel'

initTheme()
defineMmFormComponents()
mountMmNotificationHost()
initMmTooltipDelegation(document.body)

if (!customElements.get('mm-sidepanel-app')) {
  customElements.define('mm-sidepanel-app', MmSidepanelApp)
}
mountSidepanelDebugPanel()
