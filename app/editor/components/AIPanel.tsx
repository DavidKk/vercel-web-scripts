'use client'

import { DiffEditor } from '@monaco-editor/react'
import { useEffect, useRef, useState } from 'react'
import { FiCheck } from 'react-icons/fi'

import { Spinner } from '@/components/Spinner'
import { useThemeMode } from '@/components/theme/ThemeProvider'
import { ScrollArea } from '@/components/ui'

interface ChatMessage {
  /** Message ID */
  id: string
  /** User instruction */
  instruction: string
  /** Rewritten content from AI */
  rewrittenContent: string | null
  /** Error message if any */
  error: string | null
  /** Timestamp */
  timestamp: number
}

interface AIPanelProps {
  /** Whether the panel is open */
  isOpen?: boolean
  /** Callback when panel is closed */
  onClose?: () => void
  /** Callback after rewritten content is applied to the active tab */
  onApplyDiff: (filePath?: string) => void
  /** Tampermonkey type definitions */
  tampermonkeyTypings?: string
}

// Theme colors aligned with the main editor shell.
const ONE_DARK_THEME = {
  base: 'vs-dark' as const,
  inherit: true,
  rules: [
    { token: 'comment', foreground: '6f7a8a', fontStyle: 'italic' },
    { token: 'keyword', foreground: '93c5fd' },
    { token: 'number', foreground: 'fbbf24' },
    { token: 'string', foreground: '86efac' },
    { token: 'operator', foreground: '67e8f9' },
    { token: 'type', foreground: 'fde68a' },
    { token: 'function', foreground: '60a5fa' },
    { token: 'variable', foreground: 'cbd5e1' },
    { token: 'constant', foreground: 'fbbf24' },
  ],
  colors: {
    'editor.background': '#111318',
    'editor.foreground': '#e6eaf0',
    'editorCursor.foreground': '#3b82f6',
    'editor.lineHighlightBackground': '#1b1f27',
    'editorLineNumber.foreground': '#6f7a8a',
    'editorLineNumber.activeForeground': '#cbd5e1',
    'editor.selectionBackground': '#1f3b63',
    'editorIndentGuide.background': '#2a303a',
    'editorIndentGuide.activeBackground': '#3a4352',
    'diffEditor.insertedTextBackground': '#22c55e26',
    'diffEditor.removedTextBackground': '#ef444426',
    'diffEditor.insertedLineBackground': '#22c55e14',
    'diffEditor.removedLineBackground': '#ef444414',
  },
}

/**
 * AI panel component with diff view for code rewriting
 */
/**
 * Detect if the current platform is macOS
 * @returns true if macOS, false otherwise
 */
function isMacOS(): boolean {
  if (typeof window === 'undefined') {
    return false
  }
  return /Mac|iPhone|iPod|iPad/i.test(navigator.platform) || /Mac/i.test(navigator.userAgent)
}

/**
 * Get the keyboard shortcut text based on platform
 * @returns "Cmd" for macOS, "Ctrl" for Windows/Linux
 */
function getShortcutKey(): string {
  return isMacOS() ? 'Cmd' : 'Ctrl'
}

import { getEditorAiStatus, rewriteCode } from '@/app/api/ai/actions'
import { useFileState } from '@/components/ScriptEditor/context/FileStateContext'
import { useTabBar } from '@/components/ScriptEditor/hooks/useTabBar'
import { isManagedSkillFilename } from '@/shared/skills/filenames'

import { useEditorPageSlot } from '../webmcp/editorPageHandleSystem'

type RewriteLanguage = 'typescript' | 'javascript' | 'markdown'

function detectRewriteLanguage(filePath: string): RewriteLanguage {
  if (filePath.endsWith('.md') || isManagedSkillFilename(filePath)) {
    return 'markdown'
  }
  if (filePath.endsWith('.ts') || filePath.endsWith('.tsx')) {
    return 'typescript'
  }
  return 'javascript'
}

export function AIPanel({ onApplyDiff, tampermonkeyTypings }: AIPanelProps) {
  const themeMode = useThemeMode()
  const fileState = useFileState()
  const tabBar = useTabBar()

  const [instruction, setInstruction] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const [chatHistory, setChatHistory] = useState<ChatMessage[]>([])
  const [selectedMessageId, setSelectedMessageId] = useState<string | null>(null)
  const [modelStatus, setModelStatus] = useState<{ configured: boolean; label: string }>({
    configured: true,
    label: 'Loading...',
  })

  const instructionTextareaRef = useRef<HTMLTextAreaElement>(null)
  const chatContainerRef = useRef<HTMLDivElement>(null)

  const activeTab = tabBar.activeTab
  const fileData = activeTab ? fileState.getFile(activeTab) : null
  const filePath = activeTab || ''
  const originalContent = fileData?.content.modifiedContent || ''
  const language = detectRewriteLanguage(filePath)
  const isSkillFile = isManagedSkillFilename(filePath)

  useEffect(() => {
    let cancelled = false
    getEditorAiStatus()
      .then((status) => {
        if (cancelled) return
        setModelStatus({
          configured: status.configured,
          label: status.configured ? `${status.provider} · ${status.model}` : 'Not configured',
        })
      })
      .catch(() => {
        if (cancelled) return
        setModelStatus({ configured: false, label: 'Unavailable' })
      })
    return () => {
      cancelled = true
    }
  }, [])

  // Get shortcut key for placeholder
  const shortcutKey = getShortcutKey()

  /**
   * Generate unique message ID
   */
  function generateMessageId(): string {
    return `msg-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`
  }

  // Rewrite handler using the imported action
  const runRewrite = async (userInstruction: string): Promise<{ ok: boolean; messageId?: string; error?: string }> => {
    if (!userInstruction.trim() || !activeTab) {
      return { ok: false, error: 'instruction and active tab are required' }
    }

    const messageId = generateMessageId()
    const newMessage: ChatMessage = {
      id: messageId,
      instruction: userInstruction.trim(),
      rewrittenContent: null,
      error: null,
      timestamp: Date.now(),
    }

    setChatHistory((prev) => [...prev, newMessage])
    setSelectedMessageId(messageId)
    setIsLoading(true)

    try {
      const result = await rewriteCode(originalContent, filePath, userInstruction.trim(), tampermonkeyTypings, language)
      setChatHistory((prev) => prev.map((msg) => (msg.id === messageId ? { ...msg, rewrittenContent: result } : msg)))
      return { ok: true, messageId }
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'Failed to rewrite code'
      setChatHistory((prev) => prev.map((msg) => (msg.id === messageId ? { ...msg, error: errorMessage } : msg)))
      return { ok: false, messageId, error: errorMessage }
    } finally {
      setIsLoading(false)
    }
  }

  const handleRewrite = async () => {
    if (!instruction.trim()) return
    const userInstruction = instruction.trim()
    setInstruction('')
    await runRewrite(userInstruction)
  }

  /**
   * Reset panel state
   */
  function resetState() {
    setInstruction('')
    setChatHistory([])
    setSelectedMessageId(null)
  }

  useEditorPageSlot(
    'ai',
    {
      isAvailable: () => true,
      rewrite: runRewrite,
      getPendingDiff: () => {
        const messageId = selectedMessageId
        if (!messageId) {
          return null
        }
        const message = chatHistory.find((msg) => msg.id === messageId)
        if (!message) {
          return null
        }
        return {
          messageId: message.id,
          instruction: message.instruction,
          rewrittenContent: message.rewrittenContent,
          error: message.error,
        }
      },
      applyDiff: (messageId?: string) => {
        const id = messageId ?? selectedMessageId
        if (!id) {
          return { ok: false as const, error: 'No pending AI diff selected' }
        }
        const message = chatHistory.find((msg) => msg.id === id)
        if (!message?.rewrittenContent || !activeTab) {
          return { ok: false as const, error: 'No rewritten content to apply' }
        }
        fileState.updateFile(activeTab, message.rewrittenContent)
        const appliedPath = activeTab
        resetState()
        onApplyDiff(appliedPath)
        return { ok: true as const }
      },
      rejectDiff: (messageId?: string) => {
        const id = messageId ?? selectedMessageId
        if (!id) {
          return { ok: false as const }
        }
        setChatHistory((prev) => prev.filter((msg) => msg.id !== id))
        setSelectedMessageId(null)
        return { ok: true as const }
      },
    },
    'AIPanel'
  )

  // Handle Accept - Update file content via context
  function handleAccept(messageId: string) {
    const message = chatHistory.find((msg) => msg.id === messageId)
    if (message && message.rewrittenContent && activeTab) {
      fileState.updateFile(activeTab, message.rewrittenContent)
      const appliedPath = activeTab
      // Reset state and notify
      resetState()
      onApplyDiff(appliedPath)
    }
  }

  // Focus instruction textarea when mounted
  useEffect(() => {
    if (instructionTextareaRef.current) {
      instructionTextareaRef.current.focus()
    }
  }, [])

  // Reset chat history when file changes
  useEffect(() => {
    setChatHistory([])
    setSelectedMessageId(null)
  }, [filePath])

  // Scroll to bottom when new message is added
  useEffect(() => {
    if (chatContainerRef.current) {
      chatContainerRef.current.scrollTop = chatContainerRef.current.scrollHeight
    }
  }, [chatHistory])

  return (
    <div className="w-full h-full bg-[var(--mm-header)] border-l border-[var(--mm-border)] flex flex-col">
      {/* Chat History - Middle */}
      <ScrollArea scrollRef={chatContainerRef} className="flex-1 min-h-0">
        {chatHistory.length === 0 ? (
          <div className="h-full flex items-center justify-center text-[var(--mm-ink-subtle)] text-sm">
            <div className="text-center px-4">
              <p className="mb-2">{activeTab ? (isSkillFile ? 'Refine this Skill with AI' : 'Maintain this Script with AI') : 'Open a file to start'}</p>
              <p className="text-xs">
                {isSkillFile
                  ? 'Describe trigger, workflow, or guardrail edits and review the diff before applying.'
                  : 'Enter an instruction below to generate a diff you can review and apply.'}
              </p>
            </div>
          </div>
        ) : (
          <div className="p-4 space-y-4">
            {chatHistory.map((message) => {
              const isSelected = selectedMessageId === message.id
              const hasResult = message.rewrittenContent !== null || message.error !== null

              return (
                <div key={message.id} className={`border border-[var(--mm-border)] rounded-lg overflow-hidden ${isSelected ? 'ring-2 ring-[#3b82f6]' : ''}`}>
                  {/* Message Header */}
                  <div className="p-3 bg-[var(--mm-surface)]">
                    <div
                      className="cursor-pointer hover:bg-[var(--mm-hover)] transition-colors -m-3 p-3 rounded-t-lg"
                      onClick={() => setSelectedMessageId(isSelected ? null : message.id)}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-sm text-[var(--mm-ink)] flex-1">{message.instruction}</p>
                        {message.error ? (
                          <span className="text-xs text-red-400 flex-shrink-0">Error</span>
                        ) : message.rewrittenContent ? (
                          <span className="text-xs text-green-400 flex-shrink-0">Ready</span>
                        ) : (
                          <span className="text-xs text-[var(--mm-ink-subtle)] flex-shrink-0">Processing...</span>
                        )}
                      </div>
                    </div>
                    {message.rewrittenContent && (
                      <div className="mt-2 pt-2 border-t border-[var(--mm-border)]">
                        {/* Show in Editor button removed as it's complex to implement without parent control for now */}
                      </div>
                    )}
                  </div>

                  {/* Diff View - Only show when selected */}
                  {isSelected && hasResult && (
                    <div className="h-64 border-t border-[var(--mm-border)]">
                      {message.error ? (
                        <div className="p-4 bg-red-900/20 text-red-400 text-sm">{message.error}</div>
                      ) : message.rewrittenContent ? (
                        <div className="h-full flex flex-col">
                          <div className="flex-1 overflow-hidden">
                            <DiffEditor
                              height="100%"
                              width="100%"
                              original={originalContent}
                              modified={message.rewrittenContent}
                              language={language}
                              theme={themeMode === 'light' ? 'vs-code-light' : 'one-dark'}
                              options={{
                                readOnly: true,
                                fontSize: 11,
                                fontFamily: 'ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace',
                                minimap: { enabled: false },
                                scrollBeyondLastLine: false,
                                automaticLayout: true,
                                scrollbar: {
                                  vertical: 'auto',
                                  horizontal: 'auto',
                                },
                                lineNumbers: 'off',
                                glyphMargin: false,
                                folding: true,
                                renderSideBySide: true,
                                ignoreTrimWhitespace: false,
                                renderIndicators: true,
                              }}
                              onMount={() => {
                                // Add click handler to navigate to editor
                                // Navigation simplified/removed for now as we don't have direct editor access
                              }}
                              beforeMount={(monaco) => {
                                monaco.editor.defineTheme('one-dark', ONE_DARK_THEME)
                                if (language === 'markdown') {
                                  return
                                }

                                monaco.languages.typescript.typescriptDefaults.setCompilerOptions({
                                  target: monaco.languages.typescript.ScriptTarget.ESNext,
                                  allowNonTsExtensions: true,
                                  moduleResolution: monaco.languages.typescript.ModuleResolutionKind.NodeJs,
                                  module: monaco.languages.typescript.ModuleKind.CommonJS,
                                  noEmit: true,
                                  typeRoots: ['node_modules/@types'],
                                  jsx: monaco.languages.typescript.JsxEmit.React,
                                  allowJs: true,
                                  lib: ['esnext', 'dom', 'dom.iterable'],
                                })

                                monaco.languages.typescript.javascriptDefaults.setCompilerOptions({
                                  target: monaco.languages.typescript.ScriptTarget.ESNext,
                                  allowNonTsExtensions: true,
                                  moduleResolution: monaco.languages.typescript.ModuleResolutionKind.NodeJs,
                                  module: monaco.languages.typescript.ModuleKind.CommonJS,
                                  noEmit: true,
                                  typeRoots: ['node_modules/@types'],
                                  allowJs: true,
                                  lib: ['esnext', 'dom', 'dom.iterable'],
                                })

                                // Extra libs handling removed/simplified for this panel
                                // if (tampermonkeyTypings) {
                                //   monaco.languages.typescript.typescriptDefaults.addExtraLib(tampermonkeyTypings, 'file:///typings.d.ts')
                                //   monaco.languages.typescript.javascriptDefaults.addExtraLib(tampermonkeyTypings, 'file:///typings.d.ts')
                                // }
                              }}
                            />
                          </div>
                          <div className="flex items-center justify-end gap-2 p-2 border-t border-[var(--mm-border)] bg-[var(--mm-surface)]">
                            <button
                              onClick={(e) => {
                                e.stopPropagation()
                                setSelectedMessageId(null)
                              }}
                              className="px-3 py-1 text-xs text-[var(--mm-ink)] hover:text-[var(--mm-ink-strong)] hover:bg-[var(--mm-hover)] rounded transition-colors"
                            >
                              Cancel
                            </button>
                            <button
                              onClick={(e) => {
                                e.stopPropagation()
                                handleAccept(message.id)
                              }}
                              className="px-3 py-1 text-xs bg-[#22c55e] text-white hover:bg-[#16a34a] rounded transition-colors flex items-center gap-1"
                            >
                              <FiCheck className="w-3 h-3" />
                              Accept
                            </button>
                          </div>
                        </div>
                      ) : null}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </ScrollArea>

      {/* Input Area - Bottom */}
      <div className="border-t border-[var(--mm-border)] p-4 flex-shrink-0 bg-[var(--mm-header)]">
        <div className="space-y-2">
          <textarea
            ref={instructionTextareaRef}
            value={instruction}
            onChange={(e) => setInstruction(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                e.preventDefault()
                handleRewrite()
              }
            }}
            disabled={isLoading || !activeTab}
            placeholder={
              activeTab
                ? isSkillFile
                  ? `Refine ${filePath}... (e.g., 'Tighten trigger keywords', 'Add error recovery steps') - ${shortcutKey}+Enter`
                  : `Describe changes for ${filePath}... (e.g., 'Add error handling', 'Optimize selectors') - ${shortcutKey}+Enter`
                : 'Select a Script or Skill tab first...'
            }
            className="w-full h-20 px-3 py-2 bg-[var(--mm-surface)] border border-[var(--mm-border)] rounded text-[var(--mm-ink)] placeholder-[var(--mm-ink-subtle)] focus:outline-none focus:ring-2 focus:ring-[#3b82f6] disabled:opacity-50 disabled:cursor-not-allowed resize-none text-sm overflow-y-auto [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]"
          />
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-xs text-[var(--mm-ink-subtle)] shrink-0">Model:</span>
              <span className={`text-xs font-medium truncate ${modelStatus.configured ? 'text-[#61afef]' : 'text-[#f59e0b]'}`} title={modelStatus.label}>
                {modelStatus.label}
              </span>
            </div>
            <button
              onClick={handleRewrite}
              disabled={isLoading || !instruction.trim() || !activeTab || !modelStatus.configured}
              className="px-4 py-1.5 bg-[#3b82f6] text-white hover:bg-[#2563eb] disabled:opacity-50 disabled:cursor-not-allowed rounded transition-colors flex items-center justify-center gap-2 text-sm shrink-0"
            >
              {isLoading ? (
                <>
                  <span className="w-4 h-4 flex items-center justify-center">
                    <Spinner />
                  </span>
                  <span>Sending...</span>
                </>
              ) : (
                <span>Send</span>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
