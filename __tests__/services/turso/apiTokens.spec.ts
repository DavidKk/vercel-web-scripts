import { createClient } from '@libsql/client'
import { readFileSync } from 'fs'
import { join } from 'path'

import { createApiToken, listApiTokensForUser, revokeApiToken, verifyApiToken } from '@/services/turso/apiTokens'

async function createTestDb() {
  const db = createClient({ url: ':memory:' })
  const schema = readFileSync(join(process.cwd(), 'sql/schema.sql'), 'utf8')
  await db.executeMultiple(schema)
  const now = Date.now()
  await db.execute({
    sql: "INSERT INTO users (id, username, role, status, created_at, updated_at) VALUES ('u1', 'alice', 'admin', 'active', ?, ?)",
    args: [now, now],
  })
  return db
}

describe('turso scoped api tokens', () => {
  it('should issue, store only SHA-256 hash, enforce scopes, and revoke tokens', async () => {
    const db = await createTestDb()

    const { token, record } = await createApiToken(
      'u1',
      {
        name: 'Chrome Extension',
        scopes: ['scripts:read', 'skills:read'],
      },
      db
    )

    expect(token.startsWith('mm_')).toBe(true)
    expect(record.tokenPrefix).toBe(token.slice(0, 10))

    // Raw token must never appear in database rows
    const raw = await db.execute({ sql: 'SELECT token_hash FROM api_tokens WHERE id = ?', args: [record.id] })
    const hash = String((raw.rows[0] as Record<string, unknown>).token_hash)
    expect(hash).toMatch(/^[a-f0-9]{64}$/)
    expect(hash).not.toBe(token)

    expect(await verifyApiToken(token, 'scripts:read', db)).toMatchObject({ userId: 'u1' })
    expect(await verifyApiToken(token, 'scripts:write', db)).toBeNull()

    expect(await revokeApiToken('u1', record.id, db)).toBe(true)
    expect(await verifyApiToken(token, 'scripts:read', db)).toBeNull()
    expect((await listApiTokensForUser('u1', db))[0]?.revokedAt).not.toBeNull()
  })
})
