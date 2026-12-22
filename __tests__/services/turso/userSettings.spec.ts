import { createClient } from '@libsql/client'
import { readFileSync } from 'fs'
import { join } from 'path'

import { bootstrapInitialAdmin } from '@/services/turso/users'
import { getGlobalUserSetting, resolvePrimaryAdminUserId, setGlobalUserSetting, URL_RULES_SETTING_KEY } from '@/services/turso/userSettings'

async function createInMemoryTestDb() {
  const db = createClient({ url: ':memory:' })
  const schema = readFileSync(join(process.cwd(), 'sql/schema.sql'), 'utf8')
  await db.executeMultiple(schema)
  return db
}

describe('turso user_settings (DB-backed url_rules)', () => {
  const originalEnv = process.env

  beforeEach(() => {
    process.env = { ...originalEnv, ADMIN_BOOTSTRAP_TOKEN: 'test-bootstrap-token-settings' }
  })

  afterAll(() => {
    process.env = originalEnv
  })

  it('should upsert and read global url_rules setting', async () => {
    const db = await createInMemoryTestDb()
    const admin = await bootstrapInitialAdmin({ setupToken: 'test-bootstrap-token-settings', username: 'admin', password: 'strong-admin-pass-123' }, db)

    expect(await resolvePrimaryAdminUserId(db)).toBe(admin.id)
    expect(await getGlobalUserSetting(URL_RULES_SETTING_KEY, db)).toBeNull()

    await setGlobalUserSetting(admin.id, URL_RULES_SETTING_KEY, [{ rule: '*://example.com/*', scripts: ['a.ts'] }], db)
    expect(await getGlobalUserSetting(URL_RULES_SETTING_KEY, db)).toEqual([{ rule: '*://example.com/*', scripts: ['a.ts'] }])

    await setGlobalUserSetting(admin.id, URL_RULES_SETTING_KEY, [{ rule: '*://updated.com/*', scripts: ['b.ts'] }], db)
    expect(await getGlobalUserSetting(URL_RULES_SETTING_KEY, db)).toEqual([{ rule: '*://updated.com/*', scripts: ['b.ts'] }])
  })
})
