'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useRef, useState } from 'react'
import { LuBookOpen, LuCode, LuPencil, LuTrash } from 'react-icons/lu'

import { AdminPageFrame } from '@/app/admin/_components/AdminPageFrame'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { useT } from '@/components/i18n/LocaleProvider'
import { useNotification } from '@/components/Notification'
import { Tooltip } from '@/components/Tooltip'
import { Button, CardList } from '@/components/ui'
import { usePageWebMcp } from '@/initializer/webmcp'
import { inferRuleTargetType, type RuleConfig } from '@/services/tampermonkey/types'

import { buildRulesListWebMcpTools, type RulesListWebMcpContext } from './_webmcp/rulesWebMcpTools'

interface RulesSettingsPanelProps {
  initialRules: RuleConfig[]
}

/**
 * Read-only URL matching rules list card (`/settings/rules`), matching `/settings/models` & `/settings/tokens`:
 * top-right Add Rule button links to `/settings/rules/new`; editing happens on `/settings/rules/[id]`;
 * deleting requires explicit secondary confirmation.
 */
export function RulesSettingsPanel({ initialRules }: RulesSettingsPanelProps) {
  const t = useT()
  const router = useRouter()
  const { error: notifyError, success: notifySuccess } = useNotification()
  const [rules, setRules] = useState<RuleConfig[]>(initialRules)
  const [query, setQuery] = useState('')
  const [busyId, setBusyId] = useState<string | null>(null)
  const [pendingDelete, setPendingDelete] = useState<RuleConfig | null>(null)

  const trimmedQuery = query.trim().toLowerCase()
  const filteredRules = trimmedQuery ? rules.filter((r) => `${r.wildcard} ${r.script} ${r.targetType ?? ''}`.toLowerCase().includes(trimmedQuery)) : rules

  const webMcpContextRef = useRef<RulesListWebMcpContext | null>(null)
  webMcpContextRef.current = {
    rules,
    setRules,
    navigate: (href) => router.push(href),
    notifySuccess,
    notifyError,
  }
  usePageWebMcp('settings-rules-list', () => buildRulesListWebMcpTools(() => webMcpContextRef.current))

  async function handleDeleteConfirmed(rule: RuleConfig) {
    setBusyId(rule.id)
    try {
      const res = await fetch(`/api/settings/rules?id=${encodeURIComponent(rule.id)}`, { method: 'DELETE' })
      const json = (await res.json().catch(() => null)) as { message?: string; data?: { rules?: RuleConfig[] } } | null
      if (!res.ok) {
        notifyError(json?.message || `HTTP ${res.status}`)
        return
      }
      if (Array.isArray(json?.data?.rules)) {
        setRules(json.data.rules)
      } else {
        setRules((prev) => prev.filter((r) => r.id !== rule.id))
      }
      notifySuccess(t('settings.ruleDeleted'))
    } catch (err) {
      notifyError(err instanceof Error ? err.message : 'Network error')
    } finally {
      setBusyId(null)
    }
  }

  return (
    <AdminPageFrame titleKey="settings.rulesTitle" subtitleKey="settings.rulesSubtitle">
      <CardList
        title={t('settings.rulesCardTitle')}
        description={t('settings.rulesCardDesc')}
        count={filteredRules.length}
        searchValue={query}
        onSearchChange={setQuery}
        searchPlaceholder={t('common.search')}
        addAction={{ href: '/settings/rules/new', label: t('settings.addRuleBtn') }}
        isEmpty={filteredRules.length === 0}
        emptyTitle={trimmedQuery ? t('common.noData') : t('settings.rulesEmptyTitle')}
        emptyHint={trimmedQuery ? undefined : t('settings.rulesEmptyDesc')}
      >
        {filteredRules.map((rule) => {
          const busy = busyId === rule.id
          const targetType = inferRuleTargetType(rule)
          const isSkill = targetType === 'skill'
          return (
            <li key={rule.id} className="flex items-center justify-between gap-3 px-3 py-2.5 transition-colors hover:bg-[var(--mm-hover)]/50">
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <span
                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[var(--mm-border)] bg-[var(--mm-surface)] ${
                    isSkill ? 'text-[#7c3aed] dark:text-[#c4b5fd]' : 'text-[var(--mm-accent-text)]'
                  }`}
                >
                  {isSkill ? <LuBookOpen className="h-4 w-4" aria-hidden="true" /> : <LuCode className="h-4 w-4" aria-hidden="true" />}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Link
                      href={`/settings/rules/${encodeURIComponent(rule.id)}`}
                      className="truncate font-mono text-xs font-semibold text-[var(--mm-ink-strong)] transition-colors hover:text-[var(--mm-accent-text)]"
                    >
                      {rule.wildcard}
                    </Link>
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-medium leading-none ${
                        isSkill ? 'bg-[#8b5cf6]/15 text-[#7c3aed] dark:text-[#c4b5fd]' : 'bg-[var(--mm-accent-soft)] text-[var(--mm-accent-text)]'
                      }`}
                    >
                      {isSkill ? t('settings.ruleTypeSkill') : t('settings.ruleTypeScript')}
                    </span>
                  </div>
                  <p className="mt-0.5 truncate font-mono text-[11px] text-[var(--mm-ink-muted)]">{rule.script}</p>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1">
                <Tooltip content={t('settings.editRule')} placement="top">
                  <Link
                    href={`/settings/rules/${encodeURIComponent(rule.id)}`}
                    aria-label={t('settings.editRule')}
                    className="box-border inline-flex h-8 w-8 items-center justify-center rounded-md border border-transparent text-[var(--mm-ink-muted)] transition-colors hover:border-[var(--mm-border)] hover:bg-[var(--mm-hover)] hover:text-[var(--mm-ink-strong)]"
                  >
                    <LuPencil className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                </Tooltip>

                {!busy ? (
                  <Tooltip content={t('settings.deleteRule')} placement="top">
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={t('settings.deleteRule')}
                      className="w-8 px-0 hover:text-[var(--mm-danger-text)]"
                      onClick={() => setPendingDelete(rule)}
                    >
                      <LuTrash className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    </Button>
                  </Tooltip>
                ) : (
                  <Button variant="ghost" size="sm" aria-label={t('settings.deleteRule')} disabled disabledReason={t('admin.waitPending')} className="w-8 px-0">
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
          title={t('settings.ruleDeleteConfirmTitle')}
          message={`${pendingDelete.wildcard} → ${pendingDelete.script} — ${t('settings.ruleDeleteConfirmDesc')}`}
          buttons={[
            { label: t('admin.cancel'), value: 'cancel' },
            { label: t('settings.deleteRule'), value: 'confirm', variant: 'primary' },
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
