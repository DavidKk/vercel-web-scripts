import { createClient } from '@libsql/client'
import { readFileSync } from 'fs'
import { join } from 'path'

import { BootstrapError, bootstrapInitialAdmin, createUser, isAdminBootstrapped, listRecentAuditLogs, listUsers, updateUser, verifyUserPassword } from '@/services/turso/users'

async function createInMemoryTestDb() {
  const db = createClient({ url: ':memory:' })
  const schema = readFileSync(join(process.cwd(), 'sql/schema.sql'), 'utf8')
  await db.executeMultiple(schema)
  return db
}

describe('turso users & one-time admin bootstrap', () => {
  const originalEnv = process.env

  beforeEach(() => {
    process.env = { ...originalEnv, ADMIN_BOOTSTRAP_TOKEN: 'once-only-setup-secret-2026' }
  })

  afterAll(() => {
    process.env = originalEnv
  })

  it('should reject wrong bootstrap token, succeed once, then permanently retire bootstrap', async () => {
    const db = await createInMemoryTestDb()

    expect(await isAdminBootstrapped(db)).toBe(false)

    await expect(
      bootstrapInitialAdmin(
        {
          setupToken: 'wrong-token',
          username: 'owner',
          password: 'strongpassword',
        },
        db
      )
    ).rejects.toMatchObject({ code: 'INVALID_TOKEN' })

    const admin = await bootstrapInitialAdmin(
      {
        setupToken: 'once-only-setup-secret-2026',
        username: 'Owner',
        email: 'owner@example.com',
        password: 'strongpassword',
      },
      db
    )
    expect(admin.username).toBe('owner')
    expect(admin.role).toBe('admin')
    expect(admin.status).toBe('active')
    expect(await isAdminBootstrapped(db)).toBe(true)

    // Even with the exact same env token still present, second bootstrap MUST fail.
    await expect(
      bootstrapInitialAdmin(
        {
          setupToken: 'once-only-setup-secret-2026',
          username: 'attacker',
          password: 'strongpassword',
        },
        db
      )
    ).rejects.toBeInstanceOf(BootstrapError)
    await expect(
      bootstrapInitialAdmin(
        {
          setupToken: 'once-only-setup-secret-2026',
          username: 'attacker',
          password: 'strongpassword',
        },
        db
      )
    ).rejects.toMatchObject({ code: 'ALREADY_BOOTSTRAPPED' })

    const verified = await verifyUserPassword('owner', 'strongpassword', db)
    expect(verified?.id).toBe(admin.id)
    expect(await verifyUserPassword('owner', 'badpass', db)).toBeNull()
  })

  it('should manage multiple users and protect the last active admin from lockout', async () => {
    const db = await createInMemoryTestDb()
    const admin = await bootstrapInitialAdmin(
      {
        setupToken: 'once-only-setup-secret-2026',
        username: 'admin1',
        password: 'strongpassword',
      },
      db
    )

    const member = await createUser(
      admin.id,
      {
        username: 'alice',
        email: 'alice@example.com',
        role: 'user',
        signetSub: 'signet-alice-001',
      },
      db
    )

    expect((await listUsers(db)).map((u) => u.username)).toEqual(['admin1', 'alice'])

    await expect(updateUser(admin.id, admin.id, { status: 'disabled' }, db)).rejects.toThrow(/cannot disable your own/i)
    await expect(updateUser(admin.id, admin.id, { role: 'user' }, db)).rejects.toThrow(/last active admin/i)

    const updatedMember = await updateUser(admin.id, member.id, { status: 'disabled' }, db)
    expect(updatedMember.status).toBe('disabled')

    const logs = await listRecentAuditLogs(10, db)
    expect(logs.map((l) => l.action)).toEqual(['user.update', 'user.create', 'admin.bootstrap'])
  })

  it('should auto-initialize core schema on a brand-new empty database during bootstrap check', async () => {
    const emptyDb = createClient({ url: ':memory:' })
    expect(await isAdminBootstrapped(emptyDb)).toBe(false)

    const admin = await bootstrapInitialAdmin(
      {
        setupToken: 'once-only-setup-secret-2026',
        username: 'autoadmin',
        password: 'strongpassword',
      },
      emptyDb
    )
    expect(admin.username).toBe('autoadmin')
    expect(await isAdminBootstrapped(emptyDb)).toBe(true)
  })
})
