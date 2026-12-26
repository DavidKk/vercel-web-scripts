'use client'

import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useRef, useState } from 'react'

import {
  deleteCapabilitySuite,
  fetchFiles,
  fetchManagedScriptMeta,
  fetchSingleEditorFile,
  lockScriptVersion,
  publishScriptStable,
  saveScriptFiles,
  unlockScriptVersion,
} from '@/app/api/scripts/actions'
import { useWorkspaceAgent } from '@/components/agent/workspace-agent'
import type { UserMenuUser } from '@/components/auth/UserMenu'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { useNotification } from '@/components/Notification'
import { useFileState } from '@/components/ScriptEditor/context/FileStateContext'
import { useTabBar } from '@/components/ScriptEditor/hooks/useTabBar'
import { ScriptEditorContent } from '@/components/ScriptEditor/ScriptEditorContent'
import { FileStatus } from '@/components/ScriptEditor/types'
import { ENTRY_SCRIPT_RULES_FILE, EXCLUDED_FILES, isManagedScriptFilename, SCRIPTS_FILE_EXTENSION } from '@/constants/file'
import type { RuleConfig } from '@/services/tampermonkey/types'
import type { ScriptOtaPolicy } from '@/shared/script-ota-policy'
import { formatScriptTsDiagnosticsSummary, type ScriptTsDiagnostic } from '@/shared/scripts/ts-diagnostics'
import { isManagedSkillFilename } from '@/shared/skills/filenames'
import { parseSkillMarkdown } from '@/shared/skills/parser'
import { createTraceId, shortTraceId } from '@/shared/trace-id'
import { tracedFetch } from '@/shared/traced-fetch'

import { useEditorContentWebMcpSlots } from '../webmcp/slots/useEditorContentWebMcpSlots'
import type { EditorArtifactType } from './EditorHeader'
import { EditorHeaderWrapper } from './EditorHeaderWrapper'
import { RulePanel } from './RulePanel'

/**
 * EditorContent component props
 */
/** PostMessage type that Tampermonkey preset listens for (must match preset dev-mode.ts) */
const EDITOR_POST_MESSAGE_TYPE = 'web-script-editor-message'

export interface EditorContentProps {
  scriptKey: string
  displayUsername: string
  currentUser: UserMenuUser
  initialFiles: Record<string, string>
  initialFile?: string | null
  tampermonkeyTypings: string
  rules: RuleConfig[]
  onRulesChange: (rules: RuleConfig[]) => void
  isSaving: boolean
  isEditorDevMode: boolean
  /** Host id when dev mode is on; used to send editor-files-updated to preset */
  editorHostId: string | null
  onToggleEditorDevMode: () => void
}

/**
 * Internal component that has access to FileStateContext
 * Handles publish functionality
 */
export function EditorContent({
  scriptKey,
  displayUsername,
  currentUser,
  initialFiles,
  initialFile,
  tampermonkeyTypings,
  rules,
  onRulesChange,
  isSaving,
  isEditorDevMode,
  editorHostId,
  onToggleEditorDevMode,
}: EditorContentProps) {
  const fileState = useFileState()
  const tabBar = useTabBar()
  const router = useRouter()
  const [isPublishing, setIsPublishing] = useState(false)
  const [activeScriptOta, setActiveScriptOta] = useState<ScriptOtaPolicy | null>(null)
  const [versionConfirm, setVersionConfirm] = useState<{ open: false } | { open: true; mode: 'lock' | 'unlock'; filename: string }>({ open: false })
  const notification = useNotification()

  // Only compile + push when file content changed (avoids POST and re-execution every 2s when user didn't change code)
  const lastSentInputRef = useRef<string | null>(null)
  const sendInProgressRef = useRef(false)

  // When dev mode is on, compile and send editor-files-updated to Tampermonkey preset (only invoked on Cmd+S save; we skip fetch/postMessage if content unchanged)
  const sendEditorDevModeFiles = useCallback(async () => {
    if (!editorHostId || typeof window === 'undefined') return
    const filesToCompile: Record<string, string> = {}
    Object.values(fileState.files).forEach((file) => {
      if (file.status === FileStatus.Deleted) return
      if (EXCLUDED_FILES.includes(file.path)) return
      const isScriptFile = SCRIPTS_FILE_EXTENSION.some((ext) => file.path.endsWith(ext))
      if (!isScriptFile) return
      filesToCompile[file.path] = file.content.modifiedContent
    })
    if (Object.keys(filesToCompile).length === 0) {
      lastSentInputRef.current = null
      window.postMessage({ type: EDITOR_POST_MESSAGE_TYPE, message: { type: 'editor-no-files', message: 'No script files in editor' } }, window.location.origin)
      return
    }
    // Normalize key order so same content always gives same string (Object iteration order can vary)
    const sortedFiles: Record<string, string> = {}
    for (const k of Object.keys(filesToCompile).sort()) {
      sortedFiles[k] = filesToCompile[k]
    }
    const inputKey = JSON.stringify(sortedFiles)
    if (inputKey === lastSentInputRef.current) {
      return
    }
    if (sendInProgressRef.current) {
      return
    }
    sendInProgressRef.current = true
    try {
      const res = await fetch('/tampermonkey/compile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ files: filesToCompile }),
      })
      const text = await res.text()
      if (!res.ok) {
        notification.error(text || 'Compile failed')
        return
      }
      lastSentInputRef.current = inputKey
      const lastModified = Date.now()
      window.postMessage(
        {
          type: EDITOR_POST_MESSAGE_TYPE,
          message: {
            type: 'editor-files-updated',
            host: editorHostId,
            lastModified,
            files: filesToCompile,
            compiledContent: text,
          },
        },
        window.location.origin
      )
      notification.success('Script updated and sent to tabs')
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      notification.error('Editor Dev Mode compile failed: ' + msg)
    } finally {
      sendInProgressRef.current = false
    }
  }, [editorHostId, fileState.files, notification])

  /** Called when user saves (Cmd+S). In editor dev mode, push compiled script to preset only on save. */
  const handleEditorSave = useCallback(() => {
    if (isEditorDevMode && editorHostId) {
      sendEditorDevModeFiles()
    }
  }, [isEditorDevMode, editorHostId, sendEditorDevModeFiles])

  const handleReloadOnlineFiles = useCallback(async () => {
    const latest = await fetchFiles()
    return Object.fromEntries(Object.entries(latest.files).map(([path, info]) => [path, info.content]))
  }, [])

  const handleFetchSingleOnlineFile = useCallback(async (filename: string) => {
    const res = await fetchSingleEditorFile(filename)
    return res?.content ?? null
  }, [])

  const workspaceAgent = useWorkspaceAgent()
  const handleRequestFixDiagnostics = useCallback(
    (filename: string, diagnostics: ScriptTsDiagnostic[]) => {
      const summary = formatScriptTsDiagnosticsSummary(diagnostics, 8)
      workspaceAgent.setOpen(true)
      void workspaceAgent.sendMessage(
        `请检查并修复当前打开脚本 \`${filename}\` 中的 TypeScript 类型报错（共 ${diagnostics.length} 处）：\n${summary}\n\n请先调用 \`editor_get_diagnostics\` 与 \`editor_get_active_buffer\` 读取代码，再用 \`editor_apply_patch\`（或 \`editor_apply_buffer\`）把所有报错修复到 0 个错误，同时保持原有业务逻辑不变。`
      )
    },
    [workspaceAgent]
  )

  const triggerScriptUpdatePush = useCallback(() => {
    if (typeof window === 'undefined') {
      return
    }
    const presetPush = (window as Window & { pushScriptUpdateToOpenTabs?: () => void }).pushScriptUpdateToOpenTabs
    if (typeof presetPush === 'function') {
      presetPush()
      return
    }
    window.postMessage({ type: EDITOR_POST_MESSAGE_TYPE, message: { type: 'script-publish-push' } }, window.location.origin)
  }, [])

  const handleDeleteCapabilitySuite = useCallback(
    async (capabilityId: string, files: string[]) => {
      setIsPublishing(true)
      try {
        const traceId = createTraceId()
        const result = await deleteCapabilitySuite({ capabilityId, files, traceId })
        const deletedSet = new Set([...files, ...(result.deletedFiles ?? [])])
        const nextFiles = { ...fileState.files }
        for (const f of deletedSet) {
          delete nextFiles[f]
        }
        fileState.loadStoredFiles(nextFiles)
        if (result.deletedRulesCount > 0) {
          const deletedLower = new Set(Array.from(deletedSet).map((f) => f.toLowerCase()))
          onRulesChange(rules.filter((r) => !deletedLower.has(r.script.trim().toLowerCase())))
        }
        router.refresh()
        triggerScriptUpdatePush()
        notification.success(`Removed suite "${capabilityId}" (${deletedSet.size} file(s)${result.deletedRulesCount > 0 ? ` + ${result.deletedRulesCount} URL rule(s)` : ''}).`)
      } catch (error) {
        notification.error(`Failed to delete suite "${capabilityId}": ${error instanceof Error ? error.message : 'Unknown error'}`)
      } finally {
        setIsPublishing(false)
      }
    },
    [fileState, rules, onRulesChange, router, triggerScriptUpdatePush, notification]
  )

  const refreshActiveScriptOta = useCallback(async (filename: string | null) => {
    if (!filename || (!isManagedScriptFilename(filename) && !isManagedSkillFilename(filename))) {
      setActiveScriptOta(null)
      return
    }
    try {
      const meta = await fetchManagedScriptMeta(filename)
      setActiveScriptOta(meta?.ota ?? null)
    } catch {
      setActiveScriptOta(null)
    }
  }, [])

  useEffect(() => {
    void refreshActiveScriptOta(tabBar.activeTab)
  }, [tabBar.activeTab, refreshActiveScriptOta])

  /**
   * Save changed Scripts (as ALPHA debug builds) and Skills (`*.skill.md`) without compiling Markdown.
   */
  const handlePublish = useCallback(async () => {
    if (isPublishing || isSaving) {
      return
    }

    setIsPublishing(true)

    try {
      const scriptsToPublish: Record<string, string> = {}
      const skillsToPublish: Record<string, string> = {}
      const filesToDelete: string[] = []
      let deletedScriptCount = 0
      let deletedSkillCount = 0

      Object.values(fileState.files).forEach((file) => {
        if (EXCLUDED_FILES.includes(file.path)) {
          return
        }

        const isSkillFile = isManagedSkillFilename(file.path)
        const isScriptFile = SCRIPTS_FILE_EXTENSION.some((ext) => file.path.endsWith(ext))
        if (!isSkillFile && !isScriptFile) {
          return
        }

        if (file.status === FileStatus.Deleted) {
          filesToDelete.push(file.path)
          if (isSkillFile) deletedSkillCount += 1
          else deletedScriptCount += 1
          return
        }

        if (isSkillFile) {
          skillsToPublish[file.path] = file.content.modifiedContent
        } else {
          scriptsToPublish[file.path] = file.content.modifiedContent
        }
      })

      const scriptCount = Object.keys(scriptsToPublish).length
      const skillCount = Object.keys(skillsToPublish).length

      if (scriptCount === 0 && skillCount === 0 && filesToDelete.length === 0) {
        notification.warning('No scripts or skills to save')
        return
      }

      // Validate Skill frontmatter before syncing so broken Skills never enter the extension cache.
      for (const [skillPath, content] of Object.entries(skillsToPublish)) {
        const trimmed = content.trim()
        if (!trimmed.startsWith('---')) {
          notification.error(`${skillPath}: Skill must start with YAML frontmatter (---)`)
          return
        }
        const parsed = parseSkillMarkdown(content)
        if (!parsed.name || parsed.name === 'Untitled Skill') {
          notification.error(`${skillPath}: Skill frontmatter must define a non-empty "name"`)
          return
        }
      }

      if (scriptCount > 0) {
        // Validate scripts server-side (same as remote bundle; no preset) before persisting.
        const compileRes = await fetch('/tampermonkey/compile', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ files: scriptsToPublish }),
        })
        if (!compileRes.ok) {
          const errText = (await compileRes.text()).trim()
          notification.error(errText || 'Failed to compile script')
          return
        }
      }

      const filesToSave: Array<{ file: string; content: string | null }> = [
        ...Object.entries(scriptsToPublish).map(([path, content]) => ({ file: path, content })),
        ...Object.entries(skillsToPublish).map(([path, content]) => ({ file: path, content })),
        ...filesToDelete.map((path) => ({ file: path, content: null })),
      ]

      // Also save rules file if it exists
      const rulesFile = fileState.getFile(ENTRY_SCRIPT_RULES_FILE)
      if (rulesFile && rulesFile.status !== FileStatus.Deleted) {
        filesToSave.push({
          file: ENTRY_SCRIPT_RULES_FILE,
          content: rulesFile.content.modifiedContent,
        })
      }

      const traceId = createTraceId()
      // eslint-disable-next-line no-console -- editor action correlation
      console.info(`[editor] save-artifacts traceId=${traceId} short=${shortTraceId(traceId)} scripts=${scriptCount} skills=${skillCount} deletes=${filesToDelete.length}`)
      await saveScriptFiles(filesToSave, { saveAsDebug: scriptCount > 0, traceId })

      const savedPaths = [...Object.keys(scriptsToPublish), ...Object.keys(skillsToPublish), ...filesToDelete]
      savedPaths.forEach((path) => {
        fileState.markFileAsSaved(path)
      })
      if (rulesFile && rulesFile.status !== FileStatus.Deleted) {
        fileState.markFileAsSaved(ENTRY_SCRIPT_RULES_FILE)
      }

      ;[...Object.keys(scriptsToPublish), ...Object.keys(skillsToPublish)].forEach((path) => {
        const file = fileState.getFile(path)
        if (file && (file.status === FileStatus.ModifiedSaved || file.status === FileStatus.NewSaved)) {
          fileState.markFileAsUnchanged(path)
        }
      })

      if (rulesFile && rulesFile.status !== FileStatus.Deleted) {
        const currentRulesFile = fileState.getFile(ENTRY_SCRIPT_RULES_FILE)
        if (currentRulesFile && (currentRulesFile.status === FileStatus.ModifiedSaved || currentRulesFile.status === FileStatus.NewSaved)) {
          fileState.markFileAsUnchanged(ENTRY_SCRIPT_RULES_FILE)
        }
      }

      router.refresh()

      const hasScriptChanges = scriptCount > 0 || deletedScriptCount > 0
      const hasSkillChanges = skillCount > 0 || deletedSkillCount > 0
      if (hasSkillChanges && !hasScriptChanges) {
        notification.success(`Synced ${skillCount + deletedSkillCount} skill file(s).`)
      } else if (hasSkillChanges && hasScriptChanges) {
        notification.success(`Saved ${scriptCount + deletedScriptCount} script(s) (ALPHA) and synced ${skillCount + deletedSkillCount} skill(s).`)
      } else {
        notification.success('Saved as debug (ALPHA). Reload extension tabs to pick up changes.')
      }

      if (tabBar.activeTab && savedPaths.includes(tabBar.activeTab)) {
        await refreshActiveScriptOta(tabBar.activeTab)
      }

      if (hasScriptChanges) {
        triggerScriptUpdatePush()
      }
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error('Publish failed:', error)
      notification.error(`Save failed: ${error instanceof Error ? error.message : 'Unknown error'}`)
    } finally {
      setIsPublishing(false)
    }
  }, [fileState, router, isPublishing, isSaving, notification, triggerScriptUpdatePush, tabBar.activeTab, refreshActiveScriptOta])

  /**
   * Publish the active managed script or skill to stable (releases snapshot).
   */
  const handlePublishStable = useCallback(async () => {
    if (isPublishing || isSaving) {
      return
    }

    const filename = tabBar.activeTab
    const isSkill = Boolean(filename && isManagedSkillFilename(filename))
    const isScript = Boolean(filename && isManagedScriptFilename(filename))
    if (!filename || (!isScript && !isSkill)) {
      notification.warning('Select a script (.ts/.js) or skill (.skill.md) file to publish stable')
      return
    }

    const file = fileState.getFile(filename)
    if (!file || file.status === FileStatus.Deleted) {
      notification.warning('Artifact file is not available')
      return
    }

    setIsPublishing(true)

    try {
      const traceId = createTraceId()
      // eslint-disable-next-line no-console -- editor action correlation
      console.info(`[editor] publish-stable traceId=${traceId} short=${shortTraceId(traceId)} file=${filename}`)
      if (isSkill) {
        const trimmed = file.content.modifiedContent.trim()
        if (!trimmed.startsWith('---')) {
          notification.error(`${filename}: Skill must start with YAML frontmatter (---)`)
          return
        }
        const parsed = parseSkillMarkdown(file.content.modifiedContent)
        if (!parsed.name || parsed.name === 'Untitled Skill') {
          notification.error(`${filename}: Skill frontmatter must define a non-empty "name"`)
          return
        }
      } else {
        const compileRes = await tracedFetch('/tampermonkey/compile', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ files: { [filename]: file.content.modifiedContent } }),
          traceId,
        })
        if (!compileRes.ok) {
          const errText = (await compileRes.text()).trim()
          notification.error(errText || 'Failed to compile script')
          return
        }
      }

      await saveScriptFiles([{ file: filename, content: file.content.modifiedContent }], { traceId })
      fileState.markFileAsSaved(filename)
      fileState.markFileAsUnchanged(filename)

      await publishScriptStable(filename, { traceId })
      await refreshActiveScriptOta(filename)
      router.refresh()
      notification.success(`Published ${filename} to stable`)
      if (isScript) {
        triggerScriptUpdatePush()
      }
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error('Publish stable failed:', error)
      notification.error(`Publish stable failed: ${error instanceof Error ? error.message : 'Unknown error'}`)
    } finally {
      setIsPublishing(false)
    }
  }, [fileState, tabBar.activeTab, router, isPublishing, isSaving, notification, triggerScriptUpdatePush, refreshActiveScriptOta])

  const executeLockVersion = useCallback(
    async (filename: string) => {
      setIsPublishing(true)
      try {
        const traceId = createTraceId()
        // eslint-disable-next-line no-console -- editor action correlation
        console.info(`[editor] lock-version traceId=${traceId} short=${shortTraceId(traceId)}`)
        const updated = await lockScriptVersion(filename, undefined, { traceId })
        setActiveScriptOta(updated.ota ?? null)
        router.refresh()
        notification.success(`Locked ${filename} to v${updated.ota?.lockedVersion ?? updated.version ?? '?'}`)
      } catch (error) {
        notification.error(`Lock failed: ${error instanceof Error ? error.message : 'Unknown error'}`)
      } finally {
        setIsPublishing(false)
      }
    },
    [notification, router]
  )

  const executeUnlockVersion = useCallback(
    async (filename: string) => {
      setIsPublishing(true)
      try {
        const traceId = createTraceId()
        // eslint-disable-next-line no-console -- editor action correlation
        console.info(`[editor] unlock-version traceId=${traceId} short=${shortTraceId(traceId)}`)
        const updated = await unlockScriptVersion(filename, { traceId })
        setActiveScriptOta(updated.ota ?? null)
        router.refresh()
        notification.success(`Unlocked ${filename}`)
      } catch (error) {
        notification.error(`Unlock failed: ${error instanceof Error ? error.message : 'Unknown error'}`)
      } finally {
        setIsPublishing(false)
      }
    },
    [notification, router]
  )

  const handleLockVersion = useCallback(() => {
    if (isPublishing || isSaving) {
      return
    }
    const filename = tabBar.activeTab
    if (!filename || (!isManagedScriptFilename(filename) && !isManagedSkillFilename(filename))) {
      notification.warning('Select a script or skill file to lock version')
      return
    }
    setVersionConfirm({ open: true, mode: 'lock', filename })
  }, [tabBar.activeTab, isPublishing, isSaving, notification])

  const handleUnlockVersion = useCallback(() => {
    if (isPublishing || isSaving) {
      return
    }
    const filename = tabBar.activeTab
    if (!filename || (!isManagedScriptFilename(filename) && !isManagedSkillFilename(filename))) {
      notification.warning('Select a script or skill file to unlock version')
      return
    }
    if (!activeScriptOta?.lockedVersion) {
      notification.warning('Artifact is not fleet-locked')
      return
    }
    setVersionConfirm({ open: true, mode: 'unlock', filename })
  }, [tabBar.activeTab, activeScriptOta?.lockedVersion, isPublishing, isSaving, notification])

  const canPublishStable = Boolean(tabBar.activeTab && (isManagedScriptFilename(tabBar.activeTab) || isManagedSkillFilename(tabBar.activeTab)))
  const activeArtifactType: EditorArtifactType = !tabBar.activeTab
    ? null
    : isManagedSkillFilename(tabBar.activeTab)
      ? 'skill'
      : isManagedScriptFilename(tabBar.activeTab)
        ? 'script'
        : 'config'

  const handleHeaderNotify = useCallback(
    (type: 'success' | 'error' | 'warning', message: string) => {
      if (type === 'success') notification.success(message)
      else if (type === 'error') notification.error(message)
      else notification.warning(message)
    },
    [notification]
  )

  useEditorContentWebMcpSlots({
    isEditorDevMode,
    editorHostId,
    activeScriptOta,
    rules,
    onRulesChange,
    onToggleEditorDevMode,
    onPublishDebug: handlePublish,
    onPublishStable: handlePublishStable,
    onPushDevMode: sendEditorDevModeFiles,
  })

  return (
    <div className="w-full h-screen overflow-hidden flex flex-col">
      <EditorHeaderWrapper
        scriptKey={scriptKey}
        displayUsername={displayUsername}
        currentUser={currentUser}
        onSave={handlePublish}
        onPublishStable={handlePublishStable}
        canPublishStable={canPublishStable}
        activeScriptFilename={tabBar.activeTab}
        activeArtifactType={activeArtifactType}
        activeScriptOta={activeScriptOta}
        onLockVersion={handleLockVersion}
        onUnlockVersion={handleUnlockVersion}
        isSaving={isPublishing || isSaving}
        isEditorDevMode={isEditorDevMode}
        onToggleEditorDevMode={onToggleEditorDevMode}
        isCompiling={false}
        onNotify={handleHeaderNotify}
      />
      <div className="flex-1 min-h-0 overflow-hidden">
        <ScriptEditorContent
          storageKey={scriptKey}
          layoutStorageKey={`${scriptKey}-layout`}
          initialFiles={initialFiles}
          initialFile={initialFile}
          hideHeader={true}
          hideFooter={true}
          extraLibs={[{ content: tampermonkeyTypings, filePath: 'file:///typings.d.ts' }]}
          typingsForLocal={tampermonkeyTypings}
          onSave={handleEditorSave}
          onReloadOnlineFiles={handleReloadOnlineFiles}
          onFetchSingleOnlineFile={handleFetchSingleOnlineFile}
          onDeleteCapabilitySuite={handleDeleteCapabilitySuite}
          onRequestFixDiagnostics={handleRequestFixDiagnostics}
          onLocalFilesSynced={() => {
            if (isEditorDevMode && editorHostId) sendEditorDevModeFiles()
          }}
          onLocalMapNotify={(type, message) => {
            if (type === 'success') notification.success(message)
            else if (type === 'error') notification.error(message)
            else notification.warning(message)
          }}
          renderRightPanel={(panelType) => {
            if (panelType === 'rules') {
              return <RulePanel allRules={rules} onRulesChange={onRulesChange} />
            }
            return null
          }}
        />
      </div>
      {versionConfirm.open ? (
        <ConfirmDialog
          open
          title={versionConfirm.mode === 'lock' ? 'Lock script version' : 'Unlock script version'}
          message={
            versionConfirm.mode === 'lock'
              ? `Fleet-lock ${versionConfirm.filename} to its current @version? Clients on stable track will pin to the releases snapshot.`
              : `Remove fleet lock from ${versionConfirm.filename}?`
          }
          buttons={[
            { label: 'Cancel', value: 'cancel' },
            { label: versionConfirm.mode === 'lock' ? 'Lock' : 'Unlock', value: 'confirm', variant: 'primary' },
          ]}
          onClose={(value) => {
            const target = versionConfirm
            setVersionConfirm({ open: false })
            if (value !== 'confirm') return
            if (target.mode === 'lock') {
              void executeLockVersion(target.filename)
            } else {
              void executeUnlockVersion(target.filename)
            }
          }}
        />
      ) : null}
    </div>
  )
}
