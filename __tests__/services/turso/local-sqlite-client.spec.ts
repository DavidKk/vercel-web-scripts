import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { DEFAULT_LOCAL_SQLITE_URL, getTursoClient, resetTursoClientForTests, resolveTursoDatabaseUrl } from '@/services/turso/client'
import { ensureCoreTursoSchema } from '@/services/turso/schema'

describe('local SQLite and Turso database client resolution', () => {
  const ORIGINAL_ENV = { ...process.env }
  let tempDir = ''

  beforeEach(() => {
    resetTursoClientForTests()
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'magky-local-sqlite-'))
  })

  afterEach(() => {
    resetTursoClientForTests()
    process.env = { ...ORIGINAL_ENV }
    if (tempDir && fs.existsSync(tempDir)) {
      fs.rmSync(tempDir, { recursive: true, force: true })
    }
  })

  it('should automatically create nested parent directories and initialize schema for local file: SQLite URLs', async () => {
    const dbFile = path.join(tempDir, 'nested', 'dir', 'local-magky.db')
    process.env.TURSO_DATABASE_URL = `file:${dbFile}`
    delete process.env.TURSO_AUTH_TOKEN

    const db = getTursoClient()
    expect(db).not.toBeNull()
    expect(fs.existsSync(path.dirname(dbFile))).toBe(true)

    await ensureCoreTursoSchema(db!)
    const res = await db!.execute('SELECT COUNT(*) AS cnt FROM users')
    expect(Number(res.rows[0]?.cnt ?? 0)).toBe(0)
    expect(fs.existsSync(dbFile)).toBe(true)
  })

  it('should fall back to local SQLite file URL on non-Vercel local servers when TURSO_DATABASE_URL is omitted', () => {
    delete process.env.TURSO_DATABASE_URL
    delete process.env.TURSO_AUTH_TOKEN
    delete process.env.VERCEL
    delete process.env.VERCEL_ENV
    process.env.GIST_ID = ''
    process.env.GIST_TOKEN = ''
    ;(process.env as Record<string, string | undefined>).NODE_ENV = 'production'

    expect(resolveTursoDatabaseUrl()).toBe(DEFAULT_LOCAL_SQLITE_URL)
  })

  it('should not fall back to local file SQLite on Vercel serverless environments when TURSO_DATABASE_URL is omitted', () => {
    delete process.env.TURSO_DATABASE_URL
    process.env.VERCEL = '1'
    ;(process.env as Record<string, string | undefined>).NODE_ENV = 'production'

    expect(resolveTursoDatabaseUrl()).toBe('')
  })
})
