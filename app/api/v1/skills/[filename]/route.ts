import type { NextRequest } from 'next/server'

import { api } from '@/initializer/controller'
import { jsonSuccess, jsonUnauthorized, standardResponseError } from '@/initializer/response'
import { authorizeWorkspaceReadIntegration, authorizeWorkspaceWriteIntegration } from '@/services/auth/integrationAuth'
import { deleteManagedSkillFile, getManagedSkillFile, upsertManagedSkillFile } from '@/services/skills/gistSkills'
import { isManagedSkillFilename } from '@/shared/skills/filenames'

export interface SkillFilenameParams {
  filename: string
}

/**
 * GET /api/v1/skills/:filename — read one managed SKILL.md file.
 */
export const GET = api<SkillFilenameParams>(async (req: NextRequest, context) => {
  if (!(await authorizeWorkspaceReadIntegration(req, 'skills:read'))) {
    return jsonUnauthorized()
  }

  const { filename: raw } = await context.params
  const filename = decodeURIComponent(raw)
  if (!isManagedSkillFilename(filename)) {
    return standardResponseError('invalid skill filename (must end with .skill.md)', { code: 400 }).toJsonResponse(400)
  }

  try {
    const data = await getManagedSkillFile(filename)
    return jsonSuccess(data)
  } catch {
    return standardResponseError('not found', { code: 404 }).toJsonResponse(404)
  }
})

/**
 * PUT /api/v1/skills/:filename — body `{ "content": "---\nname: ...\n---..." }`.
 */
export const PUT = api<SkillFilenameParams>(async (req: NextRequest, context) => {
  const auth = await authorizeWorkspaceWriteIntegration(req, 'skills:write')
  if (!auth.allowed) {
    return auth.status === 401 ? jsonUnauthorized() : standardResponseError(auth.message, { code: 403 }).toJsonResponse(403)
  }

  const { filename: raw } = await context.params
  const filename = decodeURIComponent(raw)
  if (!isManagedSkillFilename(filename)) {
    return standardResponseError('invalid skill filename (must end with .skill.md)', { code: 400 }).toJsonResponse(400)
  }

  const body = (await req.json().catch(() => null)) as { content?: unknown } | null
  if (!body || typeof body.content !== 'string') {
    return standardResponseError('body must be JSON with string "content"', { code: 400 }).toJsonResponse(400)
  }

  await upsertManagedSkillFile(filename, body.content)
  return jsonSuccess({ filename, ok: true })
})

/**
 * DELETE /api/v1/skills/:filename — delete a managed SKILL.md file from Gist.
 */
export const DELETE = api<SkillFilenameParams>(async (req: NextRequest, context) => {
  const auth = await authorizeWorkspaceWriteIntegration(req, 'skills:write')
  if (!auth.allowed) {
    return auth.status === 401 ? jsonUnauthorized() : standardResponseError(auth.message, { code: 403 }).toJsonResponse(403)
  }

  const { filename: raw } = await context.params
  const filename = decodeURIComponent(raw)
  if (!isManagedSkillFilename(filename)) {
    return standardResponseError('invalid skill filename (must end with .skill.md)', { code: 400 }).toJsonResponse(400)
  }

  try {
    await deleteManagedSkillFile(filename)
  } catch {
    return standardResponseError('not found or could not delete', { code: 404 }).toJsonResponse(404)
  }

  return jsonSuccess({ filename, ok: true })
})
