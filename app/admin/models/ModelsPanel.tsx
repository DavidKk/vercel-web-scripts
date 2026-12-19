'use client'

import Link from 'next/link'
import { useState } from 'react'
import { LuCpu, LuKeyRound, LuPencil, LuPower, LuTrash } from 'react-icons/lu'

import { ConfirmDialog } from '@/components/ConfirmDialog'
import { useT } from '@/components/i18n/LocaleProvider'
import { useNotification } from '@/components/Notification'
import { Tooltip } from '@/components/Tooltip'
import { Button, CardList } from '@/components/ui'
import type { PublicAiChannel } from '@/services/turso/aiChannels'
import { AGENT_PRESETS } from '@/shared/agent/presets'

import { AdminPageFrame } from '../_components/AdminPageFrame'

interface ModelsPanelProps {
  initialChannels: PublicAiChannel[]
  basePath?: string
  apiBasePath?: string
}

/**
 * Server-managed AI model channels list card (`/admin/models`),
 * modeled after YGGIT AdminModelsPanel: top-right Add Channel button; row actions use icon + tooltip only.
 */
export function ModelsPanel({ initialChannels, basePath = '/admin/models', apiBasePath = '/api/admin/models' }: ModelsPanelProps) {
  const t = useT()
  const { error: notifyError, success: notifySuccess } = useNotification()
  const [channels, setChannels] = useState<PublicAiChannel[]>(initialChannels)
  const [query, setQuery] = useState('')
  const [busyId, setBusyId] = useState<string | null>(null)
  const [pendingDelete, setPendingDelete] = useState<PublicAiChannel | null>(null)

  const trimmedQuery = query.trim().toLowerCase()
  const filteredChannels = trimmedQuery ? channels.filter((ch) => `${ch.name} ${ch.provider} ${ch.defaultModel}`.toLowerCase().includes(trimmedQuery)) : channels

  async function refreshChannels() {
    const res = await fetch(apiBasePath, { cache: 'no-store' })
    const json = (await res.json().catch(() => null)) as { data?: { channels?: PublicAiChannel[] } } | null
    if (res.ok && Array.isArray(json?.data?.channels)) {
      setChannels(json.data.channels)
    }
  }

  async function handleToggleEnabled(channel: PublicAiChannel) {
    setBusyId(channel.id)
    try {
      const res = await fetch(`${apiBasePath}/${encodeURIComponent(channel.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: !channel.enabled }),
      })
      const json = (await res.json().catch(() => null)) as { message?: string } | null
      if (!res.ok) {
        notifyError(json?.message || `HTTP ${res.status}`)
        return
      }
      notifySuccess(json?.message || 'OK')
      await refreshChannels()
    } catch (err) {
      notifyError(err instanceof Error ? err.message : 'Network error')
    } finally {
      setBusyId(null)
    }
  }

  async function handleDeleteConfirmed(channel: PublicAiChannel) {
    setBusyId(channel.id)
    try {
      const res = await fetch(`${apiBasePath}/${encodeURIComponent(channel.id)}`, { method: 'DELETE' })
      const json = (await res.json().catch(() => null)) as { message?: string } | null
      if (!res.ok) {
        notifyError(json?.message || `HTTP ${res.status}`)
        return
      }
      notifySuccess(json?.message || 'Deleted')
      await refreshChannels()
    } catch (err) {
      notifyError(err instanceof Error ? err.message : 'Network error')
    } finally {
      setBusyId(null)
    }
  }

  return (
    <AdminPageFrame titleKey="admin.modelsTitle" subtitleKey="admin.modelsSubtitle">
      <CardList
        title={t('admin.modelsCardTitle')}
        description={t('admin.modelsCardDesc')}
        count={filteredChannels.length}
        searchValue={query}
        onSearchChange={setQuery}
        searchPlaceholder={t('common.search')}
        addAction={{ href: `${basePath}/new`, label: t('admin.addModelBtn') }}
        isEmpty={filteredChannels.length === 0}
        emptyTitle={trimmedQuery ? t('common.noData') : t('admin.modelsEmptyTitle')}
        emptyHint={trimmedQuery ? undefined : t('admin.modelsEmptyDesc')}
      >
        {filteredChannels.map((ch) => {
          const preset = AGENT_PRESETS[ch.provider]
          const busy = busyId === ch.id
          const toggleLabel = ch.enabled ? t('admin.disableModel') : t('admin.enableModel')

          return (
            <li key={ch.id} className="flex items-center justify-between gap-3 px-3 py-2.5 transition-colors hover:bg-[var(--mm-hover)]/50">
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[var(--mm-border)] bg-[var(--mm-surface)] text-[var(--mm-ink-muted)]">
                  <LuCpu className="h-4 w-4" aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Link
                      href={`${basePath}/${encodeURIComponent(ch.id)}`}
                      className="truncate text-xs font-semibold text-[var(--mm-ink-strong)] transition-colors hover:text-[var(--mm-accent-text)]"
                    >
                      {ch.name || ch.defaultModel}
                    </Link>
                    <span className="rounded bg-[var(--mm-accent-soft)] px-1.5 py-0.5 text-[10px] font-medium leading-none text-[var(--mm-accent-text)]">
                      {preset?.name || ch.provider}
                    </span>
                    {ch.isDeviceLocal ? (
                      <span className="rounded bg-[var(--mm-surface-2)] px-1.5 py-0.5 text-[10px] font-medium leading-none text-[var(--mm-ink-muted)]">
                        {t('admin.modelLocalBadge')}
                      </span>
                    ) : null}
                    {ch.hasApiKey ? (
                      <span
                        className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium leading-none"
                        style={{ backgroundColor: 'var(--mm-success-bg)', color: 'var(--mm-success-text)' }}
                      >
                        <LuKeyRound className="h-2.5 w-2.5" aria-hidden="true" />
                        {t('admin.modelApiKeySealedBadge')}
                      </span>
                    ) : null}
                    {!ch.enabled ? (
                      <span
                        className="rounded px-1.5 py-0.5 text-[10px] font-medium leading-none"
                        style={{ backgroundColor: 'var(--mm-warning-bg)', color: 'var(--mm-warning-text)' }}
                      >
                        {t('common.disabled')}
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-1 truncate font-mono text-[11px] text-[var(--mm-ink-muted)]">{ch.defaultModel}</p>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1">
                <Tooltip content={t('admin.editModel')} placement="top">
                  <Link
                    href={`${basePath}/${encodeURIComponent(ch.id)}`}
                    aria-label={t('admin.editModel')}
                    className="box-border inline-flex h-8 w-8 items-center justify-center rounded-md border border-transparent text-[var(--mm-ink-muted)] transition-colors hover:border-[var(--mm-border)] hover:bg-[var(--mm-hover)] hover:text-[var(--mm-ink-strong)]"
                  >
                    <LuPencil className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                </Tooltip>

                {!busy ? (
                  <Tooltip content={toggleLabel} placement="top">
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={toggleLabel}
                      className={`w-8 px-0 ${ch.enabled ? 'text-[var(--mm-success-text)]' : ''}`}
                      onClick={() => void handleToggleEnabled(ch)}
                    >
                      <LuPower className="h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                  </Tooltip>
                ) : (
                  <Button variant="ghost" size="sm" aria-label={toggleLabel} disabled disabledReason={t('admin.waitPending')} className="w-8 px-0">
                    <LuPower className="h-3.5 w-3.5" aria-hidden="true" />
                  </Button>
                )}

                {!busy ? (
                  <Tooltip content={t('admin.deleteModel')} placement="top">
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={t('admin.deleteModel')}
                      className="w-8 px-0 hover:text-[var(--mm-danger-text)]"
                      onClick={() => setPendingDelete(ch)}
                    >
                      <LuTrash className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    </Button>
                  </Tooltip>
                ) : (
                  <Button variant="ghost" size="sm" aria-label={t('admin.deleteModel')} disabled disabledReason={t('admin.waitPending')} className="w-8 px-0">
                    <LuTrash className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  </Button>
                )}
              </div>
            </li>
          )
        })}
      </CardList>

      {pendingDelete ? (
        <ConfirmDialog
          open
          title={t('admin.modelDeleteConfirmTitle')}
          message={`${pendingDelete.name || pendingDelete.defaultModel} — ${t('admin.modelDeleteConfirmDesc')}`}
          buttons={[
            { label: t('admin.cancel'), value: 'cancel' },
            { label: t('admin.deleteModel'), value: 'confirm', variant: 'primary' },
          ]}
          onClose={(value) => {
            const target = pendingDelete
            setPendingDelete(null)
            if (value === 'confirm') {
              void handleDeleteConfirmed(target)
            }
          }}
        />
      ) : null}
    </AdminPageFrame>
  )
}
