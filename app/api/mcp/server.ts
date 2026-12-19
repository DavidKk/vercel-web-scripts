import { createMCPHttpServer } from '@/initializer/mcp'
import { buildRulesMcpToolsMap } from '@/services/rules/rulesMcpTools'
import { buildScriptMcpToolsMap } from '@/services/scripts/scriptMcpTools'

import { createMcpSkillResourceProvider } from './skillResources'

/** MCP service name (stable for clients). */
const MCP_NAME = 'magickmonkey-scripts'
/** MCP service version */
const MCP_VERSION = '1.0.0'
/** MCP service description for manifest */
const MCP_DESCRIPTION = 'MagickMonkey MCP for managing userscripts, skills, and URL matching rules stored in the workspace.'

const tools = new Map([...buildScriptMcpToolsMap(), ...buildRulesMcpToolsMap()])
const { manifest, execute } = createMCPHttpServer(MCP_NAME, MCP_VERSION, MCP_DESCRIPTION, tools, createMcpSkillResourceProvider())

export { execute, manifest }
