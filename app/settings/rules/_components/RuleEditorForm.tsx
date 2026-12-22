'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useRef, useState } from 'react'
import { LuArrowLeft, LuLoaderCircle, LuSave, LuTrash } from 'react-icons/lu'

import { AdminPageFrame } from '@/app/admin/_components/AdminPageFrame'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { useT } from '@/components/i18n/LocaleProvider'
import { useNotification } from '@/components/Notification'
import { Button, Input, Select } from '@/components/ui'
import { usePageWebMcp } from '@/initializer/webmcp'
import { inferRuleTargetType, type RuleConfig, type RuleTargetType } from '@/services/tampermonkey/types'

import { buildRuleEditorWebMcpTools, type RuleEditorWebMcpContext } from '../_webmcp/rulesWebMcpTools'

interface RuleEditorFormProps {
  mode: 'create' | 'edit'
  availableScripts: string[]
  availableSkills: string[]
  initialRule?: RuleConfig | null
  initialValues?: {
    wildcard?: string
    script?: string
    targetType?: RuleTargetType
  }
}

/**
 * Shared create/edit detail form for `/settings/rules/new` and `/settings/rules/[id]`.
 * Supports both `script` and `skill` (`*.skill.md`) targets so sites load only scoped Skills.
 */
export function RuleEditorForm({ mode, availableScripts, availableSkills, initialRule, initialValues }: RuleEditorFormProps) {
  const t = useT()
  const router = useRouter()
  const { error: notifyError, success: notifySuccess, warning: notifyWarning } = useNotification()
  const isCreate = mode === 'create'

  const initialTargetType: RuleTargetType = initialRule ? inferRuleTargetType(initialRule) : (initialValues?.targetType ?? 'script')
  const [targetType, setTargetType] = useState<RuleTargetType>(initialTargetType)
  const [wildcard, setWildcard] = useState(initialRule?.wildcard ?? initialValues?.wildcard ?? '')
  const [script, setScript] = useState(initialRule?.script ?? initialValues?.script ?? availableScripts[0] ?? '')
  const [saving, setSaving] = useState(false)
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false)

  const scriptOptions = Array.from(new Set([...availableScripts, ...(targetType === 'script' && script ? [script] : [])])).sort()
  const skillOptions = Array.from(new Set([...availableSkills, ...(targetType === 'skill' && script ? [script] : [])])).sort()
  const targetOptions = targetType === 'skill' ? skillOptions : scriptOptions

  const webMcpContextRef = useRef<RuleEditorWebMcpContext | null>(null)
  webMcpContextRef.current = {
    mode,
    ruleId: initialRule?.id ?? null,
    targetType,
    wildcard,
    script,
    availableScripts: scriptOptions,
    availableSkills: skillOptions,
    setTargetType: (next) => {
      setTargetType(next)
      const list = next === 'skill' ? skillOptions : scriptOptions
      if (!list.includes(script)) {
        setScript(list[0] ?? '')
      }
    },
    setWildcard,
    setScript,
    submit: () => submitRule(),
    deleteCurrent: () => deleteRuleNow(),
    navigateBack: () => router.push('/settings/rules'),
  }
  usePageWebMcp('settings-rules-editor', () => buildRuleEditorWebMcpTools(() => webMcpContextRef.current))

  if (!isCreate && !initialRule) {
    return (
      <AdminPageFrame titleKey="settings.ruleEditTitle" subtitleKey="settings.ruleEditSubtitle" backHref="/settings/rules">
        <section className="rounded-lg border border-[var(--mm-border)] bg-[var(--mm-surface)] p-6 space-y-4">
          <p className="text-sm text-[var(--mm-ink-muted)]">{t('settings.ruleNotFound')}</p>
          <Link
            href="/settings/rules"
            className="box-border inline-flex h-9 items-center gap-1.5 rounded-md border border-[var(--mm-border)] bg-[var(--mm-surface-2)] px-3.5 text-xs font-medium text-[var(--mm-ink)] transition-colors hover:border-[var(--mm-border-hover)] hover:bg-[var(--mm-hover)]"
          >
            <LuArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t('settings.backToRules')}</span>
          </Link>
        </section>
      </AdminPageFrame>
    )
  }

  function handleChangeTargetType(next: RuleTargetType) {
    setTargetType(next)
    const pool = next === 'skill' ? availableSkills : availableScripts
    if (!pool.includes(script)) {
      setScript(pool[0] ?? '')
    }
  }

  async function submitRule(): Promise<{ ok: boolean; message?: string }> {
    if (saving) return { ok: false, message: 'Save already in progress.' }
    const nextWildcard = wildcard.trim()
    const nextScript = script.trim()
    if (!nextWildcard || !nextScript) {
      const msg = t('settings.ruleIncompleteWarn')
      notifyWarning(msg)
      return { ok: false, message: msg }
    }
    setSaving(true)
    try {
      const res = await fetch('/api/settings/rules', {
        method: isCreate ? 'POST' : 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          isCreate ? { wildcard: nextWildcard, script: nextScript, targetType } : { id: initialRule!.id, wildcard: nextWildcard, script: nextScript, targetType }
        ),
      })
      const json = (await res.json().catch(() => null)) as { message?: string } | null
      if (!res.ok) {
        const msg = json?.message || `HTTP ${res.status}`
        notifyError(msg)
        return { ok: false, message: msg }
      }
      const msg = isCreate ? t('settings.ruleCreated') : t('settings.ruleUpdated')
      notifySuccess(msg)
      router.push('/settings/rules')
      router.refresh()
      return { ok: true, message: msg }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Network error'
      notifyError(msg)
      return { ok: false, message: msg }
    } finally {
      setSaving(false)
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    await submitRule()
  }

  async function deleteRuleNow(): Promise<{ ok: boolean; message?: string }> {
    if (!initialRule || saving) return { ok: false, message: 'Cannot delete right now.' }
    setSaving(true)
    try {
      const res = await fetch(`/api/settings/rules?id=${encodeURIComponent(initialRule.id)}`, { method: 'DELETE' })
      const json = (await res.json().catch(() => null)) as { message?: string } | null
      if (!res.ok) {
        const msg = json?.message || `HTTP ${res.status}`
        notifyError(msg)
        return { ok: false, message: msg }
      }
      const msg = t('settings.ruleDeleted')
      notifySuccess(msg)
      router.push('/settings/rules')
      router.refresh()
      return { ok: true, message: msg }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Network error'
      notifyError(msg)
      return { ok: false, message: msg }
    } finally {
      setSaving(false)
    }
  }

  async function handleDeleteConfirmed() {
    await deleteRuleNow()
  }

  const isSkill = targetType === 'skill'

  return (
    <AdminPageFrame
      titleKey={isCreate ? 'settings.ruleCreateTitle' : 'settings.ruleEditTitle'}
      subtitleKey={isCreate ? 'settings.ruleCreateSubtitle' : 'settings.ruleEditSubtitle'}
      backHref="/settings/rules"
    >
      <section className="rounded-lg border border-[var(--mm-border)] bg-[var(--mm-surface)] p-5">
        <form onSubmit={(e) => void handleSubmit(e)} className="divide-y divide-[var(--mm-border-subtle)]">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 py-3.5 first:pt-0">
            <div className="min-w-0">
              <div className="text-xs font-medium text-[var(--mm-ink-strong)]">{t('settings.ruleTargetTypeLabel')}</div>
              <p className="mt-0.5 text-[11px] text-[var(--mm-ink-muted)]">{t('settings.ruleTargetTypeDesc')}</p>
            </div>
            <div
              className="inline-flex h-9 shrink-0 items-center rounded-md border border-[var(--mm-border)] bg-[var(--mm-surface-2)] p-0.5"
              role="radiogroup"
              aria-label={t('settings.ruleTargetTypeLabel')}
            >
              {(['script', 'skill'] as const).map((kind) => {
                const active = targetType === kind
                return (
                  <button
                    key={kind}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => handleChangeTargetType(kind)}
                    className={`h-8 rounded px-3 text-xs font-medium transition-colors ${
                      active
                        ? kind === 'skill'
                          ? 'bg-[#8b5cf6]/20 text-[#7c3aed] dark:text-[#c4b5fd]'
                          : 'bg-[var(--mm-accent-soft)] text-[var(--mm-accent-text)]'
                        : 'text-[var(--mm-ink-muted)] hover:text-[var(--mm-ink-strong)]'
                    }`}
                  >
                    {kind === 'skill' ? t('settings.ruleTypeSkill') : t('settings.ruleTypeScript')}
                  </button>
                )
              })}
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 py-3.5">
            <div className="min-w-0">
              <label htmlFor="rule-wildcard" className="text-xs font-medium text-[var(--mm-ink-strong)]">
                {t('settings.rulePatternLabel')}
              </label>
              <p className="mt-0.5 text-[11px] text-[var(--mm-ink-muted)]">{t('settings.rulePatternDesc')}</p>
            </div>
            <div className="w-full sm:w-96 shrink-0">
              <Input
                id="rule-wildcard"
                type="text"
                value={wildcard}
                onChange={(e) => setWildcard(e.target.value)}
                placeholder={t('settings.rulePatternPlaceholder')}
                className="font-mono"
              />
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 py-3.5">
            <div className="min-w-0">
              <div className="text-xs font-medium text-[var(--mm-ink-strong)]">{isSkill ? t('settings.ruleSkillLabel') : t('settings.ruleScriptLabel')}</div>
              <p className="mt-0.5 text-[11px] text-[var(--mm-ink-muted)]">{isSkill ? t('settings.ruleSkillDesc') : t('settings.ruleScriptDesc')}</p>
            </div>
            <div className="w-full sm:w-96 shrink-0">
              <Select<string>
                value={script}
                ariaLabel={isSkill ? t('settings.ruleSkillLabel') : t('settings.ruleScriptLabel')}
                placeholder={isSkill ? t('settings.ruleSkillPlaceholder') : t('settings.ruleScriptPlaceholder')}
                searchable
                searchPlaceholder={isSkill ? t('settings.ruleSearchSkill') : t('settings.ruleSearchScript')}
                options={targetOptions.map((s) => ({ value: s, label: s }))}
                onChange={(val) => setScript(val)}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2.5 pt-4">
            <Link
              href="/settings/rules"
              className="box-border inline-flex h-9 items-center gap-1.5 rounded-md border border-[var(--mm-border)] bg-[var(--mm-surface-2)] px-3.5 text-xs font-medium text-[var(--mm-ink)] transition-colors hover:border-[var(--mm-border-hover)] hover:bg-[var(--mm-hover)]"
            >
              <LuArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t('settings.backToRules')}</span>
            </Link>

            <div className="flex items-center gap-2.5">
              {!isCreate ? (
                <Button type="button" variant="danger" disabled={saving} disabledReason={saving ? t('admin.waitPending') : undefined} onClick={() => setConfirmDeleteOpen(true)}>
                  <LuTrash className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  {t('settings.deleteRule')}
                </Button>
              ) : null}
              <Button
                type="submit"
                disabled={saving || !wildcard.trim() || !script.trim()}
                disabledReason={saving ? t('admin.saving') : !wildcard.trim() || !script.trim() ? t('settings.ruleIncompleteWarn') : undefined}
              >
                {saving ? <LuLoaderCircle className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden="true" /> : <LuSave className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                <span>{saving ? t('admin.saving') : isCreate ? t('settings.createRuleBtn') : t('settings.saveRuleBtn')}</span>
              </Button>
            </div>
          </div>
        </form>
      </section>

      {confirmDeleteOpen && initialRule ? (
        <ConfirmDialog
          open
          title={t('settings.ruleDeleteConfirmTitle')}
          message={`${initialRule.wildcard} → ${initialRule.script} — ${t('settings.ruleDeleteConfirmDesc')}`}
          buttons={[
            { label: t('admin.cancel'), value: 'cancel' },
            { label: t('settings.deleteRule'), value: 'confirm', variant: 'primary' },
          ]}
          onClose={(value) => {
            setConfirmDeleteOpen(false)
            if (value === 'confirm') {
              void handleDeleteConfirmed()
            }
          }}
        />
      ) : null}
    </AdminPageFrame>
  )
}
