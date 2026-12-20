'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useMemo, useState } from 'react'
import { LuArrowLeft, LuLoaderCircle, LuSave, LuTrash } from 'react-icons/lu'

import { ConfirmDialog } from '@/components/ConfirmDialog'
import { useT } from '@/components/i18n/LocaleProvider'
import { useNotification } from '@/components/Notification'
import { Button, Combobox, ConnectionTestButton, type ConnectionTestState, Input, SecretInput, Select, Switch } from '@/components/ui'
import type { PublicAiChannel } from '@/services/turso/aiChannels'
import { AGENT_PRESETS, OPENAPI_ENDPOINT_SUGGESTIONS } from '@/shared/agent/presets'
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
  const [remoteModels, setRemoteModels] = useState<Array<{ id: string; name: string }>>([])
  const [fetchingModels, setFetchingModels] = useState(false)
  const [testState, setTestState] = useState<ConnectionTestState>('idle')
  const [saving, setSaving] = useState(false)
  const testing = testState === 'loading'
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false)

  const providerOptions = useMemo(
    () =>
      (Object.keys(AGENT_PRESETS) as AgentProviderType[]).map((key) => ({
        value: key,
        label: AGENT_PRESETS[key].name,
        badge: AGENT_PRESETS[key].isLocal ? t('admin.modelLocalBadge') : undefined,
        badgeTone: 'neutral' as const,
      })),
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

  const modelOptions = useMemo(() => {
    const seen = new Set<string>()
    const merged: Array<{ value: string; label: string; badge?: string; badgeTone?: 'success' | 'neutral' }> = []
    for (const m of remoteModels) {
      if (!m.id || seen.has(m.id)) continue
      seen.add(m.id)
      merged.push({ value: m.id, label: m.id })
    }
    return merged
  }, [remoteModels])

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
      setDefaultModel('')
      setRemoteModels([])
      setTestState('idle')
    }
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
    if (!baseUrl.trim()) {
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
        baseUrl: baseUrl.trim(),
        modelsEndpoint: modelsEndpoint.trim() || null,
        defaultModel: defaultModel.trim(),
        enabled,
        syncKey,
        ...(clearApiKey ? { clearApiKey: true } : apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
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

  const missingRequired = !baseUrl.trim() || !defaultModel.trim()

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

          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 py-3.5">
            <div className="min-w-0">
              <div className="text-xs font-medium text-[var(--mm-ink-strong)]">
                {t('admin.modelDefaultLabel')} <span className="text-[var(--mm-danger-text)]">*</span>
              </div>
              <p className="mt-0.5 text-[11px] text-[var(--mm-ink-muted)]">{t('admin.modelDefaultDesc')}</p>
            </div>
            <div className="w-full sm:w-80 shrink-0">
              <Combobox
                value={defaultModel}
                ariaLabel={t('admin.modelDefaultLabel')}
                placeholder="gpt-4o-mini"
                suggestionsLabel={fetchingModels ? t('admin.modelFetching') : t('admin.modelDefaultLabel')}
                emptyText={fetchingModels ? t('admin.modelFetching') : t('admin.modelFetchEmpty')}
                onRefresh={() => void handleFetchModels()}
                refreshing={fetchingModels}
                refreshLabel={t('admin.modelFetchBtn')}
                createHintLabel={(val) => t('admin.modelUseCustomHint', { branch: val })}
                options={modelOptions}
                onChange={setDefaultModel}
              />
            </div>
          </div>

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

          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 py-3.5">
            <div className="min-w-0">
              <div className="text-xs font-medium text-[var(--mm-ink-strong)]">{t('admin.modelSyncKeyLabel')}</div>
              <p className="mt-0.5 text-[11px] text-[var(--mm-ink-muted)]">{t('admin.modelSyncKeyDesc')}</p>
            </div>
            <div className="w-full sm:w-80 shrink-0 flex justify-start sm:justify-end">
              <Switch checked={syncKey} onChange={setSyncKey} ariaLabel={t('admin.modelSyncKeyLabel')} />
            </div>
          </div>

          <div className="flex items-center justify-between gap-2.5 pt-4">
            <Link
              href={basePath}
              className="box-border inline-flex h-9 items-center gap-1.5 rounded-md border border-[var(--mm-border)] bg-[var(--mm-surface-2)] px-3.5 text-xs font-medium text-[var(--mm-ink)] transition-colors hover:border-[var(--mm-border-hover)] hover:bg-[var(--mm-hover)]"
            >
              <LuArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t('admin.backToModels')}</span>
            </Link>

            <div className="flex items-center gap-2.5">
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
