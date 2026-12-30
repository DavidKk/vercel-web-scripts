/**
 * Agent-scoped permission gate and audit logger.
 * Enforces transient Allow All mode and tracks all authorized actions separately from normal script permissions.
 */

import type { AgentAuditRecord } from './types'

declare const __EXTENSION_IS_STORE_BUILD__: boolean | undefined
const IS_STORE_BUILD = typeof __EXTENSION_IS_STORE_BUILD__ === 'boolean' && __EXTENSION_IS_STORE_BUILD__ === true

export const SENSITIVE_AGENT_TOOLS = new Set([
  'ext_scripts_upsert',
  'ext_scripts_toggle',
  'ext_rules_upsert',
  'ext_rules_delete',
  'ext_config_update',
  'ext_skills_upsert',
  'ext_skills_toggle',
])

export const PERMISSION_TIMEOUT_MS = 60_000
export const MAX_AUDIT_LOGS_RETENTION = 100

function mapToolToActionType(toolName: string): AgentAuditRecord['actionType'] {
  if (!IS_STORE_BUILD && toolName === 'page_execute_script') {
    return 'live_execute'
  }
  switch (toolName) {
    case 'ext_scripts_upsert':
      return 'rewrite_script'
    case 'ext_config_update':
      return 'manage_config'
    default:
      return 'manage_script'
  }
}

/**
 * Manages run-scoped permission granting and audit logging for Agent tool calls.
 */
export class AgentPermissionGate {
  private allowAllForCurrentRun = false
  private auditLogs: AgentAuditRecord[] = []

  /**
   * Set the transient Allow All flag for the current agent tool execution cycle.
   * @param allowed Whether to automatically grant sensitive tool executions
   */
  setAllowAll(allowed: boolean): void {
    this.allowAllForCurrentRun = allowed
  }

  /**
   * Check if Allow All is currently enabled for this run.
   * @returns True if Allow All is active
   */
  isAllowAllActive(): boolean {
    return this.allowAllForCurrentRun
  }

  /**
   * Reset run-scoped state. Must be called when the Agent loop finishes or aborts.
   */
  resetRunState(): void {
    this.allowAllForCurrentRun = false
  }

  /**
   * Retrieve all recorded audit logs in chronological order.
   * @returns Array of audit log records
   */
  getAuditLogs(): AgentAuditRecord[] {
    return [...this.auditLogs]
  }

  /**
   * Clear all recorded audit logs.
   */
  clearAuditLogs(): void {
    this.auditLogs = []
  }

  /**
   * Record an audit log entry in the ring buffer.
   * @param record Audit log details without id and timestamp
   * @returns Created audit record
   */
  recordAudit(record: Omit<AgentAuditRecord, 'id' | 'timestamp'>): AgentAuditRecord {
    const entry: AgentAuditRecord = {
      id: `audit_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      timestamp: Date.now(),
      ...record,
    }

    this.auditLogs.unshift(entry)
    if (this.auditLogs.length > MAX_AUDIT_LOGS_RETENTION) {
      this.auditLogs.pop()
    }

    return entry
  }

  /**
   * Request permission to execute an agent tool call.
   * If tool is not sensitive, grants immediately.
   * If Allow All is enabled, grants immediately and logs 'granted_allow_all'.
   * Otherwise invokes promptFn with a 60-second timeout race.
   * @param toolName Function name being executed
   * @param target Target script, file, or config key
   * @param params Tool call arguments
   * @param promptFn Async UI modal prompt returning user decision
   * @returns True if execution is permitted, false if denied or timed out
   */
  async requestAuthorization(toolName: string, target: string, params: Record<string, unknown>, promptFn?: () => Promise<boolean>): Promise<boolean> {
    const actionType = mapToolToActionType(toolName)

    if (!SENSITIVE_AGENT_TOOLS.has(toolName)) {
      this.recordAudit({
        actionType,
        action: toolName,
        target,
        status: 'granted_allow_all',
        details: params,
      })
      return true
    }

    if (this.allowAllForCurrentRun) {
      this.recordAudit({
        actionType,
        action: toolName,
        target,
        status: 'granted_allow_all',
        details: params,
      })
      return true
    }

    if (!promptFn) {
      this.recordAudit({
        actionType,
        action: toolName,
        target,
        status: 'rejected_manual',
        details: { reason: 'No prompt function provided for sensitive tool', ...params },
      })
      return false
    }

    let timer: ReturnType<typeof setTimeout> | undefined

    try {
      const timeoutPromise = new Promise<boolean>((resolve) => {
        timer = setTimeout(() => {
          resolve(false)
        }, PERMISSION_TIMEOUT_MS)
      })

      const userPromise = promptFn()
      const granted = await Promise.race([userPromise, timeoutPromise])

      if (timer) clearTimeout(timer)

      if (granted) {
        this.recordAudit({
          actionType,
          action: toolName,
          target,
          status: 'granted_manual',
          details: params,
        })
        return true
      }

      this.recordAudit({
        actionType,
        action: toolName,
        target,
        status: 'rejected_manual',
        details: params,
      })
      return false
    } catch {
      if (timer) clearTimeout(timer)
      this.recordAudit({
        actionType,
        action: toolName,
        target,
        status: 'rejected_timeout',
        details: params,
      })
      return false
    }
  }
}

/** Global default permission gate singleton instance for runtime Agent loops. */
export const defaultAgentPermissionGate = new AgentPermissionGate()
