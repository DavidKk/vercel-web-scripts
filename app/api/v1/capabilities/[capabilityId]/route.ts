import type { NextRequest } from 'next/server'

import { api } from '@/initializer/controller'
import { jsonSuccess, jsonUnauthorized, standardResponseError } from '@/initializer/response'
import { deleteWorkspaceCapabilitySuite, resolveWorkspaceOwnerUserId } from '@/services/artifacts/gitTursoStore'
import { authorizeWorkspaceWriteIntegration } from '@/services/auth/integrationAuth'

/**
 * Route params for `/api/v1/capabilities/:capabilityId`.
 */
export interface CapabilityRouteParams {
  /** Target capability slug */
  capabilityId: string
}

/**
 * DELETE `/api/v1/capabilities/:capabilityId` — atomically delete a Capability Suite
 * (`Skill + Probe Listener + Dynamic Site Adapters`) and prune all bound URL rules.
 */
export const DELETE = api<CapabilityRouteParams>(async (req: NextRequest, context) => {
  const auth = await authorizeWorkspaceWriteIntegration(req, 'scripts:write')
  if (!auth.allowed) {
    return auth.status === 401 ? jsonUnauthorized() : standardResponseError(auth.message, { code: 403 }).toJsonResponse(403)
  }

  const { capabilityId: raw } = await context.params
  const capabilityId = decodeURIComponent(raw || '').trim()
  if (!capabilityId) {
    return standardResponseError('invalid capabilityId', { code: 400 }).toJsonResponse(400)
  }

  let explicitFiles: string[] | undefined
  const body = (await req.json().catch(() => null)) as { files?: unknown } | null
  if (body && Array.isArray(body.files)) {
    explicitFiles = body.files.filter((f): f is string => typeof f === 'string' && f.trim().length > 0)
  }

  const userId = await resolveWorkspaceOwnerUserId()
  const result = await deleteWorkspaceCapabilitySuite(userId, capabilityId, { explicitFiles })
  return jsonSuccess(result)
})
