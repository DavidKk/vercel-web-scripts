'use client'

import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { LuCheck, LuChevronDown, LuCircleAlert, LuLoaderCircle, LuRefreshCw } from 'react-icons/lu'

import { Tooltip } from '@/components/Tooltip'

import { useWorkspaceAgent } from './WorkspaceAgentContext'

interface KikiModelSwitcherProps {
  modelsHref: string
  isZh: boolean
  onNavigate?: () => void
}

/**
 * Compact upward-opening model switcher next to the Send button in Kiki drawer,
 * mirroring the extension side panel's model picker.
 */
export function KikiModelSwitcher({ modelsHref, isZh, onNavigate }: KikiModelSwitcherProps) {
  const { open: drawerOpen, availableModels, selectedChannelId, selectedModel, modelsLoading, modelsError, refreshModels, selectModel } = useWorkspaceAgent()
  const [menuOpen, setMenuOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (drawerOpen) {
      void refreshModels(false)
    }
  }, [drawerOpen, refreshModels])

  useEffect(() => {
    if (!menuOpen) return
    const onPointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setMenuOpen(false)
      }
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        setMenuOpen(false)
      }
    }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown, true)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown, true)
    }
  }, [menuOpen])

  const activeOption = availableModels.find((m) => m.channelId === selectedChannelId && m.id === selectedModel)
  const displayLabel = activeOption?.name || selectedModel || (isZh ? '选择模型' : 'Select model')
  const shortLabel = displayLabel.includes('/') ? displayLabel.split('/').pop() || displayLabel : displayLabel

  return (
    <div ref={rootRef} className="relative min-w-0 max-w-[12.5rem]">
      <Tooltip content={modelsError || (activeOption ? `${activeOption.channelName} · ${activeOption.id}` : displayLabel)} placement="top">
        <button
          type="button"
          onClick={() => {
            const next = !menuOpen
            setMenuOpen(next)
            if (next && availableModels.length === 0) {
              void refreshModels(true)
            }
          }}
          aria-haspopup="listbox"
          aria-expanded={menuOpen}
          className={`inline-flex h-7 max-w-full items-center gap-1 rounded-full px-2 text-[11px] font-medium transition-colors ${
            menuOpen ? 'bg-[var(--mm-hover)] text-[var(--mm-ink-strong)]' : 'bg-transparent text-[var(--mm-ink-muted)] hover:bg-[var(--mm-hover)] hover:text-[var(--mm-ink-strong)]'
          }`}
        >
          {modelsLoading ? (
            <LuLoaderCircle className="h-3 w-3 shrink-0 animate-spin" aria-hidden="true" />
          ) : modelsError ? (
            <LuCircleAlert className="h-3 w-3 shrink-0 text-[var(--mm-danger-text)]" aria-hidden="true" />
          ) : null}
          <span className="min-w-0 truncate">{shortLabel}</span>
          <LuChevronDown className={`h-3.5 w-3.5 shrink-0 opacity-75 transition-transform ${menuOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
        </button>
      </Tooltip>

      {menuOpen ? (
        <div
          role="listbox"
          aria-label={isZh ? '选择模型' : 'Select model'}
          className="absolute bottom-full right-0 z-50 mb-1.5 w-64 overflow-hidden rounded-lg border border-[var(--mm-border)] bg-[var(--mm-surface)] text-xs shadow-[var(--mm-shadow)]"
        >
          <div className="flex items-center justify-between border-b border-[var(--mm-border)] bg-[var(--mm-surface-2)]/70 px-2.5 py-1.5">
            <span className="text-[11px] font-medium text-[var(--mm-ink-muted)]">{isZh ? '快速切换模型' : 'Switch model'}</span>
            <Tooltip content={isZh ? '刷新模型列表' : 'Refresh models'} placement="top">
              <button
                type="button"
                disabled={modelsLoading}
                onClick={() => void refreshModels(true)}
                aria-label={isZh ? '刷新模型列表' : 'Refresh models'}
                className="inline-flex h-5 w-5 items-center justify-center rounded text-[var(--mm-ink-muted)] transition-colors hover:bg-[var(--mm-hover)] hover:text-[var(--mm-ink-strong)] disabled:opacity-50"
              >
                <LuRefreshCw className={`h-3 w-3 ${modelsLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
              </button>
            </Tooltip>
          </div>

          <div className="max-h-60 overflow-y-auto py-1">
            {availableModels.length === 0 ? (
              <div className="px-3 py-3 text-center text-[11px] text-[var(--mm-ink-muted)]">
                <p>{modelsLoading ? (isZh ? '正在加载模型…' : 'Loading models…') : modelsError || (isZh ? '暂无可用模型通道' : 'No enabled model channels')}</p>
                <Link
                  href={modelsHref}
                  onClick={() => {
                    setMenuOpen(false)
                    onNavigate?.()
                  }}
                  className="mt-1.5 inline-block text-[var(--mm-accent-text)] underline"
                >
                  {isZh ? '前往模型设置 →' : 'Open Model Settings →'}
                </Link>
              </div>
            ) : (
              availableModels.map((item) => {
                const selected = item.channelId === selectedChannelId && item.id === selectedModel
                return (
                  <button
                    key={`${item.channelId}:${item.id}`}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    onClick={() => {
                      selectModel(item.channelId, item.id)
                      setMenuOpen(false)
                    }}
                    className={`flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left transition-colors ${
                      selected ? 'bg-[var(--mm-accent-soft)] text-[var(--mm-accent-text)]' : 'text-[var(--mm-ink)] hover:bg-[var(--mm-hover)]'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[11px] font-medium">{item.name || item.id}</div>
                      <div className="truncate text-[10px] text-[var(--mm-ink-muted)]">{item.channelName}</div>
                    </div>
                    {selected ? <LuCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> : null}
                  </button>
                )
              })
            )}
          </div>
        </div>
      ) : null}
    </div>
  )
}
