import { sendShellMessage } from '@ext/shared/messages'
import { autoLocalize, subscribeLocale, t } from '@shared/i18n'
import { type AgentRunTrace, DEFAULT_AGENT_TRACE_RETENTION, type LogRetentionConfig } from '@shared/logging/types'
import { showCustomConfirm } from '@shared/ui/confirm-dialog'

import { subscribeAdminViewActivated } from '../admin/mm-admin-view-lifecycle'
import type { MmSearchSelect } from '../mm-form-components/mm-search-select'
import { hydrateMmIcons } from '../mm-icons'
import { MmToast } from '../shared/mm-toast'

/**
 * Extension Agent Logs viewer (`#logs/agent`) — flat split master-detail view.
 */
export class MmAgentLogsApp extends HTMLElement {
  private bound = false
  private traces: AgentRunTrace[] = []
  private retention: LogRetentionConfig = { ...DEFAULT_AGENT_TRACE_RETENTION }
  private selectedId: string | null = null
  private search = ''
  private statusFilter = ''
  private unsubscribeAutoLocalize: (() => void) | undefined
  private unsubscribeLocale: (() => void) | undefined
  private unsubscribeAdminView: (() => void) | undefined
  private readonly toast = new MmToast(document)

  connectedCallback(): void {
    if (this.bound) return
    this.bound = true
    this.unsubscribeAutoLocalize = autoLocalize(this)
    hydrateMmIcons(this)
    this.initStatusSelect()
    this.unsubscribeLocale = subscribeLocale(() => {
      this.initStatusSelect()
      this.render()
    })
    this.bindEvents()
    void this.refresh()
    this.unsubscribeAdminView = subscribeAdminViewActivated('logs', (route) => {
      if (route.subview === 'agent') {
        void this.refresh()
      }
    })
  }

  disconnectedCallback(): void {
    this.unsubscribeAutoLocalize?.()
    this.unsubscribeAutoLocalize = undefined
    this.unsubscribeLocale?.()
    this.unsubscribeLocale = undefined
    this.unsubscribeAdminView?.()
    this.unsubscribeAdminView = undefined
  }

  private getStatusSelect(): MmSearchSelect | null {
    return this.querySelector('[data-ref="agent-status-select"]') as MmSearchSelect | null
  }

  private initStatusSelect(): void {
    const select = this.getStatusSelect()
    if (!select) return
    const current = select.getValue()
    select.setOptions([
      { value: '', label: t('logs.allContexts') === '全部环境' ? '全部状态' : 'All status' },
      { value: 'success', label: t('logs.chipOk') },
      { value: 'error', label: t('logs.chipError') },
    ])
    select.setValue(current)
  }

  private bindEvents(): void {
    this.querySelector('[data-ref="agent-search"]')?.addEventListener('input', (event) => {
      this.search = (event.target as HTMLInputElement).value.trim().toLowerCase()
      this.render()
    })
    this.getStatusSelect()?.addEventListener('mm-search-select-change', () => {
      this.statusFilter = this.getStatusSelect()?.getValue() ?? ''
      this.render()
    })
    this.querySelector('[data-action="clear-agent-filters"]')?.addEventListener('click', () => {
      this.search = ''
      this.statusFilter = ''
      const input = this.querySelector<HTMLInputElement>('[data-ref="agent-search"]')
      if (input) input.value = ''
      this.getStatusSelect()?.setValue('')
      this.render()
    })
    this.querySelector('[data-action="export-agent-logs"]')?.addEventListener('click', () => {
      this.exportJson()
    })
    this.querySelector('[data-action="clear-agent-logs"]')?.addEventListener('click', () => {
      void this.clearAll()
    })
    this.querySelector('[data-ref="agent-list"]')?.addEventListener('click', (event) => {
      const btn = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-trace-id]')
      if (!btn) return
      this.selectedId = btn.dataset.traceId ?? null
      this.render()
    })
  }

  private async refresh(): Promise<void> {
    try {
      const [tracesRes, retRes] = await Promise.all([sendShellMessage({ type: 'GET_AGENT_TRACES' }), sendShellMessage({ type: 'GET_AGENT_TRACE_RETENTION' })])
      if (tracesRes.ok && 'agentTraces' in tracesRes && tracesRes.agentTraces) {
        this.traces = tracesRes.agentTraces
      }
      if (retRes.ok && 'agentTraceRetention' in retRes && retRes.agentTraceRetention) {
        this.retention = retRes.agentTraceRetention
      }
    } catch {
      // ignore load errors
    }
    this.render()
  }

  private getFiltered(): AgentRunTrace[] {
    return this.traces.filter((tr) => {
      if (this.statusFilter && tr.status !== this.statusFilter) return false
      if (!this.search) return true
      const hay = [tr.userPrompt, tr.error ?? '', tr.visibleContent ?? '', tr.pathname ?? '', ...tr.toolNames, ...tr.matchedSkills].join(' ').toLowerCase()
      return hay.includes(this.search)
    })
  }

  private exportJson(): void {
    const rows = this.getFiltered()
    if (rows.length === 0) {
      this.toast.show(t('logs.agentEmpty'), 'warn')
      return
    }
    const blob = new Blob([JSON.stringify(rows, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `magky-extension-agent-logs-${Date.now()}.json`
    a.click()
    URL.revokeObjectURL(url)
  }

  private async clearAll(): Promise<void> {
    const confirmed = await showCustomConfirm({
      title: t('logs.clearConfirmTitle'),
      message: t('logs.clearConfirmMessage'),
      confirmLabel: t('logs.clearAll'),
      cancelLabel: t('common.cancel'),
      danger: true,
    })
    if (!confirmed) return
    const response = await sendShellMessage({ type: 'CLEAR_AGENT_TRACES' })
    if (!response.ok) {
      this.toast.show('error' in response ? response.error : 'Failed to clear Agent logs.', 'warn')
      return
    }
    this.traces = []
    this.selectedId = null
    this.render()
    this.toast.show('Agent logs cleared.', 'success')
  }

  private formatTime(ts: number): string {
    try {
      return new Date(ts).toLocaleString(undefined, { hour12: false, month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
    } catch {
      return String(ts)
    }
  }

  private escapeHtml(value: string): string {
    return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  }

  private render(): void {
    const listEl = this.querySelector<HTMLElement>('[data-ref="agent-list"]')
    const detailEl = this.querySelector<HTMLElement>('[data-ref="agent-detail"]')
    const footerEl = this.querySelector<HTMLElement>('[data-ref="agent-footer"]')
    if (!listEl || !detailEl || !footerEl) return

    const rows = this.getFiltered()
    if (rows.length === 0) {
      listEl.innerHTML = `<div class="flex min-h-0 flex-1 items-center justify-center px-4"><p class="mm-nodata-line">${this.escapeHtml(t('logs.agentEmpty'))}</p></div>`
      detailEl.innerHTML = `<div class="flex h-full items-center justify-center"><div class="mm-nodata">
        <span class="mm-nodata-icon" data-icon="nodata" aria-hidden="true"></span>
        <p class="mm-nodata-title">${this.escapeHtml(t('logs.agentEmpty'))}</p>
        <p class="mm-nodata-hint">${this.escapeHtml(t('logs.agentDesc'))}</p>
      </div></div>`
      hydrateMmIcons(detailEl)
    } else {
      const selected = rows.find((item) => item.id === this.selectedId) ?? rows[0]
      this.selectedId = selected.id
      listEl.innerHTML = rows
        .map((tr) => {
          const active = tr.id === selected.id
          const badgeCls = tr.status === 'success' ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'
          return `<button type="button" data-trace-id="${this.escapeHtml(tr.id)}" class="flex w-full flex-col gap-1 border-0 border-b border-solid border-mm-border-light/60 px-4 py-2.5 text-left text-xs transition-colors ${active ? 'bg-mm-accent-soft/50' : 'bg-transparent hover:bg-mm-muted/40'}">
            <div class="flex items-center justify-between gap-2">
              <span class="font-semibold uppercase text-[10px] ${badgeCls}">${tr.status}</span>
              <span class="font-mono text-[10px] text-mm-text-muted">${this.escapeHtml(this.formatTime(tr.timestamp))} · ${tr.durationMs}ms</span>
            </div>
            <div class="truncate font-medium text-mm-ink">${this.escapeHtml(tr.userPrompt || '—')}</div>
            <div class="text-[10px] text-mm-text-muted">${tr.toolExecutions.length} tool call(s)</div>
          </button>`
        })
        .join('')

      const toolsHtml =
        selected.toolExecutions.length === 0
          ? `<p class="text-[11px] text-mm-text-muted">—</p>`
          : selected.toolExecutions
              .map(
                (exec) => `<div class="mb-2 rounded border border-solid border-mm-border-light bg-mm-canvas/60 p-2">
                  <div class="flex items-center justify-between gap-2 font-mono text-[11px] font-semibold">
                    <span class="${exec.ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}">${this.escapeHtml(exec.name)}</span>
                    <span class="text-mm-text-muted">${exec.durationMs}ms</span>
                  </div>
                  ${exec.args ? `<pre class="mt-1 overflow-x-auto whitespace-pre-wrap break-all font-mono text-[10px] text-mm-ink">${this.escapeHtml(JSON.stringify(exec.args, null, 2))}</pre>` : ''}
                  ${exec.outputPreview ? `<pre class="mt-1 overflow-x-auto whitespace-pre-wrap break-all font-mono text-[10px] text-mm-text-muted">${this.escapeHtml(exec.outputPreview)}</pre>` : ''}
                </div>`
              )
              .join('')

      detailEl.innerHTML = `<div class="space-y-3">
        <div class="flex items-center gap-2 border-0 border-b border-solid border-mm-border-light pb-2">
          <span class="font-semibold uppercase ${selected.status === 'success' ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}">${selected.status}</span>
          <span class="font-mono text-[11px] text-mm-text-muted">${this.escapeHtml(this.formatTime(selected.timestamp))}</span>
          <span class="font-mono text-[11px] text-mm-text-muted">${selected.durationMs}ms</span>
        </div>
        <div>
          <div class="mb-1 text-[10px] font-semibold uppercase tracking-wide text-mm-text-muted">Prompt</div>
          <div class="whitespace-pre-wrap rounded border border-solid border-mm-border-light bg-mm-canvas/60 p-2 text-mm-ink">${this.escapeHtml(selected.userPrompt || '—')}</div>
        </div>
        <div>
          <div class="mb-1 text-[10px] font-semibold uppercase tracking-wide text-mm-text-muted">Tools (${selected.toolExecutions.length})</div>
          ${toolsHtml}
        </div>
        ${selected.error ? `<div><div class="mb-1 text-[10px] font-semibold uppercase tracking-wide text-red-600 dark:text-red-400">Error</div><div class="whitespace-pre-wrap rounded border border-solid border-red-400/40 bg-red-500/10 p-2 font-mono text-[11px] text-red-700 dark:text-red-300">${this.escapeHtml(selected.error)}</div></div>` : ''}
        ${selected.visibleContent ? `<div><div class="mb-1 text-[10px] font-semibold uppercase tracking-wide text-mm-text-muted">Reply</div><div class="whitespace-pre-wrap rounded border border-solid border-mm-border-light bg-mm-canvas/60 p-2 text-mm-ink">${this.escapeHtml(selected.visibleContent)}</div></div>` : ''}
      </div>`
    }

    const ageNote = this.retention.maxAgeMs > 0 ? `Max ${Math.max(1, Math.round(this.retention.maxAgeMs / (24 * 60 * 60 * 1000)))}d` : 'No age limit'
    footerEl.textContent = `${this.traces.length} / ${this.retention.maxEntries} traces · ${ageNote}`
  }
}

export function defineMmAgentLogsApp(): void {
  if (!customElements.get('mm-agent-logs-app')) {
    customElements.define('mm-agent-logs-app', MmAgentLogsApp)
  }
}
