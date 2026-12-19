'use client'

import { useEffect, useRef, useState } from 'react'
import { LuCheck, LuClipboard, LuClipboardCheck, LuFingerprint, LuPencil, LuPlus, LuTrash, LuX } from 'react-icons/lu'

import { Tooltip } from '@/components/Tooltip'

import { copyAgentText, deriveSessionTitle } from './telemetry'
import { useWorkspaceAgent } from './WorkspaceAgentContext'

/**
 * Header session switcher popover (`LuFingerprint`), modeled after YGGIT `AgentSessionPopover`:
 * displays clickable Session ID (copy on click), New Session button, and switchable history with inline rename/delete.
 */
export function KikiSessionPopover({ isZh = false }: { isZh?: boolean }) {
  const { sessionId, sessions, sending, createNewSession, switchSession, renameSession, deleteSession } = useWorkspaceAgent()
  const [open, setOpen] = useState(false)
  const [copiedId, setCopiedId] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [draftTitle, setDraftTitle] = useState('')
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const handleOutside = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false)
        setEditingId(null)
      }
    }
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        setOpen(false)
        setEditingId(null)
      }
    }
    document.addEventListener('mousedown', handleOutside)
    document.addEventListener('keydown', handleEsc, true)
    return () => {
      document.removeEventListener('mousedown', handleOutside)
      document.removeEventListener('keydown', handleEsc, true)
    }
  }, [open])

  const label = isZh ? '会话列表与 Session ID' : 'Sessions & Session ID'

  return (
    <div ref={rootRef} className="relative inline-flex">
      <Tooltip content={label} placement="bottom">
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          aria-label={label}
          aria-expanded={open}
          className={`inline-flex h-6 w-6 items-center justify-center rounded transition-colors ${
            open ? 'bg-[var(--mm-accent-soft)] text-[var(--mm-accent-text)]' : 'text-[var(--mm-ink-muted)] hover:bg-[var(--mm-hover)] hover:text-[var(--mm-ink-strong)]'
          }`}
        >
          <LuFingerprint className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </Tooltip>

      {open ? (
        <div className="absolute right-0 top-full z-50 mt-1.5 w-72 overflow-hidden rounded-lg border border-[var(--mm-border)] bg-[var(--mm-surface)] text-xs shadow-[var(--mm-shadow)]">
          {/* Header: Clickable Session ID (auto-copy) + New Session */}
          <div className="flex items-center justify-between gap-1.5 border-b border-[var(--mm-border)] bg-[var(--mm-surface-2)]/70 px-2.5 py-2">
            <Tooltip content={copiedId ? (isZh ? '已复制 Session ID' : 'Session ID copied') : isZh ? '点击复制 Session ID' : 'Click to copy Session ID'} placement="top">
              <button
                type="button"
                onClick={() => {
                  void copyAgentText(sessionId)
                  setCopiedId(true)
                  window.setTimeout(() => setCopiedId(false), 1600)
                }}
                className="flex min-w-0 flex-1 items-center gap-1.5 rounded px-1 py-0.5 text-left font-mono text-[11px] font-medium text-[var(--mm-ink-strong)] transition-colors hover:bg-[var(--mm-hover)] hover:text-[var(--mm-accent-text)]"
              >
                {copiedId ? (
                  <LuClipboardCheck className="h-3.5 w-3.5 shrink-0 text-[var(--mm-success-text)]" aria-hidden="true" />
                ) : (
                  <LuClipboard className="h-3.5 w-3.5 shrink-0 text-[var(--mm-ink-muted)]" aria-hidden="true" />
                )}
                <span className="truncate">{sessionId || '—'}</span>
              </button>
            </Tooltip>

            <Tooltip content={isZh ? '新建会话' : 'New session'} placement="top">
              <button
                type="button"
                onClick={() => {
                  createNewSession()
                  setOpen(false)
                }}
                aria-label={isZh ? '新建会话' : 'New session'}
                className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-[var(--mm-ink-muted)] transition-colors hover:bg-[var(--mm-hover)] hover:text-[var(--mm-accent-text)]"
              >
                <LuPlus className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </Tooltip>
          </div>

          {/* Session list */}
          <div className="max-h-60 overflow-y-auto py-1">
            {sessions.map((item) => {
              const isActive = item.sessionId === sessionId
              const title = item.customTitle || item.title || deriveSessionTitle(item.messages, isZh ? '新对话' : 'New conversation')
              const isEditing = editingId === item.sessionId

              if (isEditing) {
                return (
                  <form
                    key={item.sessionId}
                    className="flex items-center gap-1 px-2 py-1"
                    onSubmit={(e) => {
                      e.preventDefault()
                      renameSession(item.sessionId, draftTitle)
                      setEditingId(null)
                    }}
                  >
                    <input
                      autoFocus
                      type="text"
                      value={draftTitle}
                      onChange={(e) => setDraftTitle(e.target.value)}
                      placeholder={isZh ? '输入会话名称…' : 'Session title…'}
                      className="min-w-0 flex-1 rounded border border-[var(--mm-accent)] bg-[var(--mm-input-bg)] px-1.5 py-0.5 text-[11px] text-[var(--mm-ink-strong)] outline-none"
                    />
                    <button
                      type="submit"
                      aria-label={isZh ? '保存' : 'Save'}
                      className="inline-flex h-5 w-5 items-center justify-center rounded text-[var(--mm-success-text)] hover:bg-[var(--mm-hover)]"
                    >
                      <LuCheck className="h-3 w-3" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingId(null)}
                      aria-label={isZh ? '取消' : 'Cancel'}
                      className="inline-flex h-5 w-5 items-center justify-center rounded text-[var(--mm-ink-muted)] hover:bg-[var(--mm-hover)]"
                    >
                      <LuX className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </form>
                )
              }

              return (
                <div
                  key={item.sessionId}
                  role="menuitem"
                  tabIndex={0}
                  onClick={() => {
                    switchSession(item.sessionId)
                    setOpen(false)
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      switchSession(item.sessionId)
                      setOpen(false)
                    }
                  }}
                  className={`group flex cursor-pointer items-center justify-between gap-2 px-2.5 py-1.5 transition-colors hover:bg-[var(--mm-hover)]/70 ${
                    isActive ? 'bg-[var(--mm-accent-soft)]' : ''
                  }`}
                >
                  <div className="flex min-w-0 flex-1 items-center gap-1.5">
                    <span
                      className={`h-1.5 w-1.5 shrink-0 rounded-full ${isActive ? (sending ? 'animate-pulse bg-[var(--mm-accent)]' : 'bg-[var(--mm-accent)]') : 'bg-transparent'}`}
                    />
                    <span className={`truncate text-[11px] ${isActive ? 'text-[var(--mm-accent-text)]' : 'text-[var(--mm-ink)]'}`}>{title}</span>
                  </div>
                  <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                    <Tooltip content={isZh ? '重命名' : 'Rename'} placement="top">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          setDraftTitle(item.customTitle || item.title || '')
                          setEditingId(item.sessionId)
                        }}
                        aria-label={isZh ? '重命名' : 'Rename'}
                        className="inline-flex h-5 w-5 items-center justify-center rounded text-[var(--mm-ink-muted)] hover:bg-[var(--mm-surface-2)] hover:text-[var(--mm-ink-strong)]"
                      >
                        <LuPencil className="h-3 w-3" aria-hidden="true" />
                      </button>
                    </Tooltip>
                    <Tooltip content={isZh ? '删除会话' : 'Delete session'} placement="top">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          deleteSession(item.sessionId)
                        }}
                        aria-label={isZh ? '删除会话' : 'Delete session'}
                        className="inline-flex h-5 w-5 items-center justify-center rounded text-[var(--mm-ink-muted)] hover:bg-[var(--mm-surface-2)] hover:text-[var(--mm-danger-text)]"
                      >
                        <LuTrash className="h-3 w-3" aria-hidden="true" />
                      </button>
                    </Tooltip>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      ) : null}
    </div>
  )
}
