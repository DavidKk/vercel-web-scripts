import { api } from '@/initializer/controller'
import { jsonSuccess, jsonUnauthorized } from '@/initializer/response'
import { authorizeWorkspaceReadIntegration } from '@/services/auth/integrationAuth'
import { listManagedScriptFiles } from '@/services/scripts/gistScripts'

/**
 * GET /api/v1/scripts — list managed script files (metadata only).
 */
export const GET = api(async (req) => {
  if (!(await authorizeWorkspaceReadIntegration(req, 'scripts:read'))) {
    return jsonUnauthorized()
  }

  const { files, gistUpdatedAt } = await listManagedScriptFiles()
  return jsonSuccess({ files, gistUpdatedAt })
})
