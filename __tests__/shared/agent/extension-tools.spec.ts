/**
 * Unit tests for canonical Agent-maintained Web Script tool definitions.
 */

import { AGENT_EXTENSION_TOOLS, AGENT_MAINTENANCE_PRINCIPLE, IN_PAGE_SANDBOX_TOOL, isBuiltinAgentToolName, isExtensionAgentToolName } from '@/shared/agent/extension-tools'

describe('extension-tools', () => {
  it('exposes script maintenance tools and sandbox tool', () => {
    const names = AGENT_EXTENSION_TOOLS.map((t) => t.function.name)
    expect(names).toEqual(expect.arrayContaining(['ext_scripts_list', 'ext_scripts_get', 'ext_scripts_toggle', 'ext_scripts_upsert', 'ext_config_update', 'ext_open_admin']))
    expect(IN_PAGE_SANDBOX_TOOL.function.name).toBe('page_execute_script')
    expect(AGENT_MAINTENANCE_PRINCIPLE).toContain('ext_scripts_upsert')
  })

  it('classifies extension and builtin tool names accurately', () => {
    expect(isExtensionAgentToolName('ext_scripts_upsert')).toBe(true)
    expect(isExtensionAgentToolName('page_execute_script')).toBe(false)
    expect(isBuiltinAgentToolName('page_execute_script')).toBe(true)
    expect(isBuiltinAgentToolName('vws.page.snapshot')).toBe(false)
  })
})
