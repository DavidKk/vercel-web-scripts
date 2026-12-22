import { createClient } from '@libsql/client'
import { readFileSync } from 'fs'
import { join } from 'path'

import { bootstrapInitialAdmin, getAdminBootstrapStatus, listRecentAuditLogs } from '@/services/turso/users'
import { getWorkspaceType, setWorkspaceType } from '@/services/turso/workspace'

async function createInMemoryTestDb() {
  const db = createClient({ url: ':memory:' })
  const schema = readFileSync(join(process.cwd(), 'sql/schema.sql'), 'utf8')
  await db.executeMultiple(schema)
  return db
}

describe('turso workspace type management', () => {
  const originalEnv = process.env

  beforeEach(() => {
    process.env = {
      ...originalEnv,
      ADMIN_BOOTSTRAP_TOKEN: 'test-bootstrap-token-workspace',
    }
  })

  afterAll(() => {
    process.env = originalEnv
  })

  it('should default to personal when unset and persist team on bootstrap', async () => {
    const db = await createInMemoryTestDb()
    expect(await getWorkspaceType(db)).toBe('personal')

    const admin = await bootstrapInitialAdmin(
      {
        setupToken: 'test-bootstrap-token-workspace',
        username: 'owner',
        password: 'strong-password-123',
        workspaceType: 'team',
      },
      db
    )

    expect(await getWorkspaceType(db)).toBe('team')
    expect((await getAdminBootstrapStatus(db)).workspaceType).toBe('team')

    await setWorkspaceType('personal', admin.id, db)
    expect(await getWorkspaceType(db)).toBe('personal')

    const logs = await listRecentAuditLogs(10, db)
    expect(logs.some((log) => log.action === 'workspace.type_changed')).toBe(true)
  })
})
