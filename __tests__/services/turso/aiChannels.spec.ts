import { createClient } from '@libsql/client'
import { readFileSync } from 'fs'
import { join } from 'path'

import { createAiChannel, deleteAiChannel, getResolvedAiChannelById, listAiChannels, updateAiChannel } from '@/services/turso/aiChannels'
import { bootstrapInitialAdmin, listRecentAuditLogs } from '@/services/turso/users'

async function createInMemoryTestDb() {
  const db = createClient({ url: ':memory:' })
  const schema = readFileSync(join(process.cwd(), 'sql/schema.sql'), 'utf8')
  await db.executeMultiple(schema)
  return db
}

describe('turso ai_channels CRUD & secret encryption', () => {
  const originalEnv = process.env

  beforeEach(() => {
    process.env = {
      ...originalEnv,
      ADMIN_BOOTSTRAP_TOKEN: 'test-bootstrap-token-for-ai-channels',
      SETTINGS_ENCRYPTION_KEY: 'test-encryption-key-at-least-32-chars!!',
    }
  })

  afterAll(() => {
    process.env = originalEnv
  })

  it('should create, encrypt apiKey, update without wiping key, clear key, and delete', async () => {
    const db = await createInMemoryTestDb()
    const admin = await bootstrapInitialAdmin({ setupToken: 'test-bootstrap-token-for-ai-channels', username: 'admin', password: 'strong-admin-pass-123' }, db)

    const created = await createAiChannel(
      admin.id,
      {
        name: 'Local Magpie',
        provider: 'magpie',
        baseUrl: 'http://127.0.0.1:3425/v1',
        modelsEndpoint: 'http://127.0.0.1:3425/v1/codex/models',
        defaultModel: 'workbuddy/deepseek-v4-pro',
        apiKey: 'sk-super-secret-123',
        syncKey: true,
      },
      db
    )

    expect(created.hasApiKey).toBe(true)
    expect(created.modelsEndpoint).toBe('http://127.0.0.1:3425/v1/codex/models')
    expect(created.isDeviceLocal).toBe(true)
    expect((await getResolvedAiChannelById(created.id, db))?.apiKey).toBe('sk-super-secret-123')

    // Updating enabled without passing apiKey keeps the saved encrypted key intact
    const toggled = await updateAiChannel(admin.id, created.id, { enabled: false }, db)
    expect(toggled.enabled).toBe(false)
    expect(toggled.hasApiKey).toBe(true)
    expect((await getResolvedAiChannelById(created.id, db))?.apiKey).toBe('sk-super-secret-123')

    // Clearing the key removes it explicitly
    const cleared = await updateAiChannel(admin.id, created.id, { clearApiKey: true }, db)
    expect(cleared.hasApiKey).toBe(false)
    expect((await getResolvedAiChannelById(created.id, db))?.apiKey).toBeNull()

    expect(await listAiChannels(db)).toHaveLength(1)
    expect(await deleteAiChannel(admin.id, created.id, db)).toBe(true)
    expect(await listAiChannels(db)).toHaveLength(0)

    const logs = await listRecentAuditLogs(10, db)
    expect(logs.map((l) => l.action)).toEqual(expect.arrayContaining(['ai_channel.create', 'ai_channel.update', 'ai_channel.delete']))
  })
})
