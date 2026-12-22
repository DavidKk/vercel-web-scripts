'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { LuArrowLeft, LuLoaderCircle, LuSave, LuTrash } from 'react-icons/lu'

import { AdminPageFrame } from '@/app/admin/_components/AdminPageFrame'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { useT } from '@/components/i18n/LocaleProvider'
import { useNotification } from '@/components/Notification'
import { Button, Input, MarkdownComposer, Select, Switch } from '@/components/ui'
import type { PlatformSkill, PlatformSkillCategory } from '@/services/skills/platformSkills'

const CATEGORY_OPTIONS: Array<{ value: PlatformSkillCategory; label: string }> = [
  { value: 'authoring', label: 'authoring' },
  { value: 'scripts', label: 'scripts' },
  { value: 'ui', label: 'ui' },
  { value: 'extension', label: 'extension' },
  { value: 'service', label: 'service' },
  { value: 'custom', label: 'custom' },
]

interface PlatformSkillEditorFormProps {
  mode: 'create' | 'edit'
  initialSkill?: PlatformSkill | null
}

/**
 * Shared create/edit form for `/settings/skills/new` and `/settings/skills/[id]`.
 * Both built-in presets (persisted as overrides) and custom skills are editable.
 * Nothing is saved until the user explicitly clicks Save / Create.
 */
export function PlatformSkillEditorForm({ mode, initialSkill }: PlatformSkillEditorFormProps) {
  const t = useT()
  const router = useRouter()
  const { error: notifyError, success: notifySuccess, warning: notifyWarning } = useNotification()
  const isCreate = mode === 'create'
  const isBuiltIn = Boolean(!isCreate && initialSkill?.builtIn)
  const isReadOnly = false

  const [name, setName] = useState(initialSkill?.name ?? '')
  const [description, setDescription] = useState(initialSkill?.description ?? '')
  const [category, setCategory] = useState<PlatformSkillCategory>(initialSkill?.category ?? 'service')
  const [content, setContent] = useState(initialSkill?.content ?? '')
  const [enabled, setEnabled] = useState(initialSkill?.enabled ?? true)
  const [saving, setSaving] = useState(false)
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false)

  if (!isCreate && !initialSkill) {
    return (
      <AdminPageFrame titleKey="settings.skillEditTitle" subtitleKey="settings.skillEditSubtitle" backHref="/settings/skills">
        <section className="rounded-lg border border-[var(--mm-border)] bg-[var(--mm-surface)] p-6 space-y-4">
          <p className="text-sm text-[var(--mm-ink-muted)]">{t('settings.skillNotFound')}</p>
          <Link
            href="/settings/skills"
            className="box-border inline-flex h-9 items-center gap-1.5 rounded-md border border-[var(--mm-border)] bg-[var(--mm-surface-2)] px-3.5 text-xs font-medium text-[var(--mm-ink)] transition-colors hover:border-[var(--mm-border-hover)] hover:bg-[var(--mm-hover)]"
          >
            <LuArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t('settings.backToSkills')}</span>
          </Link>
        </section>
      </AdminPageFrame>
    )
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (isReadOnly || saving) return
    if (!name.trim() || !content.trim()) {
      notifyWarning(t('settings.skillIncompleteWarn'))
      return
    }
    setSaving(true)
    try {
      const res = await fetch('/api/settings/skills', {
        method: isCreate ? 'POST' : 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          isCreate
            ? { name: name.trim(), description: description.trim(), category, content, enabled }
            : { id: initialSkill!.id, name: name.trim(), description: description.trim(), category, content, enabled }
        ),
      })
      const json = (await res.json().catch(() => null)) as { message?: string } | null
      if (!res.ok) {
        notifyError(json?.message || `HTTP ${res.status}`)
        return
      }
      notifySuccess(isCreate ? t('settings.skillCreated') : t('settings.skillUpdated'))
      router.push('/settings/skills')
      router.refresh()
    } catch (err) {
      notifyError(err instanceof Error ? err.message : 'Network error')
    } finally {
      setSaving(false)
    }
  }

  async function handleDeleteConfirmed() {
    if (!initialSkill || isBuiltIn || saving) return
    setSaving(true)
    try {
      const res = await fetch(`/api/settings/skills?id=${encodeURIComponent(initialSkill.id)}`, { method: 'DELETE' })
      const json = (await res.json().catch(() => null)) as { message?: string } | null
      if (!res.ok) {
        notifyError(json?.message || `HTTP ${res.status}`)
        return
      }
      notifySuccess(t('settings.skillDeleted'))
      router.push('/settings/skills')
      router.refresh()
    } catch (err) {
      notifyError(err instanceof Error ? err.message : 'Network error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <AdminPageFrame
      titleKey={isCreate ? 'settings.skillCreateTitle' : 'settings.skillEditTitle'}
      subtitleKey={isCreate ? 'settings.skillCreateSubtitle' : 'settings.skillEditSubtitle'}
      backHref="/settings/skills"
    >
      <section className="rounded-lg border border-[var(--mm-border)] bg-[var(--mm-surface)] p-5">
        <form onSubmit={(e) => void handleSubmit(e)} className="divide-y divide-[var(--mm-border-subtle)]">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 py-3.5 first:pt-0">
            <div className="min-w-0">
              <label htmlFor="skill-name" className="text-xs font-medium text-[var(--mm-ink-strong)]">
                {t('settings.skillNameLabel')}
              </label>
              <p className="mt-0.5 text-[11px] text-[var(--mm-ink-muted)]">{t('settings.skillNameDesc')}</p>
            </div>
            <div className="w-full sm:w-96 shrink-0">
              <Input id="skill-name" type="text" readOnly={isReadOnly} value={name} onChange={(e) => setName(e.target.value)} placeholder={t('settings.skillNamePlaceholder')} />
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 py-3.5">
            <div className="min-w-0">
              <label htmlFor="skill-desc" className="text-xs font-medium text-[var(--mm-ink-strong)]">
                {t('settings.skillDescLabel')}
              </label>
              <p className="mt-0.5 text-[11px] text-[var(--mm-ink-muted)]">{t('settings.skillDescFieldDesc')}</p>
            </div>
            <div className="w-full sm:w-96 shrink-0">
              <Input
                id="skill-desc"
                type="text"
                readOnly={isReadOnly}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={t('settings.skillDescPlaceholder')}
              />
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 py-3.5">
            <div className="min-w-0">
              <div className="text-xs font-medium text-[var(--mm-ink-strong)]">{t('settings.skillCategoryLabel')}</div>
              <p className="mt-0.5 text-[11px] text-[var(--mm-ink-muted)]">{t('settings.skillCategoryDesc')}</p>
            </div>
            <div className="w-full sm:w-96 shrink-0">
              <Select<PlatformSkillCategory>
                value={category}
                ariaLabel={t('settings.skillCategoryLabel')}
                disabled={isReadOnly}
                disabledReason={isReadOnly ? t('settings.skillsPresetsDesc') : undefined}
                options={CATEGORY_OPTIONS}
                onChange={(val) => setCategory(val)}
              />
            </div>
          </div>

          {!isReadOnly ? (
            <div className="flex items-center justify-between gap-3 py-3.5">
              <div className="min-w-0">
                <div className="text-xs font-medium text-[var(--mm-ink-strong)]">{t('settings.skillEnabledLabel')}</div>
                <p className="mt-0.5 text-[11px] text-[var(--mm-ink-muted)]">{t('settings.skillEnabledDesc')}</p>
              </div>
              <Switch checked={enabled} onChange={setEnabled} ariaLabel={t('settings.skillEnabledLabel')} />
            </div>
          ) : null}

          <div className="py-3.5 space-y-2">
            <div>
              <label htmlFor="skill-content" className="block text-xs font-medium text-[var(--mm-ink-strong)]">
                {t('settings.skillContentLabel')}
              </label>
              <p className="mt-0.5 text-[11px] text-[var(--mm-ink-muted)]">{t('settings.skillContentDesc')}</p>
            </div>
            <MarkdownComposer
              id="skill-content"
              editorLabel={name.trim() ? `${name.trim()}.md` : 'SKILL.md'}
              value={content}
              onChange={setContent}
              readOnly={isReadOnly}
              placeholder={t('settings.skillContentPlaceholder')}
              minHeight={360}
              maxHeight={600}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2.5 pt-4">
            <Link
              href="/settings/skills"
              className="box-border inline-flex h-9 items-center gap-1.5 rounded-md border border-[var(--mm-border)] bg-[var(--mm-surface-2)] px-3.5 text-xs font-medium text-[var(--mm-ink)] transition-colors hover:border-[var(--mm-border-hover)] hover:bg-[var(--mm-hover)]"
            >
              <LuArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t('settings.backToSkills')}</span>
            </Link>

            <div className="flex items-center gap-2.5">
              {!isCreate && !isBuiltIn ? (
                <Button type="button" variant="danger" disabled={saving} disabledReason={saving ? t('admin.waitPending') : undefined} onClick={() => setConfirmDeleteOpen(true)}>
                  <LuTrash className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  {t('settings.skillDelete')}
                </Button>
              ) : null}
              <Button
                type="submit"
                disabled={saving || !name.trim() || !content.trim()}
                disabledReason={saving ? t('admin.saving') : !name.trim() || !content.trim() ? t('settings.skillIncompleteWarn') : undefined}
              >
                {saving ? <LuLoaderCircle className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden="true" /> : <LuSave className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                <span>{saving ? t('admin.saving') : isCreate ? t('settings.skillCreateBtn') : t('settings.skillSaveBtn')}</span>
              </Button>
            </div>
          </div>
        </form>
      </section>

      {confirmDeleteOpen && initialSkill ? (
        <ConfirmDialog
          open
          title={t('settings.skillDeleteConfirmTitle')}
          message={`${initialSkill.name} — ${t('settings.skillDeleteConfirmDesc')}`}
          buttons={[
            { label: t('admin.cancel'), value: 'cancel' },
            { label: t('settings.skillDelete'), value: 'confirm', variant: 'primary' },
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
