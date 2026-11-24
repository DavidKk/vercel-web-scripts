'use client'

import { useRouter } from 'next/navigation'
import React, { useEffect, useState } from 'react'
import { FiCheck, FiPlus, FiRefreshCw, FiTrash2, FiZap } from 'react-icons/fi'

import { useT } from '@/components/i18n/LocaleProvider'
import { deleteModelProfile, setActiveModelProfile } from '@/shared/agent/model-profiles'
import { testAgentConnection } from '@/shared/agent/openapi-client'
import { AGENT_PRESETS } from '@/shared/agent/presets'
import type { AgentModelProfile, ModelChannelStore } from '@/shared/agent/types'
import {
  loadWebAgentPillEnabled,
  loadWebModelProfiles,
  saveWebAgentPillEnabled,
  saveWebModelProfiles,
  subscribeWebAgentPillEnabled,
  subscribeWebModelProfiles,
} from '@/shared/agent/web-storage-client'

export interface ModelChannelSectionProps {
  onAdd?: () => void
  onEdit?: (profile: AgentModelProfile) => void
}

/**
 * Model channels management section displaying configured providers, active status, and connection tester.
 * @param props Component props
 * @returns React component
 */
export function ModelChannelSection(props: ModelChannelSectionProps): React.ReactElement {
  const { onAdd, onEdit } = props
  const router = useRouter()
  const t = useT()
  const [store, setStore] = useState<ModelChannelStore | null>(null)
  const [latencyMap, setLatencyMap] = useState<Record<string, { loading?: boolean; latencyMs?: number; error?: string }>>({})
  const [pillEnabled, setPillEnabled] = useState(true)

  useEffect(() => {
    let mounted = true
    void loadWebModelProfiles().then((initialStore) => {
      if (mounted) {
        setStore(initialStore)
      }
    })

    void loadWebAgentPillEnabled().then((enabled) => {
      if (mounted) {
        setPillEnabled(enabled)
      }
    })

    const unsubscribe = subscribeWebModelProfiles((nextStore) => {
      if (mounted) {
        setStore(nextStore)
      }
    })

    const unsubscribePill = subscribeWebAgentPillEnabled((enabled) => {
      if (mounted) {
        setPillEnabled(enabled)
      }
    })

    return () => {
      mounted = false
      unsubscribe()
      unsubscribePill()
    }
  }, [])

  const handleTogglePill = async (enabled: boolean): Promise<void> => {
    setPillEnabled(enabled)
    await saveWebAgentPillEnabled(enabled)
  }

  const handleSelectActive = async (profileId: string): Promise<void> => {
    if (!store) return
    const updated = setActiveModelProfile(store, profileId)
    setStore(updated)
    await saveWebModelProfiles(updated)
  }

  const handleDelete = async (profileId: string, event: React.MouseEvent): Promise<void> => {
    event.stopPropagation()
    if (!store || store.profiles.length <= 1) return
    if (!window.confirm(t('models.deleteConfirm'))) return
    const updated = deleteModelProfile(store, profileId)
    setStore(updated)
    await saveWebModelProfiles(updated)
  }

  const handleTestLatency = async (profile: AgentModelProfile, event: React.MouseEvent): Promise<void> => {
    event.stopPropagation()
    setLatencyMap((prev) => ({ ...prev, [profile.id]: { loading: true } }))
    const result = await testAgentConnection(profile.config)
    setLatencyMap((prev) => ({
      ...prev,
      [profile.id]: {
        loading: false,
        latencyMs: result.ok ? result.latencyMs : undefined,
        error: !result.ok ? result.error : undefined,
      },
    }))
  }

  const handleAddClick = (): void => {
    if (onAdd) {
      onAdd()
    } else {
      router.push('/settings/models/new')
    }
  }

  const handleEditClick = (profile: AgentModelProfile): void => {
    if (onEdit) {
      onEdit(profile)
    } else {
      router.push(`/settings/models/${profile.id}`)
    }
  }

  if (!store) {
    return (
      <div className="flex h-48 items-center justify-center rounded-xl border border-[#2a303a] bg-[#171a21] text-[#9ba1b0]">
        <FiRefreshCw className="mr-2 h-4 w-4 animate-spin text-blue-400" />
        <span>{t('models.loading')}</span>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h2 className="text-xl font-semibold text-[#e6eaf0]">{t('models.title')}</h2>
          <p className="mt-1 text-sm text-[#9ba1b0]">{t('models.desc')}</p>
        </div>
        <button
          type="button"
          onClick={handleAddClick}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/50"
        >
          <FiPlus className="h-4 w-4" />
          <span>{t('models.addChannel')}</span>
        </button>
      </div>

      {/* In-page Agent Pill Display Setting */}
      <div className="flex flex-col justify-between gap-4 rounded-xl border border-[#2a303a] bg-[#171a21] p-5 sm:flex-row sm:items-center">
        <div>
          <div className="font-medium text-[#e6eaf0]">{t('agent.showPillTitle')}</div>
          <div className="mt-0.5 text-xs text-[#9ba1b0]">{t('agent.showPillDesc')}</div>
        </div>
        <label className="relative inline-flex cursor-pointer items-center">
          <input type="checkbox" checked={pillEnabled} onChange={(e) => void handleTogglePill(e.target.checked)} className="peer sr-only" />
          <div className="peer h-6 w-11 rounded-full bg-[#2a303a] after:absolute after:top-[2px] after:left-[2px] after:h-5 after:w-5 after:rounded-full after:bg-white after:transition-all after:content-[''] peer-checked:bg-blue-600 peer-checked:after:translate-x-full peer-focus:outline-none"></div>
        </label>
      </div>

      <div className="grid gap-4">
        {store.profiles.map((profile) => {
          const isActive = profile.id === store.activeProfileId
          const preset = AGENT_PRESETS[profile.config.provider] || AGENT_PRESETS.custom
          const latencyInfo = latencyMap[profile.id]
          const whitelistCount = profile.filter?.whitelist?.length ?? 0
          const blacklistCount = profile.filter?.blacklist?.length ?? 0

          return (
            <div
              key={profile.id}
              onClick={() => handleEditClick(profile)}
              className={`group relative flex cursor-pointer flex-col justify-between gap-4 rounded-xl border p-5 transition-all sm:flex-row sm:items-center ${
                isActive ? 'border-blue-500/50 bg-[#1a2130] shadow-[0_0_15px_rgba(59,130,246,0.15)]' : 'border-[#2a303a] bg-[#171a21] hover:border-[#3f4a5c] hover:bg-[#1c212b]'
              }`}
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="font-medium text-[#e6eaf0] group-hover:text-blue-400">{profile.name}</span>
                  <span className="rounded-md bg-[#222733] px-2 py-0.5 text-xs font-medium text-blue-300 border border-[#2a303a]">{preset.name}</span>
                  {isActive && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-xs font-medium text-emerald-400">
                      <FiCheck className="h-3 w-3" />
                      {t('models.active')}
                    </span>
                  )}
                  {whitelistCount > 0 && (
                    <span className="rounded bg-blue-500/10 px-1.5 py-0.5 text-[11px] font-medium text-blue-400 border border-blue-500/20">Whitelist: {whitelistCount}</span>
                  )}
                  {blacklistCount > 0 && (
                    <span className="rounded bg-rose-500/10 px-1.5 py-0.5 text-[11px] font-medium text-rose-400 border border-rose-500/20">Blacklist: {blacklistCount}</span>
                  )}
                </div>

                <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#9ba1b0]">
                  <span className="font-mono text-[#cbd5e1]">{profile.config.model}</span>
                  <span>·</span>
                  <span className="truncate max-w-md font-mono">{profile.config.baseUrl || preset.baseUrl}</span>
                </div>
              </div>

              <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                {latencyInfo?.loading && (
                  <span className="inline-flex items-center gap-1 text-xs text-blue-400">
                    <FiRefreshCw className="h-3 w-3 animate-spin" />
                    {t('models.testing')}
                  </span>
                )}
                {latencyInfo?.latencyMs !== undefined && (
                  <span className="inline-flex items-center gap-1 rounded bg-emerald-500/10 px-2 py-0.5 text-xs font-mono text-emerald-400 border border-emerald-500/20">
                    <FiZap className="h-3 w-3" />
                    {latencyInfo.latencyMs}ms
                  </span>
                )}
                {latencyInfo?.error && (
                  <span
                    className="inline-flex items-center gap-1 rounded bg-rose-500/10 px-2 py-0.5 text-xs text-rose-400 border border-rose-500/20 max-w-[140px] truncate"
                    title={latencyInfo.error}
                  >
                    Failed
                  </span>
                )}

                <button
                  type="button"
                  onClick={(e) => handleTestLatency(profile, e)}
                  title={t('models.testConnection')}
                  className="rounded-lg border border-[#2a303a] bg-[#222733] p-2 text-xs text-[#9ba1b0] transition-colors hover:border-[#3f4a5c] hover:text-[#e6eaf0]"
                >
                  <FiZap className="h-3.5 w-3.5" />
                </button>

                {!isActive && (
                  <button
                    type="button"
                    onClick={() => handleSelectActive(profile.id)}
                    className="rounded-lg border border-[#2a303a] bg-[#222733] px-3 py-1.5 text-xs font-medium text-[#e6eaf0] transition-colors hover:border-blue-500 hover:bg-blue-600/20 hover:text-blue-400"
                  >
                    {t('models.setActive')}
                  </button>
                )}

                {store.profiles.length > 1 && (
                  <button
                    type="button"
                    onClick={(e) => handleDelete(profile.id, e)}
                    title={t('common.delete')}
                    className="rounded-lg border border-transparent p-2 text-xs text-[#9ba1b0] transition-colors hover:border-rose-500/30 hover:bg-rose-500/10 hover:text-rose-400"
                  >
                    <FiTrash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
