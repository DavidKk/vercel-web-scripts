'use client'

import { useRouter } from 'next/navigation'
import React, { useEffect, useState } from 'react'
import { FiArrowLeft, FiEye, FiEyeOff, FiSave, FiTrash2, FiZap } from 'react-icons/fi'

import { deleteModelProfile, upsertModelProfile } from '@/shared/agent/model-profiles'
import { testAgentConnection } from '@/shared/agent/openapi-client'
import { AGENT_PRESETS } from '@/shared/agent/presets'
import type { AgentModelProfile, AgentProviderType, ModelChannelStore } from '@/shared/agent/types'
import { loadWebModelProfiles, saveWebModelProfiles } from '@/shared/agent/web-storage-client'

export interface ModelChannelEditorProps {
  profileId?: string
  isNew?: boolean
  onBack?: () => void
}

/**
 * Model channel creation and editing form with preset selection and connection ping test.
 * @param props Component props
 * @returns React component
 */
export function ModelChannelEditor(props: ModelChannelEditorProps): React.ReactElement {
  const { profileId, isNew = false, onBack } = props
  const router = useRouter()

  const [store, setStore] = useState<ModelChannelStore | null>(null)
  const [name, setName] = useState('')
  const [provider, setProvider] = useState<AgentProviderType>('deepseek')
  const [baseUrl, setBaseUrl] = useState('')
  const [apiKey, setApiKey] = useState('')
  const [model, setModel] = useState('')
  const [stream, setStream] = useState(true)
  const [temperature, setTemperature] = useState<number | undefined>(undefined)
  const [maxTokens, setMaxTokens] = useState<number | undefined>(undefined)
  const [whitelistText, setWhitelistText] = useState('')
  const [blacklistText, setBlacklistText] = useState('')
  const [showKey, setShowKey] = useState(false)

  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<{ ok: boolean; latencyMs?: number; error?: string } | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let mounted = true
    void loadWebModelProfiles().then((loadedStore) => {
      if (!mounted) return
      setStore(loadedStore)

      if (!isNew && profileId) {
        const existing = loadedStore.profiles.find((p) => p.id === profileId)
        if (existing) {
          setName(existing.name)
          setProvider(existing.config.provider)
          setBaseUrl(existing.config.baseUrl || '')
          setApiKey(existing.config.apiKey || '')
          setModel(existing.config.model)
          setStream(existing.config.stream !== false)
          setTemperature(existing.config.temperature)
          setMaxTokens(existing.config.maxTokens)
          setWhitelistText((existing.filter?.whitelist || []).join(', '))
          setBlacklistText((existing.filter?.blacklist || []).join(', '))
        }
      } else {
        const defaultPreset = AGENT_PRESETS.deepseek
        setName(defaultPreset.name)
        setProvider('deepseek')
        setBaseUrl(defaultPreset.baseUrl)
        setModel(defaultPreset.defaultModel)
      }
    })

    return () => {
      mounted = false
    }
  }, [profileId, isNew])

  const handleProviderChange = (nextProvider: AgentProviderType): void => {
    setProvider(nextProvider)
    const preset = AGENT_PRESETS[nextProvider] || AGENT_PRESETS.custom
    if (preset.baseUrl && (!baseUrl || Object.values(AGENT_PRESETS).some((p) => p.baseUrl === baseUrl))) {
      setBaseUrl(preset.baseUrl)
    }
    if (preset.defaultModel && (!model || Object.values(AGENT_PRESETS).some((p) => p.defaultModel === model))) {
      setModel(preset.defaultModel)
    }
    if (!name || Object.values(AGENT_PRESETS).some((p) => p.name === name)) {
      setName(preset.name)
    }
  }

  const handleTestConnection = async (): Promise<void> => {
    setTesting(true)
    setTestResult(null)
    const effectiveBaseUrl = baseUrl.trim() || AGENT_PRESETS[provider]?.baseUrl
    const effectiveModel = model.trim() || AGENT_PRESETS[provider]?.defaultModel || 'default'

    const res = await testAgentConnection({
      provider,
      baseUrl: effectiveBaseUrl,
      apiKey: apiKey.trim() || undefined,
      model: effectiveModel,
    })

    setTesting(false)
    setTestResult(res)
  }

  const handleSave = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault()
    if (!store) return

    setSaving(true)
    const effectiveId = !isNew && profileId ? profileId : `channel_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
    const effectiveBaseUrl = baseUrl.trim() || AGENT_PRESETS[provider]?.baseUrl
    const effectiveModel = model.trim() || AGENT_PRESETS[provider]?.defaultModel || 'default'

    const whitelist = whitelistText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
    const blacklist = blacklistText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)

    const nextProfile: AgentModelProfile = {
      id: effectiveId,
      name: name.trim() || effectiveModel,
      config: {
        provider,
        baseUrl: effectiveBaseUrl,
        apiKey: apiKey.trim() || undefined,
        model: effectiveModel,
        stream,
        temperature,
        maxTokens,
      },
      filter: whitelist.length > 0 || blacklist.length > 0 ? { whitelist, blacklist } : undefined,
    }

    const updated = upsertModelProfile(store, nextProfile)
    await saveWebModelProfiles(updated)
    setSaving(false)

    if (onBack) {
      onBack()
    } else {
      router.push('/settings/models')
    }
  }

  const handleDelete = async (): Promise<void> => {
    if (!store || !profileId || store.profiles.length <= 1) return
    if (!window.confirm('确定要删除该模型配置渠道吗？此操作无法撤销。')) return

    const updated = deleteModelProfile(store, profileId)
    await saveWebModelProfiles(updated)

    if (onBack) {
      onBack()
    } else {
      router.push('/settings/models')
    }
  }

  const handleBackClick = (): void => {
    if (onBack) {
      onBack()
    } else {
      router.push('/settings/models')
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={handleBackClick}
          className="rounded-lg border border-[#2a303a] bg-[#171a21] p-2 text-[#9ba1b0] transition-colors hover:border-[#3f4a5c] hover:text-[#e6eaf0]"
          title="返回渠道列表"
        >
          <FiArrowLeft className="h-4 w-4" />
        </button>
        <div>
          <h1 className="text-xl font-semibold text-[#e6eaf0]">{isNew ? '新增模型接入渠道' : '编辑模型接入渠道'}</h1>
          <p className="text-xs text-[#9ba1b0]">配置 OpenAPI 兼容端点、模型名称以及请求参数</p>
        </div>
      </div>

      <form onSubmit={handleSave} className="space-y-6 rounded-xl border border-[#2a303a] bg-[#171a21] p-6">
        {/* 提供商预设 */}
        <div>
          <label className="block text-sm font-medium text-[#e6eaf0]">提供商预设 (Provider)</label>
          <p className="text-xs text-[#9ba1b0] mb-2">选择常见服务商预设将自动填充 Base URL 与接口规格</p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {(Object.keys(AGENT_PRESETS) as AgentProviderType[]).map((pKey) => {
              const preset = AGENT_PRESETS[pKey]
              const isSelected = provider === pKey
              return (
                <button
                  type="button"
                  key={pKey}
                  onClick={() => handleProviderChange(pKey)}
                  className={`flex flex-col items-start rounded-lg border p-3 text-left transition-all ${
                    isSelected ? 'border-blue-500 bg-blue-500/10 text-[#e6eaf0]' : 'border-[#2a303a] bg-[#111318] text-[#9ba1b0] hover:border-[#3f4a5c] hover:text-[#e6eaf0]'
                  }`}
                >
                  <span className="font-medium text-sm">{preset.name}</span>
                  <span className="text-[11px] text-[#6b7280] truncate w-full mt-0.5">{preset.defaultModel}</span>
                </button>
              )
            })}
          </div>
        </div>

        {/* 渠道名称 */}
        <div>
          <label htmlFor="channel-name" className="block text-sm font-medium text-[#e6eaf0]">
            渠道项目名称
          </label>
          <input
            id="channel-name"
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="例如: DeepSeek 官方"
            className="mt-1.5 w-full rounded-lg border border-[#2a303a] bg-[#111318] px-3.5 py-2 text-sm text-[#e6eaf0] placeholder-[#6b7280] focus:border-blue-500 focus:outline-none"
          />
        </div>

        {/* Base URL */}
        <div>
          <label htmlFor="base-url" className="block text-sm font-medium text-[#e6eaf0]">
            Base URL (OpenAPI 接口基地址)
          </label>
          <input
            id="base-url"
            type="url"
            required
            value={baseUrl}
            onChange={(e) => setBaseUrl(e.target.value)}
            placeholder="https://api.openai.com/v1"
            className="mt-1.5 w-full font-mono rounded-lg border border-[#2a303a] bg-[#111318] px-3.5 py-2 text-sm text-[#e6eaf0] placeholder-[#6b7280] focus:border-blue-500 focus:outline-none"
          />
        </div>

        {/* API Key */}
        <div>
          <label htmlFor="api-key" className="block text-sm font-medium text-[#e6eaf0]">
            API Key (访问密钥)
          </label>
          <div className="relative mt-1.5">
            <input
              id="api-key"
              type={showKey ? 'text' : 'password'}
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder="sk-..."
              className="w-full font-mono rounded-lg border border-[#2a303a] bg-[#111318] pl-3.5 pr-10 py-2 text-sm text-[#e6eaf0] placeholder-[#6b7280] focus:border-blue-500 focus:outline-none"
            />
            <button type="button" onClick={() => setShowKey(!showKey)} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#9ba1b0] hover:text-[#e6eaf0]">
              {showKey ? <FiEyeOff className="h-4 w-4" /> : <FiEye className="h-4 w-4" />}
            </button>
          </div>
          <p className="mt-1 text-xs text-[#6b7280]">本地存储加密保存，仅在发起模型接口请求时使用，绝不上传第三方服务器。</p>
        </div>

        {/* 模型标识 */}
        <div>
          <label htmlFor="model-id" className="block text-sm font-medium text-[#e6eaf0]">
            Model ID (默认模型标识)
          </label>
          <input
            id="model-id"
            type="text"
            required
            value={model}
            onChange={(e) => setModel(e.target.value)}
            placeholder="deepseek-chat"
            className="mt-1.5 w-full font-mono rounded-lg border border-[#2a303a] bg-[#111318] px-3.5 py-2 text-sm text-[#e6eaf0] placeholder-[#6b7280] focus:border-blue-500 focus:outline-none"
          />
        </div>

        {/* 流式传输与参数 */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="flex items-center gap-2 pt-6">
            <input
              id="stream-toggle"
              type="checkbox"
              checked={stream}
              onChange={(e) => setStream(e.target.checked)}
              className="h-4 w-4 rounded border-[#2a303a] bg-[#111318] text-blue-600 focus:ring-blue-500 focus:ring-offset-0"
            />
            <label htmlFor="stream-toggle" className="text-sm font-medium text-[#e6eaf0]">
              流式响应 (Stream SSE)
            </label>
          </div>

          <div>
            <label htmlFor="temperature" className="block text-sm font-medium text-[#e6eaf0]">
              Temperature
            </label>
            <input
              id="temperature"
              type="number"
              step="0.1"
              min="0"
              max="2"
              value={temperature ?? ''}
              onChange={(e) => setTemperature(e.target.value === '' ? undefined : parseFloat(e.target.value))}
              placeholder="默认 (例如: 0.7)"
              className="mt-1.5 w-full rounded-lg border border-[#2a303a] bg-[#111318] px-3.5 py-2 text-sm text-[#e6eaf0] placeholder-[#6b7280] focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="max-tokens" className="block text-sm font-medium text-[#e6eaf0]">
              Max Tokens
            </label>
            <input
              id="max-tokens"
              type="number"
              step="1"
              min="1"
              value={maxTokens ?? ''}
              onChange={(e) => setMaxTokens(e.target.value === '' ? undefined : parseInt(e.target.value, 10))}
              placeholder="默认 (例如: 4096)"
              className="mt-1.5 w-full rounded-lg border border-[#2a303a] bg-[#111318] px-3.5 py-2 text-sm text-[#e6eaf0] placeholder-[#6b7280] focus:border-blue-500 focus:outline-none"
            />
          </div>
        </div>

        {/* 模型黑白名单规则 */}
        <div className="space-y-4 rounded-lg border border-[#2a303a] bg-[#141820] p-4">
          <h3 className="text-sm font-medium text-[#e6eaf0]">模型访问规则过滤 (Filter Rules)</h3>
          <p className="text-xs text-[#9ba1b0]">配置该渠道允许或禁用的模型 ID，英文逗号分隔。黑名单优先拦截，白名单仅允许指定模型。</p>

          <div>
            <label htmlFor="whitelist-text" className="block text-xs font-medium text-blue-400">
              白名单 (Whitelist)
            </label>
            <input
              id="whitelist-text"
              type="text"
              value={whitelistText}
              onChange={(e) => setWhitelistText(e.target.value)}
              placeholder="deepseek-chat, deepseek-reasoner (留空表示不限制)"
              className="mt-1 w-full font-mono rounded-lg border border-[#2a303a] bg-[#111318] px-3 py-1.5 text-xs text-[#e6eaf0] placeholder-[#6b7280] focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="blacklist-text" className="block text-xs font-medium text-rose-400">
              黑名单 (Blacklist)
            </label>
            <input
              id="blacklist-text"
              type="text"
              value={blacklistText}
              onChange={(e) => setBlacklistText(e.target.value)}
              placeholder="gpt-3.5-turbo, text-davinci-003 (命中则直接屏蔽)"
              className="mt-1 w-full font-mono rounded-lg border border-[#2a303a] bg-[#111318] px-3 py-1.5 text-xs text-[#e6eaf0] placeholder-[#6b7280] focus:border-rose-500 focus:outline-none"
            />
          </div>
        </div>

        {/* 连通性测试指示 */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#2a303a] pt-4">
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={testing}
              onClick={handleTestConnection}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#2a303a] bg-[#222733] px-3.5 py-2 text-xs font-medium text-[#e6eaf0] transition-colors hover:border-[#3f4a5c] hover:bg-[#2c3342] disabled:opacity-50"
            >
              <FiZap className="h-3.5 w-3.5 text-amber-400" />
              <span>{testing ? '正在探测连通性…' : '测试接口连通性'}</span>
            </button>

            {testResult && (
              <span
                className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-xs font-medium border ${
                  testResult.ok ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400' : 'border-rose-500/30 bg-rose-500/10 text-rose-400'
                }`}
              >
                {testResult.ok ? `连接成功 (${testResult.latencyMs}ms)` : `连接失败: ${testResult.error}`}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {!isNew && store && store.profiles.length > 1 && (
              <button
                type="button"
                onClick={handleDelete}
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3.5 py-2 text-xs font-medium text-rose-400 transition-colors hover:bg-rose-500/20"
              >
                <FiTrash2 className="h-3.5 w-3.5" />
                <span>删除渠道</span>
              </button>
            )}

            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-5 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-500 disabled:opacity-50"
            >
              <FiSave className="h-4 w-4" />
              <span>{saving ? '保存中…' : '保存渠道配置'}</span>
            </button>
          </div>
        </div>
      </form>
    </div>
  )
}
