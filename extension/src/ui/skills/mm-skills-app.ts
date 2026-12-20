/**
 * Extension Admin read-only viewer for Agent Skills (admin.html#agents/skills).
 * Editing lives exclusively on the server (single source of truth, aligned with #scripts);
 * the extension only lists, previews, syncs, and toggles Skills per device.
 */

import { sendShellMessage } from '@ext/shared/messages'
import { autoLocalize, t } from '@shared/i18n'
import { parseSkillMarkdown } from '@shared/skills/parser'
import type { SkillDescriptor } from '@shared/skills/types'

import { subscribeAdminViewActivated } from '../admin/mm-admin-view-lifecycle'
import { bindScrollIndicator } from '../mm-form-components/scroll-indicator'
import { hydrateMmIcons } from '../mm-icons'
import { showMmNotification } from '../mm-notification'
import { initMmTooltipDelegation } from '../shared/mm-tooltip'
import { renderAgentMarkdownToHtml } from '../sidepanel/agent-markdown'

/**
 * Custom element displaying server-managed and built-in Agent Skills inside extension Admin.
 */
export class MmSkillsApp extends HTMLElement {
  private bound = false
  private skills: SkillDescriptor[] = []
  private selectedId: string | null = null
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
    }

    this.unsubscribeAutoLocalize = autoLocalize(this)
    this.unsubscribeActivated = subscribeAdminViewActivated('scripts', (route) => {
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
    this.querySelector('[data-action="sync-skills"]')?.addEventListener('click', () => {
      void this.syncFromServer()
    })

    this.querySelector('[data-ref="skill-enabled"]')?.addEventListener('change', (e) => {
      const enabled = (e.target as HTMLInputElement).checked
      if (this.selectedId) {
        void this.toggleEnabled(this.selectedId, enabled)
      }
    })

    this.querySelector('[data-ref="skill-list"]')?.addEventListener('click', (e) => {
      const item = (e.target as HTMLElement).closest<HTMLElement>('[data-skill-id]')
      if (!item?.dataset.skillId) return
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
    // Show only custom / server-synced Skills here; built-in meta Skills run silently inside the Agent.
    this.skills = rows
      .filter((row) => row.sourceType !== 'builtin')
      .map((row) => ({
        id: String(row.id ?? ''),
        name: String(row.name ?? 'Untitled Skill'),
        description: String(row.description ?? ''),
        version: typeof row.version === 'string' ? row.version : undefined,
        enabled: row.enabled !== false,
        readOnly: true,
        content: '',
        source: {
          type: (row.sourceType as SkillDescriptor['source']['type']) || 'remote',
          uri: String(row.sourceType === 'local' ? `local://${row.id}` : `gist://${row.scriptKey ?? ''}/${row.filename ?? ''}`),
          filename: typeof row.filename === 'string' ? row.filename : undefined,
          scriptKey: typeof row.scriptKey === 'string' ? row.scriptKey : undefined,
        },
        triggers: row.triggers as SkillDescriptor['triggers'],
      }))

    if (this.skills.length === 0) {
      this.selectedId = null
    } else if (!this.selectedId || !this.skills.some((s) => s.id === this.selectedId)) {
      this.selectedId = this.skills[0]!.id
    }
    this.renderList()
    void this.loadSelectedDetail()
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

    const headingEl = this.querySelector<HTMLElement>('[data-ref="skill-heading"]')
    const enabledEl = this.querySelector<HTMLInputElement>('[data-ref="skill-enabled"]')
    const filenameEl = this.querySelector<HTMLInputElement>('[data-ref="skill-filename"]')
    const uriEl = this.querySelector<HTMLInputElement>('[data-ref="skill-uri"]')
    const previewEl = this.querySelector<HTMLElement>('[data-ref="skill-preview"]')
    const metaEl = this.querySelector<HTMLElement>('[data-ref="skill-source-meta"]')

    if (headingEl) headingEl.textContent = skill.name || 'Skill Metadata'
    if (enabledEl) enabledEl.checked = skill.enabled !== false
    if (filenameEl) filenameEl.value = skill.source.filename || '-'
    if (uriEl) uriEl.value = skill.source.uri
    if (previewEl) {
      const parsed = parseSkillMarkdown(skill.content || '')
      const markdownBody = parsed.body.trim()
      previewEl.innerHTML = markdownBody ? renderAgentMarkdownToHtml(markdownBody) : `<p class="text-mm-text-muted">-</p>`
    }
    if (metaEl) metaEl.textContent = `${skill.source.type} · read-only`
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
      const isSelected = skill.id === this.selectedId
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
        activeBadge.textContent = t('common.enabled')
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
}

export function defineMmSkillsApp(): void {
  if (!customElements.get('mm-skills-app')) {
    customElements.define('mm-skills-app', MmSkillsApp)
  }
}
