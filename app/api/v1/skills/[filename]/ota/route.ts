import type { NextRequest } from 'next/server'

import { api } from '@/initializer/controller'
import { jsonSuccess, jsonUnauthorized, standardResponseError } from '@/initializer/response'
import { authorizeWorkspaceWriteIntegration } from '@/services/auth/integrationAuth'
import { lockManagedSkillVersion, publishManagedSkillStable, unlockManagedSkillVersion } from '@/services/skills/gistSkills'
import { isManagedSkillFilename } from '@/shared/skills/filenames'

export interface FilenameParams {
  filename: string
}

type OtaActionBody = {
  action?: unknown
  version?: unknown
}

/**
 * POST /api/v1/skills/:filename/ota — publish-stable, lock, or unlock fleet OTA policy for a managed Skill.
 */
export const POST = api<FilenameParams>(async (req: NextRequest, context) => {
  const auth = await authorizeWorkspaceWriteIntegration(req, 'skills:write')
  if (!auth.allowed) {
    return auth.status === 401 ? jsonUnauthorized() : standardResponseError(auth.message, { code: 403 }).toJsonResponse(403)
  }

  const { filename: raw } = await context.params
  const filename = decodeURIComponent(raw)
  if (!isManagedSkillFilename(filename)) {
    return standardResponseError('invalid skill filename', { code: 400 }).toJsonResponse(400)
  }

  const body = (await req.json().catch(() => null)) as OtaActionBody | null
  const action = typeof body?.action === 'string' ? body.action.trim() : ''
  if (!action) {
    return standardResponseError('body.action is required (publish-stable | lock | unlock)', { code: 400 }).toJsonResponse(400)
  }

  try {
    if (action === 'publish-stable') {
      const skill = await publishManagedSkillStable(filename)
      return jsonSuccess({ filename, action, skill })
    }
    if (action === 'lock') {
      const version = typeof body?.version === 'string' ? body.version : undefined
      const skill = await lockManagedSkillVersion(filename, version)
      return jsonSuccess({ filename, action, skill })
    }
    if (action === 'unlock') {
      const skill = await unlockManagedSkillVersion(filename)
      return jsonSuccess({ filename, action, skill })
    }
    return standardResponseError('unknown action', { code: 400 }).toJsonResponse(400)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return standardResponseError(message, { code: 400 }).toJsonResponse(400)
  }
})
