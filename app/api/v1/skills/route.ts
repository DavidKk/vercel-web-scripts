import { api } from '@/initializer/controller'
import { jsonSuccess, jsonUnauthorized } from '@/initializer/response'
import { authorizeWorkspaceReadIntegration } from '@/services/auth/integrationAuth'
import { listManagedSkillFiles } from '@/services/skills/gistSkills'

/**
 * GET /api/v1/skills — list managed `*.skill.md` files from the backing workspace.
 * Supports `?includeContent=true` so the extension can sync all Skills in one round-trip.
 */
export const GET = api(async (req) => {
  if (!(await authorizeWorkspaceReadIntegration(req, 'skills:read'))) {
    return jsonUnauthorized()
  }

  const url = new URL(req.url)
  const includeContent = url.searchParams.get('includeContent') === 'true' || url.searchParams.get('includeContent') === '1'
  const { files, gistUpdatedAt } = await listManagedSkillFiles({ includeContent })
  return jsonSuccess({ files, gistUpdatedAt })
})
