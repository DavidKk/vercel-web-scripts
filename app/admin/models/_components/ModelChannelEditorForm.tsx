'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { LuArrowLeft, LuDownload, LuLoaderCircle, LuSave, LuTrash, LuTrash2 } from 'react-icons/lu'

import { ensureServiceLocalWorkers } from '@/components/agent/workspace-agent/localWorkers'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { useT } from '@/components/i18n/LocaleProvider'
import { useNotification } from '@/components/Notification'
import { Button, Combobox, ComboboxActionButton, ConnectionTestButton, type ConnectionTestState, Input, SecretInput, Select, Switch } from '@/components/ui'
import type { PublicAiChannel } from '@/services/turso/aiChannels'
import { type BrowserAiStatus, ensureBrowserAiSession, getBrowserAiAvailability } from '@/shared/agent/browser-ai-client'
import { clearBrowserLocalModelStorage, ensureBrowserLocalModel } from '@/shared/agent/browser-local-client'
import {
  getLocalModelMirrorUrl,
  getLocalModelSpec,
  inspectLocalModelCache,
  isLocalModelMarkedReady,
  LOCAL_MODEL_MIRROR_PRESETS,
  setLocalModelMirrorUrl,
} from '@/shared/agent/local-models'
import { AGENT_PRESETS, AGENT_PROVIDER_GROUPS, isBrowserResidentProvider, OPENAPI_ENDPOINT_SUGGESTIONS } from '@/shared/agent/presets'
import { AUTO_SYSTEM_PROMPT_ID, isSmallModelConfig, PRESET_COMPACT_PROMPT_ID, PRESET_STANDARD_PROMPT_ID, type SystemPromptPresetId } from '@/shared/agent/system-prompt'
import type { AgentProviderType } from '@/shared/agent/types'

import { AdminPageFrame } from '../../_components/AdminPageFrame'

interface ModelChannelEditorFormProps {
  mode: 'create' | 'edit'
  initialChannel?: PublicAiChannel | null
  basePath?: string
  apiBasePath?: string
}

/**
 * Shared create/edit detail form for `/admin/models/new` and `/admin/models/[id]`,
 * aligned with YGGIT AdminModelChannelEditor (left-right rows, dedicated models URL, live fetch).
 */
export function ModelChannelEditorForm({ mode, initialChannel, basePath = '/admin/models', apiBasePath = '/api/admin/models' }: ModelChannelEditorFormProps) {
  const t = useT()
  const router = useRouter()
  const { error: notifyError, success: notifySuccess, warning: notifyWarning } = useNotification()
  const isCreate = mode === 'create'

  const [provider, setProvider] = useState<AgentProviderType>(initialChannel?.provider ?? 'cpa')
  const [name, setName] = useState(initialChannel?.name ?? '')
  const [baseUrl, setBaseUrl] = useState(initialChannel?.baseUrl ?? AGENT_PRESETS.cpa.baseUrl)
  const [modelsEndpoint, setModelsEndpoint] = useState(initialChannel?.modelsEndpoint ?? '')
  const [defaultModel, setDefaultModel] = useState(initialChannel?.defaultModel ?? '')
  const [apiKey, setApiKey] = useState('')
  const [clearApiKey, setClearApiKey] = useState(false)
  const [enabled, setEnabled] = useState(initialChannel?.enabled ?? true)
  const [syncKey, setSyncKey] = useState(initialChannel?.syncKey ?? false)
  const [isSmallModel, setIsSmallModel] = useState(
    () => initialChannel?.isSmallModel ?? isSmallModelConfig({ provider: initialChannel?.provider ?? 'cpa', model: initialChannel?.defaultModel ?? '' })
  )
  const [systemPromptId, setSystemPromptId] = useState<SystemPromptPresetId>(initialChannel?.systemPromptId ?? AUTO_SYSTEM_PROMPT_ID)
  const [browserAiStatus, setBrowserAiStatus] = useState<BrowserAiStatus>('unsupported')
  const [browserAiPercent, setBrowserAiPercent] = useState<number | undefined>(undefined)
  const [localReady, setLocalReady] = useState(false)
  const [localStatus, setLocalStatus] = useState('')
  const [localMirror, setLocalMirror] = useState('')
  const [localBusy, setLocalBusy] = useState(false)
  const [localProgress, setLocalProgress] = useState<number | null>(null)
  const [remoteModels, setRemoteModels] = useState<Array<{ id: string; name: string }>>([])
  const [fetchingModels, setFetchingModels] = useState(false)
  const [testState, setTestState] = useState<ConnectionTestState>('idle')
  const [saving, setSaving] = useState(false)
  const testing = testState === 'loading'
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false)

  const providerOptions = useMemo(
    () =>
      AGENT_PROVIDER_GROUPS.flatMap((group, groupIdx) =>
        group.providers.map((key, idx) => ({
          value: key,
          label: AGENT_PRESETS[key].name,
          badge: AGENT_PRESETS[key].isLocal ? t('admin.modelLocalBadge') : undefined,
          badgeTone: 'neutral' as const,
          ...(groupIdx > 0 && idx === 0 ? { divider: true } : {}),
          ...(idx === 0 ? { groupLabel: t(group.labelKey) } : {}),
        }))
      ),
    [t]
  )

  const baseUrlOptions = useMemo(
    () =>
      OPENAPI_ENDPOINT_SUGGESTIONS.map((item) => ({
        value: item.baseUrl,
        label: item.baseUrl,
        badge: item.id.toUpperCase(),
        badgeTone: 'neutral' as const,
      })),
    []
  )

  const isBrowser = isBrowserResidentProvider(provider)

  const refreshLocalRuntime = useCallback(async () => {
    if (!isBrowserResidentProvider(provider)) return
    if (provider === 'browser-ai') {
      const info = await getBrowserAiAvailability()
      setBrowserAiStatus(info.status)
      setBrowserAiPercent(info.percent)
      return
    }
    const spec = getLocalModelSpec(defaultModel)
    const info = await inspectLocalModelCache(spec.repository)
    setLocalReady(isLocalModelMarkedReady(spec.id) || (info.fileCount > 0 && info.bytes >= spec.estimatedBytes * 0.7))
  }, [defaultModel, provider])

  useEffect(() => {
    if (!isBrowser) return
    ensureServiceLocalWorkers()
    setLocalMirror(getLocalModelMirrorUrl())
    void refreshLocalRuntime()
    const onFocus = () => {
      void refreshLocalRuntime()
    }
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void refreshLocalRuntime()
      }
    }
    window.addEventListener('focus', onFocus)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.removeEventListener('focus', onFocus)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [isBrowser, refreshLocalRuntime])

  const promptPresetOptions = useMemo(
    () => [
      { value: AUTO_SYSTEM_PROMPT_ID as SystemPromptPresetId, label: t('models.promptAuto') },
      { value: PRESET_STANDARD_PROMPT_ID as SystemPromptPresetId, label: t('models.promptStandard') },
      { value: PRESET_COMPACT_PROMPT_ID as SystemPromptPresetId, label: t('models.promptCompact') },
    ],
    [t]
  )

  const modelOptions = useMemo(() => {
    const seen = new Set<string>()
    const merged: Array<{ value: string; label: string; badge?: string; badgeTone?: 'success' | 'neutral' }> = []
    const source = isBrowser ? AGENT_PRESETS[provider]?.models || [] : remoteModels
    for (const m of source) {
      if (!m.id || seen.has(m.id)) continue
      seen.add(m.id)
      merged.push({ value: m.id, label: m.name || m.id })
    }
    return merged
  }, [isBrowser, provider, remoteModels])

  if (!isCreate && !initialChannel) {
    return (
      <AdminPageFrame titleKey="admin.modelEditTitle" subtitleKey="admin.modelEditSubtitle" backHref={basePath}>
        <section className="rounded-lg border border-[var(--mm-border)] bg-[var(--mm-surface)] p-6 space-y-4">
          <p className="text-sm text-[var(--mm-ink-muted)]">{t('admin.modelNotFound')}</p>
          <Link
            href={basePath}
            className="box-border inline-flex h-9 items-center gap-1.5 rounded-md border border-[var(--mm-border)] bg-[var(--mm-surface-2)] px-3.5 text-xs font-medium text-[var(--mm-ink)] transition-colors hover:border-[var(--mm-border-hover)] hover:bg-[var(--mm-hover)]"
          >
            <LuArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t('admin.backToModels')}</span>
          </Link>
        </section>
      </AdminPageFrame>
    )
  }

  function handleProviderChange(nextProvider: AgentProviderType) {
    setProvider(nextProvider)
    const preset = AGENT_PRESETS[nextProvider]
    if (preset) {
      setBaseUrl(preset.baseUrl)
      setModelsEndpoint(preset.modelsEndpoint ?? '')
      setDefaultModel(isBrowserResidentProvider(nextProvider) ? preset.defaultModel : '')
      if (isBrowserResidentProvider(nextProvider)) {
        setIsSmallModel(true)
        setSystemPromptId(PRESET_COMPACT_PROMPT_ID)
      }
      setRemoteModels([])
      setTestState('idle')
    }
  }

  async function handleInlineLocalDownload() {
    if (!isBrowser || localBusy) return
    setLocalBusy(true)
    try {
      if (provider === 'browser-ai') {
        const session = await ensureBrowserAiSession({
          onStatusChange: (status, percent) => {
            setBrowserAiStatus(status)
            setBrowserAiPercent(percent)
          },
        })
        session.destroy?.()
        notifySuccess(t('agents.browserAiReadyToast'))
      } else {
        const spec = getLocalModelSpec(defaultModel)
        setLocalModelMirrorUrl(localMirror)
        await ensureBrowserLocalModel({
          modelId: spec.id,
          mirrorUrl: localMirror,
          onProgress: (p) => {
            if (p.phase === 'downloading') {
              const pct = p.percent ?? 0
              setLocalProgress(pct)
              setLocalStatus(t('agents.localLlmStatusDownloading', { percent: pct }))
            } else if (p.phase === 'preparing') {
              setLocalProgress(100)
              setLocalStatus(t('agents.localLlmStatusPreparing'))
            } else if (p.phase === 'ready') {
              setLocalProgress(null)
              setLocalStatus('')
            } else if (p.phase === 'failed') {
              setLocalProgress(null)
              setLocalStatus(t('agents.localLlmStatusFailed'))
            }
          },
        })
        notifySuccess(t('agents.localLlmDownloadSuccessToast', { model: spec.name }))
      }
    } catch {
      notifyError(provider === 'browser-ai' ? t('agents.browserAiFailedToast') : t('agents.localLlmDownloadFailedToast'))
    } finally {
      setLocalBusy(false)
      setLocalProgress(null)
      await refreshLocalRuntime()
    }
  }

  async function handleInlineLocalClear() {
    const spec = getLocalModelSpec(defaultModel)
    const removed = await clearBrowserLocalModelStorage(spec.repository)
    notifySuccess(t('agents.localLlmClearedToast', { count: removed }))
    await refreshLocalRuntime()
  }

  function handleBaseUrlChange(nextUrl: string) {
    setBaseUrl(nextUrl)
    const matched = OPENAPI_ENDPOINT_SUGGESTIONS.find((s) => s.baseUrl === nextUrl)
    if (matched?.modelsEndpoint && !modelsEndpoint.trim()) {
      setModelsEndpoint(matched.modelsEndpoint)
    }
  }

  async function handleFetchModels() {
    if (!baseUrl.trim() && !modelsEndpoint.trim()) {
      notifyWarning(t('admin.modelBaseUrlRequired'))
      return
    }
    setFetchingModels(true)
    try {
      const res = await fetch(`${apiBasePath}/fetch-models`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          channelId: isCreate ? undefined : initialChannel?.id,
          provider,
          baseUrl: baseUrl.trim(),
          modelsEndpoint: modelsEndpoint.trim() || undefined,
          defaultModel: defaultModel.trim(),
          apiKey: apiKey.trim() || undefined,
        }),
      })
      const json = (await res.json().catch(() => null)) as {
        message?: string
        data?: { models?: Array<{ id: string; name?: string }> }
      } | null
      if (!res.ok) {
        notifyError(json?.message || `HTTP ${res.status}`)
        return
      }
      const list = Array.isArray(json?.data?.models)
        ? json.data.models.filter((m) => typeof m?.id === 'string' && m.id.trim()).map((m) => ({ id: m.id.trim(), name: m.name || m.id.trim() }))
        : []
      setRemoteModels(list)
      if (list.length > 0 && !defaultModel.trim()) {
        setDefaultModel(list[0].id)
      }
      notifySuccess(`${list.length} models loaded`)
    } catch (err) {
      notifyError(err instanceof Error ? err.message : 'Network error')
    } finally {
      setFetchingModels(false)
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (saving) return
    if (!isBrowser && !baseUrl.trim()) {
      notifyWarning(t('admin.modelBaseUrlRequired'))
      return
    }
    if (!defaultModel.trim()) {
      notifyWarning(t('admin.modelDefaultRequired'))
      return
    }

    setSaving(true)
    try {
      const payload = {
        name: name.trim() || defaultModel.trim(),
        provider,
        baseUrl: isBrowser ? AGENT_PRESETS[provider].baseUrl : baseUrl.trim(),
        modelsEndpoint: isBrowser ? null : modelsEndpoint.trim() || null,
        defaultModel: defaultModel.trim(),
        enabled,
        syncKey: isBrowser ? false : syncKey,
        isSmallModel,
        systemPromptId,
        ...(isBrowser ? { clearApiKey: true } : clearApiKey ? { clearApiKey: true } : apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
      }
      const res = isCreate
        ? await fetch(apiBasePath, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          })
        : await fetch(`${apiBasePath}/${encodeURIComponent(initialChannel!.id)}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          })
      const json = (await res.json().catch(() => null)) as { message?: string } | null
      if (!res.ok) {
        notifyError(json?.message || `HTTP ${res.status}`)
        return
      }
      notifySuccess(json?.message || (isCreate ? t('admin.modelCreateBtn') : t('admin.modelSaveBtn')))
      router.push(basePath)
      router.refresh()
    } catch (err) {
      notifyError(err instanceof Error ? err.message : 'Network error')
    } finally {
      setSaving(false)
    }
  }

  async function handleTestConnection() {
    if (testing || saving) return
    if (!baseUrl.trim()) {
      notifyWarning(t('admin.modelBaseUrlRequired'))
      return
    }
    if (!defaultModel.trim()) {
      notifyWarning(t('admin.modelDefaultRequired'))
      return
    }
    setTestState('loading')
    try {
      const res = await fetch(`${apiBasePath}/test`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          channelId: isCreate ? undefined : initialChannel?.id,
          provider,
          baseUrl: baseUrl.trim(),
          modelsEndpoint: modelsEndpoint.trim() || undefined,
          defaultModel: defaultModel.trim(),
          apiKey: apiKey.trim() || undefined,
        }),
      })
      const json = (await res.json().catch(() => null)) as {
        message?: string
        data?: { durationMs?: number }
      } | null
      if (!res.ok) {
        setTestState('failure')
        notifyError(json?.message || `HTTP ${res.status}`)
        return
      }
      const ms = typeof json?.data?.durationMs === 'number' ? json.data.durationMs : 0
      setTestState('success')
      notifySuccess(t('admin.modelTestOk', { ms: String(ms) }))
    } catch (err) {
      setTestState('failure')
      notifyError(err instanceof Error ? err.message : 'Network error')
    }
  }

  async function handleDelete() {
    if (isCreate || !initialChannel) return
    setSaving(true)
    try {
      const res = await fetch(`${apiBasePath}/${encodeURIComponent(initialChannel.id)}`, { method: 'DELETE' })
      const json = (await res.json().catch(() => null)) as { message?: string } | null
      if (!res.ok) {
        notifyError(json?.message || `HTTP ${res.status}`)
        return
      }
      notifySuccess(json?.message || 'Deleted')
      router.push(basePath)
      router.refresh()
    } finally {
      setSaving(false)
    }
  }

  const missingRequired = (!isBrowser && !baseUrl.trim()) || !defaultModel.trim()

  return (
    <AdminPageFrame
      titleKey={isCreate ? 'admin.modelNewTitle' : 'admin.modelEditTitle'}
      subtitleKey={isCreate ? 'admin.modelNewSubtitle' : 'admin.modelEditSubtitle'}
      backHref={basePath}
    >
      <section className="rounded-lg border border-[var(--mm-border)] bg-[var(--mm-surface)] p-5">
        <div className="flex items-start justify-between gap-4 border-b border-[var(--mm-border-subtle)] pb-4">
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold text-[var(--mm-ink-strong)]">
              {name.trim() || defaultModel.trim() || t(isCreate ? 'admin.modelNewTitle' : 'admin.modelEditTitle')}
            </h2>
            <p className="mt-0.5 text-xs text-[var(--mm-ink-muted)]">{t('admin.modelEnabledDesc')}</p>
          </div>
          <div className="shrink-0 pt-0.5">
            <Switch checked={enabled} onChange={setEnabled} ariaLabel={t('admin.modelEnabledLabel')} />
          </div>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="divide-y divide-[var(--mm-border-subtle)]">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 py-3.5">
            <div className="min-w-0">
              <div className="text-xs font-medium text-[var(--mm-ink-strong)]">{t('admin.modelProviderLabel')}</div>
              <p className="mt-0.5 text-[11px] text-[var(--mm-ink-muted)]">{t('admin.modelProviderDesc')}</p>
            </div>
            <div className="w-full sm:w-80 shrink-0">
              <Select<AgentProviderType> value={provider} ariaLabel={t('admin.modelProviderLabel')} options={providerOptions} onChange={handleProviderChange} />
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 py-3.5">
            <div className="min-w-0">
              <div className="text-xs font-medium text-[var(--mm-ink-strong)]">{t('admin.modelNameLabel')}</div>
              <p className="mt-0.5 text-[11px] text-[var(--mm-ink-muted)]">{t('admin.modelNameDesc')}</p>
            </div>
            <div className="w-full sm:w-80 shrink-0">
              <Input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder={defaultModel || 'My AI Gateway'} />
            </div>
          </div>

          {!isBrowser ? (
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 py-3.5">
              <div className="min-w-0">
                <div className="text-xs font-medium text-[var(--mm-ink-strong)]">
                  {t('admin.modelBaseUrlLabel')} <span className="text-[var(--mm-danger-text)]">*</span>
                </div>
                <p className="mt-0.5 text-[11px] text-[var(--mm-ink-muted)]">{t('admin.modelBaseUrlDesc')}</p>
              </div>
              <div className="w-full sm:w-80 shrink-0">
                <Combobox
                  value={baseUrl}
                  ariaLabel={t('admin.modelBaseUrlLabel')}
                  placeholder="https://api.openai.com/v1"
                  suggestionsLabel={t('admin.modelSuggestionsLabel')}
                  options={baseUrlOptions}
                  onChange={handleBaseUrlChange}
                />
              </div>
            </div>
          ) : null}

          {!isBrowser ? (
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 py-3.5">
              <div className="min-w-0">
                <div className="text-xs font-medium text-[var(--mm-ink-strong)]">{t('admin.modelEndpointLabel')}</div>
                <p className="mt-0.5 text-[11px] text-[var(--mm-ink-muted)]">{t('admin.modelEndpointDesc')}</p>
              </div>
              <div className="w-full sm:w-80 shrink-0">
                <Input
                  type="url"
                  value={modelsEndpoint}
                  onChange={(e) => setModelsEndpoint(e.target.value)}
                  placeholder="http://127.0.0.1:3425/v1/codex/models"
                  className="font-mono"
                />
              </div>
            </div>
          ) : null}

          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 py-3.5">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-[var(--mm-ink-strong)]">
                <span>
                  {t('admin.modelDefaultLabel')} <span className="text-[var(--mm-danger-text)]">*</span>
                </span>
                {isBrowser ? (
                  <span
                    className={`rounded-full border px-2 py-0.5 text-[10px] font-medium leading-none ${
                      (provider === 'browser-ai' ? browserAiStatus === 'available' : localReady)
                        ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                        : 'border-[var(--mm-border)] bg-[var(--mm-surface-2)] text-[var(--mm-ink-muted)]'
                    }`}
                  >
                    {provider === 'browser-ai'
                      ? browserAiStatus === 'downloading'
                        ? t('agents.localLlmStatusDownloading', { percent: browserAiPercent ?? 0 })
                        : browserAiStatus === 'preparing'
                          ? t('agents.localLlmStatusPreparing')
                          : browserAiStatus === 'available'
                            ? t('agents.localLlmStatusReady')
                            : browserAiStatus === 'downloadable'
                              ? t('agents.browserAiStatusDownloadable')
                              : browserAiStatus === 'unavailable'
                                ? t('agents.browserAiStatusUnavailable')
                                : t('agents.browserAiStatusUnsupported')
                      : localStatus || (localReady ? t('agents.localLlmStatusReady') : t('agents.localLlmStatusIdle'))}
                  </span>
                ) : null}
              </div>
              <p className="mt-0.5 text-[11px] text-[var(--mm-ink-muted)]">
                {isBrowser ? (provider === 'browser-ai' ? t('agents.browserAiCardDesc') : t('agents.localLlmCardDesc')) : t('admin.modelDefaultDesc')}
              </p>
            </div>
            <div className="w-full sm:w-80 shrink-0">
              <Combobox
                value={defaultModel}
                ariaLabel={t('admin.modelDefaultLabel')}
                placeholder={isBrowser ? AGENT_PRESETS[provider].defaultModel : 'gpt-4o-mini'}
                suggestionsLabel={fetchingModels ? t('admin.modelFetching') : t('admin.modelDefaultLabel')}
                emptyText={fetchingModels ? t('admin.modelFetching') : t('admin.modelFetchEmpty')}
                refreshing={fetchingModels}
                refreshLabel={t('admin.modelFetchBtn')}
                createHintLabel={(val) => t('admin.modelUseCustomHint', { branch: val })}
                options={modelOptions}
                onChange={setDefaultModel}
                progressPercent={
                  isBrowser && (localBusy || (provider === 'browser-ai' && (browserAiStatus === 'downloading' || browserAiStatus === 'preparing')))
                    ? provider === 'browser-ai'
                      ? browserAiStatus === 'preparing'
                        ? 100
                        : (browserAiPercent ?? 0)
                      : (localProgress ?? 0)
                    : null
                }
                trailingSlot={
                  isBrowser ? (
                    !(provider === 'browser-ai' ? browserAiStatus === 'available' : localReady) ? (
                      <ComboboxActionButton
                        onClick={() => void handleInlineLocalDownload()}
                        disabled={localBusy || (provider === 'browser-ai' && browserAiStatus !== 'downloadable')}
                        icon={localBusy ? <LuLoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <LuDownload className="h-3.5 w-3.5" aria-hidden="true" />}
                        label={
                          localBusy
                            ? `${Math.round(provider === 'browser-ai' ? (browserAiPercent ?? 0) : (localProgress ?? 0))}%`
                            : provider === 'browser-ai'
                              ? t('agents.browserAiInitBtn')
                              : t('agents.localLlmDownloadBtn')
                        }
                      />
                    ) : null
                  ) : (
                    <ComboboxActionButton
                      onClick={() => void handleFetchModels()}
                      disabled={fetchingModels}
                      icon={fetchingModels ? <LuLoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <LuDownload className="h-3.5 w-3.5" aria-hidden="true" />}
                      label={t('admin.modelFetchBtn')}
                    />
                  )
                }
              />
            </div>
          </div>

          {provider === 'browser-local' ? (
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 py-3.5">
              <div className="min-w-0">
                <div className="text-xs font-medium text-[var(--mm-ink-strong)]">{t('agents.localLlmMirrorLabel')}</div>
                <p className="mt-0.5 text-[11px] text-[var(--mm-ink-muted)]">{t('agents.localLlmMirrorDesc')}</p>
              </div>
              <div className="w-full sm:w-80 shrink-0">
                <Combobox
                  value={localMirror}
                  ariaLabel={t('agents.localLlmMirrorLabel')}
                  placeholder="https://huggingface.co/"
                  options={LOCAL_MODEL_MIRROR_PRESETS.map((preset) => ({
                    value: preset.url,
                    label: preset.url,
                    badge: preset.badge,
                    badgeTone: 'neutral' as const,
                  }))}
                  onChange={(val) => {
                    setLocalMirror(val)
                    setLocalModelMirrorUrl(val)
                  }}
                  trailingSlot={
                    <ComboboxActionButton
                      onClick={() => void handleInlineLocalClear()}
                      disabled={localBusy}
                      ariaLabel={t('agents.localLlmClearBtn')}
                      icon={<LuTrash2 className="h-3.5 w-3.5" aria-hidden="true" />}
                      label={t('common.clear')}
                    />
                  }
                />
              </div>
            </div>
          ) : null}

          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 py-3.5">
            <div className="min-w-0">
              <div className="text-xs font-medium text-[var(--mm-ink-strong)]">{t('models.smallModelTitle')}</div>
              <p className="mt-0.5 text-[11px] text-[var(--mm-ink-muted)]">{t('models.smallModelDesc')}</p>
            </div>
            <div className="w-full sm:w-80 shrink-0 flex justify-start sm:justify-end">
              <Switch checked={isSmallModel} onChange={setIsSmallModel} ariaLabel={t('models.smallModelTitle')} />
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 py-3.5">
            <div className="min-w-0">
              <div className="text-xs font-medium text-[var(--mm-ink-strong)]">{t('models.systemPromptLabel')}</div>
              <p className="mt-0.5 text-[11px] text-[var(--mm-ink-muted)]">{t('models.systemPromptDesc')}</p>
            </div>
            <div className="w-full sm:w-80 shrink-0">
              <Select<SystemPromptPresetId> value={systemPromptId} ariaLabel={t('models.systemPromptLabel')} options={promptPresetOptions} onChange={setSystemPromptId} />
            </div>
          </div>

          {!isBrowser ? (
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 py-3.5">
              <div className="min-w-0">
                <label htmlFor="model-api-key" className="text-xs font-medium text-[var(--mm-ink-strong)]">
                  {t('admin.modelApiKeyLabel')}
                </label>
                <p className="mt-0.5 text-[11px] text-[var(--mm-ink-muted)]">
                  {!isCreate && initialChannel?.hasApiKey && !clearApiKey ? t('admin.modelApiKeyKeepHint') : t('admin.modelApiKeyDesc')}
                </p>
              </div>
              <div className="w-full sm:w-80 shrink-0">
                <SecretInput
                  id="model-api-key"
                  configured={!isCreate && Boolean(initialChannel?.hasApiKey) && !clearApiKey}
                  value={apiKey}
                  ariaLabel={t('admin.modelApiKeyLabel')}
                  clearLabel={t('admin.modelClearApiKey')}
                  placeholder="sk-..."
                  onChange={(val) => {
                    setApiKey(val)
                    if (val) setClearApiKey(false)
                  }}
                  onClear={() => {
                    setApiKey('')
                    if (!isCreate && initialChannel?.hasApiKey) {
                      setClearApiKey(true)
                    }
                  }}
                />
              </div>
            </div>
          ) : null}

          {!isBrowser ? (
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 py-3.5">
              <div className="min-w-0">
                <div className="text-xs font-medium text-[var(--mm-ink-strong)]">{t('admin.modelSyncKeyLabel')}</div>
                <p className="mt-0.5 text-[11px] text-[var(--mm-ink-muted)]">{t('admin.modelSyncKeyDesc')}</p>
              </div>
              <div className="w-full sm:w-80 shrink-0 flex justify-start sm:justify-end">
                <Switch checked={syncKey} onChange={setSyncKey} ariaLabel={t('admin.modelSyncKeyLabel')} />
              </div>
            </div>
          ) : null}

          <div className="flex items-center justify-between gap-2.5 pt-4">
            <Link
              href={basePath}
              className="box-border inline-flex h-9 items-center gap-1.5 rounded-md border border-[var(--mm-border)] bg-[var(--mm-surface-2)] px-3.5 text-xs font-medium text-[var(--mm-ink)] transition-colors hover:border-[var(--mm-border-hover)] hover:bg-[var(--mm-hover)]"
            >
              <LuArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t('admin.backToModels')}</span>
            </Link>

            <div className="flex items-center gap-2.5">
              {!isBrowser ? (
                <ConnectionTestButton
                  state={testState}
                  label={t('admin.modelTestBtn')}
                  waitingTooltip={t('admin.modelTesting')}
                  disabled={saving || missingRequired}
                  disabledReason={
                    saving ? t('admin.waitPending') : !baseUrl.trim() ? t('admin.modelBaseUrlRequired') : !defaultModel.trim() ? t('admin.modelDefaultRequired') : undefined
                  }
                  onClick={() => void handleTestConnection()}
                />
              ) : null}
              {!isCreate ? (
                <Button
                  variant="danger"
                  disabled={saving || testing}
                  disabledReason={saving || testing ? t('admin.waitPending') : undefined}
                  onClick={() => setConfirmDeleteOpen(true)}
                >
                  <LuTrash className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  {t('admin.deleteModel')}
                </Button>
              ) : null}
              <Button
                type="submit"
                disabled={saving || testing || missingRequired}
                disabledReason={
                  saving || testing
                    ? t('admin.waitPending')
                    : !baseUrl.trim()
                      ? t('admin.modelBaseUrlRequired')
                      : !defaultModel.trim()
                        ? t('admin.modelDefaultRequired')
                        : undefined
                }
              >
                {saving ? <LuLoaderCircle className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden="true" /> : <LuSave className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                <span>{saving ? t('admin.saving') : isCreate ? t('admin.modelCreateBtn') : t('admin.modelSaveBtn')}</span>
              </Button>
            </div>
          </div>
        </form>
      </section>

      {confirmDeleteOpen && initialChannel ? (
        <ConfirmDialog
          open
          title={t('admin.modelDeleteConfirmTitle')}
          message={`${initialChannel.name || initialChannel.defaultModel} — ${t('admin.modelDeleteConfirmDesc')}`}
          buttons={[
            { label: t('admin.cancel'), value: 'cancel' },
            { label: t('admin.deleteModel'), value: 'confirm', variant: 'primary' },
          ]}
          onClose={(value) => {
            setConfirmDeleteOpen(false)
            if (value === 'confirm') {
              void handleDelete()
            }
          }}
        />
      ) : null}
    </AdminPageFrame>
  )
}
