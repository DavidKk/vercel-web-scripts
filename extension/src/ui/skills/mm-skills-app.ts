/**
 * Extension Admin controller for Agent Skills (admin.html#agents/skills).
 * Manages remote Gist-synced Skills (*.skill.md), local drafts, and builtin read-only meta Skills.
 */

import { sendShellMessage } from '@ext/shared/messages'
import { autoLocalize, t } from '@shared/i18n'
import type { SkillDescriptor } from '@shared/skills/types'
import { showCustomConfirm } from '@shared/ui/confirm-dialog'

import { subscribeAdminViewActivated } from '../admin/mm-admin-view-lifecycle'
import { bindScrollIndicator } from '../mm-form-components/scroll-indicator'
import { hydrateMmIcons } from '../mm-icons'
import { showMmNotification } from '../mm-notification'
import { initMmTooltipDelegation } from '../shared/mm-tooltip'

const NEW_SKILL_TEMPLATE = `---
name: my-site-skill
description: Describe what this Skill helps the Agent do on matching pages.
version: 1.0.0
compactHint: Short summary injected into the In-Page Agent pill.
triggers:
  scope: page
  matches:
    - "*://example.com/*"
  keywords:
    - helper
  requiredTools: []
  scripts: []
  mcpServers: []
---

# Workflow

1. Prefer existing site-native WebMCP tools or \`vws.{scriptKey}.*\` script tools.
2. Check \`ext_scripts_list\` to see if related Web Scripts are installed and enabled.
3. Prototype quick changes via \`page_execute_script\`, then persist verified scripts with \`ext_scripts_upsert\`.
`

/**
 * Custom element managing Agent Skills inside extension Admin.
 */
export class MmSkillsApp extends HTMLElement {
  private bound = false
  private skills: SkillDescriptor[] = []
  private selectedId: string | null = null
  private isCreateMode = false
  private unsubscribeActivated: (() => void) | undefined
  private unsubscribeAutoLocalize: (() => void) | undefined

  connectedCallback(): void {
    if (!this.bound) {
      this.bound = true
      hydrateMmIcons(this)
      initMmTooltipDelegation(this)
      this.bindEvents()
      const listScroll = this.querySelector<HTMLElement>('[data-ref="skill-list-scroll"]')
      if (listScroll) bindScrollIndicator(listScroll)
      const detailScroll = this.querySelector<HTMLElement>('.mm-servers-detail-scroll')
      if (detailScroll) bindScrollIndicator(detailScroll)
    }

    this.unsubscribeAutoLocalize = autoLocalize(this)
    this.unsubscribeActivated = subscribeAdminViewActivated('agents', (route) => {
      if (route.subview === 'skills') {
        void this.reload()
      }
    })

    void this.reload()
  }

  disconnectedCallback(): void {
    this.unsubscribeActivated?.()
    this.unsubscribeActivated = undefined
    this.unsubscribeAutoLocalize?.()
    this.unsubscribeAutoLocalize = undefined
  }

  private bindEvents(): void {
    this.querySelector('[data-action="add-skill"]')?.addEventListener('click', () => {
      this.enterCreateMode()
    })

    this.querySelector('[data-action="sync-skills"]')?.addEventListener('click', () => {
      void this.syncFromServer()
    })

    this.querySelector('[data-action="save-skill-remote"]')?.addEventListener('click', () => {
      void this.saveCurrent('remote')
    })

    this.querySelector('[data-action="save-skill-local"]')?.addEventListener('click', () => {
      void this.saveCurrent('local')
    })

    this.querySelector('[data-action="delete-skill"]')?.addEventListener('click', () => {
      void this.deleteCurrent()
    })

    this.querySelector('[data-ref="skill-enabled"]')?.addEventListener('change', (e) => {
      const enabled = (e.target as HTMLInputElement).checked
      if (this.selectedId && !this.isCreateMode) {
        void this.toggleEnabled(this.selectedId, enabled)
      }
    })

    this.querySelector('[data-ref="skill-list"]')?.addEventListener('click', (e) => {
      const item = (e.target as HTMLElement).closest<HTMLElement>('[data-skill-id]')
      if (!item?.dataset.skillId) return
      this.isCreateMode = false
      this.selectedId = item.dataset.skillId
      this.renderList()
      void this.loadSelectedDetail()
    })
  }

  async reload(): Promise<void> {
    const res = await sendShellMessage({ type: 'AGENT_SKILLS_LIST' })
    if (!res.ok) {
      showMmNotification(res.error || t('agents.skillLoadFailedToast'), 'error')
      return
    }
    const payload = 'data' in res ? (res.data as { skills?: Array<Record<string, unknown>> } | undefined) : undefined
    const rows = Array.isArray(payload?.skills) ? payload.skills : []
    this.skills = rows.map((row) => ({
      id: String(row.id ?? ''),
      name: String(row.name ?? 'Untitled Skill'),
      description: String(row.description ?? ''),
      version: typeof row.version === 'string' ? row.version : undefined,
      enabled: row.enabled !== false,
      readOnly: row.readOnly === true,
      content: '',
      source: {
        type: (row.sourceType as SkillDescriptor['source']['type']) || 'remote',
        uri: String(
          row.sourceType === 'builtin' ? `builtin://${row.id}` : row.sourceType === 'local' ? `local://${row.id}` : `gist://${row.scriptKey ?? ''}/${row.filename ?? ''}`
        ),
        filename: typeof row.filename === 'string' ? row.filename : undefined,
        scriptKey: typeof row.scriptKey === 'string' ? row.scriptKey : undefined,
      },
      triggers: row.triggers as SkillDescriptor['triggers'],
    }))

    if (!this.selectedId && !this.isCreateMode && this.skills.length > 0) {
      this.selectedId = this.skills[0]!.id
    }
    this.renderList()
    if (!this.isCreateMode) {
      void this.loadSelectedDetail()
    }
  }

  private async loadSelectedDetail(): Promise<void> {
    const emptyPane = this.querySelector('[data-ref="skill-detail-empty"]')
    const formPane = this.querySelector('[data-ref="skill-detail-form"]')
    const detailBody = this.querySelector('[data-ref="skill-detail-body"]')
    if (!emptyPane || !formPane) return

    if (!this.selectedId) {
      emptyPane.classList.remove('hidden')
      formPane.classList.add('hidden')
      detailBody?.classList.add('is-empty')
      return
    }

    const res = await sendShellMessage({ type: 'AGENT_SKILLS_GET', details: { id: this.selectedId } })
    if (!res.ok || !('data' in res) || !res.data) {
      emptyPane.classList.remove('hidden')
      formPane.classList.add('hidden')
      detailBody?.classList.add('is-empty')
      return
    }

    const skill = res.data as SkillDescriptor
    emptyPane.classList.add('hidden')
    formPane.classList.remove('hidden')
    detailBody?.classList.remove('is-empty')

    const enabledEl = this.querySelector<HTMLInputElement>('[data-ref="skill-enabled"]')
    const filenameEl = this.querySelector<HTMLInputElement>('[data-ref="skill-filename"]')
    const uriEl = this.querySelector<HTMLInputElement>('[data-ref="skill-uri"]')
    const contentEl = this.querySelector<HTMLTextAreaElement>('[data-ref="skill-content"]')
    const metaEl = this.querySelector<HTMLElement>('[data-ref="skill-source-meta"]')
    const deleteBtn = this.querySelector<HTMLButtonElement>('[data-action="delete-skill"]')
    const saveRemoteBtn = this.querySelector<HTMLButtonElement>('[data-action="save-skill-remote"]')
    const saveLocalBtn = this.querySelector<HTMLButtonElement>('[data-action="save-skill-local"]')

    const readOnly = skill.readOnly === true
    if (enabledEl) enabledEl.checked = skill.enabled !== false
    if (filenameEl) {
      filenameEl.value = skill.source.filename || ''
      filenameEl.readOnly = readOnly || skill.source.type === 'local'
    }
    if (uriEl) uriEl.value = skill.source.uri
    if (contentEl) {
      contentEl.value = skill.content || ''
      contentEl.readOnly = readOnly
    }
    if (metaEl) metaEl.textContent = readOnly ? 'builtin · read-only' : skill.source.type
    if (deleteBtn) deleteBtn.disabled = readOnly
    if (saveRemoteBtn) saveRemoteBtn.disabled = readOnly
    if (saveLocalBtn) saveLocalBtn.disabled = readOnly
  }

  private enterCreateMode(): void {
    this.isCreateMode = true
    this.selectedId = null
    this.renderList()

    const emptyPane = this.querySelector('[data-ref="skill-detail-empty"]')
    const formPane = this.querySelector('[data-ref="skill-detail-form"]')
    const detailBody = this.querySelector('[data-ref="skill-detail-body"]')
    emptyPane?.classList.add('hidden')
    formPane?.classList.remove('hidden')
    detailBody?.classList.remove('is-empty')

    const enabledEl = this.querySelector<HTMLInputElement>('[data-ref="skill-enabled"]')
    const filenameEl = this.querySelector<HTMLInputElement>('[data-ref="skill-filename"]')
    const uriEl = this.querySelector<HTMLInputElement>('[data-ref="skill-uri"]')
    const contentEl = this.querySelector<HTMLTextAreaElement>('[data-ref="skill-content"]')
    const metaEl = this.querySelector<HTMLElement>('[data-ref="skill-source-meta"]')
    const deleteBtn = this.querySelector<HTMLButtonElement>('[data-action="delete-skill"]')
    const saveRemoteBtn = this.querySelector<HTMLButtonElement>('[data-action="save-skill-remote"]')
    const saveLocalBtn = this.querySelector<HTMLButtonElement>('[data-action="save-skill-local"]')

    if (enabledEl) enabledEl.checked = true
    if (filenameEl) {
      filenameEl.value = `site-helper-${Date.now().toString(36).slice(-4)}.skill.md`
      filenameEl.readOnly = false
    }
    if (uriEl) uriEl.value = '(new)'
    if (contentEl) {
      contentEl.value = NEW_SKILL_TEMPLATE
      contentEl.readOnly = false
    }
    if (metaEl) metaEl.textContent = 'new'
    if (deleteBtn) deleteBtn.disabled = true
    if (saveRemoteBtn) saveRemoteBtn.disabled = false
    if (saveLocalBtn) saveLocalBtn.disabled = false
  }

  private renderList(): void {
    const listEl = this.querySelector<HTMLUListElement>('[data-ref="skill-list"]')
    const emptyEl = this.querySelector<HTMLElement>('[data-ref="skill-list-empty"]')
    const scrollEl = this.querySelector<HTMLElement>('[data-ref="skill-list-scroll"]')
    if (!listEl) return

    listEl.replaceChildren()
    if (this.skills.length === 0) {
      listEl.classList.add('hidden')
      emptyEl?.classList.remove('hidden')
      scrollEl?.classList.add('is-empty')
      return
    }

    listEl.classList.remove('hidden')
    emptyEl?.classList.add('hidden')
    scrollEl?.classList.remove('is-empty')

    for (const skill of this.skills) {
      const isSelected = !this.isCreateMode && skill.id === this.selectedId
      const li = document.createElement('li')
      li.className = 'mm-options-service-row'
      li.dataset.skillId = skill.id

      const card = document.createElement('div')
      card.className = 'mm-options-service-card'
      card.setAttribute('role', 'option')
      card.dataset.skillId = skill.id
      card.setAttribute('aria-selected', String(isSelected))

      const body = document.createElement('button')
      body.type = 'button'
      body.className = 'mm-options-service-item-body'

      const label = document.createElement('span')
      label.className = 'mm-options-service-item-label'
      label.textContent = skill.name

      const meta = document.createElement('span')
      meta.className = 'mm-options-service-item-meta'
      meta.textContent = skill.description || skill.source.filename || skill.source.uri

      const badges = document.createElement('span')
      badges.className = 'mm-options-service-item-badges'

      const sourceBadge = document.createElement('span')
      sourceBadge.className = 'mm-options-service-badge'
      sourceBadge.textContent = skill.source.type
      badges.appendChild(sourceBadge)

      if (skill.enabled) {
        const activeBadge = document.createElement('span')
        activeBadge.className = 'mm-options-service-badge is-active'
        activeBadge.textContent = 'enabled'
        badges.appendChild(activeBadge)
      }

      body.append(label, meta, badges)
      card.appendChild(body)
      li.appendChild(card)
      listEl.appendChild(li)
    }
  }

  private async toggleEnabled(id: string, enabled: boolean): Promise<void> {
    const res = await sendShellMessage({ type: 'AGENT_SKILLS_TOGGLE', details: { id, enabled } })
    if (!res.ok) {
      showMmNotification(res.error || t('agents.skillToggleFailedToast'), 'error')
      return
    }
    const found = this.skills.find((s) => s.id === id)
    if (found) found.enabled = enabled
    this.renderList()
  }

  private async syncFromServer(): Promise<void> {
    const res = await sendShellMessage({ type: 'AGENT_SKILLS_SYNC' })
    if (!res.ok) {
      showMmNotification(res.error || t('agents.skillSyncFailedToast'), 'error')
      return
    }
    const data = 'data' in res ? (res.data as { syncedCount?: number; errors?: string[] } | undefined) : undefined
    if (data?.errors?.length) {
      showMmNotification(t('agents.skillSyncedWithWarningsToast', { count: data.syncedCount ?? 0, error: data.errors[0] }), 'info', 5000)
    } else {
      showMmNotification(t('agents.skillSyncedToast', { count: data?.syncedCount ?? 0 }), 'success')
    }
    await this.reload()
  }

  private async saveCurrent(target: 'remote' | 'local'): Promise<void> {
    const filename = this.querySelector<HTMLInputElement>('[data-ref="skill-filename"]')?.value.trim()
    const content = this.querySelector<HTMLTextAreaElement>('[data-ref="skill-content"]')?.value ?? ''
    const existing = this.skills.find((s) => s.id === this.selectedId)
    const id = this.isCreateMode ? undefined : existing?.id

    const res = await sendShellMessage({
      type: 'AGENT_SKILLS_UPSERT',
      details: {
        id,
        filename,
        scriptKey: existing?.source.scriptKey,
        content,
        target,
      },
    })
    if (!res.ok) {
      showMmNotification(res.error || t('agents.skillSaveFailedToast'), 'error', 5000)
      return
    }
    this.isCreateMode = false
    showMmNotification(t('agents.skillSavedToast'), 'success')
    await this.reload()
  }

  private async deleteCurrent(): Promise<void> {
    if (!this.selectedId || this.isCreateMode) return
    const existing = this.skills.find((s) => s.id === this.selectedId)
    if (!existing || existing.readOnly) return
    const confirmed = await showCustomConfirm({
      title: t('common.delete'),
      message: t('agents.skillDeleteConfirm', { name: existing.name }),
      confirmLabel: t('common.delete'),
      cancelLabel: t('common.cancel'),
      danger: true,
    })
    if (!confirmed) return

    const res = await sendShellMessage({
      type: 'AGENT_SKILLS_DELETE',
      details: {
        id: existing.id,
        scriptKey: existing.source.scriptKey,
        filename: existing.source.filename,
      },
    })
    if (!res.ok) {
      showMmNotification(res.error || t('agents.skillDeleteFailedToast'), 'error')
      return
    }
    this.selectedId = null
    showMmNotification(t('agents.skillDeletedToast'), 'success')
    await this.reload()
  }
}

export function defineMmSkillsApp(): void {
  if (!customElements.get('mm-skills-app')) {
    customElements.define('mm-skills-app', MmSkillsApp)
  }
}
