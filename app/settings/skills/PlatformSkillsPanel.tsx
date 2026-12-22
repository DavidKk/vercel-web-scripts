'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useRef, useState } from 'react'
import { LuBookOpen, LuPencil, LuPower, LuTrash } from 'react-icons/lu'

import { AdminPageFrame } from '@/app/admin/_components/AdminPageFrame'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { useT } from '@/components/i18n/LocaleProvider'
import { useNotification } from '@/components/Notification'
import { Tooltip } from '@/components/Tooltip'
import { Button, CardList } from '@/components/ui'
import { usePageWebMcp } from '@/initializer/webmcp'
import type { PlatformSkill } from '@/services/skills/platformSkills'

/**
 * Single-card Platform Skills list (`/settings/skills`).
 * Shows built-in presets and custom skills together, distinguished only by a badge.
 */
export function PlatformSkillsPanel({ initialSkills }: { initialSkills: PlatformSkill[] }) {
  const t = useT()
  const router = useRouter()
  const { error: notifyError, success: notifySuccess } = useNotification()
  const [skills, setSkills] = useState<PlatformSkill[]>(initialSkills)
  const [query, setQuery] = useState('')
  const [busyId, setBusyId] = useState<string | null>(null)
  const [pendingDelete, setPendingDelete] = useState<PlatformSkill | null>(null)

  const trimmedQuery = query.trim().toLowerCase()
  const filteredSkills = trimmedQuery ? skills.filter((s) => `${s.name} ${s.description} ${s.category}`.toLowerCase().includes(trimmedQuery)) : skills

  const webMcpRef = useRef<{
    skills: PlatformSkill[]
    setQuery: (q: string) => void
    toggle: (skill: PlatformSkill) => Promise<void>
    remove: (skill: PlatformSkill) => Promise<void>
    navigate: (href: string) => void
  } | null>(null)
  webMcpRef.current = {
    skills,
    setQuery,
    toggle: handleToggleEnabled,
    remove: handleDeleteConfirmed,
    navigate: (href) => router.push(href),
  }
  usePageWebMcp('settings-skills-list', () => [
    {
      name: 'mm_skills_list',
      description: 'List platform skills shown on /settings/skills.',
      annotations: { readOnlyHint: true },
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      execute() {
        const ctx = webMcpRef.current
        if (!ctx) return { ok: false, error: 'Skills page inactive.' }
        return {
          ok: true,
          count: ctx.skills.length,
          skills: ctx.skills.map((s) => ({ id: s.id, name: s.name, description: s.description, category: s.category, enabled: s.enabled, builtIn: s.builtIn })),
        }
      },
    },
    {
      name: 'mm_skills_search',
      description: 'Filter the platform skills list by search text.',
      inputSchema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'], additionalProperties: false },
      execute(raw) {
        const ctx = webMcpRef.current
        if (!ctx) return { ok: false, error: 'Skills page inactive.' }
        const next = typeof raw?.query === 'string' ? raw.query : ''
        ctx.setQuery(next)
        return { ok: true, query: next }
      },
    },
    {
      name: 'mm_skills_toggle',
      description: 'Toggle enabled state of a platform skill by id or name.',
      inputSchema: { type: 'object', properties: { idOrName: { type: 'string' } }, required: ['idOrName'], additionalProperties: false },
      async execute(raw) {
        const ctx = webMcpRef.current
        if (!ctx) return { ok: false, error: 'Skills page inactive.' }
        const key = typeof raw?.idOrName === 'string' ? raw.idOrName.trim() : ''
        const found = ctx.skills.find((s) => s.id === key || s.name === key)
        if (!found) return { ok: false, error: `Skill not found: ${key}` }
        await ctx.toggle(found)
        return { ok: true, id: found.id, enabled: !found.enabled }
      },
    },
    {
      name: 'mm_skills_navigate',
      description: 'Navigate to create a new skill or edit an existing skill by id.',
      inputSchema: { type: 'object', properties: { id: { type: 'string' } }, additionalProperties: false },
      execute(raw) {
        const ctx = webMcpRef.current
        if (!ctx) return { ok: false, error: 'Skills page inactive.' }
        const id = typeof raw?.id === 'string' && raw.id.trim() ? raw.id.trim() : ''
        const href = id ? `/settings/skills/${encodeURIComponent(id)}` : '/settings/skills/new'
        ctx.navigate(href)
        return { ok: true, href }
      },
    },
  ])

  async function handleToggleEnabled(skill: PlatformSkill) {
    setBusyId(skill.id)
    try {
      const res = await fetch('/api/settings/skills', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: skill.id, enabled: !skill.enabled }),
      })
      const json = (await res.json().catch(() => null)) as { message?: string; data?: { skills?: PlatformSkill[] } } | null
      if (!res.ok) {
        notifyError(json?.message || `HTTP ${res.status}`)
        return
      }
      if (Array.isArray(json?.data?.skills)) setSkills(json.data.skills)
      notifySuccess(t('settings.skillUpdated'))
    } catch (err) {
      notifyError(err instanceof Error ? err.message : 'Network error')
    } finally {
      setBusyId(null)
    }
  }

  async function handleDeleteConfirmed(skill: PlatformSkill) {
    setBusyId(skill.id)
    try {
      const res = await fetch(`/api/settings/skills?id=${encodeURIComponent(skill.id)}`, { method: 'DELETE' })
      const json = (await res.json().catch(() => null)) as { message?: string; data?: { skills?: PlatformSkill[] } } | null
      if (!res.ok) {
        notifyError(json?.message || `HTTP ${res.status}`)
        return
      }
      if (Array.isArray(json?.data?.skills)) setSkills(json.data.skills)
      notifySuccess(t('settings.skillDeleted'))
    } catch (err) {
      notifyError(err instanceof Error ? err.message : 'Network error')
    } finally {
      setBusyId(null)
    }
  }

  return (
    <AdminPageFrame titleKey="settings.skillsTitle" subtitleKey="settings.skillsSubtitle">
      <CardList
        title={t('settings.skillsTitle')}
        description={t('settings.skillsSubtitle')}
        count={filteredSkills.length}
        searchValue={query}
        onSearchChange={setQuery}
        searchPlaceholder={t('common.search')}
        addAction={{ href: '/settings/skills/new', label: t('settings.addSkillBtn') }}
        isEmpty={filteredSkills.length === 0}
        emptyTitle={trimmedQuery ? t('common.noData') : t('settings.skillsCustomEmptyTitle')}
        emptyHint={trimmedQuery ? undefined : t('settings.skillsCustomEmptyDesc')}
      >
        {filteredSkills.map((skill) => {
          const busy = busyId === skill.id
          const toggleLabel = skill.enabled ? t('settings.skillDisable') : t('settings.skillEnable')
          return (
            <li key={skill.id} className="flex items-center justify-between gap-3 px-3 py-2.5 transition-colors hover:bg-[var(--mm-hover)]/50">
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <span
                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[var(--mm-border)] bg-[var(--mm-surface)] ${
                    skill.builtIn ? 'text-[var(--mm-accent-text)]' : 'text-[var(--mm-ink-muted)]'
                  }`}
                >
                  <LuBookOpen className="h-4 w-4" aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Link
                      href={`/settings/skills/${encodeURIComponent(skill.id)}`}
                      className="truncate text-xs font-semibold text-[var(--mm-ink-strong)] transition-colors hover:text-[var(--mm-accent-text)]"
                    >
                      {skill.name}
                    </Link>
                    {skill.builtIn ? (
                      <span className="rounded bg-[var(--mm-accent-soft)] px-1.5 py-0.5 text-[10px] font-medium leading-none text-[var(--mm-accent-text)]">
                        {t('settings.skillBuiltInBadge')}
                      </span>
                    ) : (
                      <span className="rounded bg-[var(--mm-surface-2)] px-1.5 py-0.5 text-[10px] font-medium leading-none text-[var(--mm-ink-muted)]">
                        {t('settings.skillCustomBadge')}
                      </span>
                    )}
                    <span className="rounded bg-[var(--mm-surface-2)] px-1.5 py-0.5 text-[10px] font-mono leading-none text-[var(--mm-ink-muted)]">{skill.category}</span>
                    {!skill.enabled ? (
                      <span
                        className="rounded px-1.5 py-0.5 text-[10px] font-medium leading-none"
                        style={{ backgroundColor: 'var(--mm-warning-bg)', color: 'var(--mm-warning-text)' }}
                      >
                        {t('common.disabled')}
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-0.5 truncate text-[11px] text-[var(--mm-ink-muted)]">{skill.description || skill.sourceLabel}</p>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1">
                <Tooltip content={t('settings.skillEdit')} placement="top">
                  <Link
                    href={`/settings/skills/${encodeURIComponent(skill.id)}`}
                    aria-label={t('settings.skillEdit')}
                    className="box-border inline-flex h-8 w-8 items-center justify-center rounded-md border border-transparent text-[var(--mm-ink-muted)] transition-colors hover:border-[var(--mm-border)] hover:bg-[var(--mm-hover)] hover:text-[var(--mm-ink-strong)]"
                  >
                    <LuPencil className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  </Link>
                </Tooltip>
                {!busy ? (
                  <Tooltip content={toggleLabel} placement="top">
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={toggleLabel}
                      className={`w-8 px-0 ${skill.enabled ? 'text-[var(--mm-success-text)]' : ''}`}
                      onClick={() => void handleToggleEnabled(skill)}
                    >
                      <LuPower className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    </Button>
                  </Tooltip>
                ) : (
                  <Button variant="ghost" size="sm" aria-label={toggleLabel} disabled disabledReason={t('admin.waitPending')} className="w-8 px-0">
                    <LuPower className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  </Button>
                )}
                {!skill.builtIn ? (
                  !busy ? (
                    <Tooltip content={t('settings.skillDelete')} placement="top">
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={t('settings.skillDelete')}
                        className="w-8 px-0 hover:text-[var(--mm-danger-text)]"
                        onClick={() => setPendingDelete(skill)}
                      >
                        <LuTrash className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      </Button>
                    </Tooltip>
                  ) : (
                    <Button variant="ghost" size="sm" aria-label={t('settings.skillDelete')} disabled disabledReason={t('admin.waitPending')} className="w-8 px-0">
                      <LuTrash className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    </Button>
                  )
                ) : null}
              </div>
            </li>
          )
        })}
      </CardList>

      {pendingDelete ? (
        <ConfirmDialog
          open
          title={t('settings.skillDeleteConfirmTitle')}
          message={`${pendingDelete.name} — ${t('settings.skillDeleteConfirmDesc')}`}
          buttons={[
            { label: t('admin.cancel'), value: 'cancel' },
            { label: t('settings.skillDelete'), value: 'confirm', variant: 'primary' },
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
