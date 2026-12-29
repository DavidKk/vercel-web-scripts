import { sendShellMessage } from '@ext/shared/messages'
import { autoLocalize, subscribeLocale, t } from '@shared/i18n'
import {
  DEFAULT_AGENT_TRACE_RETENTION,
  DEFAULT_EXTENSION_LOG_RETENTION,
  formatLogBytes,
  KB_BYTES,
  type LogRetentionConfig,
  MB_BYTES,
  RETENTION_MAX_ENTRY_BYTES_OPTIONS,
  RETENTION_MAX_TOTAL_BYTES_OPTIONS,
  SERVICE_RETENTION_MAX_AGE_OPTIONS,
} from '@shared/logging/types'
import type { ShellLogOutputMode } from '@shared/shell-log-output'

import { subscribeAdminViewActivated } from '../admin/mm-admin-view-lifecycle'
import type { MmSearchSelect } from '../mm-form-components/mm-search-select'
import { hydrateMmIcons } from '../mm-icons'
import { MmToast } from '../shared/mm-toast'

/**
 * Log settings sub-page (`#settings/logs`) configuring output mode, age, total capacity,
 * and per-entry size cap for both Extension Operation Logs and Extension Agent Logs.
 */
export class MmGeneralApp extends HTMLElement {
  private bound = false
  private logOutputMode: ShellLogOutputMode = 'console'
  private logRetention: LogRetentionConfig = { ...DEFAULT_EXTENSION_LOG_RETENTION }
  private agentRetention: LogRetentionConfig = { ...DEFAULT_AGENT_TRACE_RETENTION }
  private unsubscribeAutoLocalize: (() => void) | undefined
  private unsubscribeLocale: (() => void) | undefined
  private unsubscribeAdminView: (() => void) | undefined
  private readonly toast = new MmToast(document)

  connectedCallback(): void {
    if (this.bound) return
    this.bound = true
    this.unsubscribeAutoLocalize = autoLocalize(this)
    hydrateMmIcons(this)
    this.syncOptions()
    this.unsubscribeLocale = subscribeLocale(() => {
      this.syncOptions()
    })
    this.querySelector('[data-ref="general-log-output-mode"]')?.addEventListener('change', () => {
      void this.saveLogOutputMode()
    })
    this.querySelector('[data-action="reset-all-retention"]')?.addEventListener('click', () => {
      void this.resetAllRetention()
    })
    this.querySelector('[data-action="save-all-retention"]')?.addEventListener('click', () => {
      void this.saveAllRetention()
    })
    void this.loadRetention()
    this.unsubscribeAdminView = subscribeAdminViewActivated('settings', (route) => {
      if (route.subview === 'logs') {
        void this.loadRetention()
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

  private async loadRetention(): Promise<void> {
    try {
      const [statusRes, logRes, agentRes] = await Promise.all([
        sendShellMessage({ type: 'GET_STATUS', network: false }),
        sendShellMessage({ type: 'GET_DEBUG_LOG_RETENTION' }),
        sendShellMessage({ type: 'GET_AGENT_TRACE_RETENTION' }),
      ])
      if (statusRes.ok && 'status' in statusRes && statusRes.status?.logOutputMode) {
        this.logOutputMode = statusRes.status.logOutputMode
      }
      if (logRes.ok && 'debugLogRetention' in logRes && logRes.debugLogRetention) {
        this.logRetention = logRes.debugLogRetention
      }
      if (agentRes.ok && 'agentTraceRetention' in agentRes && agentRes.agentTraceRetention) {
        this.agentRetention = agentRes.agentTraceRetention
      }
      this.syncOptions()
    } catch {
      // ignore storage read errors
    }
  }

  private async saveLogOutputMode(): Promise<void> {
    const el = this.querySelector('[data-ref="general-log-output-mode"]') as MmSearchSelect | null
    const raw = el?.getValue()
    if (raw !== 'console' && raw !== 'logviewer' && raw !== 'none') return
    if (raw === this.logOutputMode) return
    const prev = this.logOutputMode
    this.logOutputMode = raw
    const res = await sendShellMessage({ type: 'SET_LOG_OUTPUT_MODE', mode: raw })
    if (!res.ok) {
      this.logOutputMode = prev
      this.syncOptions()
      this.toast.show(res.error || t('popup.failedToast'), 'warn')
      return
    }
    this.toast.show(t('logs.outputSaved'), 'success')
  }

  private setSelect(ref: string, options: Array<{ value: string; label: string }>, value: number): void {
    const el = this.querySelector(`[data-ref="${ref}"]`) as MmSearchSelect | null
    if (!el) return
    el.setOptions(options)
    el.setValue(String(value))
  }

  private syncOptions(): void {
    const outputModeOpts: Array<{ value: string; label: string }> = [
      { value: 'console', label: t('popup.loggerConsole') },
      { value: 'logviewer', label: t('popup.loggerViewer') },
      { value: 'none', label: t('popup.loggerOff') },
    ]
    const outputModeEl = this.querySelector('[data-ref="general-log-output-mode"]') as MmSearchSelect | null
    if (outputModeEl) {
      outputModeEl.setOptions(outputModeOpts)
      outputModeEl.setValue(this.logOutputMode)
    }

    const ageOpts = SERVICE_RETENTION_MAX_AGE_OPTIONS.map((opt) => ({ value: String(opt.value), label: t(opt.labelKey) }))
    const totalOpts = RETENTION_MAX_TOTAL_BYTES_OPTIONS.map((val) => ({ value: String(val), label: formatLogBytes(val) }))
    const entryOpts = RETENTION_MAX_ENTRY_BYTES_OPTIONS.map((val) => ({ value: String(val), label: formatLogBytes(val) }))

    this.setSelect('general-retention-max-age', ageOpts, this.logRetention.maxAgeMs)
    this.setSelect('general-retention-max-total', totalOpts, this.logRetention.maxTotalBytes ?? 5 * MB_BYTES)
    this.setSelect('general-retention-max-entry', entryOpts, this.logRetention.maxEntryBytes ?? 16 * KB_BYTES)

    this.setSelect('general-agent-retention-max-age', ageOpts, this.agentRetention.maxAgeMs)
    this.setSelect('general-agent-retention-max-total', totalOpts, this.agentRetention.maxTotalBytes ?? 20 * MB_BYTES)
    this.setSelect('general-agent-retention-max-entry', entryOpts, this.agentRetention.maxEntryBytes ?? 64 * KB_BYTES)
  }

  private readNumber(ref: string, fallback: number): number {
    const el = this.querySelector(`[data-ref="${ref}"]`) as MmSearchSelect | null
    const raw = el?.getValue()
    return raw !== undefined && raw !== '' ? Number(raw) : fallback
  }

  private async resetAllRetention(): Promise<void> {
    const [logRes, agentRes] = await Promise.all([
      sendShellMessage({
        type: 'SET_DEBUG_LOG_RETENTION',
        retention: { ...DEFAULT_EXTENSION_LOG_RETENTION },
      }),
      sendShellMessage({
        type: 'SET_AGENT_TRACE_RETENTION',
        retention: { ...DEFAULT_AGENT_TRACE_RETENTION },
      }),
    ])
    if (!logRes.ok || !agentRes.ok) {
      this.toast.show('Failed to reset retention policy.', 'warn')
      return
    }
    this.logRetention = 'debugLogRetention' in logRes && logRes.debugLogRetention ? logRes.debugLogRetention : { ...DEFAULT_EXTENSION_LOG_RETENTION }
    this.agentRetention = 'agentTraceRetention' in agentRes && agentRes.agentTraceRetention ? agentRes.agentTraceRetention : { ...DEFAULT_AGENT_TRACE_RETENTION }
    this.syncOptions()
    const deleted =
      ('debugLogPruneResult' in logRes && logRes.debugLogPruneResult ? logRes.debugLogPruneResult.deletedCount : 0) +
      ('agentTracePruneResult' in agentRes && agentRes.agentTracePruneResult ? agentRes.agentTracePruneResult.deletedCount : 0)
    this.toast.show(deleted > 0 ? `${t('logs.resetDone')} (-${deleted})` : t('logs.resetDone'), 'success')
  }

  private async saveAllRetention(): Promise<void> {
    const [logRes, agentRes] = await Promise.all([
      sendShellMessage({
        type: 'SET_DEBUG_LOG_RETENTION',
        retention: {
          maxAgeMs: this.readNumber('general-retention-max-age', this.logRetention.maxAgeMs),
          maxTotalBytes: this.readNumber('general-retention-max-total', this.logRetention.maxTotalBytes ?? 5 * MB_BYTES),
          maxEntryBytes: this.readNumber('general-retention-max-entry', this.logRetention.maxEntryBytes ?? 16 * KB_BYTES),
        },
      }),
      sendShellMessage({
        type: 'SET_AGENT_TRACE_RETENTION',
        retention: {
          maxAgeMs: this.readNumber('general-agent-retention-max-age', this.agentRetention.maxAgeMs),
          maxTotalBytes: this.readNumber('general-agent-retention-max-total', this.agentRetention.maxTotalBytes ?? 20 * MB_BYTES),
          maxEntryBytes: this.readNumber('general-agent-retention-max-entry', this.agentRetention.maxEntryBytes ?? 64 * KB_BYTES),
        },
      }),
    ])
    if (!logRes.ok || !agentRes.ok) {
      this.toast.show('Failed to save retention policy.', 'warn')
      return
    }
    if ('debugLogRetention' in logRes && logRes.debugLogRetention) {
      this.logRetention = logRes.debugLogRetention
    }
    if ('agentTraceRetention' in agentRes && agentRes.agentTraceRetention) {
      this.agentRetention = agentRes.agentTraceRetention
    }
    const deleted =
      ('debugLogPruneResult' in logRes && logRes.debugLogPruneResult ? logRes.debugLogPruneResult.deletedCount : 0) +
      ('agentTracePruneResult' in agentRes && agentRes.agentTracePruneResult ? agentRes.agentTracePruneResult.deletedCount : 0)
    this.syncOptions()
    this.toast.show(deleted > 0 ? `${t('logs.retentionSaved')} (-${deleted})` : t('logs.retentionSaved'), 'success')
  }
}

export function defineMmGeneralApp(): void {
  if (!customElements.get('mm-general-app')) {
    customElements.define('mm-general-app', MmGeneralApp)
  }
}
