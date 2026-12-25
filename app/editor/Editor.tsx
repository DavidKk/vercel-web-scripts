'use client'

import { useRequest } from 'ahooks'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { getRules, updateRules } from '@/app/actions/tampermonkey'
import type { UserMenuUser } from '@/components/auth/UserMenu'
import { NotificationProvider, NotificationStack } from '@/components/Notification'
import { FileStateProvider } from '@/components/ScriptEditor/context/FileStateContext'
import { LayoutProvider } from '@/components/ScriptEditor/context/LayoutContext'
import { TabBarProvider } from '@/components/ScriptEditor/context/TabBarContext'
import type { RuleConfig } from '@/services/tampermonkey/types'

import { EditorContent } from './components/EditorContent'
import { EditorPageHandleProvider, EditorPageWebMcpHost } from './webmcp'

/** PostMessage type that Tampermonkey preset listens for (must match preset dev-mode.ts) */
const EDITOR_POST_MESSAGE_TYPE = 'web-script-editor-message'

export interface EditorProps {
  displayUsername: string
  currentUser: UserMenuUser
  files: Record<
    string,
    {
      content: string
      rawUrl: string
    }
  >
  scriptKey: string
  updatedAt: number
  tampermonkeyTypings: string
  rules: RuleConfig[]
  initialFile?: string | null
}

export default function Editor(props: EditorProps) {
  const { files: inFiles, scriptKey, displayUsername, currentUser, rules: initialRules } = props

  // Rules state (revalidated in background on mount so newly bound Agent rules appear immediately)
  const [rules, setRules] = useState<RuleConfig[]>(initialRules)
  useEffect(() => {
    let cancelled = false
    void getRules()
      .then((latestRules) => {
        if (!cancelled && Array.isArray(latestRules)) {
          setRules(latestRules)
        }
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [])
  const [isEditorDevMode, setIsEditorDevMode] = useState(false)
  /** Host id for editor dev mode; sent to preset so it can identify this tab */
  const [editorHostId, setEditorHostId] = useState<string | null>(null)
  const editorHostIdRef = useRef<string | null>(null)

  // Format initial files for ScriptEditor
  const initialFiles = useMemo(() => {
    const formatted: Record<string, string> = {}
    Object.entries(inFiles).forEach(([path, info]) => {
      formatted[path] = info.content
    })
    return formatted
  }, [inFiles])

  // Save files to server (not used for CMD+S, but kept for potential future use)
  const { loading: isSaving } = useRequest(
    async () => {
      // This is not used anymore as CMD+S only saves locally
    },
    {
      manual: true,
    }
  )

  // Handle rules change from the Right Panel and persist directly to Turso `user_settings`.
  const handleRulesChange = useCallback((updatedRules: RuleConfig[]) => {
    setRules(updatedRules)
    void updateRules(updatedRules).catch((err) => {
      // eslint-disable-next-line no-console -- keep persistence failures visible
      console.error('[editor] updateRules failed:', err)
    })
  }, [])

  const handleToggleEditorDevMode = useCallback(() => {
    setIsEditorDevMode((prev) => {
      const next = !prev
      if (next) {
        const hostId = `editor-${Date.now()}`
        editorHostIdRef.current = hostId
        setEditorHostId(hostId)
        window.postMessage({ type: EDITOR_POST_MESSAGE_TYPE, message: { type: 'editor-dev-mode-started', host: hostId } }, window.location.origin)
      } else {
        const host = editorHostIdRef.current
        editorHostIdRef.current = null
        setEditorHostId(null)
        window.postMessage({ type: EDITOR_POST_MESSAGE_TYPE, message: { type: 'editor-dev-mode-stopped', host } }, window.location.origin)
      }
      return next
    })
  }, [])

  return (
    <EditorPageHandleProvider pageId="editor">
      <EditorPageWebMcpHost />
      <NotificationProvider maxNotifications={10}>
        <FileStateProvider initialFiles={initialFiles}>
          <LayoutProvider storageKey={`${scriptKey}-layout`}>
            <TabBarProvider>
              <EditorContent
                scriptKey={scriptKey}
                displayUsername={displayUsername}
                currentUser={currentUser}
                initialFiles={initialFiles}
                tampermonkeyTypings={props.tampermonkeyTypings}
                rules={rules}
                initialFile={props.initialFile}
                onRulesChange={handleRulesChange}
                isSaving={isSaving}
                isEditorDevMode={isEditorDevMode}
                editorHostId={editorHostId}
                onToggleEditorDevMode={handleToggleEditorDevMode}
              />
              <NotificationStack />
            </TabBarProvider>
          </LayoutProvider>
        </FileStateProvider>
      </NotificationProvider>
    </EditorPageHandleProvider>
  )
}
