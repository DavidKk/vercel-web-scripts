/**
 * Shared `/` slash-skill autocomplete popup controller for `<magky-agent-drawer>` and `mm-sidepanel-app`.
 * Uses Tailwind/CSS semantic tokens (`--mm-*`) and zero inline `<style>` tags so it works inside
 * both Shadow DOM and extension documents.
 */

import { setSafeInnerHtml } from '@shared/dom/safe-html'
import { filterSlashSkillCandidates, type SlashSkillCandidate } from '@shared/skills/slash-command'

export interface SidebarSlashMenuOptions {
  /** Composer shell container (`.mm-sidepanel-composer-shell`) positioned relatively. */
  container: HTMLElement
  /** Prompt textarea (`[data-ref="chat-input"]`). */
  input: HTMLTextAreaElement
  /** Async loader returning all available manual skill candidates. */
  loadSkills: () => Promise<SlashSkillCandidate[]>
  /** Optional callback fired whenever input value is mutated by menu completion. */
  onInputChanged?: () => void
  /** Optional callback fired when user selects a skill and chooses immediate run. */
  onSubmitSkill?: (skill: SlashSkillCandidate) => void
}

function escapeHtml(raw: string): string {
  return raw.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

/**
 * Floating `/` skill autocomplete menu attached above a sidebar chat composer.
 */
export class SidebarSlashMenuController {
  private readonly container: HTMLElement
  private readonly input: HTMLTextAreaElement
  private readonly loadSkillsFn: () => Promise<SlashSkillCandidate[]>
  private readonly onInputChanged?: () => void
  private readonly onSubmitSkill?: (skill: SlashSkillCandidate) => void
  private readonly menuEl: HTMLElement
  private skills: SlashSkillCandidate[] = []
  private filtered: SlashSkillCandidate[] = []
  private selectedIndex = 0
  private isOpen = false
  private loadedAt = 0
  private fetchInFlight: Promise<void> | null = null

  constructor(options: SidebarSlashMenuOptions) {
    this.container = options.container
    this.input = options.input
    this.loadSkillsFn = options.loadSkills
    this.onInputChanged = options.onInputChanged
    this.onSubmitSkill = options.onSubmitSkill

    this.container.style.position = 'relative'
    const menu = document.createElement('div')
    menu.className = 'mm-sidepanel-slash-menu'
    menu.setAttribute('role', 'listbox')
    menu.hidden = true
    Object.assign(menu.style, {
      position: 'absolute',
      left: '6px',
      right: '6px',
      bottom: 'calc(100% + 6px)',
      maxHeight: '220px',
      overflowY: 'auto',
      zIndex: '65',
      borderRadius: '10px',
      padding: '4px',
      background: 'var(--mm-surface, #ffffff)',
      border: '1px solid var(--mm-border, rgba(148,163,184,0.3))',
      boxShadow: '0 10px 28px rgba(15, 23, 42, 0.16)',
    })
    this.container.appendChild(menu)
    this.menuEl = menu

    this.menuEl.addEventListener('mousedown', (e) => {
      // Prevent textarea blur before click fires
      e.preventDefault()
    })
    this.menuEl.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-slash-idx]')
      if (!btn) return
      const idx = Number(btn.dataset.slashIdx)
      if (Number.isInteger(idx) && idx >= 0 && idx < this.filtered.length) {
        this.applySelection(idx, false)
      }
    })

    this.input.addEventListener('input', () => {
      this.syncFromInput()
    })
    this.input.addEventListener(
      'keydown',
      (e: KeyboardEvent) => {
        if (!this.isOpen || this.filtered.length === 0) return
        if (e.key === 'ArrowDown') {
          e.preventDefault()
          e.stopPropagation()
          this.selectedIndex = (this.selectedIndex + 1) % this.filtered.length
          this.render()
        } else if (e.key === 'ArrowUp') {
          e.preventDefault()
          e.stopPropagation()
          this.selectedIndex = (this.selectedIndex - 1 + this.filtered.length) % this.filtered.length
          this.render()
        } else if (e.key === 'Tab') {
          e.preventDefault()
          e.stopPropagation()
          this.applySelection(this.selectedIndex, false)
        } else if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
          const picked = this.filtered[this.selectedIndex]
          if (!picked) return
          const trimmed = this.input.value.trim()
          const exactToken = `/${picked.name}`.toLowerCase()
          e.preventDefault()
          e.stopPropagation()
          if (trimmed.toLowerCase() === exactToken && this.onSubmitSkill) {
            this.close()
            this.onSubmitSkill(picked)
          } else {
            this.applySelection(this.selectedIndex, Boolean(this.onSubmitSkill))
          }
        } else if (e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          this.close()
        }
      },
      true
    )
  }

  /**
   * Return currently cached skills list (refreshing first if empty).
   * @returns Available skill candidates
   */
  async getSkills(): Promise<SlashSkillCandidate[]> {
    if (this.skills.length === 0 || Date.now() - this.loadedAt > 30_000) {
      await this.ensureLoaded(true)
    }
    return this.skills
  }

  /**
   * Hide the `/` autocomplete popup.
   */
  close(): void {
    this.isOpen = false
    this.menuEl.hidden = true
  }

  private async ensureLoaded(force = false): Promise<void> {
    const stale = Date.now() - this.loadedAt > 20_000
    if ((!force && this.loadedAt > 0 && !stale) || this.fetchInFlight) {
      if (this.fetchInFlight) await this.fetchInFlight
      return
    }
    this.fetchInFlight = this.loadSkillsFn()
      .then((items) => {
        this.skills = items
        this.loadedAt = Date.now()
        if (this.input.value.trimStart().startsWith('/')) {
          this.updateFilteredList()
        }
      })
      .catch(() => {
        // Keep existing cached items
      })
      .finally(() => {
        this.fetchInFlight = null
      })
    await this.fetchInFlight
  }

  private syncFromInput(): void {
    const raw = this.input.value
    const trimmedStart = raw.trimStart()
    // Open autocomplete while typing the leading `/skill-token` (before space + extra args)
    if (!trimmedStart.startsWith('/') || /\s/.test(trimmedStart.slice(1))) {
      this.close()
      return
    }
    void this.ensureLoaded()
    this.updateFilteredList()
  }

  private updateFilteredList(): void {
    const trimmedStart = this.input.value.trimStart()
    if (!trimmedStart.startsWith('/') || /\s/.test(trimmedStart.slice(1))) {
      this.close()
      return
    }
    const query = trimmedStart.slice(1)
    this.filtered = filterSlashSkillCandidates(this.skills, query).slice(0, 12)
    if (this.filtered.length === 0) {
      this.close()
      return
    }
    if (this.selectedIndex >= this.filtered.length) {
      this.selectedIndex = 0
    }
    this.isOpen = true
    this.menuEl.hidden = false
    this.render()
  }

  private applySelection(index: number, submitImmediately: boolean): void {
    const picked = this.filtered[index]
    if (!picked) return
    this.close()
    if (submitImmediately && this.onSubmitSkill) {
      this.input.value = `/${picked.name}`
      this.onInputChanged?.()
      this.onSubmitSkill(picked)
      return
    }
    this.input.value = `/${picked.name} `
    this.onInputChanged?.()
    this.input.focus()
    const len = this.input.value.length
    this.input.setSelectionRange?.(len, len)
  }

  private render(): void {
    const rows = this.filtered
      .map((item, idx) => {
        const active = idx === this.selectedIndex
        const bg = active ? 'var(--mm-accent-soft, rgba(59,130,246,0.12))' : 'transparent'
        const badge = item.sourceType && item.sourceType !== 'builtin' ? 'Skill' : 'Built-in'
        return `
          <button
            type="button"
            role="option"
            aria-selected="${active ? 'true' : 'false'}"
            data-slash-idx="${idx}"
            style="display:flex;width:100%;flex-direction:column;align-items:flex-start;gap:2px;padding:6px 8px;border:0;border-radius:7px;background:${bg};color:var(--mm-ink,#0f172a);text-align:left;cursor:pointer;"
          >
            <span style="display:flex;width:100%;align-items:center;justify-content:space-between;gap:6px;font-size:12px;font-weight:600;">
              <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">/${escapeHtml(item.name)}</span>
              <span style="flex-shrink:0;font-size:10px;font-weight:500;opacity:0.65;">${badge}</span>
            </span>
            ${
              item.description
                ? `<span style="width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:11px;color:var(--mm-text-muted,#64748b);">${escapeHtml(item.description)}</span>`
                : ''
            }
          </button>
        `
      })
      .join('')
    setSafeInnerHtml(this.menuEl, rows)
  }
}
