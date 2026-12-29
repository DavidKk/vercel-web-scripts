/**
 * Preset UI bundle entry.
 * Contains optional UI/debug modules that are lazy-loaded by Preset Core.
 */

import '@/services/cli-service'
import '@/ui/node-toolbar/index'
import '@/ui/node-selector/types'
import '@/ui/node-selector/MarkerHighlightBox'
import '@/ui/node-selector/NodeSelector'
import '@/ui/node-selector/index'
import '@/ui/log-viewer/index'

import { registerPresetUiModule } from '@/services/preset-ui-register'
import { autoInitPresetUiAgentPill } from '@/ui/agent-pill/index'
import { registerCommandPalettePermissionDebug } from '@/ui/command-palette/debug-permissions'
import { GME_registerCommandPaletteCommand, initCommandPaletteBridge } from '@/ui/command-palette/index'

initCommandPaletteBridge()
autoInitPresetUiAgentPill()
registerCommandPalettePermissionDebug(GME_registerCommandPaletteCommand)
registerPresetUiModule()
