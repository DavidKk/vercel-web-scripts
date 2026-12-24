'use client'

import Link from 'next/link'
import { useEffect, useMemo, useRef, useState } from 'react'
import { LuBot, LuLoaderCircle, LuSettings, LuSlidersHorizontal } from 'react-icons/lu'

import { Tooltip } from '@/components/Tooltip'
import { Select, type SelectOption } from '@/components/ui'

import { useWorkspaceAgent } from './WorkspaceAgentContext'

interface KikiModelSwitcherProps {
  modelsHref: string
  isZh: boolean
  onNavigate?: () => void
}

/**
 * Header-mounted "Models & Platform" (`模型与平台`) quick popover aligned 1:1 with YGGIT `AgentQuickModelPopover`:
 * Sliders trigger button -> popover header with Bot icon + Settings gear link, Channel Select, and Model Select.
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

  const channelOptions = useMemo<SelectOption[]>(() => {
    const seen = new Map<string, string>()
    for (const item of availableModels) {
      if (!seen.has(item.channelId)) {
        seen.set(item.channelId, item.channelName || item.channelId)
      }
    }
    return Array.from(seen.entries()).map(([value, label]) => ({ value, label }))
  }, [availableModels])

  const currentChannelId = useMemo(() => {
    if (selectedChannelId && channelOptions.some((c) => c.value === selectedChannelId)) {
      return selectedChannelId
    }
    return channelOptions[0]?.value ?? ''
  }, [channelOptions, selectedChannelId])

  const modelOptionsForChannel = useMemo<SelectOption[]>(() => {
    const filtered = availableModels.filter((m) => m.channelId === currentChannelId)
    const opts = filtered.map((m) => ({ value: m.id, label: m.name || m.id }))
    if (selectedModel && !opts.some((o) => o.value === selectedModel)) {
      opts.unshift({ value: selectedModel, label: selectedModel })
    }
    return opts
  }, [availableModels, currentChannelId, selectedModel])

  const currentModelId = useMemo(() => {
    if (selectedModel && modelOptionsForChannel.some((m) => m.value === selectedModel)) {
      return selectedModel
    }
    return modelOptionsForChannel[0]?.value ?? ''
  }, [modelOptionsForChannel, selectedModel])

  const titleLabel = isZh ? '模型与平台' : 'Models & Platform'
  const settingsLabel = isZh ? '模型渠道设置' : 'Model Settings'
  const channelLabel = isZh ? '模型渠道' : 'Model Channel'
  const modelNameLabel = isZh ? '模型名称' : 'Model Name'

  function handleChannelChange(nextChannelId: string) {
    const inChannel = availableModels.filter((m) => m.channelId === nextChannelId)
    const nextModel = (inChannel.find((m) => m.isDefault) ?? inChannel[0])?.id ?? ''
    if (nextModel) {
      selectModel(nextChannelId, nextModel)
    }
  }

  return (
    <div ref={rootRef} className="relative">
      <Tooltip content={titleLabel} placement="bottom">
        <button
          type="button"
          onClick={() => {
            const next = !menuOpen
            setMenuOpen(next)
            if (next) {
              void refreshModels(false)
            }
          }}
          aria-haspopup="dialog"
          aria-expanded={menuOpen}
          aria-label={titleLabel}
          className={`inline-flex h-6 w-6 items-center justify-center rounded transition-colors ${
            menuOpen ? 'bg-[var(--mm-accent-soft)] text-[var(--mm-accent-text)]' : 'text-[var(--mm-ink-muted)] hover:bg-[var(--mm-hover)] hover:text-[var(--mm-ink-strong)]'
          }`}
        >
          <LuSlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </Tooltip>

      {menuOpen ? (
        <div
          role="dialog"
          aria-label={titleLabel}
          className="absolute right-0 top-full z-50 mt-1.5 flex w-72 flex-col gap-2.5 rounded-lg border border-[var(--mm-border)] bg-[var(--mm-surface)] p-3 text-xs shadow-xl"
        >
          <div className="flex items-center justify-between gap-2 border-b border-[var(--mm-border-subtle)] pb-2">
            <div className="flex items-center gap-1.5 font-semibold text-[var(--mm-ink-strong)]">
              <LuBot className="h-3.5 w-3.5 shrink-0 text-[var(--mm-accent-text)]" aria-hidden="true" />
              <span>{titleLabel}</span>
            </div>
            <Tooltip content={settingsLabel} placement="top">
              <Link
                href={modelsHref}
                onClick={() => {
                  setMenuOpen(false)
                  onNavigate?.()
                }}
                aria-label={settingsLabel}
                className="inline-flex h-6 w-6 items-center justify-center rounded text-[var(--mm-ink-muted)] transition-colors hover:bg-[var(--mm-hover)] hover:text-[var(--mm-accent-text)]"
              >
                <LuSettings className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </Tooltip>
          </div>

          <div className="flex flex-col gap-1">
            <span className="text-[11px] font-medium text-[var(--mm-ink-muted)]">{channelLabel}</span>
            <Select
              size="sm"
              value={currentChannelId}
              options={channelOptions}
              onChange={handleChannelChange}
              disabled={channelOptions.length === 0}
              ariaLabel={channelLabel}
              placeholder={isZh ? '选择模型渠道' : 'Select channel'}
            />
          </div>

          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium text-[var(--mm-ink-muted)]">{modelNameLabel}</span>
              {modelsLoading ? <LuLoaderCircle className="h-3 w-3 animate-spin text-[var(--mm-accent-text)]" aria-hidden="true" /> : null}
            </div>
            <Select
              size="sm"
              value={currentModelId}
              options={modelOptionsForChannel}
              onChange={(nextModel) => {
                if (currentChannelId && nextModel) {
                  selectModel(currentChannelId, nextModel)
                }
              }}
              disabled={modelOptionsForChannel.length === 0}
              ariaLabel={modelNameLabel}
              placeholder={isZh ? '选择模型' : 'Select model'}
              onRefresh={() => void refreshModels(true)}
              refreshing={modelsLoading}
              refreshLabel={isZh ? '刷新模型列表' : 'Refresh models'}
            />
          </div>

          {modelsError ? (
            <div
              className="rounded border px-2 py-1 text-[11px]"
              style={{ borderColor: 'var(--mm-danger-border)', backgroundColor: 'var(--mm-danger-bg)', color: 'var(--mm-danger-text)' }}
            >
              {modelsError}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
