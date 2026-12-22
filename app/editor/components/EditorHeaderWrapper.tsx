'use client'

import type { UserMenuUser } from '@/components/auth/UserMenu'
import { useLayout } from '@/components/ScriptEditor/hooks/useLayout'
import type { ScriptOtaPolicy } from '@/shared/script-ota-policy'

import { useEditorPageSlot } from '../webmcp/editorPageHandleSystem'
import EditorHeader, { type EditorArtifactType } from './EditorHeader'

interface EditorHeaderWrapperProps {
  scriptKey: string
  displayUsername: string
  currentUser: UserMenuUser
  onSave: () => void
  onPublishStable?: () => void
  canPublishStable?: boolean
  activeScriptFilename?: string | null
  activeArtifactType?: EditorArtifactType
  activeScriptOta?: ScriptOtaPolicy | null
  onLockVersion?: () => void
  onUnlockVersion?: () => void
  isSaving: boolean
  isEditorDevMode: boolean
  onToggleEditorDevMode: () => void
  isCompiling: boolean
  onNotify?: (type: 'success' | 'error' | 'warning', message: string) => void
}

/**
 * Wrapper component that connects EditorHeader to ScriptEditor's layout context
 * This component must be rendered within ScriptEditor's provider tree
 */
export function EditorHeaderWrapper(props: EditorHeaderWrapperProps) {
  const layout = useLayout()

  useEditorPageSlot(
    'layout',
    {
      togglePanel: (type) => layout.toggleRightPanel(type),
      getRightPanel: () => {
        const panel = layout.rightPanelType
        return panel === 'ai' || panel === 'rules' ? panel : null
      },
      getLayout: () => {
        const panel = layout.rightPanelType
        return {
          leftPanelWidth: layout.leftPanelWidth,
          rightPanelWidth: layout.rightPanelWidth,
          rightPanel: panel === 'ai' || panel === 'rules' ? panel : null,
        }
      },
    },
    'EditorHeaderWrapper'
  )

  return <EditorHeader {...props} onToggleRules={() => layout.toggleRightPanel('rules')} isRulesOpen={layout.rightPanelType === 'rules'} />
}
