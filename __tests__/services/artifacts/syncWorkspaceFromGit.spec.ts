import type { Client } from '@libsql/client'
import { createClient } from '@libsql/client'

const mockListGitHubDirectory = jest.fn()
const mockReadGitHubFile = jest.fn()

jest.mock('@/services/git/githubRepo', () => ({
  deleteGitHubFile: jest.fn(),
  upsertGitHubFile: jest.fn(),
  listGitHubDirectory: (...args: unknown[]) => mockListGitHubDirectory(...args),
  readGitHubFile: (...args: unknown[]) => mockReadGitHubFile(...args),
}))

jest.mock('@/services/tampermonkey/remoteScriptBundle.server', () => ({
  compileRemoteScriptModulePayload: jest.fn(async (file: string, content: string, track: string) => ({
    content: `// compiled:${track}:${file}\n${content}`,
    hash: `hash-${track}-${file}`,
    track,
  })),
}))

import { syncWorkspaceArtifactsFromGit } from '@/services/artifacts/gitTursoStore'
import { listArtifactsForUser } from '@/services/turso/artifacts'
import { ensureCoreTursoSchema } from '@/services/turso/schema'

describe('syncWorkspaceArtifactsFromGit', () => {
  let db: Client
  const userId = 'user-sync-1'
  const target = { owner: 'DavidKk', repo: 'magickmonkey-workspace', branch: 'dev', token: 'tok' }

  beforeEach(async () => {
    jest.clearAllMocks()
    db = createClient({ url: ':memory:' })
    await ensureCoreTursoSchema(db)
    await db.execute({
      sql: `INSERT INTO users (id, username, role, status, created_at, updated_at) VALUES (?, 'tester', 'admin', 'active', 1, 1)`,
      args: [userId],
    })
  })

  it('should import scripts and skills from GitHub into SQLite and skip unchanged files on re-sync', async () => {
    mockListGitHubDirectory.mockImplementation(async (_t: unknown, dir: string) => {
      if (dir === 'scripts') {
        return [{ path: 'scripts/demo.ts', sha: 'sha-script-1', size: 100, type: 'file' }]
      }
      if (dir === 'skills') {
        return [{ path: 'skills/helper.skill.md', sha: 'sha-skill-1', size: 80, type: 'file' }]
      }
      return []
    })
    mockReadGitHubFile.mockImplementation(async (_t: unknown, filePath: string) => {
      if (filePath === 'scripts/demo.ts') {
        return { content: '// ==UserScript==\n// @name Demo Script\n// @version 1.2.3\n// ==/UserScript==\nconsole.log(1)', sha: 'sha-script-1' }
      }
      if (filePath === 'skills/helper.skill.md') {
        return { content: '---\nname: helper-skill\ndescription: Helper skill\nversion: 0.1.0\n---\n# Helper', sha: 'sha-skill-1' }
      }
      return null
    })

    const first = await syncWorkspaceArtifactsFromGit(userId, { db, target })
    expect(first).toEqual({ scripts: 1, skills: 1, skipped: 0, errors: [] })

    const records = await listArtifactsForUser(userId, undefined, db)
    expect(records.map((r) => r.filename).sort()).toEqual(['demo.ts', 'helper.skill.md'])

    const second = await syncWorkspaceArtifactsFromGit(userId, { db, target })
    expect(second).toEqual({ scripts: 0, skills: 0, skipped: 2, errors: [] })
    expect(mockReadGitHubFile).toHaveBeenCalledTimes(2)
  })
})
