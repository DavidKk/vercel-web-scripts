import { createClient } from '@libsql/client'
import { readFileSync } from 'fs'
import { join } from 'path'

import { bootstrapInitialAdmin, createUser } from '@/services/turso/users'
import { getUserSettingsSnapshot, upsertUserSettingWithTimestamp } from '@/services/turso/userSettings'

async function createInMemoryTestDb() {
  const db = createClient({ url: ':memory:' })
  const schema = readFileSync(join(process.cwd(), 'sql/schema.sql'), 'utf8')
  await db.executeMultiple(schema)
  return db
}

describe('turso user_settings optimistic sync', () => {
  const originalEnv = process.env

  beforeEach(() => {
    process.env = {
      ...originalEnv,
      ADMIN_BOOTSTRAP_TOKEN: 'test-bootstrap-token-settings',
    }
  })

  afterAll(() => {
    process.env = originalEnv
  })

  it('should isolate settings per user and enforce monotonic optimistic concurrency', async () => {
    const db = await createInMemoryTestDb()
    const alice = await bootstrapInitialAdmin({ setupToken: 'test-bootstrap-token-settings', username: 'alice', password: 'strong-password-123' }, db)
    const bob = await createUser(alice.id, { username: 'bob', role: 'user', password: 'strong-password-456' }, db)

    // Initial insert with expectedUpdatedAt = null succeeds.
    const first = await upsertUserSettingWithTimestamp(alice.id, 'agent_pill', { enabled: true }, null, db)
    expect(first.status).toBe('updated')
    expect(first.entry.updatedAt).toBeGreaterThan(0)

    // Second insert claiming null conflicts and preserves previous value.
    const duplicate = await upsertUserSettingWithTimestamp(alice.id, 'agent_pill', { enabled: false }, null, db)
    expect(duplicate.status).toBe('conflict')
    expect(duplicate.entry.value).toEqual({ enabled: true })

    // Updating with exact expectedUpdatedAt succeeds with monotonically higher timestamp.
    const second = await upsertUserSettingWithTimestamp(alice.id, 'agent_pill', { enabled: false }, first.entry.updatedAt, db)
    expect(second.status).toBe('updated')
    expect(second.entry.updatedAt).toBeGreaterThan(first.entry.updatedAt)

    // Updating with stale timestamp conflicts.
    const stale = await upsertUserSettingWithTimestamp(alice.id, 'agent_pill', { enabled: true }, first.entry.updatedAt, db)
    expect(stale.status).toBe('conflict')
    expect(stale.entry.value).toEqual({ enabled: false })

    // Snapshot is strictly scoped to each user.
    const bobSnap = await getUserSettingsSnapshot(bob.id, ['agent_pill'], db)
    expect(bobSnap).toEqual({})
    const aliceSnap = await getUserSettingsSnapshot(alice.id, ['agent_pill'], db)
    expect(aliceSnap.agent_pill?.value).toEqual({ enabled: false })
  })
})
