import { type NextRequest, NextResponse } from 'next/server'

import { jsonUnauthorized } from '@/initializer/response'
import { authorizeWorkspaceReadIntegration, authorizeWorkspaceWriteIntegration } from '@/services/auth/integrationAuth'

import { execute, manifest } from './server'

/** Read-only MCP tool names permitted without write privileges on team workspaces. */
const READ_ONLY_MCP_TOOLS = new Set([
  'scripts_list',
  'scripts_search',
  'scripts_find',
  'scripts_snippet',
  'scripts_get',
  'scripts_validate',
  'scripts_runtime_summary',
  'rules_list',
])

/**
 * Extract the target MCP tool name from a JSON-RPC `tools/call` or legacy `{ tool }` request body.
 * @param body Parsed request body
 * @returns Tool name when invoking a tool, or null for metadata/discovery methods
 */
function extractMcpToolCallName(body: unknown): string | null {
  if (!body || typeof body !== 'object') {
    return null
  }
  const record = body as { jsonrpc?: string; method?: string; params?: { name?: unknown }; tool?: unknown }
  if (record.jsonrpc === '2.0') {
    if (record.method === 'tools/call' && typeof record.params?.name === 'string') {
      return record.params.name.trim()
    }
    return null
  }
  if (typeof record.tool === 'string') {
    return record.tool.trim()
  }
  return null
}

/**
 * GET /api/mcp — MCP tool manifest (same auth as /api/v1/scripts).
 * @param req Incoming request
 * @param context Next.js route context
 * @returns JSON manifest or unauthorized
 */
export const GET = async (req: NextRequest, context: { params: Promise<Record<string, string>> }) => {
  if (!(await authorizeWorkspaceReadIntegration(req))) {
    return jsonUnauthorized()
  }
  return manifest(req, context)
}

/**
 * POST /api/mcp — JSON-RPC 2.0 (`initialize`, `tools/list`, `tools/call`) or legacy `{ tool, params }`.
 * Enforces read-only protection for mutating MCP tools on `team` workspaces.
 * @param req Incoming request
 * @param context Next.js route context
 * @returns JSON-RPC or REST-shaped response
 */
export const POST = async (req: NextRequest, context: { params: Promise<Record<string, string>> }) => {
  const parsedBody = await req
    .clone()
    .json()
    .catch(() => null)
  const calledTool = extractMcpToolCallName(parsedBody)

  if (calledTool && !READ_ONLY_MCP_TOOLS.has(calledTool)) {
    const requiredWriteScope = calledTool.startsWith('rules_') ? 'settings:write' : 'scripts:write'
    const auth = await authorizeWorkspaceWriteIntegration(req, requiredWriteScope)
    if (!auth.allowed) {
      if (auth.status === 401) {
        return jsonUnauthorized(auth.message)
      }
      return NextResponse.json({ code: 403, message: auth.message }, { status: 403 })
    }
    return execute(req, context)
  }

  if (!(await authorizeWorkspaceReadIntegration(req))) {
    return jsonUnauthorized()
  }
  return execute(req, context)
}
