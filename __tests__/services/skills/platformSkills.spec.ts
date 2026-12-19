import { createClient } from '@libsql/client'
import { readFileSync } from 'fs'
import { join } from 'path'

import {
  createCustomPlatformSkill,
  deleteCustomPlatformSkill,
  getPlatformSkillById,
  isPresetPlatformSkillId,
  listPlatformSkills,
  updateCustomPlatformSkill,
} from '@/services/skills/platformSkills'
import { bootstrapInitialAdmin } from '@/services/turso/users'

async function createInMemoryTestDb() {
  const db = createClient({ url: ':memory:' })
  const schema = readFileSync(join(process.cwd(), 'sql/schema.sql'), 'utf8')
  await db.executeMultiple(schema)
  return db
}

describe('platform skills presets and custom CRUD', () => {
  const originalEnv = process.env

  beforeEach(() => {
    process.env = {
      ...originalEnv,
      ADMIN_BOOTSTRAP_TOKEN: 'test-bootstrap-token-platform-skills',
    }
  })

  afterAll(() => {
    process.env = originalEnv
  })

  it('should list built-in presets, protect them from edits/deletes, and allow custom CRUD', async () => {
    const db = await createInMemoryTestDb()
    const admin = await bootstrapInitialAdmin({ setupToken: 'test-bootstrap-token-platform-skills', username: 'owner', password: 'strong-password-123' }, db)

    const initial = await listPlatformSkills(db)
    expect(initial.length).toBeGreaterThanOrEqual(5)
    expect(initial.every((s) => s.builtIn)).toBe(true)
    expect(isPresetPlatformSkillId('preset-skill-authoring')).toBe(true)

    const overriddenPreset = await updateCustomPlatformSkill('preset-skill-authoring', { name: 'Custom Guide Title', enabled: false }, admin.id, db)
    expect(overriddenPreset.builtIn).toBe(true)
    expect(overriddenPreset.name).toBe('Custom Guide Title')
    expect(overriddenPreset.enabled).toBe(false)
    await expect(deleteCustomPlatformSkill('preset-skill-authoring', admin.id, db)).rejects.toThrow(/cannot be deleted/i)

    const created = await createCustomPlatformSkill({ name: 'Ops Guide', description: 'Control server', category: 'service', content: '# Ops\nDo X.' }, admin.id, db)
    expect(created.builtIn).toBe(false)
    expect((await getPlatformSkillById(created.id, db))?.name).toBe('Ops Guide')

    const updated = await updateCustomPlatformSkill(created.id, { enabled: false, name: 'Ops Guide v2' }, admin.id, db)
    expect(updated.enabled).toBe(false)
    expect(updated.name).toBe('Ops Guide v2')

    await deleteCustomPlatformSkill(created.id, admin.id, db)
    expect(await getPlatformSkillById(created.id, db)).toBeNull()
  })
})
