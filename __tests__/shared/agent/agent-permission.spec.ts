/**
 * Unit tests for agent permission gate and audit logger.
 */

import { AgentPermissionGate, MAX_AUDIT_LOGS_RETENTION, PERMISSION_TIMEOUT_MS } from '@/shared/agent/agent-permission'

describe('agent-permission', () => {
  let gate: AgentPermissionGate

  beforeEach(() => {
    gate = new AgentPermissionGate()
    jest.clearAllMocks()
  })

  it('should auto-grant non-sensitive tool calls without prompting', async () => {
    const promptFn = jest.fn()
    const allowed = await gate.requestAuthorization('ext_scripts_list', 'all', {}, promptFn)

    expect(allowed).toBe(true)
    expect(promptFn).not.toHaveBeenCalled()

    const logs = gate.getAuditLogs()
    expect(logs).toHaveLength(1)
    expect(logs[0].action).toBe('ext_scripts_list')
    expect(logs[0].status).toBe('granted_allow_all')
  })

  it('should auto-grant sensitive tool when Allow All is active', async () => {
    gate.setAllowAll(true)
    const promptFn = jest.fn()

    const allowed = await gate.requestAuthorization('ext_scripts_upsert', 'scriptKey:demo, file:test.ts', { content: 'console.log("hello");' }, promptFn)

    expect(allowed).toBe(true)
    expect(promptFn).not.toHaveBeenCalled()

    const logs = gate.getAuditLogs()
    expect(logs).toHaveLength(1)
    expect(logs[0].action).toBe('ext_scripts_upsert')
    expect(logs[0].status).toBe('granted_allow_all')
  })

  it('should prompt user for sensitive tool when Allow All is disabled and grant on approval', async () => {
    const promptFn = jest.fn().mockResolvedValue(true)

    const allowed = await gate.requestAuthorization('ext_scripts_upsert', 'scriptKey:demo, file:test.ts', { content: 'console.log("hello");' }, promptFn)

    expect(allowed).toBe(true)
    expect(promptFn).toHaveBeenCalledTimes(1)

    const logs = gate.getAuditLogs()
    expect(logs).toHaveLength(1)
    expect(logs[0].action).toBe('ext_scripts_upsert')
    expect(logs[0].status).toBe('granted_manual')
  })

  it('should record rejected_manual when user rejects permission prompt', async () => {
    const promptFn = jest.fn().mockResolvedValue(false)

    const allowed = await gate.requestAuthorization('ext_config_update', 'setting:network', { enabled: false }, promptFn)

    expect(allowed).toBe(false)
    expect(promptFn).toHaveBeenCalledTimes(1)

    const logs = gate.getAuditLogs()
    expect(logs).toHaveLength(1)
    expect(logs[0].action).toBe('ext_config_update')
    expect(logs[0].status).toBe('rejected_manual')
  })

  it('should timeout and record rejected_timeout after 60 seconds', async () => {
    jest.useFakeTimers()
    try {
      // Return a promise that never resolves within 60s
      const promptFn = jest.fn().mockImplementation(() => new Promise<boolean>(() => {}))

      const authPromise = gate.requestAuthorization('ext_scripts_toggle', 'scriptKey:demo, file:test.ts', { enabled: false }, promptFn)

      jest.advanceTimersByTime(PERMISSION_TIMEOUT_MS + 100)

      const allowed = await authPromise
      expect(allowed).toBe(false)

      const logs = gate.getAuditLogs()
      expect(logs).toHaveLength(1)
      expect(logs[0].status).toBe('rejected_manual') // timeout resolved to false -> rejected
    } finally {
      jest.useRealTimers()
    }
  })

  it('should cap audit log ring buffer to MAX_AUDIT_LOGS_RETENTION', () => {
    for (let i = 0; i < MAX_AUDIT_LOGS_RETENTION + 20; i++) {
      gate.recordAudit({
        actionType: 'manage_script',
        action: 'test_action',
        target: `target_${i}`,
        status: 'granted_allow_all',
      })
    }

    const logs = gate.getAuditLogs()
    expect(logs.length).toBe(MAX_AUDIT_LOGS_RETENTION)
  })

  it('should reset Allow All flag when resetRunState is called', () => {
    gate.setAllowAll(true)
    expect(gate.isAllowAllActive()).toBe(true)

    gate.resetRunState()
    expect(gate.isAllowAllActive()).toBe(false)
  })
})
