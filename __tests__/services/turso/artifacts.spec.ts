import { createClient } from '@libsql/client'
import { readFileSync } from 'fs'
import { join } from 'path'

import {
  getCompiledArtifact,
  listArtifactsForUser,
  OptimisticLockError,
  promoteAlphaToStable,
  softDeleteArtifact,
  upsertArtifact,
  upsertCompiledArtifact,
} from '@/services/turso/artifacts'
import { deleteGitConnection, getPublicGitConnection, getResolvedGitConnection, saveGitConnection } from '@/services/turso/gitConnections'

async function createTestDbWithUser() {
  const db = createClient({ url: ':memory:' })
  const schema = readFileSync(join(process.cwd(), 'sql/schema.sql'), 'utf8')
  await db.executeMultiple(schema)
  const now = Date.now()
  await db.execute({
    sql: "INSERT INTO users (id, username, role, status, created_at, updated_at) VALUES ('u1', 'alice', 'admin', 'active', ?, ?)",
    args: [now, now],
  })
  await db.execute({
    sql: "INSERT INTO users (id, username, role, status, created_at, updated_at) VALUES ('u2', 'bob', 'user', 'active', ?, ?)",
    args: [now, now],
  })
  return db
}

describe('turso artifacts & encrypted git connections', () => {
  const originalEnv = process.env

  beforeEach(() => {
    process.env = { ...originalEnv, SETTINGS_ENCRYPTION_KEY: 'test-settings-encryption-key-2026' }
  })

  afterAll(() => {
    process.env = originalEnv
  })

  it('should overwrite compiled_artifacts in place per (artifact_id, track) and enforce optimistic locks', async () => {
    const db = await createTestDbWithUser()

    const artifact = await upsertArtifact(
      {
        userId: 'u1',
        type: 'script',
        filename: 'demo.ts',
        gitPath: 'scripts/demo.ts',
        name: 'Demo Script',
        headCommitSha: 'sha1',
      },
      db
    )
    expect(artifact.optimisticVer).toBe(0)

    const updated = await upsertArtifact(
      {
        userId: 'u1',
        type: 'script',
        filename: 'demo.ts',
        gitPath: 'scripts/demo.ts',
        name: 'Demo Script v2',
        headCommitSha: 'sha2',
        expectedOptimisticVer: 0,
      },
      db
    )
    expect(updated.optimisticVer).toBe(1)

    await expect(
      upsertArtifact(
        {
          userId: 'u1',
          type: 'script',
          filename: 'demo.ts',
          gitPath: 'scripts/demo.ts',
          name: 'Stale write',
          expectedOptimisticVer: 0,
        },
        db
      )
    ).rejects.toBeInstanceOf(OptimisticLockError)

    // Repeated alpha builds overwrite the single alpha row instead of accumulating history.
    await upsertCompiledArtifact({ artifactId: artifact.id, userId: 'u1', track: 'alpha', commitSha: 'sha1', compiledContent: 'console.log(1)' }, db)
    await upsertCompiledArtifact({ artifactId: artifact.id, userId: 'u1', track: 'alpha', commitSha: 'sha2', compiledContent: 'console.log(2)' }, db)

    const promoted = await promoteAlphaToStable('u1', artifact.id, db)
    expect(promoted?.commitSha).toBe('sha2')
    expect((await getCompiledArtifact(artifact.id, 'alpha', db))?.compiledContent).toBe('console.log(2)')

    const countRes = await db.execute({ sql: 'SELECT COUNT(*) AS cnt FROM compiled_artifacts WHERE artifact_id = ?', args: [artifact.id] })
    expect(Number((countRes.rows[0] as Record<string, unknown>).cnt)).toBe(2)

    // Multi-tenant isolation: Bob cannot see Alice's artifacts.
    expect(await listArtifactsForUser('u2', undefined, db)).toEqual([])
    expect(await listArtifactsForUser('u1', undefined, db)).toHaveLength(1)

    expect(await softDeleteArtifact('u1', 'script', 'demo.ts', db)).toBe(true)
    expect(await listArtifactsForUser('u1', undefined, db)).toEqual([])
  })

  it('should encrypt GitHub tokens at rest and hide ciphertext from public connection info', async () => {
    const db = await createTestDbWithUser()

    const pub = await saveGitConnection(
      {
        userId: 'u1',
        authMode: 'pat',
        repoOwner: 'davidjones',
        repoName: 'magickmonkey-artifacts',
        defaultBranch: 'main',
        accessToken: 'ghp_super_secret_token',
      },
      db
    )
    expect(pub.hasAccessToken).toBe(true)
    expect((pub as unknown as Record<string, unknown>).accessToken).toBeUndefined()

    const rawRow = await db.execute({ sql: 'SELECT access_token_enc FROM git_connections WHERE user_id = ?', args: ['u1'] })
    const ciphertext = String((rawRow.rows[0] as Record<string, unknown>).access_token_enc)
    expect(ciphertext.startsWith('enc:v1:')).toBe(true)
    expect(ciphertext).not.toContain('ghp_super_secret_token')

    const resolved = await getResolvedGitConnection('u1', db)
    expect(resolved?.accessToken).toBe('ghp_super_secret_token')

    // Updating repo metadata without passing accessToken preserves the existing encrypted token.
    await saveGitConnection({ userId: 'u1', authMode: 'pat', repoOwner: 'davidjones', repoName: 'renamed-repo', defaultBranch: 'main' }, db)
    expect((await getPublicGitConnection('u1', db))?.repoName).toBe('renamed-repo')
    expect((await getResolvedGitConnection('u1', db))?.accessToken).toBe('ghp_super_secret_token')

    expect(await deleteGitConnection('u1', db)).toBe(true)
    expect(await getPublicGitConnection('u1', db)).toBeNull()
  })
})
